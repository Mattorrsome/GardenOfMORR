using Microsoft.Extensions.Options;
using Microsoft.Playwright;

namespace WFRP.Api.Export;

/// <summary>`Export:*` configuration. <c>PrintBaseUrl</c> is the ONLY origin Chromium is ever pointed
/// at -- never derived from a request (AD-11 spirit).</summary>
public sealed class ExportOptions
{
    /// <summary>Origin that serves both the SPA and `/api` to the headless browser, e.g. `http://localhost:8080`.</summary>
    public string? PrintBaseUrl { get; set; }

    /// <summary>Concurrent Chromium renders. 1 by default: the free tier has 512MB.</summary>
    public int MaxConcurrency { get; set; } = 1;

    /// <summary>How long a request waits for a render slot before failing fast.</summary>
    public int QueueWaitMilliseconds { get; set; } = 2000;

    /// <summary>Bound on launch + navigation + data wait + print, per render.</summary>
    public int RenderTimeoutSeconds { get; set; } = 20;

    /// <summary>Adds `--no-sandbox` -- some container hosts refuse Chromium's sandbox (open question).</summary>
    public bool NoSandbox { get; set; }
}

/// <summary>Failure is a value: either the PDF bytes or a reason the endpoint maps to 503.</summary>
public sealed record PdfOutcome(byte[]? Pdf, string? FailureReason)
{
    public static PdfOutcome Ok(byte[] pdf) => new(pdf, null);

    public static PdfOutcome Fail(string reason) => new(null, reason);
}

public interface IPdfRenderer
{
    /// <param name="sessionCookie">The caller's own session cookie, copied into the fresh browser
    /// context so the print route's data call is authorised exactly like a normal browser's.</param>
    Task<PdfOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct);
}

/// <summary>
/// `export.pdf` (CAP-11): Playwright over the SAME `/characters/:id/print` route the browser
/// prints -- no second layout. One lazily launched Chromium is reused across requests (a launch is
/// ~200MB on the 512MB free tier), a fresh <see cref="IBrowserContext"/> per render is disposed
/// after, and a <see cref="SemaphoreSlim"/> bounds concurrency with a short wait so a burst fails
/// fast instead of queueing unbounded.
/// </summary>
public class PdfRenderer(IOptions<ExportOptions> options, ILogger<PdfRenderer> log) : IPdfRenderer, IAsyncDisposable
{
    private readonly ExportOptions _options = options.Value;
    private readonly SemaphoreSlim _slots = new(Math.Max(1, options.Value.MaxConcurrency));
    private readonly SemaphoreSlim _launchLock = new(1, 1);
    private IPlaywright? _playwright;
    private IBrowser? _browser;

    public async Task<PdfOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        if (!Uri.TryCreate(_options.PrintBaseUrl, UriKind.Absolute, out var baseUri))
        {
            return PdfOutcome.Fail("Export:PrintBaseUrl is not configured.");
        }

        if (!await _slots.WaitAsync(_options.QueueWaitMilliseconds, ct))
        {
            return PdfOutcome.Fail("Too many PDF renders in progress.");
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(_options.RenderTimeoutSeconds));
        try
        {
            return await RenderCoreAsync(baseUri, characterId, sessionCookie, timeout.Token);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // Launch failure, missing browser install, timeout or a browser crash: all one answer.
            log.LogWarning(ex, "PDF render failed for character {CharacterId}", characterId);
            return PdfOutcome.Fail("The PDF renderer is unavailable.");
        }
        finally
        {
            _slots.Release();
        }
    }

    private async Task<PdfOutcome> RenderCoreAsync(
        Uri baseUri, Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        var browser = await BrowserAsync(ct);
        var timeoutMs = (float)TimeSpan.FromSeconds(_options.RenderTimeoutSeconds).TotalMilliseconds;

        await using var context = await browser.NewContextAsync(new BrowserNewContextOptions { AcceptDownloads = false });
        if (sessionCookie is { } cookie)
        {
            await context.AddCookiesAsync([new Cookie
            {
                Name = cookie.Key, Value = cookie.Value, Url = baseUri.GetLeftPart(UriPartial.Authority),
                HttpOnly = true, Secure = baseUri.Scheme == Uri.UriSchemeHttps,
            }]);
        }

        // Nothing a document says can make Chromium fetch anything outside the configured origin.
        await context.RouteAsync("**/*", route =>
            IsSameOrigin(baseUri, route.Request.Url) ? route.ContinueAsync() : route.AbortAsync());

        var page = await context.NewPageAsync();
        // Diagnostics for a print view that never becomes ready: script errors and failed data calls.
        page.PageError += (_, message) => log.LogWarning("Print view script error: {Message}", message);
        page.Response += (_, response) =>
        {
            if (response.Status >= 400)
            {
                log.LogWarning("Print view request {Url} returned {Status}", response.Url, response.Status);
            }
        };
        await page.GotoAsync(new Uri(baseUri, $"/characters/{characterId:D}/print").AbsoluteUri,
            new PageGotoOptions { WaitUntil = WaitUntilState.Commit, Timeout = timeoutMs });

        // Wait for data, never for time: the route sets the marker once the projection loaded and
        // validated ("true"), or on a load/validation failure ("false", plus a visible error).
        var root = await page.WaitForSelectorAsync("[data-print-ready]",
            new PageWaitForSelectorOptions { State = WaitForSelectorState.Attached, Timeout = timeoutMs });
        if (await root!.GetAttributeAsync("data-print-ready") != "true")
        {
            return PdfOutcome.Fail("The print view could not load this character.");
        }

        return PdfOutcome.Ok(await page.PdfAsync(new PagePdfOptions { Format = "A4", PrintBackground = false }));
    }

    /// <summary>Same scheme, host and port as <paramref name="baseUri"/>.</summary>
    public static bool IsSameOrigin(Uri baseUri, string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var target)
        && baseUri.GetLeftPart(UriPartial.Authority) == target.GetLeftPart(UriPartial.Authority);

    private async Task<IBrowser> BrowserAsync(CancellationToken ct)
    {
        await _launchLock.WaitAsync(ct);
        try
        {
            if (_browser is { IsConnected: true } alive)
            {
                return alive;
            }

            var browser = await LaunchAsync(ct);
            // Relaunched on the next request if Chromium dies (OOM-killed on the free tier).
            browser.Disconnected += (_, _) => _browser = null;
            return _browser = browser;
        }
        finally
        {
            _launchLock.Release();
        }
    }

    /// <summary>Overridable so tests can exercise the gate and failure mapping without Chromium.</summary>
    protected virtual async Task<IBrowser> LaunchAsync(CancellationToken ct)
    {
        _playwright ??= await Playwright.CreateAsync();
        return await _playwright.Chromium.LaunchAsync(new BrowserTypeLaunchOptions
        {
            Headless = true,
            Args = _options.NoSandbox ? ["--no-sandbox"] : null,
        });
    }

    public async ValueTask DisposeAsync()
    {
        if (_browser is not null)
        {
            await _browser.CloseAsync();
        }

        _playwright?.Dispose();
    }
}

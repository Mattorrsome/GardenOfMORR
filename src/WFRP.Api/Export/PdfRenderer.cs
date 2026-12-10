using Microsoft.Extensions.Options;
using Microsoft.Playwright;

namespace WFRP.Api.Export;

/// <summary>`Export:*` configuration. <c>PrintBaseUrl</c> is the ONLY origin Chromium is ever pointed
/// at -- never derived from a request (AD-11 spirit).</summary>
public sealed class ExportOptions
{
    /// <summary>Origin that serves both the SPA and `/api` to the headless browser, e.g. `http://localhost:8080`.</summary>
    public string? PrintBaseUrl { get; set; }

    /// <summary>Concurrent Chromium PDF renders. 1 by default: the free tier has 512MB.</summary>
    public int MaxConcurrency { get; set; } = 1;

    /// <summary>Concurrent bestiary PNG renders, on their own slots so anonymous image traffic never
    /// starves a signed-in user's PDF.</summary>
    public int ImageMaxConcurrency { get; set; } = 1;

    /// <summary>How long a request waits for a render slot before failing fast.</summary>
    public int QueueWaitMilliseconds { get; set; } = 2000;

    /// <summary>Bound on launch + navigation + data wait + print, per render.</summary>
    public int RenderTimeoutSeconds { get; set; } = 20;

    /// <summary>PNG `DeviceScaleFactor`. 2 for crisp text; drop to 1 via `Export:ImageScale` if the
    /// 4x-pixel screenshot pushes Chromium past the 512MB free tier.</summary>
    public double ImageScale { get; set; } = 2;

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

/// <summary>Failure is a value: either the PNG bytes or a reason the endpoint maps to 503.</summary>
public sealed record ImageOutcome(byte[]? Png, string? FailureReason)
{
    public static ImageOutcome Ok(byte[] png) => new(png, null);

    public static ImageOutcome Fail(string reason) => new(null, reason);
}

public interface IStatBlockImageRenderer
{
    /// <param name="books">The caller's raw `?books=` query, forwarded so the headless page sees the same book filter.</param>
    /// <param name="sessionCookie">As for <see cref="IPdfRenderer"/>: a signed-in caller's book preference rides on it.</param>
    Task<ImageOutcome> RenderAsync(string slug, ExportDescriptions show, string? books,
        KeyValuePair<string, string>? sessionCookie, CancellationToken ct);
}

public interface ICharacterImageRenderer
{
    /// <param name="sessionCookie">As for <see cref="IPdfRenderer"/>.</param>
    Task<ImageOutcome> RenderAsync(Guid characterId, ExportDescriptions show, KeyValuePair<string, string>? sessionCookie, CancellationToken ct);
}

/// <summary>
/// `export.pdf` (CAP-11) and the bestiary `export.png`: Playwright over the SAME print routes the
/// browser shows -- no second layout. One lazily launched Chromium is reused across requests (a launch
/// is ~200MB on the 512MB free tier), a fresh <see cref="IBrowserContext"/> per render is disposed
/// after, and one <see cref="SemaphoreSlim"/> per output bounds concurrency with a short wait so a
/// burst fails fast instead of queueing unbounded.
/// </summary>
public class PdfRenderer(IOptions<ExportOptions> options, ILogger<PdfRenderer> log)
    : IPdfRenderer, IStatBlockImageRenderer, ICharacterImageRenderer, IAsyncDisposable
{
    private readonly ExportOptions _options = options.Value;
    private readonly SemaphoreSlim _slots = new(Math.Max(1, options.Value.MaxConcurrency));
    private readonly SemaphoreSlim _imageSlots = new(Math.Max(1, options.Value.ImageMaxConcurrency));
    private readonly SemaphoreSlim _launchLock = new(1, 1);
    private IPlaywright? _playwright;
    private IBrowser? _browser;

    public async Task<PdfOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        var (pdf, failure) = await RenderAsync(_slots, "PDF", $"/characters/{characterId:D}/print",
            new BrowserNewContextOptions { AcceptDownloads = false }, sessionCookie,
            page => page.PdfAsync(new PagePdfOptions { Format = "A4", PrintBackground = false }), ct);
        return pdf is null ? PdfOutcome.Fail(failure!) : PdfOutcome.Ok(pdf);
    }

    public Task<ImageOutcome> RenderAsync(string slug, ExportDescriptions show, string? books,
        KeyValuePair<string, string>? sessionCookie, CancellationToken ct) =>
        ScreenshotAsync(
            BestiaryImagePath(slug, show, books),
            sessionCookie, ct);

    // Explicit: same signature as the PDF overload, different result type. Shares the bestiary image slot and options.
    Task<ImageOutcome> ICharacterImageRenderer.RenderAsync(Guid characterId, ExportDescriptions show, KeyValuePair<string, string>? sessionCookie, CancellationToken ct) =>
        ScreenshotAsync(CharacterImagePath(characterId, show), sessionCookie, ct);

    public static string CharacterImagePath(Guid characterId, ExportDescriptions show) => $"/characters/{characterId:D}/print?{Ticks(show)}";

    public static string BestiaryImagePath(string slug, ExportDescriptions show, string? books) =>
        $"/bestiary/{Uri.EscapeDataString(slug)}/print?{Ticks(show)}" + (books is null ? "" : $"&books={Uri.EscapeDataString(books)}");

    private static string Ticks(ExportDescriptions s) => $"talents={(s.Talents ? 1 : 0)}&qualities={(s.Qualities ? 1 : 0)}&spells={(s.Spells ? 1 : 0)}";

    private async Task<ImageOutcome> ScreenshotAsync(string path, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        var (png, failure) = await RenderAsync(_imageSlots, "image", path,
            new BrowserNewContextOptions
            {
                AcceptDownloads = false, ViewportSize = new ViewportSize { Width = 820, Height = 1200 }, DeviceScaleFactor = (float)_options.ImageScale,
            },
            sessionCookie,
            async page =>
            {
                // The parchment background and webfonts are not data: data-print-ready does not cover them.
                await page.WaitForLoadStateAsync(LoadState.NetworkIdle);
                // Polled under the context's default timeout, so a stuck font load cannot hold the image slot.
                await page.WaitForFunctionAsync("document.fonts.status === 'loaded'");
                return await page.Locator("[data-export-root]").ScreenshotAsync(
                    // Screen styles (the parchment), minus the controls paper drops too (Expand all).
                    new LocatorScreenshotOptions { Type = ScreenshotType.Png, Style = @".print\:hidden { display: none !important; }" });
            }, ct);
        return png is null ? ImageOutcome.Fail(failure!) : ImageOutcome.Ok(png);
    }

    private async Task<(byte[]? Bytes, string? Failure)> RenderAsync(SemaphoreSlim slots, string kind, string path,
        BrowserNewContextOptions contextOptions, KeyValuePair<string, string>? sessionCookie,
        Func<IPage, Task<byte[]>> capture, CancellationToken ct)
    {
        if (!Uri.TryCreate(_options.PrintBaseUrl, UriKind.Absolute, out var baseUri))
        {
            return (null, "Export:PrintBaseUrl is not configured.");
        }

        if (!await slots.WaitAsync(_options.QueueWaitMilliseconds, ct))
        {
            return (null, $"Too many {kind} renders in progress.");
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(_options.RenderTimeoutSeconds));
        try
        {
            return await RenderCoreAsync(baseUri, path, contextOptions, sessionCookie, capture, timeout.Token);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // Launch failure, missing browser install, timeout or a browser crash: all one answer.
            log.LogWarning(ex, "{Kind} render failed for {Path}", kind, path);
            return (null, $"The {kind} renderer is unavailable.");
        }
        finally
        {
            slots.Release();
        }
    }

    private async Task<(byte[]? Bytes, string? Failure)> RenderCoreAsync(Uri baseUri, string path,
        BrowserNewContextOptions contextOptions, KeyValuePair<string, string>? sessionCookie,
        Func<IPage, Task<byte[]>> capture, CancellationToken ct)
    {
        var browser = await BrowserAsync(ct);
        var timeoutMs = (float)TimeSpan.FromSeconds(_options.RenderTimeoutSeconds).TotalMilliseconds;

        await using var context = await browser.NewContextAsync(contextOptions);
        context.SetDefaultTimeout(timeoutMs);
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
        await page.GotoAsync(new Uri(baseUri, path).AbsoluteUri,
            new PageGotoOptions { WaitUntil = WaitUntilState.Commit, Timeout = timeoutMs });

        // Wait for data, never for time: the route sets the marker once its data loaded and
        // validated ("true"), or on a load/validation failure ("false", plus a visible error).
        var root = await page.WaitForSelectorAsync("[data-print-ready]",
            new PageWaitForSelectorOptions { State = WaitForSelectorState.Attached, Timeout = timeoutMs });
        if (await root!.GetAttributeAsync("data-print-ready") != "true")
        {
            return (null, "The print view could not load its data.");
        }

        return (await capture(page), null);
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

using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Playwright;
using UglyToad.PdfPig;
using WFRP.Api.Data;
using WFRP.Api.Export;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Characters;

/// <summary>Renderer behaviour that needs no browser: the gate, failure mapping, and origin check.</summary>
public class PdfRendererTests
{
    private sealed class StubRenderer(ExportOptions options, Func<CancellationToken, Task<IBrowser>> launch)
        : PdfRenderer(Options.Create(options), NullLogger<PdfRenderer>.Instance)
    {
        protected override Task<IBrowser> LaunchAsync(CancellationToken ct) => launch(ct);
    }

    [Theory]
    [InlineData("http://localhost:8080/api/characters", true)]
    [InlineData("http://localhost:8080", true)]
    [InlineData("http://localhost:9999/x", false)]
    [InlineData("https://localhost:8080/x", false)]
    [InlineData("http://127.0.0.1:8080/x", false)]
    [InlineData("http://evil.example/x", false)]
    [InlineData("data:text/html,hi", false)]
    [InlineData("not a url", false)]
    public void IsSameOrigin_MatchesSchemeHostAndPortOnly(string url, bool expected) =>
        Assert.Equal(expected, PdfRenderer.IsSameOrigin(new Uri("http://localhost:8080"), url));

    [Fact]
    public void ImagePaths_CarryTheThreeDescriptionTicks()
    {
        var id = Guid.NewGuid();
        Assert.Equal($"/characters/{id:D}/print?talents=1&qualities=0&spells=1",
            PdfRenderer.CharacterImagePath(id, new ExportDescriptions(true, false, true)));
        Assert.Equal("/bestiary/skeleton/print?talents=0&qualities=1&spells=0&books=WFRPCore%2COWB",
            PdfRenderer.BestiaryImagePath("skeleton", new ExportDescriptions(false, true, false), "WFRPCore,OWB"));
    }

    [Fact]
    public void ImageScale_DefaultsToTwo_AndBindsFromExportSection()
    {
        Assert.Equal(2, new ExportOptions().ImageScale);
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Export:ImageScale"] = "1" }).Build();
        Assert.Equal(1, config.GetSection("Export").Get<ExportOptions>()!.ImageScale);
    }

    [Fact]
    public async Task NoPrintBaseUrl_FailsWithoutLaunchingAnything()
    {
        var launched = false;
        var renderer = new StubRenderer(new ExportOptions(), _ => { launched = true; throw new InvalidOperationException(); });

        var outcome = await renderer.RenderAsync(Guid.NewGuid(), null, CancellationToken.None);

        Assert.Null(outcome.Pdf);
        Assert.False(launched);
    }

    [Fact]
    public async Task LaunchFailure_IsAFailureValue_NotAnException()
    {
        var renderer = new StubRenderer(new ExportOptions { PrintBaseUrl = "http://localhost:1" },
            _ => throw new PlaywrightException("Executable doesn't exist"));

        var outcome = await renderer.RenderAsync(Guid.NewGuid(), null, CancellationToken.None);

        Assert.Null(outcome.Pdf);
        Assert.NotNull(outcome.FailureReason);
    }

    [Fact]
    public async Task PastTheConcurrencyBound_ASecondRequestFailsFastInsteadOfQueueing()
    {
        var holding = new TaskCompletionSource();
        var release = new TaskCompletionSource();
        var renderer = new StubRenderer(
            new ExportOptions { PrintBaseUrl = "http://localhost:1", MaxConcurrency = 1, QueueWaitMilliseconds = 50 },
            async _ =>
            {
                holding.SetResult();
                await release.Task;
                throw new PlaywrightException("released");
            });

        var first = renderer.RenderAsync(Guid.NewGuid(), null, CancellationToken.None);
        await holding.Task; // the first request now owns the only slot

        var started = DateTime.UtcNow;
        var second = await renderer.RenderAsync(Guid.NewGuid(), null, CancellationToken.None);

        Assert.Null(second.Pdf);
        Assert.Contains("Too many", second.FailureReason);
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(5), "the second request must not queue behind the first");

        release.SetResult();
        Assert.Null((await first).Pdf);
    }

    [Fact]
    public async Task ImageRender_PrintBaseUrlMissing_Fails()
    {
        var launched = false;
        var renderer = new StubRenderer(new ExportOptions(), _ => { launched = true; throw new InvalidOperationException(); });

        var outcome = await ((IStatBlockImageRenderer)renderer).RenderAsync("skeleton", new ExportDescriptions(false, false, false), null, null, CancellationToken.None);

        Assert.Null(outcome.Png);
        Assert.NotNull(outcome.FailureReason);
        Assert.False(launched);
    }

    [Fact]
    public async Task ImageRender_UsesOwnSlot_DoesNotBlockPdf()
    {
        var holding = new TaskCompletionSource();
        var release = new TaskCompletionSource();
        var renderer = new StubRenderer(
            new ExportOptions { PrintBaseUrl = "http://localhost:1", QueueWaitMilliseconds = 50, RenderTimeoutSeconds = 1 },
            async _ =>
            {
                holding.TrySetResult();
                await release.Task;
                throw new PlaywrightException("released");
            });

        var image = ((IStatBlockImageRenderer)renderer).RenderAsync("skeleton", new ExportDescriptions(false, false, false), null, null, CancellationToken.None);
        await holding.Task; // the image render now owns the only image slot

        // A second image fails fast on the image slot; a PDF gets past its own slot (and only then
        // waits on the shared browser launch, here until its render timeout).
        var secondImage = await ((IStatBlockImageRenderer)renderer).RenderAsync("skeleton", new ExportDescriptions(false, false, false), null, null, CancellationToken.None);
        Assert.Contains("Too many", secondImage.FailureReason);
        var pdf = await renderer.RenderAsync(Guid.NewGuid(), null, CancellationToken.None);
        Assert.Null(pdf.Pdf);
        Assert.DoesNotContain("Too many", pdf.FailureReason);

        release.SetResult();
        Assert.Null((await image).Png);
    }
}

/// <summary>Skips, naming the reason, when there is no Chromium install or no built SPA to render.</summary>
public sealed class ChromiumFactAttribute : FactAttribute
{
    public static readonly string SpaDist = Path.Combine(RulesDbArtifact.RepoRoot, "src", "WFRP.Web", "dist");

    public ChromiumFactAttribute()
    {
        if (!ChromiumInstalled())
        {
            Skip = "Chromium is not installed. Run `pwsh src/WFRP.Api/bin/Debug/net10.0/playwright.ps1 install chromium`.";
        }
        else if (!File.Exists(Path.Combine(SpaDist, "index.html")))
        {
            Skip = "The SPA is not built. Run `npm run build` in src/WFRP.Web.";
        }
    }

    /// <summary>Asks Playwright where it expects Chromium, so a stale install of another revision skips too.</summary>
    private static bool ChromiumInstalled()
    {
        try
        {
            using var playwright = Playwright.CreateAsync().GetAwaiter().GetResult();
            return File.Exists(playwright.Chromium.ExecutablePath);
        }
        catch (Exception)
        {
            return false;
        }
    }
}

/// <summary>Keeps the session cookie over plain http: real Kestrel here, so a `Secure` cookie would
/// otherwise never be sent back by <see cref="HttpClientHandler"/>'s cookie container.</summary>
internal sealed class LooseCookieHandler : DelegatingHandler
{
    private readonly Dictionary<string, string> _cookies = [];

    public LooseCookieHandler() : base(new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false })
    {
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        if (_cookies.Count > 0)
        {
            request.Headers.Remove("Cookie");
            request.Headers.Add("Cookie", string.Join("; ", _cookies.Select(c => $"{c.Key}={c.Value}")));
        }

        var response = await base.SendAsync(request, ct);
        if (response.Headers.TryGetValues("Set-Cookie", out var setCookies))
        {
            foreach (var setCookie in setCookies)
            {
                var pair = setCookie.Split(';')[0];
                var eq = pair.IndexOf('=');
                _cookies[pair[..eq]] = pair[(eq + 1)..];
            }
        }

        return response;
    }
}

/// <summary>The real thing: Chromium over the real print route on a real Kestrel port.</summary>
[Collection(PostgresCollection.Name)]
public class PdfChromiumTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    /// <summary>The real app on a real port, its SPA served from <paramref name="spaDirectory"/> and
    /// `Export:PrintBaseUrl` pointing back at itself.</summary>
    private ApiFactory Start(string spaDirectory, out HttpClient client, out AppDbContext db, out Guid ownerId, string subject)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();

        var factory = new ApiFactory(fixture.ConnectionString, extraConfig: new Dictionary<string, string?>
        {
            ["Spa:Directory"] = spaDirectory,
            ["Export:PrintBaseUrl"] = $"http://localhost:{port}",
        });
        factory.UseKestrel(port);
        factory.StartServer();

        client = new HttpClient(new LooseCookieHandler()) { BaseAddress = new Uri($"http://localhost:{port}") };
        db = factory.Services.CreateScope().ServiceProvider.GetRequiredService<AppDbContext>();
        ownerId = TestAuth.CompleteFirstLoginAsync(client, db, "Google", subject, subject).GetAwaiter().GetResult();
        return factory;
    }

    private static async Task<Guid> InsertAsync(AppDbContext db, Guid ownerId, System.Text.Json.Nodes.JsonObject document)
    {
        var row = new CharacterDocument
        {
            Id = Guid.NewGuid(), OwnerId = ownerId, SchemaVersion = 3, Name = document["name"]!.GetValue<string>(),
            Document = document.ToJsonString(), CreatedUtc = DateTime.UtcNow, UpdatedUtc = DateTime.UtcNow,
        };
        db.Characters.Add(row);
        await db.SaveChangesAsync();
        return row.Id;
    }

    [ChromiumFact(Skip = "Replaced by the stamped character-sheet PDF (exports plan Task 6)")]
    public async Task ExportPdf_RendersThePrintRoute_WithEveryDisclosureBodyOpen()
    {
        await using var factory = Start(ChromiumFactAttribute.SpaDist, out var client, out var db, out var owner, "pdf-real");
        using var _ = client;
        var id = await InsertAsync(db, owner, ExportFixtures.Caster());

        var response = await client.GetAsync($"/api/characters/{id}/export.pdf");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var bytes = await response.Content.ReadAsByteArrayAsync();
        Assert.Equal("%PDF", Encoding.ASCII.GetString(bytes, 0, 4));

        using var pdf = PdfDocument.Open(bytes);
        var fullText = string.Concat(pdf.GetPages().Select(p => p.Text));
        var text = fullText.Replace(" ", "");

        var statblock = JsonDocument.Parse(await client.GetStringAsync($"/api/characters/{id}/statblock")).RootElement;
        // Closed on screen, open in print: the disclosure bodies are in the PDF's text.
        foreach (var body in new[]
                 {
                     statblock.GetProperty("skills")[0].GetProperty("description").GetString()!,
                     statblock.GetProperty("talents")[0].GetProperty("description").GetString()!,
                     statblock.GetProperty("weapons")[0].GetProperty("qualities")[0].GetProperty("description").GetString()!,
                     statblock.GetProperty("spells")[0].GetProperty("description").GetString()!,
                     statblock.GetProperty("insanities")[0].GetProperty("description").GetString()!,
                 })
        {
            var probe = body.Replace("*", "").Replace(" ", "");
            Assert.True(text.Contains(probe[..Math.Min(40, probe.Length)]), $"PDF text is missing: {body}");
        }

        Assert.Contains("Money:3gc,5s,0p", text);
        Assert.Contains("Gained from", fullText);
    }

    [ChromiumFact]
    public async Task ExportPng_RendersTheBestiaryPrintRoute_AtDoubleScale()
    {
        await using var factory = Start(ChromiumFactAttribute.SpaDist, out var client, out _, out _, "png-real");
        using var http = client;

        var response = await client.GetAsync("/api/statblocks/skeleton/export.png?talents=true&books=WFRPCore,OWB");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var bytes = await response.Content.ReadAsByteArrayAsync();
        Assert.Equal([0x89, (byte)'P', (byte)'N', (byte)'G'], bytes[..4]);
        // IHDR width, big-endian at offset 16: the export root inside an 820px viewport at scale 2.
        var width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
        Assert.InRange(width, 800, 1640);
    }

    [ChromiumFact]
    public async Task ExportPdf_AbortsEveryRequestOffTheConfiguredOrigin_AndStillRenders()
    {
        var leaks = 0;
        var leakListener = new TcpListener(IPAddress.Loopback, 0);
        leakListener.Start();
        var leakPort = ((IPEndPoint)leakListener.LocalEndpoint).Port;
        _ = Task.Run(async () =>
        {
            try
            {
                while (true)
                {
                    using var connection = await leakListener.AcceptTcpClientAsync();
                    Interlocked.Increment(ref leaks);
                }
            }
            catch (Exception)
            {
                // listener stopped at the end of the test
            }
        });

        // A SPA whose print page tries to pull an external image -- what hostile document text
        // would do if it ever reached the DOM as markup.
        var spa = Directory.CreateTempSubdirectory("wfrp-leak-");
        File.WriteAllText(Path.Combine(spa.FullName, "index.html"),
            $"""<!doctype html><body><div data-print-ready="true"><p>hello</p><img src="http://127.0.0.1:{leakPort}/leak"></div></body>""");
        try
        {
            await using var factory = Start(spa.FullName, out var client, out var db, out var owner, "pdf-leak");
            using var _ = client;
            var id = await InsertAsync(db, owner, ExportFixtures.Character("Leaky"));

            var response = await client.GetAsync($"/api/characters/{id}/export.pdf");

            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            await Task.Delay(300); // a leaked connection would have landed by now
            Assert.Equal(0, Volatile.Read(ref leaks));
        }
        finally
        {
            leakListener.Stop();
            spa.Delete(recursive: true);
        }
    }

    [ChromiumFact]
    public async Task ExportPdf_PrintViewThatReportsNotReady_Is503_NotAPdfOfTheError()
    {
        var spa = Directory.CreateTempSubdirectory("wfrp-notready-");
        File.WriteAllText(Path.Combine(spa.FullName, "index.html"),
            """<!doctype html><body><div data-print-ready="false"><p role="alert">could not load</p></div></body>""");
        try
        {
            await using var factory = Start(spa.FullName, out var client, out var db, out var owner, "pdf-notready");
            using var _ = client;
            var id = await InsertAsync(db, owner, ExportFixtures.Character("Nope"));

            var response = await client.GetAsync($"/api/characters/{id}/export.pdf");

            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            var envelope = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
            Assert.Equal("pdf_unavailable", envelope.GetProperty("code").GetString());
        }
        finally
        {
            spa.Delete(recursive: true);
        }
    }
}

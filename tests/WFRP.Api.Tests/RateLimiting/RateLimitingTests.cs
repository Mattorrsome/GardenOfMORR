using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.RateLimiting;

/// <summary>Story 29a (DW-52): per-user fixed windows on generation and simulation, permits forced
/// to 1 through config; the roll and insanity-test routes are never limited (DW-71 won't-do).</summary>
[Collection(PostgresCollection.Name)]
public class RateLimitingTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString, extraConfig: new Dictionary<string, string?>
        {
            ["RateLimits:Generation"] = "1",
            ["RateLimits:Simulation"] = "1",
            ["RateLimits:ExportImage"] = "2",
        });
    }

    public async Task DisposeAsync() => await _factory.DisposeAsync();

    private async Task<HttpClient> SignInAsync(string key)
    {
        var client = _factory.CreateAuthClient();
        using var scope = _factory.Services.CreateScope();
        await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        return client;
    }

    private static async Task AssertRateLimited(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.TooManyRequests, $"{(int)response.StatusCode}: {text}");
        Assert.True(response.Headers.RetryAfter?.Delta > TimeSpan.Zero, "Retry-After missing");
        Assert.Equal("rate_limited", JsonDocument.Parse(text).RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Generation_OverTheLimit_Is429_SharedAcrossGenerationRoutes_AndOtherUsersUnaffected()
    {
        var a = await SignInAsync("limit-a");
        var b = await SignInAsync("limit-b");

        Assert.Equal(HttpStatusCode.OK, (await a.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true })).StatusCode);
        await AssertRateLimited(await a.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true }));
        await AssertRateLimited(await a.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true }));
        await AssertRateLimited(await a.PostAsJsonAsync($"/api/characters/{Guid.NewGuid()}/vampire-overlay", new { bloodline = "lahmian" }));

        Assert.Equal(HttpStatusCode.OK, (await b.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true })).StatusCode);
    }

    [Fact]
    public async Task SlaughterMargin_OverTheLimit_Is429()
    {
        var client = await SignInAsync("limit-margin");
        var body = new { characterId = Guid.NewGuid() };

        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/slaughter-margin", body)).StatusCode);
        await AssertRateLimited(await client.PostAsJsonAsync("/api/slaughter-margin", body));
    }

    [Fact]
    public async Task ExportImage_AnonymousCallers_PartitionedByIp()
    {
        var client = _factory.CreateClient();
        Task<HttpResponseMessage> From(string ip)
        {
            var request = new HttpRequestMessage(HttpMethod.Get, "/api/statblocks/skeleton/export.png");
            request.Headers.Add("X-Forwarded-For", ip);
            return client.SendAsync(request);
        }

        // No PrintBaseUrl here, so a permitted request is the renderer's 503 -- the point is it is not 429.
        for (var i = 0; i < 2; i++)
        {
            Assert.NotEqual(HttpStatusCode.TooManyRequests, (await From("203.0.113.1")).StatusCode);
            Assert.NotEqual(HttpStatusCode.TooManyRequests, (await From("203.0.113.2")).StatusCode);
        }

        await AssertRateLimited(await From("203.0.113.1"));
        await AssertRateLimited(await From("203.0.113.2"));
    }

    [Fact]
    public async Task CharacterExportImage_OverTheLimit_Is429()
    {
        var client = await SignInAsync("limit-char-png");
        var url = $"/api/characters/{Guid.NewGuid()}/export.png";

        // A missing character is 404 -- the point is the limiter runs before the render.
        for (var i = 0; i < 2; i++)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(url)).StatusCode);
        }

        await AssertRateLimited(await client.GetAsync(url));
    }

    [Fact]
    public async Task RollAndInsanityTests_AreNeverLimited()
    {
        var client = await SignInAsync("limit-roll");
        var id = Guid.NewGuid();

        for (var i = 0; i < 5; i++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/roll", new { expression = "1d10" })).StatusCode);
            foreach (var test in new[] { "fear-test?roll=50", "terror-test?roll=50", "breaking-point-test?roll=50" })
            {
                // A missing character is 404 -- the point is that it is never 429.
                Assert.NotEqual(HttpStatusCode.TooManyRequests, (await client.GetAsync($"/api/characters/{id}/insanity/{test}")).StatusCode);
            }
        }

        // More calls than the largest policy permit count (30/min), so an added limiter would trip. Cheap 404s.
        for (var i = 0; i < 31; i++)
        {
            Assert.NotEqual(HttpStatusCode.TooManyRequests, (await client.PostAsJsonAsync("/api/roll/skill-test",
                new { subjectRef = new { kind = "character", id }, skillSlug = "gamble" })).StatusCode);
        }
    }
}

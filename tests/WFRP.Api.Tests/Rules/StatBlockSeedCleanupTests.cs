using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Rules;

/// <summary>UX audit batch 6 (BL2): bestiary seed hand fixes.</summary>
[Collection(PostgresCollection.Name)]
public class StatBlockSeedCleanupTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    private async Task<JsonElement[]> AllAsync()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var (items, _) = await BookFilterTests.ListAsync(client, "/api/statblocks");
        return items;
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

    [Fact]
    public async Task NoFactionRepeatsKind()
    {
        var items = await AllAsync();

        Assert.DoesNotContain(items, s => Str(s, "faction") is "Common, Animal" or "Common, NPC");
        Assert.Equal("Common", Str(items.Single(s => Str(s, "slug") == "bear"), "faction"));
        Assert.Equal("Common", Str(items.Single(s => Str(s, "slug") == "bandit"), "faction"));
    }

    [Fact]
    public async Task FactionSpellingsAreConsistent()
    {
        var items = await AllAsync();
        var tokens = items.SelectMany(s => (Str(s, "faction") ?? "").Split(',', StringSplitOptions.TrimEntries)).ToList();

        Assert.DoesNotContain("Monsters", tokens);
        Assert.DoesNotContain("Beastman", tokens);
    }

    [Fact]
    public async Task NoLeakedSecondaryProfileHeading()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();
        var items = await AllAsync();

        Assert.DoesNotContain(items, s => (Str(s, "description") ?? "").EndsWith("Secondary Profile"));

        var detail = await client.GetFromJsonAsync<JsonElement>("/api/statblocks/destriers");
        Assert.EndsWith("military organizations.", Str(detail, "description"));
    }

    [Fact]
    public async Task CoreBookDestrierIsGone()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/statblocks/destrier")).StatusCode);

        var response = await client.GetAsync("/api/statblocks/destriers");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var detail = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Mount", Str(detail, "kind"));
    }
}

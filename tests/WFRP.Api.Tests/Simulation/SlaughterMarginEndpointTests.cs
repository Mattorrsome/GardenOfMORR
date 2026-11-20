using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Api.Tests.Simulation;

/// <summary>Story 29a (DW-61): <c>POST /api/slaughter-margin { characterId }</c> -- the owned
/// character against the Benchmark soldier, 10,000 duels, seed drawn from the injected die source.</summary>
[Collection(PostgresCollection.Name)]
public class SlaughterMarginEndpointTests(PostgresFixture fixture) : IAsyncLifetime
{
    private const int FixedSeed = 424242;

    /// <summary>Every roll the request's die source makes is the fixed seed: the endpoint draws only
    /// the seed from it and runs the duels on a seeded source of its own.</summary>
    private sealed class FixedSeedDice : IDieSource
    {
        public int Roll(int sides) => FixedSeed;
    }

    private ApiFactory _baseFactory = null!;
    private WebApplicationFactory<Program> _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _baseFactory = new ApiFactory(fixture.ConnectionString);
        _factory = _baseFactory.WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddScoped<IDieSource>(_ => new FixedSeedDice())));
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _baseFactory.DisposeAsync();
    }

    [Fact]
    public async Task OwnCharacter_FixedSeed_IsDeterministic_AndEchoesTheRun()
    {
        var (client, id) = await SignInWithCharacterAsync("margin-own", weapon: "hand-weapon");

        var first = await PostOk(client, id);
        var second = await PostOk(client, id);

        Assert.Equal(first.GetRawText(), second.GetRawText());
        Assert.Equal(id, first.GetProperty("characterId").GetGuid());
        Assert.Equal(FixedSeed, first.GetProperty("seed").GetInt32());
        Assert.Equal(10_000, first.GetProperty("iterations").GetInt32());
        var winRate = first.GetProperty("winRate").GetDouble();
        Assert.InRange(winRate, 0.0, 1.0);
        Assert.Equal(WFRP.Rules.Simulation.SlaughterMargin.MapToLabel(winRate), first.GetProperty("label").GetString());
        Assert.True(first.GetProperty("medianRounds").GetInt32() >= 1);
    }

    [Fact]
    public async Task NoMeleeWeapon_RunsAnUnarmedDuel()
    {
        var (client, id) = await SignInWithCharacterAsync("margin-unarmed", weapon: null);

        var body = await PostOk(client, id);

        Assert.InRange(body.GetProperty("winRate").GetDouble(), 0.0, 1.0);
    }

    [Fact]
    public async Task ForeignOrMissingCharacter_Is404ReferenceUnresolved()
    {
        var (_, foreignId) = await SignInWithCharacterAsync("margin-owner", weapon: null);
        var (intruder, _) = await SignInWithCharacterAsync("margin-intruder", weapon: null);

        foreach (var id in new[] { foreignId, Guid.NewGuid() })
        {
            var response = await intruder.PostAsJsonAsync("/api/slaughter-margin", new { characterId = id });
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == HttpStatusCode.NotFound, $"{(int)response.StatusCode}: {text}");
            Assert.Equal("reference_unresolved", JsonDocument.Parse(text).RootElement.GetProperty("code").GetString());
        }
    }

    private static async Task<JsonElement> PostOk(HttpClient client, Guid id)
    {
        var response = await client.PostAsJsonAsync("/api/slaughter-margin", new { characterId = id });
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

    private async Task<(HttpClient Client, Guid Id)> SignInWithCharacterAsync(string key, string? weapon)
    {
        var client = _factory.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });
        using (var scope = _factory.Services.CreateScope())
        {
            await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        }

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(Character(key, weapon).ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, text);
        return (client, JsonDocument.Parse(text).RootElement.GetProperty("id").GetGuid());
    }

    private static JsonObject Character(string name, string? weapon) => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = name,
        ["kind"] = "pc",
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = 35, ["BS"] = 30, ["S"] = 35, ["T"] = 35, ["Ag"] = 30, ["Int"] = 30,
            ["WP"] = 30, ["Fel"] = 30, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2
        },
        ["advances"] = new JsonObject(),
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = new JsonArray(),
        ["talents"] = new JsonArray(),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = weapon is null
                ? new JsonArray()
                : new JsonArray(new JsonObject { ["weaponSlug"] = weapon, ["craftsmanship"] = "Common", ["equipped"] = true }),
            ["armour"] = new JsonArray(),
            ["trappings"] = new JsonArray(),
            ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 }
        },
        ["spells"] = new JsonArray(),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 0, ["spent"] = 0 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null
    };
}

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Npcs;

/// <summary><c>GET /api/npcs/options</c>: each NPC Maker step's legal values -- exactly what its
/// roll can produce for the draft's race / bloodline / career (EXPERIENCE.md "Override").</summary>
[Collection(PostgresCollection.Name)]
public class NpcStepOptionsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    private async Task<HttpClient> AuthedClientAsync(string subjectId)
    {
        var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", subjectId, subjectId);
        return client;
    }

    private static string[] Slugs(JsonElement options) =>
        [.. options.EnumerateArray().Select(o => o.GetProperty("slug").GetString()!)];

    private static int[] Ints(JsonElement values) => [.. values.EnumerateArray().Select(v => v.GetInt32())];

    [Fact]
    public async Task Options_WithoutAuthentication_Returns401()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        var response = await client.GetAsync("/api/npcs/options");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Options_NoRace_ListsSexesRacesAndCareers_ButNoRaceBoundSteps()
    {
        var client = await AuthedClientAsync("npc-options-none");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options");

        Assert.Equal(["male", "female"], options.GetProperty("sexes").EnumerateArray().Select(s => s.GetString()));
        Assert.Contains("wood-elf", options.GetProperty("races").EnumerateArray().Select(s => s.GetString()));
        Assert.Equal(JsonValueKind.Null, options.GetProperty("characteristics").ValueKind);
        Assert.Equal(JsonValueKind.Null, options.GetProperty("wounds").ValueKind);
        Assert.Empty(Slugs(options.GetProperty("startingCareers")));
        Assert.NotEmpty(Slugs(options.GetProperty("otherCareers")));
    }

    [Fact]
    public async Task Options_Human_MatchesTable21AndRaceTables()
    {
        var client = await AuthedClientAsync("npc-options-human");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options?race=human");

        var ws = options.GetProperty("characteristics").GetProperty("WS");
        Assert.Equal(22, ws.GetProperty("min").GetInt32());
        Assert.Equal(40, ws.GetProperty("max").GetInt32());
        Assert.Equal(2, options.GetProperty("randomTalentCount").GetInt32());
        Assert.NotEmpty(Slugs(options.GetProperty("randomTalents")));
        Assert.Contains("outlaw", Slugs(options.GetProperty("startingCareers")));
        Assert.DoesNotContain("outlaw", Slugs(options.GetProperty("otherCareers")));
        var wounds = Ints(options.GetProperty("wounds"));
        var fate = Ints(options.GetProperty("fate"));
        Assert.NotEmpty(wounds);
        Assert.NotEmpty(fate);
        Assert.Equal(wounds.Order(), wounds);
        Assert.Equal(fate.Order(), fate);
    }

    [Fact]
    public async Task Options_Dwarf_HasNoRandomTalents()
    {
        var client = await AuthedClientAsync("npc-options-dwarf");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options?race=dwarf");

        Assert.Equal(0, options.GetProperty("randomTalentCount").GetInt32());
        Assert.Empty(Slugs(options.GetProperty("randomTalents")));
    }

    [Fact]
    public async Task Options_Vampire_UsesBloodlineProfileAndZeroFate()
    {
        var client = await AuthedClientAsync("npc-options-vampire");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options?race=human&vampireType=blood-dragon");

        Assert.Equal([0], Ints(options.GetProperty("fate")));
        // Blood Dragon WS base 60 (NDM Table 7-2).
        Assert.Equal(62, options.GetProperty("characteristics").GetProperty("WS").GetProperty("min").GetInt32());
        Assert.NotEmpty(Ints(options.GetProperty("wounds")));
    }

    [Fact]
    public async Task Options_Career_ListsFreeAdvanceKeysWithHeadroom()
    {
        var client = await AuthedClientAsync("npc-options-career");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options?race=human&careerSlug=outlaw");
        var career = await client.GetFromJsonAsync<JsonElement>("/api/careers/outlaw");

        var keys = options.GetProperty("freeAdvanceKeys").EnumerateArray().Select(k => k.GetString()).ToList();
        Assert.NotEmpty(keys);
        var scheme = career.GetProperty("advances").EnumerateArray()
            .Where(a => a.GetProperty("value").GetInt32() > 0)
            .Select(a => a.GetProperty("stat").GetString()).ToHashSet();
        Assert.All(keys, k => Assert.Contains(k, scheme));
    }

    [Theory]
    [InlineData("race=orc", "unknown_race")]
    [InlineData("race=human&vampireType=nosferatu", "unknown_bloodline")]
    [InlineData("careerSlug=no-such-career", "career_not_found")]
    public async Task Options_UnknownInput_Returns400(string query, string code)
    {
        var client = await AuthedClientAsync($"npc-options-bad-{code}");

        var response = await client.GetAsync($"/api/npcs/options?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, error.GetProperty("code").GetString());
    }

    // ---- creature careers (2026-11-06 design) ------------------------------------------------

    private static readonly string[] OrdinaryCreatureCareers =
        ["apprentice-shaman", "brute", "chief", "shaman", "shaman-lord", "sneak"];

    [Fact]
    public async Task Options_ListCreatureCareers_WithoutVampireOnes_ForAnOrdinaryNpc()
    {
        var client = await AuthedClientAsync("npc-options-creature");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options");

        Assert.Equal(OrdinaryCreatureCareers, Slugs(options.GetProperty("creatureCareers")).Order());
    }

    [Fact]
    public async Task Options_IncludeVampireCareers_ForAVampireBloodline()
    {
        var client = await AuthedClientAsync("npc-options-creature-bloodline");

        var options = await client.GetFromJsonAsync<JsonElement>("/api/npcs/options?race=human&vampireType=lahmian");

        Assert.Equal(
            [.. OrdinaryCreatureCareers, "thrall", "vampire-count", "vampire-lord"],
            Slugs(options.GetProperty("creatureCareers")).Order());
    }

    [Theory]
    [InlineData("lahmian", true)]
    [InlineData("goblin", false)]
    public async Task Options_IncludeVampireCareers_ForAVampireStatBlock(string statBlockSlug, bool vampire)
    {
        var client = await AuthedClientAsync($"npc-options-creature-{statBlockSlug}");

        var options = await client.GetFromJsonAsync<JsonElement>($"/api/npcs/options?statBlockSlug={statBlockSlug}");

        Assert.Equal(vampire, Slugs(options.GetProperty("creatureCareers")).Contains("vampire-count"));
    }

    [Fact]
    public async Task Options_AcceptACreatureCareerSlug_WithNoFreeAdvanceKeys()
    {
        var client = await AuthedClientAsync("npc-options-creature-slug");

        var response = await client.GetAsync("/api/npcs/options?careerSlug=brute");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var options = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Empty(options.GetProperty("freeAdvanceKeys").EnumerateArray());
    }
}

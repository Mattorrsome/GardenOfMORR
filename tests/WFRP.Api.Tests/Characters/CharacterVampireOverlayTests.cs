using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Characters;

/// <summary>Story 18's overlay I/O matrix: <c>POST /api/characters/{id}/vampire-overlay</c> (NDM
/// Chapter VII's customisation method -- generate a living NPC normally, then overlay the Vampire
/// template onto it).</summary>
[Collection(PostgresCollection.Name)]
public class CharacterVampireOverlayTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Overlay_ValidLivingNpc_AppliesAdvancesDeltas_PopulatesVampireBlock_ResetsFateAndFortune()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-ok", "VampOverlayOk");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "blood-dragon" }, token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var document = body.GetProperty("document");

        // baseCharacteristics untouched -- advances carry the flat deltas ON TOP of the
        // pre-existing ones (WS 10, Ag 5, W 2 from `LivingNpc()`).
        Assert.Equal(31, document.GetProperty("baseCharacteristics").GetProperty("WS").GetInt32());
        var advances = document.GetProperty("advances");
        Assert.Equal(20, advances.GetProperty("WS").GetInt32());
        Assert.Equal(10, advances.GetProperty("S").GetInt32());
        Assert.Equal(15, advances.GetProperty("T").GetInt32());
        Assert.Equal(20, advances.GetProperty("Ag").GetInt32());
        Assert.Equal(10, advances.GetProperty("WP").GetInt32());
        Assert.Equal(10, advances.GetProperty("Fel").GetInt32());
        Assert.Equal(1, advances.GetProperty("A").GetInt32());
        Assert.Equal(8, advances.GetProperty("W").GetInt32());
        Assert.Equal(2, advances.GetProperty("M").GetInt32());
        Assert.Equal(1, advances.GetProperty("Mag").GetInt32());
        Assert.False(advances.TryGetProperty("BS", out _));
        Assert.False(advances.TryGetProperty("Int", out _));

        var vampire = document.GetProperty("vampire");
        Assert.Equal("blood-dragon", vampire.GetProperty("type").GetString());
        var gifts = vampire.GetProperty("bloodGifts").EnumerateArray().Select(g => g.GetString()).ToList();
        Assert.Contains("ndm:blood-drain", gifts);
        Assert.Contains("ndm:natural-necromancer", gifts);
        Assert.Contains("vampires-curse", gifts);
        Assert.Contains("ndm:pass-for-human", gifts);

        var talents = document.GetProperty("talents").EnumerateArray()
            .Select(t => t.GetProperty("talentSlug").GetString()).ToList();
        Assert.Contains("keen-senses", talents);
        Assert.Contains("frightening", talents);
        Assert.Contains("natural-weapons", talents);
        Assert.Contains("night-vision", talents);
        Assert.Contains("undead", talents);

        var state = document.GetProperty("state");
        Assert.Equal(0, state.GetProperty("fate").GetInt32());
        Assert.Equal(0, state.GetProperty("fortune").GetInt32());
    }

    [Fact]
    public async Task Overlay_NecrarchSire_SkipsFellowshipAdvance_AndGrantsTerrifyingAlongsideFrightening()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-necrarch", "VampOverlayNecrarch");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "necrarch" }, token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var document = body.GetProperty("document");

        // Necrarch sire: "reduce Fellowship by half" instead of +10% -- a genuine decrease the v2
        // schema's `advanceValue` (minimum: 1) can't express, so no Fel advance is written at all
        // rather than shipping a schema-illegal document (see the `ponytail:` note in
        // CharacterEndpoints.ApplyVampireOverlay).
        Assert.False(document.GetProperty("advances").TryGetProperty("Fel", out _));

        var talents = document.GetProperty("talents").EnumerateArray()
            .Select(t => t.GetProperty("talentSlug").GetString()).ToList();
        Assert.Contains("frightening", talents);
        Assert.Contains("terrifying", talents);

        var gifts = document.GetProperty("vampire").GetProperty("bloodGifts").EnumerateArray()
            .Select(g => g.GetString()).ToList();
        Assert.DoesNotContain("ndm:pass-for-human", gifts);
    }

    [Fact]
    public async Task Overlay_StrigoiSire_GrantsFrenzy_AndSkipsFellowshipAdvance()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-strigoi", "VampOverlayStrigoi");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "strigoi" }, token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var document = body.GetProperty("document");

        Assert.False(document.GetProperty("advances").TryGetProperty("Fel", out _));
        var talents = document.GetProperty("talents").EnumerateArray()
            .Select(t => t.GetProperty("talentSlug").GetString()).ToList();
        Assert.Contains("frenzy", talents);
    }

    [Fact]
    public async Task Overlay_LivingNpcAlreadyHasAGrantedTalent_MergesRatherThanDuplicates()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-dup-talent", "VampOverlayDupTalent");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        // Same as `LivingNpc()` but with `night-vision` (one of the overlay's 5 granted talents)
        // already present from a prior race/career build.
        var npc = LivingNpc();
        npc["talents"]!.AsArray().Add(new JsonObject
        {
            ["talentSlug"] = "night-vision", ["times"] = 1, ["source"] = "race:dwarf",
        });
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(npc.ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var createResponse = await client.SendAsync(request);
        createResponse.EnsureSuccessStatusCode();
        var id = (await createResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }, token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var document = body.GetProperty("document");

        var nightVisionCount = document.GetProperty("talents").EnumerateArray()
            .Count(t => t.GetProperty("talentSlug").GetString() == "night-vision");
        Assert.Equal(1, nightVisionCount);
    }

    [Fact]
    public async Task Overlay_AlreadyVampire_Returns409_AndDoesNotModify()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-twice", "VampOverlayTwice");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        var first = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }, token);
        first.EnsureSuccessStatusCode();

        var second = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "lahmian" }, token);

        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        var error = await second.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("already_vampire", error.GetProperty("code").GetString());

        // No write happened on the second call -- still exactly the first overlay's Fel advance
        // (Lahmian isn't Necrarch/Strigoi, so +10 landed once, not twice or reset).
        var getResponse = await client.GetAsync($"/api/characters/{id}");
        var afterSecond = await getResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(10, afterSecond.GetProperty("document").GetProperty("advances").GetProperty("Fel").GetInt32());
    }

    [Fact]
    public async Task Overlay_ForeignCharacter_Returns404_AndDoesNotModify()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var ownerClient = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(ownerClient, db, "Google", "vamp-overlay-owner", "VampOverlayOwner");
        var ownerToken = await TestAuth.GetAntiforgeryTokenAsync(ownerClient);
        var id = await CreateLivingNpcAsync(ownerClient, ownerToken);

        var intruderClient = factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(intruderClient, db, "Google", "vamp-overlay-intruder", "VampOverlayIntruder");
        var intruderToken = await TestAuth.GetAntiforgeryTokenAsync(intruderClient);

        var response = await TestAuth.PostWithTokenAsync(
            intruderClient, $"/api/characters/{id}/vampire-overlay", new { bloodline = "strigoi" }, intruderToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

        var ownerGet = await ownerClient.GetAsync($"/api/characters/{id}");
        var stillLiving = await ownerGet.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(JsonValueKind.Null, stillLiving.GetProperty("document").GetProperty("vampire").ValueKind);
    }

    [Fact]
    public async Task Overlay_MissingBloodline_Returns400_WithErrorEnvelope()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-missing-bloodline", "VampOverlayMissingBloodline");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        // No "bloodline" field at all -- would otherwise hit ASP.NET Core's own model-binding
        // error shape instead of this project's ErrorEnvelope, if `Bloodline` were non-nullable.
        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { }, token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("missing_bloodline", error.GetProperty("code").GetString());
        Assert.Equal("bloodline", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Overlay_UnknownBloodline_Returns400()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "vamp-overlay-badbloodline", "VampOverlayBadBloodline");
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var id = await CreateLivingNpcAsync(client, token);

        var response = await TestAuth.PostWithTokenAsync(
            client, $"/api/characters/{id}/vampire-overlay", new { bloodline = "not-a-bloodline" }, token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unknown_bloodline", error.GetProperty("code").GetString());
    }

    private static async Task<Guid> CreateLivingNpcAsync(HttpClient client, string token)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(LivingNpc().ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetGuid();
    }

    /// <summary>A living NPC to overlay -- same real-seed slugs
    /// `CharacterEndpointsTests.ValidCharacter` uses (human/outlaw/concealment/rover/hand-weapon/
    /// leather-jack/rags/magic-dart/the-beast-within), with a pre-existing WS/Ag/W advance each so
    /// the overlay's "add to the existing total" behaviour has something real to add onto.</summary>
    private static JsonObject LivingNpc() => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = "Mortal Grethe",
        ["kind"] = "npc",
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = 31, ["BS"] = 28, ["S"] = 30, ["T"] = 34, ["Ag"] = 33, ["Int"] = 29,
            ["WP"] = 31, ["Fel"] = 27, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2
        },
        ["advances"] = new JsonObject { ["WS"] = 10, ["Ag"] = 5, ["W"] = 2 },
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = new JsonArray(
            new JsonObject { ["skillSlug"] = "concealment", ["spec"] = null, ["mastery"] = 10, ["source"] = "career:outlaw" }),
        ["talents"] = new JsonArray(
            new JsonObject { ["talentSlug"] = "rover", ["times"] = 1, ["source"] = "career:outlaw" }),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = new JsonArray(
                new JsonObject { ["weaponSlug"] = "hand-weapon", ["craftsmanship"] = "Common", ["equipped"] = true }),
            ["armour"] = new JsonArray(
                new JsonObject { ["armourSlug"] = "leather-jack", ["craftsmanship"] = "Common" }),
            ["trappings"] = new JsonArray(
                new JsonObject { ["trappingSlug"] = "rags", ["quantity"] = 1 }),
            ["money"] = new JsonObject { ["gc"] = 3, ["s"] = 12, ["p"] = 4 }
        },
        ["spells"] = new JsonArray(new JsonObject { ["spellSlug"] = "magic-dart" }),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(
            new JsonObject { ["insanitySlug"] = "the-beast-within", ["gainedFrom"] = null }),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 400, ["spent"] = 300 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null
    };
}

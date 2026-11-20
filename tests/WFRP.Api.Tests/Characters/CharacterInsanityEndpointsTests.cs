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

/// <summary>Story 22's offer-only endpoints: fear/terror/breaking-point tests and cure
/// eligibility. Every one is a read-only GET (AD-13's "compute and offer, never decide") -- none
/// of these tests assert anything was persisted, because nothing ever is.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterInsanityEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString);
    }

    public async Task DisposeAsync() => await _factory.DisposeAsync();

    [Fact]
    public async Task FearTest_SuccessfulRoll_ReturnsComputedOutcome()
    {
        var (client, id) = await SeedCharacterAsync("fear-success");

        // baseCharacteristics.WP is 31 (ValidCharacter), no WP advance -> target 31.
        var response = await client.GetAsync($"/api/characters/{id}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(31, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("success").GetBoolean());
    }

    [Fact]
    public async Task FearTest_CoolheadedHeld_UsesRaisedWillPower()
    {
        // 2026-11-17: Coolheaded raises the Starting Profile's WP by 5 -- target 31 + 5.
        var (client, id) = await SeedCharacterAsync("fear-coolheaded", doc => ((JsonArray)doc["talents"]!).Add(
            new JsonObject { ["talentSlug"] = "coolheaded", ["times"] = 1, ["source"] = "table:2-4" }));

        var response = await client.GetAsync($"/api/characters/{id}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(36, body.GetProperty("target").GetInt32());
    }

    [Fact]
    public async Task FearTest_AbsentWillPower_Returns400()
    {
        var (client, id) = await SeedCharacterAsync("fear-absent-wp", doc => ((JsonObject)doc["baseCharacteristics"]!)["WP"] = null);

        var response = await client.GetAsync($"/api/characters/{id}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("absent-characteristic", error!.Code);
    }

    [Fact]
    public async Task TerrorTest_FailedRollLandingAtSix_OffersBreakingPoint()
    {
        var (client, id) = await SeedCharacterAsync("terror-lands-six", doc => ((JsonObject)doc["state"]!)["insanity"] = 5);

        // WP target 31, roll 99 fails.
        var response = await client.GetAsync($"/api/characters/{id}/insanity/terror-test?roll=99&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("terrified").GetBoolean());
        Assert.Equal(1, body.GetProperty("insanityPointsGained").GetInt32());
        Assert.True(body.GetProperty("breakingPointOffered").GetBoolean());
        Assert.True(body.GetProperty("retryAllowed").GetBoolean());
    }

    [Fact]
    public async Task TerrorTest_SuccessfulRoll_NoGainAndNoBreakingPointOffer()
    {
        var (client, id) = await SeedCharacterAsync("terror-success", doc => ((JsonObject)doc["state"]!)["insanity"] = 5);

        var response = await client.GetAsync($"/api/characters/{id}/insanity/terror-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("terrified").GetBoolean());
        Assert.Equal(0, body.GetProperty("insanityPointsGained").GetInt32());
        Assert.False(body.GetProperty("breakingPointOffered").GetBoolean());
    }

    [Fact]
    public async Task BreakingPointTest_NoDisorderHeld_OffersOrdinaryAndBothBypassPaths()
    {
        var (client, id) = await SeedCharacterAsync("bp-no-disorder");

        var response = await client.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var paths = body.GetProperty("eligiblePaths").EnumerateArray()
            .Select(p => p.GetProperty("path").GetString()).ToHashSet();
        Assert.Equal(3, paths.Count);
        Assert.Contains("Ordinary", paths);
        Assert.Contains("GloriousCorruptionBypass", paths);
        Assert.Contains("HostOfFiendsBypass", paths);
    }

    [Fact]
    public async Task BreakingPointTest_AlreadyHoldingGloriousCorruption_OnlyOrdinaryEligible()
    {
        var (client, id) = await SeedCharacterAsync("bp-already-disorder", doc =>
            ((JsonArray)doc["insanities"]!).Add(new JsonObject
            {
                ["insanitySlug"] = "the-glorious-corruption",
                ["gainedFrom"] = "test-setup"
            }));

        var response = await client.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var paths = body.GetProperty("eligiblePaths").EnumerateArray().ToList();
        Assert.Single(paths);
        Assert.Equal("Ordinary", paths[0].GetProperty("path").GetString());
    }

    [Fact]
    public async Task BreakingPointTest_OrdinaryPathFails_NoDisorderSlugAndNoSuicideFixation()
    {
        var (client, id) = await SeedCharacterAsync("bp-ordinary-fail");

        var response = await client.GetAsync(
            $"/api/characters/{id}/insanity/breaking-point-test?path=Ordinary&roll=99&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("test")!.GetProperty("success").GetBoolean());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("disorderSlugOnFailure").ValueKind);
        Assert.False(body.GetProperty("suicideFixationOnFailure").GetBoolean());
    }

    [Fact]
    public async Task BreakingPointTest_HeartOfDespairHeld_OrdinaryFailure_OverridesWithSuicideFixation()
    {
        var (client, id) = await SeedCharacterAsync("bp-heart-of-despair", doc =>
            ((JsonArray)doc["insanities"]!).Add(new JsonObject
            {
                ["insanitySlug"] = "heart-of-despair",
                ["gainedFrom"] = "test-setup"
            }));

        var response = await client.GetAsync(
            $"/api/characters/{id}/insanity/breaking-point-test?path=Ordinary&roll=99&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("suicideFixationOnFailure").GetBoolean());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("disorderSlugOnFailure").ValueKind);
    }

    [Fact]
    public async Task BreakingPointTest_BypassPathFails_ReturnsItsOwnDisorderSlug()
    {
        var (client, id) = await SeedCharacterAsync("bp-bypass-fail");

        var response = await client.GetAsync(
            $"/api/characters/{id}/insanity/breaking-point-test?path=GloriousCorruptionBypass&roll=99&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("the-glorious-corruption", body.GetProperty("disorderSlugOnFailure").GetString());
    }

    [Fact]
    public async Task BreakingPointTest_IneligiblePath_Returns400()
    {
        var (client, id) = await SeedCharacterAsync("bp-ineligible-path", doc =>
            ((JsonArray)doc["insanities"]!).Add(new JsonObject
            {
                ["insanitySlug"] = "the-glorious-corruption",
                ["gainedFrom"] = "test-setup"
            }));

        var response = await client.GetAsync(
            $"/api/characters/{id}/insanity/breaking-point-test?path=HostOfFiendsBypass&roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("ineligible_breaking_point_path", error!.Code);
    }

    [Fact]
    public async Task CureEligibility_InsanityAboveZeroWithTrainedSkills_SurgeryAndDrugsAvailable()
    {
        var (client, id) = await SeedCharacterAsync("cure-eligibility-trained", doc =>
        {
            ((JsonObject)doc["state"]!)["insanity"] = 8;
            AddHealAndTradeApothecarySkills(doc);
        });

        var response = await client.GetAsync($"/api/characters/{id}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(8, body.GetProperty("currentInsanityPoints").GetInt32());
        Assert.True(body.GetProperty("surgery").GetProperty("available").GetBoolean());
        Assert.True(body.GetProperty("drugs").GetProperty("available").GetBoolean());
        Assert.False(body.GetProperty("shallya").GetProperty("available").GetBoolean());
    }

    [Fact]
    public async Task CureEligibility_InsanityAboveZeroButMissingSkills_BothMechanicalMethodsUnavailable()
    {
        // ValidCharacter() grants neither Heal nor Trade (Apothecary) -- only concealment.
        var (client, id) = await SeedCharacterAsync("cure-eligibility-untrained", doc => ((JsonObject)doc["state"]!)["insanity"] = 8);

        var response = await client.GetAsync($"/api/characters/{id}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("surgery").GetProperty("available").GetBoolean());
        Assert.False(body.GetProperty("drugs").GetProperty("available").GetBoolean());
    }

    [Fact]
    public async Task CureEligibility_ZeroInsanity_BothMechanicalMethodsUnavailable_EvenWithTrainedSkills()
    {
        var (client, id) = await SeedCharacterAsync("cure-eligibility-zero-ip", AddHealAndTradeApothecarySkills);

        var response = await client.GetAsync($"/api/characters/{id}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, body.GetProperty("currentInsanityPoints").GetInt32());
        Assert.False(body.GetProperty("surgery").GetProperty("available").GetBoolean());
        Assert.False(body.GetProperty("drugs").GetProperty("available").GetBoolean());
    }

    [Fact]
    public async Task BreakingPointTest_SuicideFixationOverride_TrueWhenHeartOfDespairHeld_RegardlessOfRoll()
    {
        var (client, id) = await SeedCharacterAsync("bp-override-field-true", doc =>
            ((JsonArray)doc["insanities"]!).Add(new JsonObject
            {
                ["insanitySlug"] = "heart-of-despair",
                ["gainedFrom"] = "test-setup"
            }));

        // No roll at all -- this asserts the eligibility field directly, independent of any test outcome.
        var response = await client.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("suicideFixationOverride").GetBoolean());
    }

    [Fact]
    public async Task BreakingPointTest_SuicideFixationOverride_FalseWhenNotHeld()
    {
        var (client, id) = await SeedCharacterAsync("bp-override-field-false");

        var response = await client.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("suicideFixationOverride").GetBoolean());
    }

    // -- Malformed/corrupted document guards -- AD-3: a refusal is a returned value, never an
    // unhandled exception, even for a document too malformed to have gone through this API's own
    // write pipeline (an older migration gap, direct DB tampering, ...). These bypass the normal
    // POST validation on purpose, writing straight to the stored row.

    [Fact]
    public async Task FearTest_DocumentMissingBaseCharacteristicsContainer_ReturnsCleanRefusal_NotServerError()
    {
        var (client, id) = await SeedCharacterAsync("fear-malformed-doc");
        await CorruptDocumentAsync(id, doc => doc.Remove("baseCharacteristics"));

        var response = await client.GetAsync($"/api/characters/{id}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("absent-characteristic", error!.Code);
    }

    [Fact]
    public async Task TerrorTest_DocumentMissingStateInsanity_TreatsCurrentInsanityAsZero_NotServerError()
    {
        var (client, id) = await SeedCharacterAsync("terror-malformed-doc");
        await CorruptDocumentAsync(id, doc => ((JsonObject)doc["state"]!).Remove("insanity"));

        var response = await client.GetAsync($"/api/characters/{id}/insanity/terror-test?roll=99&modifier=0");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        // Treated as starting from 0, not misread as something already at/near the threshold --
        // 0 + the 1 IP this failed test grants is nowhere near 6, so no breaking-point offer.
        Assert.False(body.GetProperty("breakingPointOffered").GetBoolean());
    }

    [Fact]
    public async Task CureEligibility_DocumentMissingState_TreatsCurrentInsanityAsZero_NotServerError()
    {
        var (client, id) = await SeedCharacterAsync("cure-malformed-doc");
        await CorruptDocumentAsync(id, doc => doc.Remove("state"));

        var response = await client.GetAsync($"/api/characters/{id}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, body.GetProperty("currentInsanityPoints").GetInt32());
    }

    [Fact]
    public async Task BreakingPointTest_DocumentWithMalformedInsanityEntries_FiltersThemOutRatherThanThrowing()
    {
        var (client, id) = await SeedCharacterAsync("bp-malformed-doc");
        await CorruptDocumentAsync(id, doc =>
        {
            var insanities = (JsonArray)doc["insanities"]!;
            insanities.Add(new JsonObject { ["gainedFrom"] = "missing-slug-field" }); // no insanitySlug at all
            insanities.Add(JsonValue.Create("not-an-object")!); // not even an object
        });

        var response = await client.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        // Both malformed entries are filtered out rather than throwing -- no real disorder is held,
        // so the pre-first-disorder bypasses stay eligible alongside Ordinary.
        Assert.Equal(3, body.GetProperty("eligiblePaths").GetArrayLength());
    }

    /// <summary>Rewrites a character's stored document directly against the database, bypassing
    /// this API's own write pipeline entirely -- the only way to reach a document malformed enough
    /// to exercise these endpoints' defensive null guards.</summary>
    private async Task CorruptDocumentAsync(Guid id, Action<JsonObject> corrupt)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = await db.Characters.SingleAsync(c => c.Id == id);
        var document = JsonNode.Parse(row.Document)!.AsObject();
        corrupt(document);
        row.Document = document.ToJsonString();
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task FearTest_AnotherOwnersCharacter_Returns404()
    {
        var (id, otherClient) = await CreateAnotherOwnersCharacterAsync("insanity-owner-fear");

        var response = await otherClient.GetAsync($"/api/characters/{id}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task FearTest_Unauthenticated_Returns401()
    {
        var client = _factory.CreateAuthClient();

        var response = await client.GetAsync($"/api/characters/{Guid.NewGuid()}/insanity/fear-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task TerrorTest_AnotherOwnersCharacter_Returns404()
    {
        var (id, otherClient) = await CreateAnotherOwnersCharacterAsync("insanity-owner-terror");

        var response = await otherClient.GetAsync($"/api/characters/{id}/insanity/terror-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task TerrorTest_Unauthenticated_Returns401()
    {
        var client = _factory.CreateAuthClient();

        var response = await client.GetAsync($"/api/characters/{Guid.NewGuid()}/insanity/terror-test?roll=1&modifier=0");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task BreakingPointTest_AnotherOwnersCharacter_Returns404()
    {
        var (id, otherClient) = await CreateAnotherOwnersCharacterAsync("insanity-owner-bp");

        var response = await otherClient.GetAsync($"/api/characters/{id}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task BreakingPointTest_Unauthenticated_Returns401()
    {
        var client = _factory.CreateAuthClient();

        var response = await client.GetAsync($"/api/characters/{Guid.NewGuid()}/insanity/breaking-point-test");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task CureEligibility_AnotherOwnersCharacter_Returns404()
    {
        var (id, otherClient) = await CreateAnotherOwnersCharacterAsync("insanity-owner-cure");

        var response = await otherClient.GetAsync($"/api/characters/{id}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task CureEligibility_Unauthenticated_Returns401()
    {
        var client = _factory.CreateAuthClient();

        var response = await client.GetAsync($"/api/characters/{Guid.NewGuid()}/insanity/cure-eligibility");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>Seeds a character owned by one user and returns a second, unrelated authenticated
    /// client alongside it -- the existence-hiding 404 pattern every insanity endpoint shares with
    /// the rest of <c>CharacterEndpoints.cs</c>.</summary>
    private async Task<(Guid Id, HttpClient OtherClient)> CreateAnotherOwnersCharacterAsync(string ownerKey)
    {
        var ownerClient = _factory.CreateAuthClient();
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(ownerClient, db, "Google", ownerKey, ownerKey);
        var ownerToken = await TestAuth.GetAntiforgeryTokenAsync(ownerClient);
        var id = await CreateCharacterAsync(ownerClient, ownerToken, ValidCharacter());

        var otherClient = _factory.CreateAuthClient();
        await TestAuth.CompleteFirstLoginAsync(otherClient, db, "Google", ownerKey + "-intruder", ownerKey + "Intruder");

        return (id, otherClient);
    }

    /// <summary>Grants the two skill links `cure-eligibility`'s Surgery/Drugs gates check for --
    /// same shape convention as career-granted skills (`skillSlug`/`spec` per `data-model.md`
    /// §2.1: `heal`/null for Heal, `trade`/`"Apothecary"` for Trade (Apothecary)).</summary>
    private static void AddHealAndTradeApothecarySkills(JsonObject document)
    {
        var skills = (JsonArray)document["skills"]!;
        skills.Add(new JsonObject { ["skillSlug"] = "heal", ["spec"] = null, ["mastery"] = 0, ["source"] = "test-setup" });
        skills.Add(new JsonObject { ["skillSlug"] = "trade", ["spec"] = "Apothecary", ["mastery"] = 0, ["source"] = "test-setup" });
    }

    private async Task<(HttpClient Client, Guid Id)> SeedCharacterAsync(string ownerKey, Action<JsonObject>? mutate = null)
    {
        var client = _factory.CreateAuthClient();
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", ownerKey, ownerKey);
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);

        var document = ValidCharacter();
        mutate?.Invoke(document);

        var id = await CreateCharacterAsync(client, token, document);
        return (client, id);
    }

    private static async Task<Guid> CreateCharacterAsync(HttpClient client, string token, JsonObject document)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("id").GetGuid();
    }

    /// <summary>Same shape/slugs as `CharacterEndpointsTests.ValidCharacter` (human/outlaw/
    /// concealment/rover/hand-weapon/leather-jack/rags/magic-dart), WP 31 with no WP advance so
    /// fear/terror/breaking-point tests have a fixed, known target.</summary>
    private static JsonObject ValidCharacter() => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = "Insanity Test Subject",
        ["kind"] = "pc",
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
        ["insanities"] = new JsonArray(),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 400, ["spent"] = 300 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null
    };

    private record ErrorBody(string Code, string Message, string? Field);
}

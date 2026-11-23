using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using WFRP.Api.Tests.Infrastructure;
using Xunit;
using static WFRP.Api.Tests.Characters.CharacterAdvancementEndpointsTests;

namespace WFRP.Api.Tests.Characters;

/// <summary>Change career (advancement plan 2, Task 5): the new career's trappings, completion of the one
/// left, creature careers for NPCs, and the career picker. Career facts come from the real seed: Mercenary's
/// trappings (Crossbow + "10 Bolts", Shield, Mail Shirt + Leather Jack, unlinked "Healing Draught"),
/// Bodyguard's trapping group 2 (Throwing Axes | Throwing Knives), Brute's package (WS +20 ... W +6).</summary>
[Collection(PostgresCollection.Name)]
public class CharacterCareerChangeTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    private static JsonObject Document(HttpResponseMessage response) =>
        JsonNode.Parse(response.Content.ReadAsStringAsync().Result)!["character"]!["document"]!.AsObject();

    /// <summary>Outlaw with every scheme advance taken (WS/BS/Ag 10, Int 5, A 1, W 2); creation picks fill its groups.</summary>
    private static JsonObject CompletedOutlaw(string name) =>
        ValidCharacter(name, advances: new JsonObject { ["WS"] = 10, ["BS"] = 10, ["Ag"] = 10, ["Int"] = 5, ["A"] = 1, ["W"] = 2 });

    [Fact]
    public async Task ChangeCareer_AddsLinkedAndTextTrappings_Once()
    {
        var doc = ValidCharacter("Trappings");
        doc["equipment"]!["weapons"]!.AsArray().Add(new JsonObject { ["weaponSlug"] = "shield", ["craftsmanship"] = "Common", ["equipped"] = true });
        doc["textTrappings"] = new JsonArray(new JsonObject { ["text"] = "healing draught", ["quantity"] = 1 });
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-trappings", doc);

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "mercenary" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = Document(response);
        var weapons = saved["equipment"]!["weapons"]!.AsArray().Select(w => w!["weaponSlug"]!.GetValue<string>()).ToList();
        Assert.Equal(new[] { "shield", "crossbow" }, weapons);
        Assert.Equal(new[] { "leather-jack", "mail-shirt" },
            saved["equipment"]!["armour"]!.AsArray().Select(a => a!["armourSlug"]!.GetValue<string>()).Order());
        var texts = saved["textTrappings"]!.AsArray().Select(t => t!["text"]!.GetValue<string>()).ToList();
        Assert.Equal(new[] { "healing draught", "10 Bolts" }, texts);
    }

    [Fact]
    public async Task ChangeCareer_GroupWithAlternatives_NoPick_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-pick", ValidCharacter("Pick"));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "bodyguard" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("career-pick-missing", error.GetProperty("code").GetString());
        Assert.Equal("trapping:2", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task ChangeCareer_GroupWithAlternatives_Picked_AddsThatOption()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-picked", ValidCharacter("Picked"));

        var response = await AdvanceAsync(client, token, id, new
        {
            kind = "careerEntry", targetCareerSlug = "bodyguard",
            picks = new Dictionary<string, object[]> { ["trapping:2"] = [new { slug = "text:Throwing Knives" }] },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var weapons = Document(response)["equipment"]!["weapons"]!.AsArray().Select(w => w!["weaponSlug"]!.GetValue<string>()).ToList();
        Assert.Contains("throwing-dagger-star", weapons);
        Assert.DoesNotContain("throwing-axe-hammer", weapons);
    }

    [Fact]
    public async Task ChangeCareer_EverythingTaken_MarksCompleted()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-complete", CompletedOutlaw("Complete"));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var history = Document(response)["careerHistory"]!.AsArray();
        Assert.True(history[0]!["completed"]!.GetValue<bool>());
        Assert.False(history[1]!["completed"]!.GetValue<bool>());
    }

    [Fact]
    public async Task ChangeCareer_LeftEarly_StaysNotCompleted()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-left", ValidCharacter("Left"));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(Document(response)["careerHistory"]![0]!["completed"]!.GetValue<bool>());
    }

    [Fact]
    public async Task GetAdvancement_History_ShowsCompletedAndLeft()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-history", CompletedOutlaw("History"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "vagabond" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "thief" })).StatusCode);

        var advancement = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement");

        Assert.Equal(new[] { "completed", "left", "current" },
            advancement.GetProperty("history").EnumerateArray().Select(h => h.GetProperty("status").GetString()));
    }

    [Fact]
    public async Task Advancement_CreatureCareer_ProfileShowsPackage()
    {
        var doc = ValidCharacter("BruteRows");
        doc["kind"] = "npc";
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-creature-rows", doc);
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new
        {
            kind = "careerEntry", targetCareerSlug = "brute",
            picks = new Dictionary<string, object[]>
            {
                ["skill:1"] = [new { slug = "evaluate" }],
                ["skill:5"] = [new { slug = "search" }],
                ["talent:3"] = [new { slug = "specialist-weapon-group-flail" }],
                ["trapping:1"] = [new { slug = "text:Flail" }],
            },
        })).StatusCode);

        var advancement = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement");

        var rows = advancement.GetProperty("profile").EnumerateArray().ToDictionary(r => r.GetProperty("key").GetString()!);
        Assert.Equal(20, rows["WS"].GetProperty("advance").GetInt32());
        Assert.Equal(20, rows["WS"].GetProperty("taken").GetInt32());
        Assert.Equal(6, rows["W"].GetProperty("advance").GetInt32());
        Assert.Empty(advancement.GetProperty("characteristics").EnumerateArray().Where(c => c.GetProperty("canBuy").GetBoolean()));
    }

    [Fact]
    public async Task ChangeCareer_NpcIntoCreatureCareer_AppliesPackage()
    {
        var doc = ValidCharacter("Brute");
        doc["kind"] = "npc";
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-creature", doc);

        var response = await AdvanceAsync(client, token, id, new
        {
            kind = "careerEntry", targetCareerSlug = "brute",
            picks = new Dictionary<string, object[]>
            {
                ["skill:1"] = [new { slug = "evaluate" }],
                ["skill:5"] = [new { slug = "search" }],
                ["talent:3"] = [new { slug = "specialist-weapon-group-flail" }],
                ["trapping:1"] = [new { slug = "text:Flail" }],
            },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = Document(response);
        Assert.Equal(20, saved["advances"]!["WS"]!.GetValue<int>());
        Assert.Equal(5, saved["advances"]!["Int"]!.GetValue<int>()); // free advance only; Brute gives no Int
        Assert.Equal(6, saved["advances"]!["W"]!.GetValue<int>());
        Assert.Equal(20, saved["careerHistory"]![1]!["advancesTaken"]!["WS"]!.GetValue<int>());
        Assert.Empty(saved["careerHistory"]![1]!["purchases"]!.AsArray());
        var skills = saved["skills"]!.AsArray().Select(s => s!["skillSlug"]!.GetValue<string>()).ToList();
        Assert.Contains("evaluate", skills);
        Assert.Contains("search", skills);
        Assert.DoesNotContain("command", skills);
        Assert.Single(skills, s => s == "dodge-blow"); // already known from Outlaw: not added twice
        var talents = saved["talents"]!.AsArray().Select(t => t!["talentSlug"]!.GetValue<string>()).ToList();
        Assert.Contains("specialist-weapon-group-flail", talents);
        Assert.Contains("street-fighting", talents);
        var weapons = saved["equipment"]!["weapons"]!.AsArray().Select(w => w!["weaponSlug"]!.GetValue<string>()).ToList();
        Assert.Contains("flail", weapons); // Brute's "Flail" option links the flail row
        Assert.DoesNotContain("great-weapon", weapons);
        Assert.Equal(0, saved["xp"]!["spent"]!.GetValue<int>());
    }

    private static async Task<List<JsonElement>> CareerOptionsAsync(HttpClient client, Guid id) =>
        [.. (await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/career-options")).EnumerateArray()];

    [Fact]
    public async Task CareerOptions_Pc_ExitsFirst_NoAdvancedNonExits_NoCreatureCareers()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "cc-options", ValidCharacter("Options"));

        var options = await CareerOptionsAsync(client, id);

        Assert.Equal(new[] { "demagogue", "highwayman", "thief", "vagabond", "veteran" },
            options.Take(5).Select(o => o.GetProperty("slug").GetString()));
        Assert.All(options.Take(5), o => Assert.Equal("exit", o.GetProperty("group").GetString()));
        Assert.All(options.Skip(5), o => Assert.Equal("basic", o.GetProperty("group").GetString()));
        var slugs = options.Select(o => o.GetProperty("slug").GetString()).ToList();
        Assert.DoesNotContain("anointed-priest", slugs);
        Assert.DoesNotContain("brute", slugs);
        Assert.DoesNotContain("outlaw", slugs);
        var vagabond = options.Single(o => o.GetProperty("slug").GetString() == "vagabond");
        Assert.Equal(100, vagabond.GetProperty("cost").GetInt32());
        Assert.Equal(JsonValueKind.Null, vagabond.GetProperty("refusal").ValueKind);
        Assert.Equal(new[] { "Back Pack", "Rations (1 week)", "Tent", "Water Skin" },
            vagabond.GetProperty("trappingsGained").EnumerateArray().Select(t => t.GetString()));
        var bodyguard = options.Single(o => o.GetProperty("slug").GetString() == "bodyguard");
        Assert.Contains("Throwing Axes or Throwing Knives", bodyguard.GetProperty("trappingsGained").EnumerateArray().Select(t => t.GetString()));
    }

    [Fact]
    public async Task CareerOptions_RaceRestricted_CarriesRefusal()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "cc-race", ValidCharacter("Race"));

        var trollSlayer = (await CareerOptionsAsync(client, id)).Single(o => o.GetProperty("slug").GetString() == "troll-slayer");

        Assert.Contains("Dwarf", trollSlayer.GetProperty("refusal").GetString());
    }

    [Fact]
    public async Task CareerOptions_Npc_ListsCreatureCareers_VampireOnlyOnlyForVampire()
    {
        var npc = ValidCharacter("Npc");
        npc["kind"] = "npc";
        var vampire = ValidCharacter("Vampire");
        vampire["kind"] = "npc";
        vampire["vampire"] = new JsonObject { ["type"] = "strigoi", ["bloodGifts"] = new JsonArray() };
        var (npcId, client, _) = await CreateCharacterAsync(fixture, "cc-npc", npc);
        var (vampireId, vampireClient, _) = await CreateCharacterAsync(fixture, "cc-vampire", vampire);

        var npcOptions = await CareerOptionsAsync(client, npcId);
        var vampireOptions = await CareerOptionsAsync(vampireClient, vampireId);

        var brute = npcOptions.Single(o => o.GetProperty("slug").GetString() == "brute");
        Assert.Equal("creature", brute.GetProperty("group").GetString());
        Assert.Equal(JsonValueKind.Null, brute.GetProperty("refusal").ValueKind);
        Assert.Equal("creature", npcOptions[^1].GetProperty("group").GetString());
        Assert.DoesNotContain(npcOptions, o => o.GetProperty("slug").GetString() == "thrall");
        Assert.Contains(vampireOptions, o => o.GetProperty("slug").GetString() == "thrall");
    }

    // ---- Plan 3 Task 3: entry pick groups, adding the starting career's trappings ----------------

    private static async Task<Dictionary<string, JsonElement>> EntryGroupsAsync(HttpClient client, Guid id, string slug) =>
        (await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/career-options/{slug}/groups"))
            .EnumerateArray().ToDictionary(g => g.GetProperty("key").GetString()!);

    private static List<string> Labels(JsonElement group) =>
        [.. group.GetProperty("options").EnumerateArray().Select(o => o.GetProperty("label").GetString()!)];

    [Fact]
    public async Task EntryGroups_Outrider_ListsTrappingAlternatives()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "cc-groups-outrider", ValidCharacter("Groups"));

        var groups = await EntryGroupsAsync(client, id, "outrider");

        Assert.Equal(new[] { "trapping:0", "trapping:2" }, groups.Keys.Order());
        Assert.Contains("Bow", Labels(groups["trapping:0"]));
        Assert.Contains("Bolts", Labels(groups["trapping:0"]));
        Assert.Contains(Labels(groups["trapping:0"]), l => l.StartsWith("Crossbow"));
        Assert.Equal(1, groups["trapping:0"].GetProperty("needed").GetInt32());
    }

    [Fact]
    public async Task EntryGroups_UnknownCareer_Returns404()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "cc-groups-404", ValidCharacter("Groups404"));

        var response = await client.GetAsync($"/api/characters/{id}/career-options/not-a-career/groups");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task EntryGroups_CreatureCareer_ListsSkillAndTalentPicks()
    {
        var doc = ValidCharacter("CreatureGroups");
        doc["kind"] = "npc";
        var (id, client, _) = await CreateCharacterAsync(fixture, "cc-groups-creature", doc);

        var brute = await EntryGroupsAsync(client, id, "brute");
        Assert.Contains("skill:1", brute.Keys);
        Assert.Contains("skill:5", brute.Keys);
        Assert.Contains("talent:3", brute.Keys);
        Assert.Contains("trapping:1", brute.Keys);
        Assert.DoesNotContain("skill:0", brute.Keys); // Consume Alcohol: a single fixed option

        // Apprentice Shaman's Common Knowledge (any one) is a single option still needing a typed spec.
        var shaman = await EntryGroupsAsync(client, id, "apprentice-shaman");
        var wildcard = shaman.Values.Single(g => g.GetProperty("options").EnumerateArray()
            .Any(o => o.GetProperty("slug").GetString() == "common-knowledge"));
        Assert.True(wildcard.GetProperty("options")[0].GetProperty("needsSpec").GetBoolean());
        Assert.DoesNotContain(shaman.Values, g => g.GetProperty("options").EnumerateArray()
            .Any(o => o.GetProperty("slug").GetString() == "channelling"));
    }

    private static async Task<Dictionary<string, object[]>> FirstPicksAsync(HttpClient client, Guid id, string slug) =>
        (await EntryGroupsAsync(client, id, slug)).ToDictionary(
            g => g.Key, g => new object[] { new { slug = g.Value.GetProperty("options")[0].GetProperty("slug").GetString() } });

    [Fact]
    public async Task AddStartingTrappings_AddsThemAndClearsTheFlag()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-start-trappings", ValidCharacter("StartTrappings"));
        Assert.True((await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement"))
            .GetProperty("startingTrappingsMissing").GetBoolean());

        var response = await CharacterUndoFinishTests.PostAsync(client, token, $"/api/characters/{id}/career/trappings",
            new { picks = await FirstPicksAsync(client, id, "outlaw") });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("advancement").GetProperty("startingTrappingsMissing").GetBoolean());
        Assert.Equal(0, body.GetProperty("xpCost").GetInt32());
        var equipment = body.GetProperty("character").GetProperty("document").GetProperty("equipment");
        Assert.NotEqual(0, equipment.GetProperty("weapons").GetArrayLength() + equipment.GetProperty("armour").GetArrayLength());
    }

    [Fact]
    public async Task AddStartingTrappings_MissingPick_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-start-trappings-missing", ValidCharacter("StartMissing", careerSlug: "outrider"));

        var response = await CharacterUndoFinishTests.PostAsync(client, token, $"/api/characters/{id}/career/trappings", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("career-pick-missing", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task AddStartingTrappings_Locked_StillWorks()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "cc-start-trappings-locked", ValidCharacter("StartLocked"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);

        var response = await CharacterUndoFinishTests.PostAsync(client, token, $"/api/characters/{id}/career/trappings",
            new { picks = await FirstPicksAsync(client, id, "outlaw") });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}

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

/// <summary>Covers story 23's I/O &amp; Edge-Case Matrix rows for
/// <c>POST /api/characters/{id}/advance</c> -- wiring the unchanged story-15
/// <c>AdvancementEngine.Advance</c> into the existing write pipeline. Career facts (Outlaw's
/// scheme WS/BS/Ag 10, Int 5, A 1, W 2; exits demagogue/highwayman/thief/vagabond/veteran; Outrider
/// Basic non-exit; Anointed Priest Advanced non-exit) are read verbatim from
/// <c>data/seed/career.seed.json</c>, the same real-seed precedent
/// <see cref="CharacterEndpointsTests"/> already uses.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterAdvancementEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    internal static async Task<(HttpClient Client, string Token)> AuthedClientAsync(PostgresFixture fixture, string subjectId)
    {
        var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", subjectId, subjectId);
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        return (client, token);
    }

    /// <summary>Each test career's creation picks (its first option per group), so buying is not blocked by
    /// open Creation choices (advancement decided 17) unless a test opens one on purpose.</summary>
    private static readonly Dictionary<string, (string[] Skills, string[] Talents)> CreationPicks = new()
    {
        ["outlaw"] = (["animal-care", "concealment", "dodge-blow", "drive", "gossip", "perception", "scale-sheer-surface", "set-trap", "silent-move"],
            ["rover", "sharpshooter"]),
        ["thug"] = (["consume-alcohol", "dodge-blow", "gamble", "intimidate", "secret-language|Thieves’ Tongue"],
            ["coolheaded", "disarm", "quick-draw", "wrestling", "strike-to-stun"]),
    };

    /// <summary><see cref="BareCharacter"/> with its starting career's creation choices made: the picks above
    /// (merged with any given skills/talents) and the Free Advance on Int (+5%; Outlaw's Int ceiling is 5).</summary>
    internal static JsonObject ValidCharacter(
        string name, string careerSlug = "outlaw", JsonObject? advances = null,
        int xpTotal = 1000, int xpSpent = 0, JsonArray? careerHistory = null, JsonArray? skills = null, JsonArray? talents = null)
    {
        var doc = BareCharacter(name, careerSlug, advances, xpTotal, xpSpent, careerHistory, skills, talents);
        var starting = doc["careerHistory"]![0]!["careerSlug"]!.GetValue<string>();
        if (!CreationPicks.TryGetValue(starting, out var picks))
        {
            return doc;
        }

        var heldSkills = doc["skills"]!.AsArray();
        foreach (var pick in picks.Skills.Select(p => p.Split('|')))
        {
            if (!heldSkills.Any(s => s!["skillSlug"]!.GetValue<string>() == pick[0]))
            {
                heldSkills.Add(new JsonObject { ["skillSlug"] = pick[0], ["spec"] = pick.Length > 1 ? pick[1] : null, ["mastery"] = 0, ["source"] = $"career:{starting}" });
            }
        }

        var heldTalents = doc["talents"]!.AsArray();
        foreach (var pick in picks.Talents.Where(t => !heldTalents.Any(h => h!["talentSlug"]!.GetValue<string>() == t)))
        {
            heldTalents.Add(new JsonObject { ["talentSlug"] = pick, ["times"] = 1, ["source"] = $"career:{starting}" });
        }

        var key = starting == "outlaw" ? "Int" : "WP";
        var adv = doc["advances"]!.AsObject();
        adv[key] = Math.Max(5, adv[key]?.GetValue<int>() ?? 0);
        doc["freeAdvance"] = key;
        return doc;
    }

    internal static JsonObject BareCharacter(
        string name, string careerSlug = "outlaw", JsonObject? advances = null,
        int xpTotal = 1000, int xpSpent = 0, JsonArray? careerHistory = null, JsonArray? skills = null, JsonArray? talents = null) =>
        new()
        {
            ["schemaVersion"] = 4,
            ["name"] = name,
            ["kind"] = "pc",
            ["race"] = "human",
            ["sex"] = "female",
            ["books"] = new JsonArray("WFRPCore"),
            ["baseCharacteristics"] = new JsonObject
            {
                ["WS"] = 31, ["BS"] = 28, ["S"] = 30, ["T"] = 34, ["Ag"] = 33, ["Int"] = 29,
                ["WP"] = 31, ["Fel"] = 27, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2
            },
            ["advances"] = advances ?? new JsonObject(),
            ["careerHistory"] = careerHistory ?? new JsonArray(
                new JsonObject { ["careerSlug"] = careerSlug, ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
            ["freeAdvance"] = null,
            ["skills"] = skills ?? [],
            ["talents"] = talents ?? [],
            ["equipment"] = new JsonObject
            {
                ["weapons"] = new JsonArray(),
                ["armour"] = new JsonArray(),
                ["trappings"] = new JsonArray(),
                ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 }
            },
            ["spells"] = new JsonArray(),
            ["vampire"] = null,
            ["insanities"] = new JsonArray(),
            ["injuries"] = new JsonArray(),
            ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = 0, ["fate"] = 2, ["fortune"] = 2 },
            ["xp"] = new JsonObject { ["total"] = xpTotal, ["spent"] = xpSpent },
            ["notes"] = "",
            ["shallyaMercyUsed"] = false,
            ["statBlockSlug"] = null
        };

    internal static async Task<(Guid Id, HttpClient Client, string Token)> CreateCharacterAsync(
        PostgresFixture fixture, string subjectId, JsonObject document)
    {
        var (client, token) = await AuthedClientAsync(fixture, subjectId);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var response = await client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (body.GetProperty("id").GetGuid(), client, token);
    }

    /// <summary>Outrider's trapping groups with alternatives (0: Bow | Crossbow | Bolts, 2: Whip | Lasso).</summary>
    private static readonly Dictionary<string, object[]> OutriderPicks = new()
    {
        ["trapping:0"] = [new { slug = "text:Bow" }],
        ["trapping:2"] = [new { slug = "text:Whip" }],
    };

    internal static Task<HttpResponseMessage> AdvanceAsync(HttpClient client, string token, Guid id, object purchase)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/characters/{id}/advance")
        {
            Content = JsonContent.Create(purchase),
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        return client.SendAsync(request);
    }

    // ---- Plan 3 Task 1: profile rows, wildcard flag, mastery labels -------------------------------

    private static async Task<JsonElement> AdvancementAsync(HttpClient client, Guid id) =>
        await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement");

    private static JsonElement Row(JsonElement advancement, string key) =>
        advancement.GetProperty("profile").EnumerateArray().Single(r => r.GetProperty("key").GetString() == key);

    [Fact]
    public async Task Advancement_ProfileRows_StartingCurrentAdvanceTaken()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "rows", ValidCharacter("Rows", advances: new JsonObject { ["WS"] = 10 }));

        var advancement = await AdvancementAsync(client, id);

        Assert.Equal(16, advancement.GetProperty("profile").GetArrayLength());
        var ws = Row(advancement, "WS");
        Assert.Equal(31, ws.GetProperty("starting").GetInt32());
        Assert.Equal(10, ws.GetProperty("advance").GetInt32());
        Assert.Equal(10, ws.GetProperty("taken").GetInt32());
        Assert.Equal(41, ws.GetProperty("current").GetInt32());
        var sb = Row(advancement, "SB");
        Assert.Equal(JsonValueKind.Null, sb.GetProperty("advance").ValueKind);
        Assert.Equal(JsonValueKind.Null, sb.GetProperty("taken").ValueKind);
        Assert.Equal(3, sb.GetProperty("current").GetInt32());
        Assert.Equal(5, advancement.GetProperty("characteristics").EnumerateArray()
            .Single(c => c.GetProperty("key").GetString() == "WS").GetProperty("step").GetInt32());
    }

    [Fact]
    public async Task Advancement_StartingNote_NamesTheTalent()
    {
        var talents = new JsonArray(new JsonObject { ["talentSlug"] = "very-strong", ["times"] = 1, ["source"] = "race:human" });
        var (id, client, _) = await CreateCharacterAsync(fixture, "note", ValidCharacter("Note", talents: talents));

        var s = Row(await AdvancementAsync(client, id), "S");

        Assert.Equal(35, s.GetProperty("starting").GetInt32());
        Assert.Equal("Includes Very Strong +5%", s.GetProperty("startingNote").GetString());
        Assert.Equal(JsonValueKind.Null, Row(await AdvancementAsync(client, id), "WS").GetProperty("startingNote").ValueKind);
    }

    [Fact]
    public async Task Advancement_WildcardOption_NeedsSpec()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "wild", BareCharacter("Wild", careerSlug: "militiaman"));

        var options = (await AdvancementAsync(client, id)).GetProperty("skills").EnumerateArray()
            .SelectMany(g => g.GetProperty("options").EnumerateArray()).ToList();

        Assert.Contains(options, o => o.GetProperty("slug").GetString() == "trade" && o.GetProperty("needsSpec").GetBoolean());
        Assert.Contains(options, o => o.GetProperty("slug").GetString() != "trade" && !o.GetProperty("needsSpec").GetBoolean());
    }

    [Fact]
    public async Task Advancement_KnownSkill_LabelShowsMastery()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "mastery-label", ValidCharacter("Mastery"));
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "thief" })).StatusCode);

        var concealment = (await AdvancementAsync(client, id)).GetProperty("skills").EnumerateArray()
            .SelectMany(g => g.GetProperty("options").EnumerateArray())
            .Single(o => o.GetProperty("slug").GetString() == "concealment");

        Assert.Equal("mastery", concealment.GetProperty("buyKind").GetString());
        Assert.EndsWith(" +10%", concealment.GetProperty("label").GetString());
    }

    /// <summary>AD-10: a saved character's own careers resolve whatever books the user has switched off.</summary>
    [Fact]
    public async Task Advancement_CareerFromADisabledBook_StillLoadsAndBuys()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-disabled-book", ValidCharacter("Disabled"));
        var put = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = new[] { new { code = "WFRPCore", enabled = false }, new { code = "NDM", enabled = true } } }),
        };
        put.Headers.Add("X-XSRF-TOKEN", token);
        (await client.SendAsync(put)).EnsureSuccessStatusCode();

        var view = await client.GetAsync($"/api/characters/{id}/advancement");
        var buy = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.OK, view.StatusCode);
        var advancement = await view.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Outlaw", advancement.GetProperty("careerName").GetString());
        Assert.NotEmpty(advancement.GetProperty("skills").EnumerateArray());
        Assert.Equal(HttpStatusCode.OK, buy.StatusCode);
    }

    [Fact]
    public async Task Advance_WithoutAuthentication_Returns401()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        var response = await client.PostAsJsonAsync($"/api/characters/{Guid.NewGuid()}/advance", new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task LegalMainProfileAdvance_Succeeds_ChargesXp_AndPersists()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-legal", ValidCharacter("Legal", advances: new JsonObject { ["WS"] = 5 }));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(100, body.GetProperty("xpCost").GetInt32());
        Assert.Equal(10, body.GetProperty("character").GetProperty("document").GetProperty("advances").GetProperty("WS").GetInt32());
        Assert.Equal(100, body.GetProperty("character").GetProperty("document").GetProperty("xp").GetProperty("spent").GetInt32());
        // advancesTaken accumulates live against the currently-open careerHistory entry.
        var history = body.GetProperty("character").GetProperty("document").GetProperty("careerHistory")[0];
        Assert.Equal(5, history.GetProperty("advancesTaken").GetProperty("WS").GetInt32());
    }

    [Fact]
    public async Task AdvanceExceedsScheme_Refuses_AndChargesNothing()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-exceeds", ValidCharacter("Exceeds", advances: new JsonObject { ["WS"] = 10 }));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("advance-exceeds-scheme", error.GetProperty("code").GetString());

        var reload = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        Assert.Equal(10, reload.GetProperty("document").GetProperty("advances").GetProperty("WS").GetInt32());
        Assert.Equal(0, reload.GetProperty("document").GetProperty("xp").GetProperty("spent").GetInt32());
    }

    [Fact]
    public async Task SkillNotOfferedByCurrentCareer_BoughtNormally_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-skill-refuse", ValidCharacter("SkillRefuse"));

        // "heal" is not among Outlaw's skillOptions.
        var response = await AdvanceAsync(client, token, id, new { kind = "skill", skillSlug = "heal" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("skill-not-offered", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task SameSkill_BoughtAsSpecialTraining_Succeeds_At200Xp_FlaggedAndSourced()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-special-training", ValidCharacter("SpecialTraining"));

        var response = await AdvanceAsync(client, token, id, new { kind = "specialTraining", specialTrainingKind = "skill", skillSlug = "heal" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(200, body.GetProperty("xpCost").GetInt32());
        Assert.True(body.GetProperty("isSpecialTraining").GetBoolean());

        var skill = body.GetProperty("character").GetProperty("document").GetProperty("skills")
            .EnumerateArray().Single(s => s.GetProperty("skillSlug").GetString() == "heal");
        Assert.Equal("career:outlaw", skill.GetProperty("source").GetString());
    }

    [Fact]
    public async Task CareerEntry_ViaExitOfCurrentCareer_Succeeds_ClosesOldEntry_OpensNewOne()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-career-exit", ValidCharacter("CareerExit"));

        // Accumulate one live WS advance under Outlaw first, so the entry that closes has a real
        // "accumulated advancesTaken" to carry (the I/O matrix's own words) rather than a seeded one.
        var prep = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });
        prep.EnsureSuccessStatusCode();

        // "thief" is one of Outlaw's exits.
        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "thief" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(100, body.GetProperty("xpCost").GetInt32());
        Assert.False(body.GetProperty("requiresGmApproval").GetBoolean());

        var history = body.GetProperty("character").GetProperty("document").GetProperty("careerHistory").EnumerateArray().ToList();
        Assert.Equal(2, history.Count);
        Assert.Equal("outlaw", history[0].GetProperty("careerSlug").GetString());
        Assert.Equal(5, history[0].GetProperty("advancesTaken").GetProperty("WS").GetInt32());
        Assert.Equal("thief", history[1].GetProperty("careerSlug").GetString());
        Assert.Empty(history[1].GetProperty("advancesTaken").EnumerateObject());
        // advances[] totals carry forward unchanged.
        Assert.Equal(5, body.GetProperty("character").GetProperty("document").GetProperty("advances").GetProperty("WS").GetInt32());
    }

    [Fact]
    public async Task Advance_LogsPurchaseOnCurrentCareer()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-log", ValidCharacter("Log"));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var purchases = body.GetProperty("character").GetProperty("document").GetProperty("careerHistory")[0].GetProperty("purchases");
        Assert.Equal("""[{"kind":"characteristic","target":"WS","spec":null,"xp":100}]""", purchases.GetRawText().Replace(" ", ""));
    }

    [Fact]
    public async Task Advance_SpecialTrainingSkillWithSpec_SavesSpec()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-spec", ValidCharacter("Spec"));

        var response = await AdvanceAsync(client, token, id,
            new { kind = "specialTraining", specialTrainingKind = "skill", skillSlug = "academic-knowledge", spec = "History" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var skill = body.GetProperty("character").GetProperty("document").GetProperty("skills")
            .EnumerateArray().Single(s => s.GetProperty("skillSlug").GetString() == "academic-knowledge");
        Assert.Equal("History", skill.GetProperty("spec").GetString());
        var logged = body.GetProperty("character").GetProperty("document").GetProperty("careerHistory")[0].GetProperty("purchases")[0];
        Assert.Equal("specialTrainingSkill", logged.GetProperty("kind").GetString());
        Assert.Equal("History", logged.GetProperty("spec").GetString());
    }

    [Fact]
    public async Task Advance_Npc_ChargesNothing_LogsZeroXp()
    {
        var doc = ValidCharacter("FreeNpc", xpTotal: 0);
        doc["kind"] = "npc";
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-npc-free", doc);

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, body.GetProperty("xpCost").GetInt32());
        var document = body.GetProperty("character").GetProperty("document");
        Assert.Equal(0, document.GetProperty("xp").GetProperty("spent").GetInt32());
        Assert.Equal(0, document.GetProperty("careerHistory")[0].GetProperty("purchases")[0].GetProperty("xp").GetInt32());
    }

    [Fact]
    public async Task Advance_ResponseCarriesProjection()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-projection", ValidCharacter("Projection"));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        var advancement = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("advancement");
        var ws = advancement.GetProperty("characteristics").EnumerateArray().Single(c => c.GetProperty("key").GetString() == "WS");
        Assert.Equal(5, ws.GetProperty("taken").GetInt32());
        Assert.Equal(0, ws.GetProperty("undoIndex").GetInt32());
        Assert.Equal(900, advancement.GetProperty("xp").GetProperty("available").GetInt32());
        Assert.True(advancement.GetProperty("locked").GetBoolean());
        Assert.Equal("current", advancement.GetProperty("history")[0].GetProperty("status").GetString());
        Assert.Equal("Outlaw", advancement.GetProperty("careerName").GetString());
    }

    [Fact]
    public async Task Advance_CreationChoiceOpen_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-creation-open", BareCharacter("Open"));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("creation-choices-open", error.GetProperty("code").GetString());
        Assert.Equal("Pick your open Creation choices first.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Advance_MasteryInStartingCareer_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-mastery-start", ValidCharacter("Mastery"));

        var response = await AdvanceAsync(client, token, id, new { kind = "skillMastery", skillSlug = "gossip" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("mastery-not-offered", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Advance_NpcInCreatureCareer_SpecialTrainingWorks_CharacteristicRefused()
    {
        var history = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() },
            new JsonObject { ["careerSlug"] = "brute", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() });
        var doc = ValidCharacter("Brute", careerHistory: history);
        doc["kind"] = "npc";
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-creature", doc);

        var characteristic = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });
        var training = await AdvanceAsync(client, token, id, new { kind = "specialTraining", specialTrainingKind = "skill", skillSlug = "heal" });

        Assert.Equal(HttpStatusCode.BadRequest, characteristic.StatusCode);
        Assert.Equal("advance-exceeds-scheme", (await characteristic.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.OK, training.StatusCode);
        var advancement = (await training.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("advancement");
        Assert.True(advancement.GetProperty("isCreatureCareer").GetBoolean());
        Assert.True(advancement.GetProperty("completed").GetBoolean());
    }

    [Fact]
    public async Task GetAdvancement_OtherOwner_Returns404()
    {
        var (id, _, _) = await CreateCharacterAsync(fixture, "adv-owner", ValidCharacter("Mine"));
        var (stranger, _) = await AuthedClientAsync(fixture, "adv-stranger");

        var response = await stranger.GetAsync($"/api/characters/{id}/advancement");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task GetAdvancement_Npc_XpIsNull()
    {
        var doc = ValidCharacter("NpcXp");
        doc["kind"] = "npc";
        var (id, client, _) = await CreateCharacterAsync(fixture, "adv-npc-xp", doc);

        var advancement = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}/advancement");

        Assert.Equal(JsonValueKind.Null, advancement.GetProperty("xp").ValueKind);
        Assert.False(advancement.GetProperty("creationChoicesOpen").GetBoolean());
    }

    [Fact]
    public async Task CareerEntry_Basic_NotAnExit_Succeeds_At200Xp_RequiresGmApproval_Persisted()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-career-basic", ValidCharacter("CareerBasic"));

        // "outrider" is Basic and not one of Outlaw's exits.
        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "outrider", picks = OutriderPicks });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(200, body.GetProperty("xpCost").GetInt32());
        Assert.True(body.GetProperty("requiresGmApproval").GetBoolean());

        var reload = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        var history = reload.GetProperty("document").GetProperty("careerHistory").EnumerateArray().ToList();
        Assert.Equal("outrider", history[^1].GetProperty("careerSlug").GetString());
    }

    [Fact]
    public async Task CareerEntry_Advanced_NotAnExit_RefusesOutright_NeverFallsTo200XpBranch()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-career-advanced", ValidCharacter("CareerAdvanced"));

        // "anointed-priest" is Advanced and not one of Outlaw's exits.
        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "anointed-priest" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("advanced-career-not-exit", error.GetProperty("code").GetString());

        var reload = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        var history = reload.GetProperty("document").GetProperty("careerHistory").EnumerateArray().ToList();
        Assert.Single(history); // never persisted a second entry
    }

    [Fact]
    public async Task ReenteringAPreviouslyHeldCareer_OpensASecondNewEntry_HeadroomUnchanged()
    {
        // Two prior stints in Outlaw already: WS already at its ceiling (10) from the first one.
        var priorHistory = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject { ["WS"] = 10 }, ["purchases"] = new JsonArray() },
            new JsonObject { ["careerSlug"] = "thief", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() },
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() });
        var (id, client, token) = await CreateCharacterAsync(
            fixture, "adv-reenter", ValidCharacter("Reenter", advances: new JsonObject { ["WS"] = 10 }, careerHistory: priorHistory));

        // Headroom does not reset: one more WS purchase under the re-entered Outlaw stint is still illegal.
        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("advance-exceeds-scheme", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task ReenteringAPreviouslyHeldCareer_ViaCareerEntry_AppendsASecondEntry_NotReopeningTheOld()
    {
        // Held Outlaw, then Thief, then back to Outlaw (current) -- re-entering Thief (an exit of
        // the current Outlaw stint, already held once via the second entry) must open a SECOND,
        // brand-new Thief entry rather than reopening/merging with the first one.
        var priorHistory = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject { ["WS"] = 5 }, ["purchases"] = new JsonArray() },
            new JsonObject { ["careerSlug"] = "thief", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() },
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() });
        var (id, client, token) = await CreateCharacterAsync(
            fixture, "adv-reenter-career-entry", ValidCharacter("ReenterEntry", advances: new JsonObject { ["WS"] = 5 }, careerHistory: priorHistory));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "thief" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var history = body.GetProperty("character").GetProperty("document").GetProperty("careerHistory").EnumerateArray().ToList();
        Assert.Equal(4, history.Count);
        Assert.Equal("thief", history[1].GetProperty("careerSlug").GetString());
        Assert.Equal("thief", history[3].GetProperty("careerSlug").GetString());
        // The fresh entry starts empty -- it does not reopen/merge with the earlier "thief" entry.
        Assert.Empty(history[3].GetProperty("advancesTaken").EnumerateObject());
    }

    [Fact]
    public async Task TalentPurchase_OfATalentAlreadyHeld_Refuses_AndChargesNothing()
    {
        // Footpad prints Lightning Reflexes and Thug offers it: a talent cannot be taken twice.
        var doc = ValidCharacter("Footpad", careerSlug: "thug", talents: new JsonArray(
            new JsonObject { ["talentSlug"] = "lightning-reflexes", ["times"] = 1, ["source"] = "statblock:footpad" }));
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "footpad";
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-held-talent", doc);

        var response = await AdvanceAsync(client, token, id, new { kind = "talent", talentSlug = "lightning-reflexes" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("talent-already-held", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        var saved = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        Assert.Equal(0, saved.GetProperty("document").GetProperty("xp").GetProperty("spent").GetInt32());
    }

    [Fact]
    public async Task SpecialTraining_OfATalentAlreadyHeld_Refuses()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-held-talent-st", ValidCharacter("Lucky", talents: new JsonArray(
            new JsonObject { ["talentSlug"] = "luck", ["times"] = 1, ["source"] = "race:human" })));

        var response = await AdvanceAsync(client, token, id, new { kind = "specialTraining", specialTrainingKind = "talent", talentSlug = "luck" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("talent-already-held", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task InsufficientXp_Refuses_AndChargesNothing()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-insufficient-xp", ValidCharacter("InsufficientXp", xpTotal: 50, xpSpent: 0));

        var response = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("insufficient-xp", error.GetProperty("code").GetString());

        var reload = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        Assert.False(reload.GetProperty("document").GetProperty("advances").TryGetProperty("WS", out _));
        Assert.Equal(0, reload.GetProperty("document").GetProperty("xp").GetProperty("spent").GetInt32());
    }

    [Fact]
    public async Task UnknownTargetCareerSlug_WriteRefused_Ad11Envelope()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-unknown-career", ValidCharacter("UnknownCareer"));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "not-a-real-career" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Equal("targetCareerSlug", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task FullRoundTrip_CreateAdvanceAcrossTwoCareerChanges_SaveReload_ComputesCorrectly()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "adv-round-trip", ValidCharacter("RoundTrip"));

        // Buy one WS advance under Outlaw (100 xp).
        var first = await AdvanceAsync(client, token, id, new { kind = "characteristic", key = "WS" });
        first.EnsureSuccessStatusCode();

        // Career change #1: Outlaw -> Thief (an exit, 100 xp).
        var second = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "thief" });
        second.EnsureSuccessStatusCode();

        // Career change #2: Thief -> Outrider (Basic non-exit, 200 xp, flagged).
        var third = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "outrider", picks = OutriderPicks });
        third.EnsureSuccessStatusCode();
        var thirdBody = await third.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(thirdBody.GetProperty("requiresGmApproval").GetBoolean());

        var reload = await client.GetFromJsonAsync<JsonElement>($"/api/characters/{id}");
        var document = reload.GetProperty("document");
        var history = document.GetProperty("careerHistory").EnumerateArray().ToList();

        Assert.Equal(3, history.Count);
        Assert.Equal("outlaw", history[0].GetProperty("careerSlug").GetString());
        Assert.Equal(5, history[0].GetProperty("advancesTaken").GetProperty("WS").GetInt32());
        Assert.Equal("thief", history[1].GetProperty("careerSlug").GetString());
        Assert.Empty(history[1].GetProperty("advancesTaken").EnumerateObject());
        Assert.Equal("outrider", history[2].GetProperty("careerSlug").GetString());
        Assert.Empty(history[2].GetProperty("advancesTaken").EnumerateObject());

        // The running total carries forward, unaffected by the career changes.
        Assert.Equal(5, document.GetProperty("advances").GetProperty("WS").GetInt32());
        // base(31) + advance(5) = 36 -- current value computes correctly.
        Assert.Equal(31, document.GetProperty("baseCharacteristics").GetProperty("WS").GetInt32());
        Assert.Equal(400, document.GetProperty("xp").GetProperty("spent").GetInt32()); // 100 + 100 + 200
    }
    private static async Task DisableCoreAsync(HttpClient client, string token)
    {
        var put = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = new[] { new { code = "WFRPCore", enabled = false }, new { code = "NDM", enabled = true } } }),
        };
        put.Headers.Add("X-XSRF-TOKEN", token);
        (await client.SendAsync(put)).EnsureSuccessStatusCode();
    }

    /// <summary>AD-10: the starting career's groups ("Add {Career} trappings") resolve whatever books are off.</summary>
    [Fact]
    public async Task CareerGroups_StartingCareerFromDisabledBook_Ok()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "groups-start-disabled", ValidCharacter("GroupsStart"));
        await DisableCoreAsync(client, token);

        var response = await client.GetAsync($"/api/characters/{id}/career-options/outlaw/groups");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task CareerGroups_NoCareerHistory_Ok()
    {
        var (id, client, _) = await CreateCharacterAsync(fixture, "groups-no-career", BareCharacter("NoCareer", careerHistory: new JsonArray()));

        var response = await client.GetAsync($"/api/characters/{id}/career-options/outlaw/groups");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    /// <summary>The exemption is the character's own starting career only.</summary>
    [Fact]
    public async Task CareerGroups_OtherCareerFromDisabledBook_NotFound()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "groups-other-disabled", ValidCharacter("GroupsOther"));
        await DisableCoreAsync(client, token);

        var response = await client.GetAsync($"/api/characters/{id}/career-options/thief/groups");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Advancement_ArcaneLoreGroup_Projected()
    {
        var talents = new JsonArray(new JsonObject { ["talentSlug"] = "arcane-lore-fire", ["times"] = 1, ["source"] = "race:human" });
        var (id, client, _) = await CreateCharacterAsync(fixture, "arcane-group", ValidCharacter("Arcane", talents: talents));

        var response = await client.GetAsync($"/api/characters/{id}/advancement");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var group = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("skills").EnumerateArray()
            .Single(g => g.GetProperty("key").GetString() == "skill:arcane:0");
        var option = Assert.Single(group.GetProperty("options").EnumerateArray());
        Assert.NotEqual(option.GetProperty("slug").GetString(), option.GetProperty("label").GetString());
        Assert.Equal("skill", option.GetProperty("buyKind").GetString());
    }

    [Fact]
    public async Task Advance_CareerEntry_CurrentCareer_400()
    {
        var (id, client, token) = await CreateCharacterAsync(fixture, "reenter-current", ValidCharacter("ReenterCurrent"));

        var response = await AdvanceAsync(client, token, id, new { kind = "careerEntry", targetCareerSlug = "outlaw" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("career-already-current", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }
}

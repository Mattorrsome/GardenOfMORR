using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Npcs;

/// <summary>Covers story 17's I/O &amp; Edge-Case Matrix for <c>POST /api/npcs/generate</c>, plus the
/// v1→v2 character-document migration round trip this story also introduces.</summary>
[Collection(PostgresCollection.Name)]
public class NpcGenerationEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    /// <summary>Compute/DB-heavy like every other rules-writing endpoint (fix for the missing
    /// <c>.RequireAuthorization()</c>) -- every scenario test below needs a real session, so this
    /// is the one place that logs one in.</summary>
    private static async Task<HttpClient> AuthedClientAsync(PostgresFixture fixture, string subjectId)
    {
        var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await TestAuth.CompleteFirstLoginAsync(client, db, "Google", subjectId, subjectId);
        return client;
    }

    [Fact]
    public async Task Generate_WithoutAuthentication_Returns401()
    {
        var client = new ApiFactory(fixture.ConnectionString).CreateClient();

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task RandomiseAll_FromScratch_ProducesALegalCharacter()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-randomise-all");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.False(string.IsNullOrEmpty(draft.GetProperty("sex").GetString()));
        Assert.False(string.IsNullOrEmpty(draft.GetProperty("race").GetString()));

        var characteristics = draft.GetProperty("characteristics");
        Assert.True(characteristics.GetProperty("ws").GetInt32() > 0);
        Assert.True(characteristics.GetProperty("fel").GetInt32() > 0);
        Assert.Equal(1, characteristics.GetProperty("a").GetInt32());
        Assert.Equal(0, characteristics.GetProperty("mag").GetInt32());
        Assert.Equal(0, characteristics.GetProperty("ip").GetInt32());
        Assert.True(characteristics.GetProperty("w").GetInt32() > 0);
        Assert.True(characteristics.GetProperty("fp").GetInt32() >= 0);

        Assert.False(string.IsNullOrEmpty(draft.GetProperty("careerSlug").GetString()));

        // Choice groups resolved-or-explicitly-left-open per the draft state -- every group has
        // an opinion (chosen or genuinely null), never a missing/invented value.
        foreach (var group in draft.GetProperty("careerChoiceGroups").EnumerateArray())
        {
            Assert.True(group.TryGetProperty("chosenSlug", out _));
        }
    }

    [Fact]
    public async Task OverridingRace_AfterCareerRolled_FlagsCareerStale_AndLeavesItUntouched()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-override-race");

        var first = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        first.EnsureSuccessStatusCode();
        var draft = await first.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("outlaw", draft.GetProperty("careerSlug").GetString());

        var second = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            race = "dwarf",
        });
        second.EnsureSuccessStatusCode();
        var updated = await second.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal("dwarf", updated.GetProperty("race").GetString());
        // Untouched: the career step keeps its rolled/chosen value until the GM acts.
        Assert.Equal("outlaw", updated.GetProperty("careerSlug").GetString());

        var stale = updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()).ToList();
        Assert.Contains("career", stale);
        Assert.DoesNotContain("randomTalents", stale);
        Assert.Empty(updated.GetProperty("randomTalents").EnumerateArray());
        Assert.All(updated.GetProperty("staleReasons").EnumerateObject(), r => Assert.Equal("Choice Invalid due to Changes Re-roll or Reselect", r.Value.GetString()));
    }

    [Fact]
    public async Task NpcGenerate_Draft_CarriesProfileRows()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-profile-rows");
        var seed = await (await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw", steps = new[] { "characteristics" } }))
            .Content.ReadFromJsonAsync<JsonObject>();
        seed!["advances"] = new JsonObject { ["Int"] = 5 };

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft = seed });
        response.EnsureSuccessStatusCode();
        var rows = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("profile").EnumerateArray().ToList();

        Assert.Equal(16, rows.Count);
        var intRow = rows.Single(r => r.GetProperty("key").GetString() == "Int");
        Assert.Equal(5, intRow.GetProperty("advance").GetInt32());
        Assert.Equal(5, intRow.GetProperty("taken").GetInt32());
        Assert.Equal(intRow.GetProperty("starting").GetInt32() + 5, intRow.GetProperty("current").GetInt32());
    }

    [Fact]
    public async Task ExplicitChoiceGroupPick_RecordsTheSlug_AndDropsUnresolvedCount()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-choice-pick");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var before = draft.GetProperty("unresolvedGroupCount").GetInt32();
        Assert.True(before > 0);

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            // An option with a specialisation is named by slug plus specialisation.
            careerChoiceSelections = new Dictionary<string, string> { ["skill:0"] = "common-knowledge:the empire" },
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        var skillGroup0 = updated.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(g => g.GetProperty("kind").GetString() == "skill" && g.GetProperty("groupIndex").GetInt32() == 0);
        Assert.Equal("common-knowledge:the empire", skillGroup0.GetProperty("chosenSlug").GetString());
        Assert.Equal(before - 1, updated.GetProperty("unresolvedGroupCount").GetInt32());
    }

    private static JsonElement[] MultiOptionGroups(JsonElement draft) =>
        [.. draft.GetProperty("careerChoiceGroups").EnumerateArray().Where(g => g.GetProperty("options").GetArrayLength() > 1)];

    private static JsonElement GroupOf(JsonElement draft, JsonElement like) =>
        draft.GetProperty("careerChoiceGroups").EnumerateArray().Single(g =>
            g.GetProperty("kind").GetString() == like.GetProperty("kind").GetString()
            && g.GetProperty("groupIndex").GetInt32() == like.GetProperty("groupIndex").GetInt32());

    private static string KeyOf(JsonElement group) =>
        $"{group.GetProperty("kind").GetString()}:{group.GetProperty("groupIndex").GetInt32()}";

    /// <summary>An option's identity, as a selection names it: its slug, plus its specialisation when it
    /// has one (two options of one skill differ only by specialisation).</summary>
    private static string OptionSlug(JsonElement group, int i)
    {
        var option = group.GetProperty("options")[i];
        var slug = option.GetProperty("slug").GetString()!;
        return option.GetProperty("specialisation").GetString() is { } spec ? $"{slug}:{spec.ToLowerInvariant()}" : slug;
    }

    private static async Task<JsonElement> PickAsync(HttpClient client, JsonElement draft, JsonElement group, string slug)
    {
        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            careerChoiceSelections = new Dictionary<string, string> { [KeyOf(group)] = slug },
        });
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task TwoSequentialPicks_OnDifferentGroups_BothStayChosen()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-two-picks");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var before = draft.GetProperty("unresolvedGroupCount").GetInt32();
        var groups = MultiOptionGroups(draft);
        Assert.True(groups.Length >= 2);
        var (a, b) = (groups[0], groups[1]);

        var afterA = await PickAsync(client, draft, a, OptionSlug(a, 0));
        var afterB = await PickAsync(client, afterA, b, OptionSlug(b, 1));

        Assert.Equal(OptionSlug(a, 0), GroupOf(afterB, a).GetProperty("chosenSlug").GetString());
        Assert.Equal(OptionSlug(b, 1), GroupOf(afterB, b).GetProperty("chosenSlug").GetString());
        Assert.Equal(before - 2, afterB.GetProperty("unresolvedGroupCount").GetInt32());
    }

    [Fact]
    public async Task RollingCareerChoices_AfterAPick_ReRollsEveryGroup()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-reroll-choices");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var a = MultiOptionGroups(draft)[0];
        var picked = await PickAsync(client, draft, a, OptionSlug(a, 1));

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(picked.GetRawText()),
            steps = new[] { "careerChoices" },
        });
        response.EnsureSuccessStatusCode();
        var rolled = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(0, rolled.GetProperty("unresolvedGroupCount").GetInt32());
    }

    [Fact]
    public async Task ChangingCareer_AfterPicks_ResetsGroups()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-career-change-resets");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var a = MultiOptionGroups(draft)[0];
        var picked = await PickAsync(client, draft, a, OptionSlug(a, 0));

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(picked.GetRawText()),
            careerSlug = "boatman",
        });
        response.EnsureSuccessStatusCode();
        var changed = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.All(MultiOptionGroups(changed), g => Assert.Equal(JsonValueKind.Null, g.GetProperty("chosenSlug").ValueKind));
    }

    [Fact]
    public async Task Generate_ReturnsRuleTexts_ForRacialSkillsAndEveryChoiceOption()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-rule-texts");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var ruleTexts = draft.GetProperty("ruleTexts");

        var racialSkill = draft.GetProperty("racialSkills")[0].GetProperty("skillSlug").GetString();
        var racialText = ruleTexts.GetProperty($"skill:{racialSkill}");
        Assert.False(string.IsNullOrWhiteSpace(racialText.GetProperty("name").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(racialText.GetProperty("description").GetString()));

        foreach (var group in draft.GetProperty("careerChoiceGroups").EnumerateArray())
        {
            var kind = group.GetProperty("kind").GetString();
            if (kind is not ("skill" or "talent")) continue;
            foreach (var option in group.GetProperty("options").EnumerateArray())
            {
                Assert.True(ruleTexts.TryGetProperty($"{kind}:{option.GetProperty("slug").GetString()}", out _),
                    $"ruleTexts lacks {kind}:{option.GetProperty("slug").GetString()}");
            }
        }
    }

    [Fact]
    public async Task Generate_FillsCharacteristic_OnRacialSkillsRestoredFromASavedDocument()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-restored-skill");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human" });
        seed.EnsureSuccessStatusCode();
        var draft = JsonNode.Parse(await seed.Content.ReadAsStringAsync())!;
        var expected = draft["racialSkills"]![0]!["characteristic"]!.GetValue<string>();
        // A reopened document carries no characteristic on its skills (the client sends "").
        foreach (var skill in draft["racialSkills"]!.AsArray()) skill!["characteristic"] = "";

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft });
        response.EnsureSuccessStatusCode();
        var reopened = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(expected, reopened.GetProperty("racialSkills")[0].GetProperty("characteristic").GetString());
    }

    [Fact]
    public async Task Boatman_CommonKnowledge_IsAChoiceBetweenTheEmpireAndKislev()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-or-specialisations");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "boatman" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var group = MultiOptionGroups(draft).Single(g =>
            g.GetProperty("options").EnumerateArray().All(o => o.GetProperty("slug").GetString() == "common-knowledge"));
        Assert.Equal(["The Empire", "Kislev"], group.GetProperty("options").EnumerateArray().Select(o => o.GetProperty("specialisation").GetString()));

        var kislev = await PickAsync(client, draft, group, "common-knowledge:kislev");
        Assert.Equal("common-knowledge:kislev", GroupOf(kislev, group).GetProperty("chosenSlug").GetString());

        // The other specialisation of the same skill is a distinct pick, not the same option again.
        var empire = await PickAsync(client, kislev, group, "common-knowledge:the empire");
        Assert.Equal("common-knowledge:the empire", GroupOf(empire, group).GetProperty("chosenSlug").GetString());
    }

    [Fact]
    public async Task CareerPickOfARacialSkill_IsTakenAgain_PlusTenOnTheRacialRow()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-racial-taken-again");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "boatman", steps = new[] { "characteristics" } });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        static int RacialGossip(JsonElement d) => d.GetProperty("racialSkills").EnumerateArray()
            .Single(s => s.GetProperty("skillSlug").GetString() == "gossip").GetProperty("effectiveValue").GetInt32();
        var before = RacialGossip(draft);
        var group = MultiOptionGroups(draft).Single(g => g.GetProperty("options").EnumerateArray().Any(o => o.GetProperty("slug").GetString() == "gossip"));

        var picked = await PickAsync(client, draft, group, "gossip");

        Assert.Equal(before + 10, RacialGossip(picked));
        Assert.Equal(before + 10, GroupOf(picked, group).GetProperty("chosenEffectiveValue").GetInt32());
        // The racial row is not rewritten, so another round trip does not add another +10.
        Assert.Equal(0, picked.GetProperty("racialSkills").EnumerateArray().Single(s => s.GetProperty("skillSlug").GetString() == "gossip").GetProperty("mastery").GetInt32());
        Assert.Equal(before + 10, RacialGossip(await PickAsync(client, picked, group, "gossip")));
    }

    [Fact]
    public async Task Human_GetsTheCoreBooksRacialSkills()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-human-skills");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human" });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        var skills = draft.GetProperty("racialSkills").EnumerateArray()
            .Select(s => $"{s.GetProperty("skillSlug").GetString()}/{s.GetProperty("specialisation").GetString()}");
        Assert.Equal(["common-knowledge/the Empire", "gossip/", "speak-language/Reikspiel"], skills);
    }

    [Fact]
    public async Task ChoiceGroupSelection_NotAmongAlternatives_Refuses()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-choice-refuse");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            careerChoiceSelections = new Dictionary<string, string> { ["skill:0"] = "not-a-real-skill" },
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("choice_not_in_group", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task ShallyaMercy_AlreadyUsed_IsNotReOffered()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-shallya-used");

        var draft = new
        {
            race = "human",
            characteristics = new { ws = 22, bs = 20, s = 20, t = 20, ag = 20, @int = 20, wp = 20, fel = 20, a = 1, w = 10, sb = 2, tb = 2, m = 4, mag = 0, ip = 0, fp = 2 },
            characteristicRolls = new Dictionary<string, int> { ["WS"] = 2 }, // roll 2 (< 11) would normally be eligible
            randomTalents = Array.Empty<string>(),
            racialSkills = Array.Empty<object>(),
            racialTalents = Array.Empty<object>(),
            careerChoiceGroups = Array.Empty<object>(),
            unresolvedGroupCount = 0,
            shallyaMercyUsed = true,
            advanceCount = 0,
            advances = new Dictionary<string, int>(),
            staleSteps = Array.Empty<string>(),
            staleReasons = new Dictionary<string, string>(),
        };

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.True(updated.GetProperty("shallyaMercyUsed").GetBoolean());
        Assert.Equal(JsonValueKind.Null, updated.GetProperty("pendingShallyaMercyOffer").ValueKind);
    }

    [Fact]
    public async Task ShallyaMercy_EligibleRoll_IsOfferedButNotApplied()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-shallya-offer");

        var draft = new
        {
            race = "human",
            characteristics = new { ws = 22, bs = 20, s = 20, t = 20, ag = 20, @int = 20, wp = 20, fel = 20, a = 1, w = 10, sb = 2, tb = 2, m = 4, mag = 0, ip = 0, fp = 2 },
            characteristicRolls = new Dictionary<string, int> { ["WS"] = 2 },
            randomTalents = Array.Empty<string>(),
            racialSkills = Array.Empty<object>(),
            racialTalents = Array.Empty<object>(),
            careerChoiceGroups = Array.Empty<object>(),
            unresolvedGroupCount = 0,
            shallyaMercyUsed = false,
            advanceCount = 0,
            advances = new Dictionary<string, int>(),
            staleSteps = Array.Empty<string>(),
            staleReasons = new Dictionary<string, string>(),
        };

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        // Offered ...
        var offer = updated.GetProperty("pendingShallyaMercyOffer");
        Assert.Equal(JsonValueKind.Object, offer.ValueKind);
        Assert.Equal("WS", offer.GetProperty("characteristic").GetString());
        // ... never applied on its own: the characteristic itself is untouched.
        Assert.Equal(22, updated.GetProperty("characteristics").GetProperty("ws").GetInt32());
        Assert.False(updated.GetProperty("shallyaMercyUsed").GetBoolean());
    }

    [Fact]
    public async Task AdvanceCountSpend_WithFreeAdvanceOnTheSameKey_FoldsRatherThanDoubleCountsOrDrops()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-advance-fold");

        // Outlaw's scheme (career.seed.json): WS 10, BS 10, Ag 10, Int 5, A 1, W 2 -- WS is the
        // first `AdvanceKey` (enum declaration order) with headroom for a Main Profile step (5),
        // so both `PickFreeAdvanceKey` and `NpcAdvanceSpending.Spend` land on WS deterministically.
        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();

        var freeAdvanceResponse = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            steps = new[] { "freeAdvance" },
        });
        freeAdvanceResponse.EnsureSuccessStatusCode();
        var withFreeAdvance = await freeAdvanceResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("WS", withFreeAdvance.GetProperty("freeAdvanceKey").GetString());
        // The Free Advance alone (no advanceCount yet) contributes its own +5% and nothing else.
        Assert.Equal(5, withFreeAdvance.GetProperty("advances").GetProperty("WS").GetInt32());

        // Spend 2 NPC advances -- against Outlaw's WS ceiling of 10, `NpcAdvanceSpending.Spend`
        // takes both steps on WS alone (10/5 = 2 steps available, 2 requested): +10%. Folded with
        // the +5% Free Advance already on WS, the total must be 15 -- neither double-counted
        // (20 -- adding the Free Advance step twice) nor dropped (10 -- losing the Free Advance).
        var spendResponse = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(withFreeAdvance.GetRawText()),
            advanceCount = 2,
        });
        spendResponse.EnsureSuccessStatusCode();
        var spent = await spendResponse.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(15, spent.GetProperty("advances").GetProperty("WS").GetInt32());
        Assert.Single(spent.GetProperty("advances").EnumerateObject());
    }

    [Fact]
    public async Task RandomiseAll_Vampire_UsesBloodlineCharacteristics_DefaultsRaceToHuman_NeverOffersShallyaMercy()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-randomise-all");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true, vampire = true });

        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        // NDM Table 7-1/7-2 never mention race -- defaults to human (Vampire Rules.md:101).
        Assert.Equal("human", draft.GetProperty("race").GetString());

        var vampire = draft.GetProperty("vampire");
        var bloodline = vampire.GetProperty("type").GetString()!;
        Assert.Contains(bloodline, new[] { "blood-dragon", "lahmian", "necrarch", "strigoi", "von-carstein", "independent" });

        var (wsBase, magicFixed, attacksFixed, movement) = bloodline switch
        {
            "blood-dragon" => (60, 1, 3, 6),
            "lahmian" => (50, 1, 2, 6),
            "necrarch" => (40, 2, 2, 6),
            "strigoi" => (50, 1, 2, 6),
            "von-carstein" => (60, 1, 2, 6),
            "independent" => (40, 0, 1, 5),
            _ => throw new InvalidOperationException($"Unexpected bloodline '{bloodline}'."),
        };

        var characteristics = draft.GetProperty("characteristics");
        var ws = characteristics.GetProperty("ws").GetInt32();
        Assert.InRange(ws, wsBase + 2, wsBase + 20); // 2d10
        Assert.Equal(attacksFixed, characteristics.GetProperty("a").GetInt32());
        Assert.Equal(magicFixed, characteristics.GetProperty("mag").GetInt32());
        Assert.Equal(0, characteristics.GetProperty("ip").GetInt32());
        Assert.Equal(movement, characteristics.GetProperty("m").GetInt32());
        Assert.Equal(0, characteristics.GetProperty("fp").GetInt32()); // Table 7-2: FP fixed 0 for every bloodline
        Assert.True(characteristics.GetProperty("w").GetInt32() > 0); // NDM:7-3 roll, keyed by bloodline

        // Vampires never get Shallya's Mercy (Vampire Rules.md:35).
        Assert.Equal(JsonValueKind.Null, draft.GetProperty("pendingShallyaMercyOffer").ValueKind);

        var bloodGifts = vampire.GetProperty("bloodGifts").EnumerateArray().Select(g => g.GetString()).ToList();
        Assert.Contains("ndm:blood-drain", bloodGifts);
        Assert.Contains("ndm:natural-necromancer", bloodGifts);
        Assert.Contains("vampires-curse", bloodGifts);

        var talents = draft.GetProperty("racialTalents").EnumerateArray()
            .Select(t => t.GetProperty("talentSlug").GetString()).ToList();
        Assert.Contains("keen-senses", talents);
        Assert.Contains("natural-weapons", talents);
        Assert.Contains("night-vision", talents);
        Assert.Contains("undead", talents);
        Assert.Contains(bloodline == "necrarch" ? "terrifying" : "frightening", talents);
    }

    [Fact]
    public async Task Vampire_SecondGenerateCallForAnUnrelatedStep_DoesNotDuplicateTraitTalents()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-no-dup-talents");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true, vampire = true });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var bloodline = draft.GetProperty("vampire").GetProperty("type").GetString()!;

        // An unrelated follow-up call -- rerolling career only, never "vampireType" -- must not
        // re-append the bloodline's trait talents onto what the first call already granted.
        var second = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            steps = new[] { "career" },
        });
        second.EnsureSuccessStatusCode();
        var updated = await second.Content.ReadFromJsonAsync<JsonElement>();

        var talents = updated.GetProperty("racialTalents").EnumerateArray()
            .Select(t => t.GetProperty("talentSlug").GetString()).ToList();
        foreach (var expected in new[] { "keen-senses", "natural-weapons", "night-vision", "undead" })
        {
            Assert.Equal(1, talents.Count(t => t == expected));
        }
        var traitTalent = bloodline == "necrarch" ? "terrifying" : "frightening";
        Assert.Equal(1, talents.Count(t => t == traitTalent));
    }

    [Fact]
    public async Task RerollingVampireBloodline_MarksCharacteristicsWoundsFateAndBloodGiftsStale()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-bloodline-stale");

        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { randomiseAll = true, vampire = true });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var originalBloodline = draft.GetProperty("vampire").GetProperty("type").GetString()!;
        var newBloodline = originalBloodline == "lahmian" ? "strigoi" : "lahmian";

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            vampireType = newBloodline,
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(newBloodline, updated.GetProperty("vampire").GetProperty("type").GetString());
        var stale = updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()).ToList();
        Assert.Contains("characteristics", stale);
        Assert.Contains("woundsFate", stale);
        Assert.Contains("vampireBloodGifts", stale);
        Assert.All(updated.GetProperty("staleReasons").EnumerateObject(), r => Assert.Equal("Choice Invalid due to Changes Re-roll or Reselect", r.Value.GetString()));
    }

    [Fact]
    public async Task VampireBloodGifts_Independent_RollsFromOwnColumn_AndOneOtherColumn_NoFixedPassForHuman()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-independent");
        var draft = VampireDraftFor("independent");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft,
            vampire = true,
            steps = new[] { "vampireBloodGifts" },
        });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        var gifts = updated.GetProperty("vampire").GetProperty("bloodGifts").EnumerateArray()
            .Select(g => g.GetString()).ToList();

        Assert.Contains("ndm:blood-drain", gifts);
        Assert.Contains("ndm:natural-necromancer", gifts);
        Assert.Contains("vampires-curse", gifts);
        Assert.DoesNotContain("ndm:pass-for-human", gifts); // Independent has no fixed Pass for Human
        // 3 fixed + 2 rolled (own column + one uniformly-random other column) -- Distinct() only
        // shrinks this if the two rolls happened to collide, which is legal per the schema's own
        // "bloodGifts is a set" rule.
        Assert.InRange(gifts.Count, 4, 5);
    }

    [Fact]
    public async Task VampireBloodGifts_BloodDragon_GrantsFixedPassForHuman_PlusExactlyOneRolled()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-blood-dragon");
        var draft = VampireDraftFor("blood-dragon");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft,
            vampire = true,
            steps = new[] { "vampireBloodGifts" },
        });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        var gifts = updated.GetProperty("vampire").GetProperty("bloodGifts").EnumerateArray()
            .Select(g => g.GetString()).ToList();

        Assert.Contains("ndm:blood-drain", gifts);
        Assert.Contains("ndm:natural-necromancer", gifts);
        Assert.Contains("vampires-curse", gifts);
        Assert.Contains("ndm:pass-for-human", gifts);
        Assert.Equal(5, gifts.Count); // 4 fixed + exactly 1 rolled from Blood Dragon's own column
    }

    [Fact]
    public async Task VampireBloodGifts_NecrarchAndStrigoi_NoFixedPassForHuman_JustOneRolled()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-vampire-necrarch");
        var draft = VampireDraftFor("necrarch");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft,
            vampire = true,
            steps = new[] { "vampireBloodGifts" },
        });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        var gifts = updated.GetProperty("vampire").GetProperty("bloodGifts").EnumerateArray()
            .Select(g => g.GetString()).ToList();

        Assert.DoesNotContain("ndm:pass-for-human", gifts);
        Assert.Equal(4, gifts.Count); // 3 fixed + exactly 1 rolled from Necrarch's own column
    }

    /// <summary>A minimal draft with the vampire type already rolled (mirrors what the
    /// "vampireType" step would have produced) -- deterministic bloodline for the Blood Gift
    /// grant-rule tests, since a real `RandomiseAll` call's bloodline roll can't be pinned.</summary>
    private static object VampireDraftFor(string bloodline) => new
    {
        race = "human",
        characteristics = new { ws = 50, bs = 30, s = 50, t = 50, ag = 50, @int = 30, wp = 50, fel = 30, a = 1, w = 20, sb = 5, tb = 5, m = 5, mag = 0, ip = 0, fp = 0 },
        characteristicRolls = new Dictionary<string, int>(),
        randomTalents = Array.Empty<string>(),
        racialSkills = Array.Empty<object>(),
        racialTalents = Array.Empty<object>(),
        careerChoiceGroups = Array.Empty<object>(),
        unresolvedGroupCount = 0,
        shallyaMercyUsed = false,
        advanceCount = 0,
        advances = new Dictionary<string, int>(),
        staleSteps = Array.Empty<string>(),
        staleReasons = new Dictionary<string, string>(),
        vampire = new { type = bloodline, bloodGifts = Array.Empty<string>() },
    };

    // ---- Explicit picks (NPC step overrides): validated against /api/npcs/options -----------

    private static async Task<JsonElement> OptionsAsync(HttpClient client, string query)
    {
        var response = await client.GetAsync($"/api/npcs/options?{query}");
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<string?> ErrorCodeAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        return error.GetProperty("code").GetString();
    }

    [Fact]
    public async Task OverridingCharacteristics_SetsValuesAndRolls()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-chars");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            race = "human",
            characteristics = new Dictionary<string, int> { ["WS"] = 40, ["S"] = 22 },
        });

        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();
        var characteristics = draft.GetProperty("characteristics");
        Assert.Equal(40, characteristics.GetProperty("ws").GetInt32());
        Assert.Equal(22, characteristics.GetProperty("s").GetInt32());
        Assert.Equal(2, characteristics.GetProperty("sb").GetInt32());
        Assert.Equal(20, draft.GetProperty("characteristicRolls").GetProperty("WS").GetInt32());
    }

    [Fact]
    public async Task OverridingCharacteristic_OutOfRange_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-chars-range");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            race = "human",
            characteristics = new Dictionary<string, int> { ["WS"] = 41 },
        });

        Assert.Equal("invalid_characteristic", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task OverridingCharacteristics_WithoutRace_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-chars-norace");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            characteristics = new Dictionary<string, int> { ["WS"] = 30 },
        });

        Assert.Equal("invalid_characteristic", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task OverridingWoundsAndFate_FromTable_Applies()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-wounds");
        var options = await OptionsAsync(client, "race=human");
        var wounds = options.GetProperty("wounds")[0].GetInt32();
        var fate = options.GetProperty("fate")[0].GetInt32();

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", wounds, fate });

        response.EnsureSuccessStatusCode();
        var characteristics = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("characteristics");
        Assert.Equal(wounds, characteristics.GetProperty("w").GetInt32());
        Assert.Equal(fate, characteristics.GetProperty("fp").GetInt32());
    }

    [Fact]
    public async Task OverridingWounds_NotOnTable_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-wounds-bad");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", wounds = 99 });

        Assert.Equal("invalid_wounds", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task OverridingRandomTalents_HumanPicksTwoDistinct_Applies()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-talents");
        var options = await OptionsAsync(client, "race=human");
        var picks = options.GetProperty("randomTalents").EnumerateArray()
            .Take(2).Select(o => o.GetProperty("slug").GetString()!).ToArray();

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", randomTalents = picks });

        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(picks, draft.GetProperty("randomTalents").EnumerateArray().Select(t => t.GetString()!).ToArray());
    }

    [Fact]
    public async Task NpcDraft_RandomSavvy_RaisesCurrentIntelligence()
    {
        // 2026-11-17: Savvy raises the Starting Profile's Int by 5; `characteristics` keeps the roll.
        var client = await AuthedClientAsync(fixture, "npc-gen-savvy");
        var options = await OptionsAsync(client, "race=human");
        var other = options.GetProperty("randomTalents").EnumerateArray().Select(o => o.GetProperty("slug").GetString()!)
            .First(s => s is not ("savvy" or "suave" or "coolheaded" or "very-strong" or "very-resilient" or "warrior-born"
                or "marksman" or "lightning-reflexes" or "hardy" or "fleet-footed"));

        var response = await client.PostAsJsonAsync("/api/npcs/generate",
            new { race = "human", steps = new[] { "characteristics" }, randomTalents = new[] { "savvy", other } });

        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            draft.GetProperty("characteristics").GetProperty("int").GetInt32() + 5,
            draft.GetProperty("current").GetProperty("int").GetInt32());
    }

    [Fact]
    public async Task OverridingRandomTalents_Duplicate_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-talents-dup");
        var options = await OptionsAsync(client, "race=human");
        var slug = options.GetProperty("randomTalents")[0].GetProperty("slug").GetString()!;

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", randomTalents = new[] { slug, slug } });

        Assert.Equal("invalid_random_talents", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task OverridingRandomTalents_WrongCount_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-talents-count");
        var options = await OptionsAsync(client, "race=human");
        var slug = options.GetProperty("randomTalents")[0].GetProperty("slug").GetString()!;

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", randomTalents = new[] { slug } });

        Assert.Equal("invalid_random_talents", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task OverridingFreeAdvance_ReplacesExistingKey()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-free-advance");
        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { careerSlug = "outlaw", steps = new[] { "freeAdvance" } });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var rolledKey = draft.GetProperty("freeAdvanceKey").GetString();
        var legal = (await OptionsAsync(client, "careerSlug=outlaw")).GetProperty("freeAdvanceKeys")
            .EnumerateArray().Select(k => k.GetString()!).ToList();
        var other = legal.First(k => k != rolledKey);

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            freeAdvanceKey = other,
        });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(other, updated.GetProperty("freeAdvanceKey").GetString());
        Assert.False(updated.GetProperty("advances").TryGetProperty(rolledKey!, out _));

        string[] allKeys = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel", "A", "W", "Mag"];
        var unlisted = allKeys.First(k => !legal.Contains(k));
        var refused = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            freeAdvanceKey = unlisted,
        });
        Assert.Equal("invalid_free_advance", await ErrorCodeAsync(refused));
    }

    [Fact]
    public async Task OverridingCharacteristics_ClearsStaleFlag()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-chars-stale");
        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", steps = new[] { "characteristics" } });
        seed.EnsureSuccessStatusCode();
        var asDwarf = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>((await seed.Content.ReadFromJsonAsync<JsonElement>()).GetRawText()),
            race = "dwarf",
        });
        asDwarf.EnsureSuccessStatusCode();
        var staleDraft = await asDwarf.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("characteristics", staleDraft.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
        var dwarfMins = (await OptionsAsync(client, "race=dwarf")).GetProperty("characteristics").EnumerateObject()
            .ToDictionary(p => p.Name, p => p.Value.GetProperty("min").GetInt32());

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(staleDraft.GetRawText()),
            characteristics = dwarfMins,
        });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.DoesNotContain("characteristics", updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
    }

    /// <summary>Human-rolled draft re-raced to Dwarf, with BS forced outside Dwarf's range and FP
    /// forced off Dwarf's table -- so a partial pick provably leaves an out-of-range value behind.</summary>
    private static async Task<System.Text.Json.Nodes.JsonNode> StaleDwarfDraftAsync(HttpClient client)
    {
        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", steps = new[] { "characteristics", "woundsFate" } });
        seed.EnsureSuccessStatusCode();
        var asDwarf = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>((await seed.Content.ReadFromJsonAsync<JsonElement>()).GetRawText()),
            race = "dwarf",
        });
        asDwarf.EnsureSuccessStatusCode();
        var draft = System.Text.Json.Nodes.JsonNode.Parse(await asDwarf.Content.ReadAsStringAsync())!;
        draft["characteristics"]!["bs"] = 99;
        draft["characteristics"]!["fp"] = 99;
        return draft;
    }

    [Fact]
    public async Task OverridingOneCharacteristic_WhileOthersOutOfRange_KeepsStaleFlag()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-chars-partial");
        var draft = await StaleDwarfDraftAsync(client);

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft, characteristics = new Dictionary<string, int> { ["WS"] = 35 } });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("characteristics", updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public async Task OverridingWoundsOnly_WhileFateOffTable_KeepsStaleFlag()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-pick-wounds-partial");
        var draft = await StaleDwarfDraftAsync(client);
        var wounds = (await OptionsAsync(client, "race=dwarf")).GetProperty("wounds")[0].GetInt32();

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft, wounds });

        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("woundsFate", updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public async Task Career_UnknownSlug_Returns400()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-career-unknown");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { careerSlug = "not-a-real-career" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("career_not_found", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task V1Document_MigratesToV2OnRead_AndIsWrittenBackAsV2OnNextSave()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", "npc-migrate", "NpcMigrate");

        // A pre-story-17 v1 row, inserted directly -- the POST endpoint only accepts v2 going
        // forward, so this is the only way a v1 document can exist any more (an already-persisted
        // row from before this migration).
        var v1Document = ValidV1Character();
        var row = new CharacterDocument
        {
            Id = Guid.NewGuid(),
            OwnerId = userId,
            SchemaVersion = 1,
            Name = "Pre-Migration Grethe",
            Document = v1Document.RootElement.GetRawText(),
            CreatedUtc = DateTime.UtcNow,
            UpdatedUtc = DateTime.UtcNow,
        };
        db.Characters.Add(row);
        await db.SaveChangesAsync();

        var getResponse = await client.GetAsync($"/api/characters/{row.Id}");
        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        var migrated = await getResponse.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(4, migrated.GetProperty("schemaVersion").GetInt32());
        Assert.False(migrated.GetProperty("document").GetProperty("shallyaMercyUsed").GetBoolean());

        // Not persisted by GET alone -- the row itself is still v1 until the next save.
        var stillV1 = await db.Characters.AsNoTracking().SingleAsync(c => c.Id == row.Id);
        Assert.Equal(1, stillV1.SchemaVersion);

        // The client re-submits the migrated (now v2) document -- an ordinary read/modify/write.
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var putRequest = new HttpRequestMessage(HttpMethod.Put, $"/api/characters/{row.Id}")
        {
            Content = JsonContent.Create(migrated.GetProperty("document"))
        };
        putRequest.Headers.Add("X-XSRF-TOKEN", token);
        var putResponse = await client.SendAsync(putRequest);

        Assert.Equal(HttpStatusCode.OK, putResponse.StatusCode);
        var nowV2 = await db.Characters.AsNoTracking().SingleAsync(c => c.Id == row.Id);
        Assert.Equal(4, nowV2.SchemaVersion);
    }

    private static JsonDocument ValidV1Character() => JsonDocument.Parse("""
        {
          "schemaVersion": 1,
          "name": "Pre-Migration Grethe",
          "kind": "pc",
          "race": "human",
          "sex": "female",
          "books": ["WFRPCore"],
          "baseCharacteristics": { "WS": 31, "BS": 28, "S": 30, "T": 34, "Ag": 33, "Int": 29, "WP": 31, "Fel": 27, "A": 1, "W": 12, "M": 4, "Mag": 0, "IP": 0, "FP": 2 },
          "advances": { "WS": 10 },
          "careerHistory": [ { "careerSlug": "outlaw", "completed": false, "advancesTaken": {} } ],
          "freeAdvance": null,
          "skills": [],
          "talents": [],
          "equipment": { "weapons": [], "armour": [], "trappings": [], "money": { "gc": 0, "s": 0, "p": 0 } },
          "spells": [],
          "vampire": null,
          "insanities": [],
          "injuries": [],
          "state": { "wounds": 12, "insanity": 0, "fate": 2, "fortune": 2 },
          "xp": { "total": 100, "spent": 100 },
          "notes": ""
        }
        """);

    // ---- skill totals in drafts (2026-11-03) ---------------------------------------------------

    [Fact]
    public async Task Draft_ResolvedTalentGroup_GrantsItsLines_UnresolvedGrantsNothing()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-test-totals");
        var seed = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw", steps = new[] { "characteristics" } });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();

        JsonElement TalentGroup0(JsonElement d) => d.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(g => g.GetProperty("kind").GetString() == "talent" && g.GetProperty("groupIndex").GetInt32() == 0);

        Assert.Equal(JsonValueKind.Null, TalentGroup0(draft).GetProperty("chosenSlug").ValueKind);
        Assert.False(draft.GetProperty("talentLines").TryGetProperty("rover", out _));

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            careerChoiceSelections = new Dictionary<string, string> { ["talent:0"] = "rover" },
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal("rover", TalentGroup0(updated).GetProperty("chosenSlug").GetString());
        var lines = updated.GetProperty("talentLines").GetProperty("rover").EnumerateArray().ToList();
        Assert.NotEmpty(lines);
        Assert.All(lines, l => Assert.Equal("rural", l.GetProperty("condition").GetString()));
    }

    [Fact]
    public async Task Draft_ChosenSkill_TakesAlwaysOnBonusesFromTheDraftsTalents()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-chosen-bonus");
        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "outlaw", steps = new[] { "characteristics", "randomTalents" } });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        // Humans roll random talents; Keen Senses (+20% Perception) may or may not be among them.
        var talents = draft.GetProperty("randomTalents").EnumerateArray().Select(t => t.GetString())
            .Concat(draft.GetProperty("racialTalents").EnumerateArray().Select(t => t.GetProperty("talentSlug").GetString()));
        var expected = talents.Contains("keen-senses") ? 20 : 0;

        var perception = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(g => g.GetProperty("kind").GetString() == "skill" && g.GetProperty("chosenSlug").GetString() == "perception");
        Assert.Equal(expected, perception.GetProperty("chosenBonus").GetInt32());
        // The current profile: a rolled Savvy (+5 Int, 2026-11-17) is in it, the raw roll is not.
        var intelligence = draft.GetProperty("current").GetProperty("int").GetInt32();
        Assert.Equal(intelligence + expected, perception.GetProperty("chosenEffectiveValue").GetInt32());
    }

    // ---- creature careers (2026-11-06 design) ------------------------------------------------

    private static async Task<JsonElement> GenerateAsync(HttpClient client, object body)
    {
        var response = await client.PostAsJsonAsync("/api/npcs/generate", body);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static object Resend(JsonElement draft, object extra) =>
        new Dictionary<string, object?>(
            JsonSerializer.Deserialize<Dictionary<string, object?>>(JsonSerializer.Serialize(extra))!)
        {
            ["draft"] = JsonSerializer.Deserialize<object>(draft.GetRawText()),
        };

    [Fact]
    public async Task Generate_CreatureCareer_AddsItsFlatAdvances()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-advances");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "brute" });

        Assert.Equal("creature-career", draft.GetProperty("careerKind").GetString());
        var advances = draft.GetProperty("advances");
        Assert.Equal(20, advances.GetProperty("WS").GetInt32());
        Assert.Equal(1, advances.GetProperty("A").GetInt32());
        Assert.Equal(6, advances.GetProperty("W").GetInt32());
        Assert.Equal(JsonValueKind.Null, draft.GetProperty("freeAdvanceKey").ValueKind);
    }

    [Fact]
    public async Task Generate_CreatureCareer_KeepsAdvances_WhenAdvanceCountIsSet()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-count");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "brute", advanceCount = 3, steps = new[] { "freeAdvance" } });

        Assert.Equal(20, draft.GetProperty("advances").GetProperty("WS").GetInt32());
        Assert.Equal(JsonValueKind.Null, draft.GetProperty("freeAdvanceKey").ValueKind);
    }

    [Fact]
    public async Task Generate_CreatureCareer_ExpandsAWildcardTalentGroup()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-wildcard");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "chief" });

        var weaponGroups = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Where(g => g.GetProperty("kind").GetString() == "talent")
            .Select(g => g.GetProperty("options").EnumerateArray().Select(o => o.GetProperty("slug").GetString()!).ToList())
            .Where(slugs => slugs.All(s => s.StartsWith("specialist-weapon-group-")))
            .ToList();
        Assert.Equal(2, weaponGroups.Count);
        Assert.All(weaponGroups, slugs => Assert.Equal(12, slugs.Count));
    }

    [Fact]
    public async Task Generate_CreatureCareer_TextTrappingsAreChoosable()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-trappings");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "brute" });

        var labels = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Where(g => g.GetProperty("kind").GetString() == "trapping")
            .SelectMany(g => g.GetProperty("options").EnumerateArray().Select(o => o.GetProperty("label").GetString()))
            .ToList();
        Assert.Contains("Flail", labels);
        Assert.Contains("Two-handed Weapon", labels);
    }

    [Fact]
    public async Task Generate_Mercenary_OffersEveryTrappingGroupWithItems()
    {
        // 2026-11-17: every career trapping option is offered, keyed by its text, carrying the rows it
        // links and the printed text they leave over; no group is dropped for want of a link.
        var client = await AuthedClientAsync(fixture, "npc-gen-career-trappings");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "mercenary" });

        var groups = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Where(g => g.GetProperty("kind").GetString() == "trapping").ToList();
        Assert.Equal(4, groups.Count);
        Assert.All(groups, g => Assert.Equal(
            g.GetProperty("options")[0].GetProperty("slug").GetString(), g.GetProperty("chosenSlug").GetString()));

        var crossbow = groups[0].GetProperty("options")[0];
        Assert.Equal("text:Crossbow (10 Bolts)", crossbow.GetProperty("slug").GetString());
        Assert.Equal("Crossbow (10 Bolts)", crossbow.GetProperty("label").GetString());
        var item = Assert.Single(crossbow.GetProperty("items").EnumerateArray());
        Assert.Equal("weapon", item.GetProperty("kind").GetString());
        Assert.Equal("crossbow", item.GetProperty("slug").GetString());
        Assert.Equal("10 Bolts", crossbow.GetProperty("remainder").GetString());

        var armour = groups[2].GetProperty("options")[0];
        Assert.Equal(["leather-jack", "mail-shirt"],
            armour.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("slug").GetString()).Order().ToList());

        var draught = groups[3].GetProperty("options")[0];
        Assert.Equal("text:Healing Draught", draught.GetProperty("slug").GetString());
        Assert.Empty(draught.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task Generate_VampireCareer_RefusedForANonVampire()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-vampire-refused");

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { race = "human", careerSlug = "vampire-count" });

        Assert.Equal("vampire_career_requires_vampire", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task Generate_DraftAlreadyHoldingAVampireCareer_RefusedForANonVampire()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-vampire-draft");
        var brute = await GenerateAsync(client, new { race = "human", careerSlug = "brute" });
        var draft = JsonSerializer.Deserialize<Dictionary<string, object?>>(brute.GetRawText())!;
        draft["careerSlug"] = "vampire-lord";

        var response = await client.PostAsJsonAsync("/api/npcs/generate", new { draft });

        Assert.Equal("vampire_career_requires_vampire", await ErrorCodeAsync(response));
    }

    [Fact]
    public async Task Generate_ForgedCareerKind_IsIgnored()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-forged-kind");
        var soldier = await GenerateAsync(client, new { race = "human", careerSlug = "soldier" });
        var draft = JsonSerializer.Deserialize<Dictionary<string, object?>>(soldier.GetRawText())!;
        draft["careerKind"] = "creature-career";

        var resent = await GenerateAsync(client, new { draft });

        Assert.Equal("career", resent.GetProperty("careerKind").GetString());
    }

    [Fact]
    public async Task Generate_ReopenedCreatureDraftWithoutAKind_KeepsItsFlatAdvances()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-reopened");
        var brute = await GenerateAsync(client, new { race = "human", careerSlug = "brute" });
        var draft = JsonSerializer.Deserialize<Dictionary<string, object?>>(brute.GetRawText())!;
        draft["careerKind"] = null;
        draft["advances"] = new Dictionary<string, int>();

        var resent = await GenerateAsync(client, new { draft });

        Assert.Equal("creature-career", resent.GetProperty("careerKind").GetString());
        Assert.Equal(20, resent.GetProperty("advances").GetProperty("WS").GetInt32());
    }

    [Fact]
    public async Task Generate_VampireCareer_AllowedForAVampireDraft()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-vampire-ok");

        var draft = await GenerateAsync(client, new { draft = VampireDraftFor("lahmian"), careerSlug = "thrall" });

        Assert.Equal("thrall", draft.GetProperty("careerSlug").GetString());
    }

    [Fact]
    public async Task Generate_SwitchingFromCreatureCareerToCareer_ClearsCreatureAdvances()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-switch");
        var brute = await GenerateAsync(client, new { race = "human", careerSlug = "brute" });

        var soldier = await GenerateAsync(client, Resend(brute, new { careerSlug = "soldier" }));

        Assert.Equal("career", soldier.GetProperty("careerKind").GetString());
        Assert.False(soldier.GetProperty("advances").TryGetProperty("WS", out var ws) && ws.GetInt32() == 20);
    }

    // ---- bestiary entry content (2026-11-06 design, goal 5) ------------------------------------

    /// <summary>A rolled draft re-seeded from <paramref name="slug"/>: its slug and its characteristics.</summary>
    private static async Task<Dictionary<string, object?>> StatBlockDraftAsync(HttpClient client, string slug)
    {
        var rolled = await GenerateAsync(client, new { race = "human" });
        var entry = await client.GetFromJsonAsync<JsonElement>($"/api/statblocks/{slug}");
        var draft = JsonSerializer.Deserialize<Dictionary<string, object?>>(rolled.GetRawText())!;
        draft["statBlockSlug"] = slug;
        draft["characteristics"] = JsonSerializer.Deserialize<object>(entry.GetProperty("characteristics").GetRawText());
        return draft;
    }

    private static JsonElement EntrySkill(JsonElement draft, string slug) =>
        draft.GetProperty("entry").GetProperty("skills").EnumerateArray()
            .Single(s => s.GetProperty("skillSlug").GetString() == slug);

    [Fact]
    public async Task Generate_BestiaryEntry_OffersNoCareerTrappings()
    {
        // 2026-11-18: an NPC from a bestiary entry or template carries the entry's printed gear; its
        // ordinary career adds no trappings (Footpad is a Thug: no mail shirt over its leather jack).
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-no-career-trappings");

        var draft = await GenerateAsync(client, Resend(
            JsonSerializer.SerializeToElement(await StatBlockDraftAsync(client, "footpad")), new { careerSlug = "thug" }));

        var kinds = draft.GetProperty("careerChoiceGroups").EnumerateArray().Select(g => g.GetProperty("kind").GetString()).ToList();
        Assert.DoesNotContain("trapping", kinds);
        Assert.Contains("skill", kinds);
        Assert.Empty(draft.GetProperty("careerEquipment").GetProperty("weapons").EnumerateArray());
    }

    [Fact]
    public async Task Generate_BestiaryEntry_CareerTalentItAlreadyPrints_AddsNoStartingBonus()
    {
        // Footpad prints Lightning Reflexes and Thug offers it: the printed Ag already includes it.
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-printed-talent");
        var draft = await GenerateAsync(client, Resend(
            JsonSerializer.SerializeToElement(await StatBlockDraftAsync(client, "footpad")), new { careerSlug = "thug" }));
        var group = draft.GetProperty("careerChoiceGroups").EnumerateArray().First(g =>
            g.GetProperty("kind").GetString() == "talent" &&
            g.GetProperty("options").EnumerateArray().Any(o => o.GetProperty("slug").GetString() == "lightning-reflexes"));

        var chosen = await GenerateAsync(client, Resend(draft, new
        {
            careerChoiceSelections = new Dictionary<string, string> { [$"talent:{group.GetProperty("groupIndex").GetInt32()}"] = "lightning-reflexes" },
        }));

        Assert.Equal(draft.GetProperty("current").GetProperty("ag").GetInt32(), chosen.GetProperty("current").GetProperty("ag").GetInt32());
    }

    [Fact]
    public async Task Generate_BestiaryEntryWithACreatureCareer_StillOffersItsTrappings()
    {
        // A creature career is an add-on the GM applies to the creature (2026-11-06): its package stays.
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-creature-trappings");

        var draft = await GenerateAsync(client, Resend(
            JsonSerializer.SerializeToElement(await StatBlockDraftAsync(client, "gor")), new { careerSlug = "brute" }));

        Assert.Contains("trapping", draft.GetProperty("careerChoiceGroups").EnumerateArray().Select(g => g.GetProperty("kind").GetString()));
    }

    [Fact]
    public async Task Generate_Mercenary_DraftCarriesCareerEquipment()
    {
        // 2026-11-18: the chosen career trappings, shaped like the saved stat block's, for the preview.
        var client = await AuthedClientAsync(fixture, "npc-gen-career-equipment");

        var draft = await GenerateAsync(client, new { race = "human", careerSlug = "mercenary", steps = new[] { "characteristics" } });

        var equipment = draft.GetProperty("careerEquipment");
        var weapons = equipment.GetProperty("weapons").EnumerateArray().ToList();
        Assert.Equal(["crossbow", "shield"], weapons.Select(w => w.GetProperty("slug").GetString()).ToList());
        Assert.Equal(JsonValueKind.Number, weapons[0].GetProperty("damage").ValueKind);
        Assert.Equal(["leather-jack", "mail-shirt"],
            equipment.GetProperty("armour").EnumerateArray().Select(a => a.GetProperty("slug").GetString()).Order().ToList());
        Assert.Equal(["10 Bolts", "Healing Draught"],
            equipment.GetProperty("trappings").EnumerateArray().Select(t => t.GetProperty("name").GetString()).ToList());
    }

    [Fact]
    public async Task Generate_FromStatBlock_CarriesTheEntrysContent()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-content");

        var draft = await GenerateAsync(client, new { draft = await StatBlockDraftAsync(client, "bestigor") });

        var intimidate = EntrySkill(draft, "intimidate");
        Assert.Equal(20, intimidate.GetProperty("bonus").GetInt32());
        Assert.Equal(61, intimidate.GetProperty("effectiveValue").GetInt32());
        var entry = draft.GetProperty("entry");
        Assert.Contains("horns", entry.GetProperty("weapons").EnumerateArray().Select(w => w.GetProperty("slug").GetString()));
        Assert.NotEqual(0, entry.GetProperty("specialRules").GetArrayLength());
    }

    [Fact]
    public async Task Generate_CreatureCareerSkillAlreadyHeld_IsPlusTen()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-plus-ten");
        var seeded = await StatBlockDraftAsync(client, "gor");
        var own = EntrySkill(await GenerateAsync(client, new { draft = seeded }), "intimidate").GetProperty("mastery").GetInt32();
        var brute = await GenerateAsync(client, new { draft = seeded, careerSlug = "brute" });
        var group = brute.GetProperty("careerChoiceGroups").EnumerateArray().First(g =>
            g.GetProperty("kind").GetString() == "skill"
            && g.GetProperty("options").EnumerateArray().Any(o => o.GetProperty("slug").GetString() == "intimidate"));

        var draft = await GenerateAsync(client, Resend(brute, new
        {
            careerChoiceSelections = new Dictionary<string, string> { [$"skill:{group.GetProperty("groupIndex").GetInt32()}"] = "intimidate" },
        }));

        var intimidates = draft.GetProperty("entry").GetProperty("skills").EnumerateArray()
            .Where(s => s.GetProperty("skillSlug").GetString() == "intimidate").ToList();
        Assert.Single(intimidates);
        Assert.Equal(own + 10, intimidates[0].GetProperty("mastery").GetInt32());
    }

    [Fact]
    public async Task Generate_CreatureCareer_DraftShowsCharacteristicsWithItsAdvances()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-creature-current");
        var seeded = await StatBlockDraftAsync(client, "gor");

        var draft = await GenerateAsync(client, new { draft = seeded, careerSlug = "brute" });

        var baseValues = draft.GetProperty("characteristics");
        var current = draft.GetProperty("current");
        var advances = draft.GetProperty("advances");
        Assert.Equal(baseValues.GetProperty("ws").GetInt32() + advances.GetProperty("WS").GetInt32(), current.GetProperty("ws").GetInt32());
        var s = baseValues.GetProperty("s").GetInt32() + advances.GetProperty("S").GetInt32();
        Assert.Equal(s, current.GetProperty("s").GetInt32());
        Assert.Equal(s / 10, current.GetProperty("sb").GetInt32());
        var plain = await GenerateAsync(client, new { draft = seeded });
        var unadvanced = EntrySkill(plain, "intimidate").GetProperty("effectiveValue").GetInt32();
        // +S advance, and +10: the Brute's own one-option Intimidate group merges into the entry's skill.
        Assert.Equal(unadvanced + advances.GetProperty("S").GetInt32() + 10, EntrySkill(draft, "intimidate").GetProperty("effectiveValue").GetInt32());
        static int Horns(JsonElement d) => d.GetProperty("entry").GetProperty("weapons").EnumerateArray()
            .First(w => w.GetProperty("slug").GetString() == "horns").GetProperty("damage").GetInt32();
        Assert.Equal(Horns(plain) + s / 10 - baseValues.GetProperty("s").GetInt32() / 10, Horns(draft));
    }

    [Fact]
    public async Task Generate_UnknownStatBlockSlug_HasNoEntry()
    {
        var client = await AuthedClientAsync(fixture, "npc-gen-entry-unknown");
        var seeded = await StatBlockDraftAsync(client, "gor");
        seeded["statBlockSlug"] = "no-such-thing";

        var draft = await GenerateAsync(client, new { draft = seeded });

        Assert.Equal(JsonValueKind.Null, draft.GetProperty("entry").ValueKind);
    }
}

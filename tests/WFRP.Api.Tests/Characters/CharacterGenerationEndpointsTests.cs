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

/// <summary>Covers story 23's I/O &amp; Edge-Case Matrix rows for <c>POST /api/characters/generate</c>
/// -- the PC-only "from scratch" path, mirroring the fixture idiom
/// <see cref="Npcs.NpcGenerationEndpointsTests"/> established for its NPC counterpart.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterGenerationEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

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

        var response = await client.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task FirstGenerate_RollsStartingGc_AndCarriesTheKit()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-money-first");

        var response = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male" });
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.InRange(body.GetProperty("startingGc").GetInt32(), 2, 20);
        var kit = body.GetProperty("startingKit").EnumerateArray().ToList();
        Assert.Equal(8, kit.Count);
        Assert.Equal("weapon", kit[0].GetProperty("kind").GetString());
        Assert.Equal("dagger", kit[0].GetProperty("slug").GetString());
        Assert.Equal("Dagger", kit[0].GetProperty("name").GetString());
        Assert.Equal(1, kit[0].GetProperty("quantity").GetInt32());
        Assert.Equal("text", kit[^1].GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, kit[^1].GetProperty("slug").ValueKind);
        Assert.Equal("Common clothing (shirt, breeches, worn boots)", kit[^1].GetProperty("name").GetString());
    }

    [Fact]
    public async Task DraftWithStartingGc_KeepsIt_UnlessMoneyStepRequested()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-money-keep");
        var seed = await (await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male" }))
            .Content.ReadFromJsonAsync<JsonObject>();
        seed!["startingGc"] = 7;

        var kept = await (await client.PostAsJsonAsync("/api/characters/generate", new { draft = seed, steps = new[] { "characteristics" } }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(7, kept.GetProperty("startingGc").GetInt32());

        var differed = false;
        for (var i = 0; i < 20 && !differed; i++)
        {
            var rerolled = await (await client.PostAsJsonAsync("/api/characters/generate", new { draft = seed, steps = new[] { "money" } }))
                .Content.ReadFromJsonAsync<JsonElement>();
            var gc = rerolled.GetProperty("startingGc").GetInt32();
            Assert.InRange(gc, 2, 20);
            differed = gc != 7;
        }
        Assert.True(differed);
    }

    [Fact]
    public async Task RandomiseAll_RollsMoney()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-money-all");
        var seed = await (await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male" }))
            .Content.ReadFromJsonAsync<JsonObject>();
        seed!["startingGc"] = 7;

        var body = await (await client.PostAsJsonAsync("/api/characters/generate", new { draft = seed, randomiseAll = true }))
            .Content.ReadFromJsonAsync<JsonElement>();

        Assert.InRange(body.GetProperty("startingGc").GetInt32(), 2, 20);
        Assert.Equal(8, body.GetProperty("startingKit").GetArrayLength());
    }

    [Fact]
    public async Task Generate_Draft_CarriesProfileRows()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-profile-rows");
        var seed = await (await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male", race = "human", careerSlug = "outlaw", steps = new[] { "characteristics" } }))
            .Content.ReadFromJsonAsync<JsonObject>();
        seed!["freeAdvanceKey"] = "Int";
        seed["advances"] = new JsonObject { ["Int"] = 5 };

        var response = await client.PostAsJsonAsync("/api/characters/generate", new { draft = seed });
        response.EnsureSuccessStatusCode();
        var rows = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("profile").EnumerateArray().ToList();

        Assert.Equal(16, rows.Count);
        var intRow = rows.Single(r => r.GetProperty("key").GetString() == "Int");
        Assert.Equal(5, intRow.GetProperty("advance").GetInt32());
        Assert.Equal(5, intRow.GetProperty("taken").GetInt32());
        Assert.Equal(intRow.GetProperty("starting").GetInt32() + 5, intRow.GetProperty("current").GetInt32());
        var ws = rows.Single(r => r.GetProperty("key").GetString() == "WS");
        Assert.Equal(10, ws.GetProperty("advance").GetInt32());
        Assert.Equal(0, ws.GetProperty("taken").GetInt32());
    }

    [Fact]
    public async Task PcDraft_Current_IncludesTalentBonusesAndFreeAdvance()
    {
        // 2026-11-17: the PC draft gets a current profile -- roll + Starting Profile talents + the Free Advance.
        var bonus = new Dictionary<string, (string Key, int Value)>
        {
            ["coolheaded"] = ("wp", 5), ["fleet-footed"] = ("m", 1), ["hardy"] = ("w", 1), ["lightning-reflexes"] = ("ag", 5),
            ["marksman"] = ("bs", 5), ["savvy"] = ("int", 5), ["suave"] = ("fel", 5), ["very-resilient"] = ("t", 5),
            ["very-strong"] = ("s", 5), ["warrior-born"] = ("ws", 5),
        };
        var client = await AuthedClientAsync(fixture, "char-gen-current");

        var rolledDraft = await (await client.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true }))
            .Content.ReadFromJsonAsync<JsonObject>();
        rolledDraft!["randomTalents"] = new JsonArray("savvy"); // a talent from the ten, whatever was rolled
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { draft = rolledDraft });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("savvy", draft.GetProperty("randomTalents").EnumerateArray().Select(t => t.GetString()));

        // Racial, random and chosen career talents all count (a random career can offer Very Strong).
        var held = draft.GetProperty("randomTalents").EnumerateArray().Select(t => t.GetString()!)
            .Concat(draft.GetProperty("racialTalents").EnumerateArray().Select(t => t.GetProperty("talentSlug").GetString()!))
            .Concat(draft.GetProperty("careerChoiceGroups").EnumerateArray()
                .Where(g => g.GetProperty("kind").GetString() == "talent" && g.GetProperty("chosenSlug").ValueKind == JsonValueKind.String)
                .Select(g => g.GetProperty("chosenSlug").GetString()!))
            .Distinct().Where(bonus.ContainsKey).Select(t => bonus[t]).ToList();
        var advances = draft.GetProperty("advances").EnumerateObject().ToDictionary(p => p.Name.ToLowerInvariant(), p => p.Value.GetInt32());
        var rolled = draft.GetProperty("characteristics");
        var current = draft.GetProperty("current");
        foreach (var key in new[] { "ws", "bs", "s", "t", "ag", "int", "wp", "fel", "w", "m" })
        {
            var expected = rolled.GetProperty(key).GetInt32() + advances.GetValueOrDefault(key) + held.Where(b => b.Key == key).Sum(b => b.Value);
            Assert.Equal(expected, current.GetProperty(key).GetInt32());
        }
    }

    [Fact]
    public async Task RandomiseAll_FromScratch_ProducesALegalPcDraft_WithFreeAdvanceAvailable()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-randomise-all");

        var response = await client.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.False(string.IsNullOrEmpty(draft.GetProperty("sex").GetString()));
        Assert.False(string.IsNullOrEmpty(draft.GetProperty("race").GetString()));

        var characteristics = draft.GetProperty("characteristics");
        Assert.True(characteristics.GetProperty("ws").GetInt32() > 0);
        Assert.True(characteristics.GetProperty("w").GetInt32() > 0);

        Assert.False(string.IsNullOrEmpty(draft.GetProperty("careerSlug").GetString()));

        // Free Advance is granted within the starting career's scheme (this story's own I/O row).
        Assert.False(string.IsNullOrEmpty(draft.GetProperty("freeAdvanceKey").GetString()));
        Assert.True(draft.GetProperty("advances").EnumerateObject().Any());

        // This draft is structurally PC-only: no vampire/advanceCount field exists on the wire
        // shape at all (never generalised from the NPC draft, this story's own "Never" rule).
        Assert.False(draft.TryGetProperty("vampire", out _));
        Assert.False(draft.TryGetProperty("advanceCount", out _));

        // Every choice group has an opinion (chosen or genuinely left open), never invented.
        foreach (var group in draft.GetProperty("careerChoiceGroups").EnumerateArray())
        {
            Assert.True(group.TryGetProperty("chosenSlug", out _));
        }
    }

    [Fact]
    public async Task RandomiseAll_CarriesRuleTexts_ForRandomTalentsAndEveryCareerChoiceOption()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-rule-texts");

        var draft = await (await client.PostAsJsonAsync("/api/characters/generate", new { randomiseAll = true }))
            .Content.ReadFromJsonAsync<JsonElement>();

        var ruleTexts = draft.GetProperty("ruleTexts");
        foreach (var slug in draft.GetProperty("randomTalents").EnumerateArray())
        {
            Assert.False(string.IsNullOrEmpty(ruleTexts.GetProperty($"talent:{slug.GetString()}").GetProperty("description").GetString()));
        }
        var skillOptions = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Where(g => g.GetProperty("kind").GetString() == "skill")
            .SelectMany(g => g.GetProperty("options").EnumerateArray())
            .Select(o => o.GetProperty("slug").GetString())
            .ToList();
        Assert.NotEmpty(skillOptions);
        Assert.All(skillOptions, slug => Assert.True(ruleTexts.TryGetProperty($"skill:{slug}", out _), slug));
    }

    [Fact]
    public async Task SavePcWithUnresolvedChoiceGroup_PersistsThroughTheUnchangedPipeline_WithNoUnresolvedDataWritten()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-save-unresolved");

        // Seed sex + race + career without rolling careerChoices -- leaves every group unresolved.
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "female", race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(draft.GetProperty("unresolvedGroupCount").GetInt32() > 0);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var document = ToCharacterDocument(draft, "Test PC");

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
        {
            Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("X-XSRF-TOKEN", token);
        var saveResponse = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Created, saveResponse.StatusCode);
        var saved = await saveResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pc", saved.GetProperty("document").GetProperty("kind").GetString());
        // Unresolved groups contribute nothing to skills/talents -- never blocks, never invents.
        Assert.DoesNotContain(saved.GetProperty("document").GetProperty("skills").EnumerateArray(),
            s => s.GetProperty("source").GetString() == "career:outlaw");
    }

    [Fact]
    public async Task UnknownRace_Returns400_NeverA500()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-unknown-race");

        var response = await client.PostAsJsonAsync("/api/characters/generate", new { race = "not-a-real-race" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unknown_race", error.GetProperty("code").GetString());
    }

    /// <summary>Minimal draft -> `character.v2` mapper for this test file only -- the frontend's
    /// `characterDraftAdapter.ts` is the real one; this just needs enough of the shape to exercise
    /// the write pipeline. Built as an explicit <see cref="JsonObject"/> (not an anonymous C#
    /// object) so the wire casing (`WS`, not `ws`) is exact, the same precedent every other test
    /// file's `ValidCharacter()` helper already follows.</summary>
    private static JsonObject ToCharacterDocument(JsonElement draft, string name)
    {
        var c = draft.GetProperty("characteristics");
        JsonNode? Get(string key) => c.GetProperty(key).ValueKind == JsonValueKind.Null ? null : c.GetProperty(key).GetInt32();

        var skills = new JsonArray([.. draft.GetProperty("racialSkills").EnumerateArray().Select(s => (JsonNode)new JsonObject
        {
            ["skillSlug"] = s.GetProperty("skillSlug").GetString(),
            ["spec"] = null,
            ["mastery"] = s.GetProperty("mastery").GetInt32(),
            ["source"] = s.GetProperty("source").GetString(),
        })]);

        var talents = new JsonArray([.. draft.GetProperty("racialTalents").EnumerateArray().Select(t => (JsonNode)new JsonObject
        {
            ["talentSlug"] = t.GetProperty("talentSlug").GetString(),
            ["times"] = t.GetProperty("times").GetInt32(),
            ["source"] = t.GetProperty("source").GetString(),
        })]);

        int GetInt(string key) => c.GetProperty(key).ValueKind == JsonValueKind.Null ? 0 : c.GetProperty(key).GetInt32();
        var careerSlug = draft.GetProperty("careerSlug").ValueKind == JsonValueKind.Null ? null : draft.GetProperty("careerSlug").GetString();
        var advances = new JsonObject([.. draft.GetProperty("advances").EnumerateObject()
            .Select(p => new KeyValuePair<string, JsonNode?>(p.Name, p.Value.GetInt32()))]);
        var advancesForHistory = new JsonObject([.. draft.GetProperty("advances").EnumerateObject()
            .Select(p => new KeyValuePair<string, JsonNode?>(p.Name, p.Value.GetInt32()))]);
        var freeAdvance = draft.GetProperty("freeAdvanceKey").ValueKind == JsonValueKind.Null ? null : draft.GetProperty("freeAdvanceKey").GetString();

        return new JsonObject
        {
            ["schemaVersion"] = 4,
            ["name"] = name,
            ["kind"] = "pc",
            ["race"] = draft.GetProperty("race").GetString(),
            ["sex"] = draft.GetProperty("sex").GetString(),
            ["books"] = new JsonArray("WFRPCore"),
            ["baseCharacteristics"] = new JsonObject
            {
                ["WS"] = Get("ws"), ["BS"] = Get("bs"), ["S"] = Get("s"), ["T"] = Get("t"), ["Ag"] = Get("ag"), ["Int"] = Get("int"),
                ["WP"] = Get("wp"), ["Fel"] = Get("fel"), ["A"] = Get("a"), ["W"] = Get("w"), ["M"] = Get("m"), ["Mag"] = Get("mag"),
                ["IP"] = Get("ip"), ["FP"] = Get("fp"),
            },
            ["advances"] = advances,
            ["careerHistory"] = careerSlug is null
                ? new JsonArray()
                : new JsonArray(new JsonObject { ["careerSlug"] = careerSlug, ["completed"] = false, ["advancesTaken"] = advancesForHistory, ["purchases"] = new JsonArray() }),
            ["freeAdvance"] = freeAdvance,
            ["skills"] = skills,
            ["talents"] = talents,
            ["equipment"] = new JsonObject
            {
                ["weapons"] = new JsonArray(), ["armour"] = new JsonArray(), ["trappings"] = new JsonArray(),
                ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 },
            },
            ["spells"] = new JsonArray(),
            ["vampire"] = null,
            ["insanities"] = new JsonArray(),
            ["injuries"] = new JsonArray(),
            ["state"] = new JsonObject { ["wounds"] = GetInt("w"), ["insanity"] = 0, ["fate"] = GetInt("fp"), ["fortune"] = GetInt("fp") },
            ["xp"] = new JsonObject { ["total"] = 0, ["spent"] = 0 },
            ["notes"] = "",
            ["shallyaMercyUsed"] = draft.GetProperty("shallyaMercyUsed").GetBoolean(),
            ["statBlockSlug"] = null,
        };
    }

    [Fact]
    public async Task TwoSequentialPicks_OnDifferentGroups_BothStayChosen()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-two-picks");
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "female", race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var groups = draft.GetProperty("careerChoiceGroups").EnumerateArray().Where(g => g.GetProperty("options").GetArrayLength() > 1).ToArray();
        Assert.True(groups.Length >= 2);
        static string Key(JsonElement g) => $"{g.GetProperty("kind").GetString()}:{g.GetProperty("groupIndex").GetInt32()}";
        static string Option(JsonElement g, int i)
        {
            var o = g.GetProperty("options")[i];
            var slug = o.GetProperty("slug").GetString()!;
            return o.GetProperty("specialisation").GetString() is { } spec ? $"{slug}:{spec.ToLowerInvariant()}" : slug;
        }
        async Task<JsonElement> Pick(JsonElement d, JsonElement g, string slug)
        {
            var r = await client.PostAsJsonAsync("/api/characters/generate", new
            {
                draft = JsonSerializer.Deserialize<object>(d.GetRawText()),
                careerChoiceSelections = new Dictionary<string, string> { [Key(g)] = slug },
            });
            r.EnsureSuccessStatusCode();
            return await r.Content.ReadFromJsonAsync<JsonElement>();
        }
        string? Chosen(JsonElement d, JsonElement g) => d.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(x => Key(x) == Key(g)).GetProperty("chosenSlug").GetString();

        var afterA = await Pick(draft, groups[0], Option(groups[0], 0));
        var afterB = await Pick(afterA, groups[1], Option(groups[1], 1));

        Assert.Equal(Option(groups[0], 0), Chosen(afterB, groups[0]));
        Assert.Equal(Option(groups[1], 1), Chosen(afterB, groups[1]));
    }

    [Fact]
    public async Task ChangingRace_MarksEveryStaleStepWithTheOneMessage()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-race-stale-message");
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "female", race = "human", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();

        var response = await client.PostAsJsonAsync("/api/characters/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            race = "dwarf",
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        var reasons = updated.GetProperty("staleReasons").EnumerateObject().ToList();
        Assert.NotEmpty(reasons);
        Assert.All(reasons, r => Assert.Equal("Choice Invalid due to Changes Re-roll or Reselect", r.Value.GetString()));
        Assert.DoesNotContain("randomTalents", updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
        Assert.Empty(updated.GetProperty("randomTalents").EnumerateArray());
    }

    [Fact]
    public async Task ChangingRace_ThenRandomiseRandomTalents_RollsFresh()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-race-then-talents");
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "female", race = "dwarf", careerSlug = "outlaw" });
        seed.EnsureSuccessStatusCode();
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();

        var response = await client.PostAsJsonAsync("/api/characters/generate", new
        {
            draft = JsonSerializer.Deserialize<object>(draft.GetRawText()),
            race = "human",
            steps = new[] { "race", "randomTalents" },
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.NotEmpty(updated.GetProperty("randomTalents").EnumerateArray());
        Assert.DoesNotContain("randomTalents", updated.GetProperty("staleSteps").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public async Task Draft_ChosenSkill_CarriesItsBonus()
    {
        var client = await AuthedClientAsync(fixture, "char-gen-chosen-bonus");
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "female", race = "human", careerSlug = "outlaw", steps = new[] { "characteristics", "randomTalents" } });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        var talents = draft.GetProperty("randomTalents").EnumerateArray().Select(t => t.GetString())
            .Concat(draft.GetProperty("racialTalents").EnumerateArray().Select(t => t.GetProperty("talentSlug").GetString()));
        var expected = talents.Contains("keen-senses") ? 20 : 0;

        var perception = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(g => g.GetProperty("kind").GetString() == "skill" && g.GetProperty("chosenSlug").GetString() == "perception");
        Assert.Equal(expected, perception.GetProperty("chosenBonus").GetInt32());
    }

    private static async Task<JsonElement> ErrorOf(HttpResponseMessage r)
    {
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        return await r.Content.ReadFromJsonAsync<JsonElement>();
    }

    [Fact]
    public async Task Options_ReturnsSexesRacesAndRaceStartingCareers()
    {
        var client = await AuthedClientAsync(fixture, "char-opts-ok");
        var response = await client.GetAsync("/api/characters/options?race=human");
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(["male", "female"], body.GetProperty("sexes").EnumerateArray().Select(s => s.GetString()));
        Assert.Contains("wood-elf", body.GetProperty("races").EnumerateArray().Select(s => s.GetString()));
        var careers = body.GetProperty("startingCareers").EnumerateArray().Select(c => c.GetProperty("slug").GetString()).ToList();
        Assert.NotEmpty(careers);
        Assert.Contains("outlaw", careers);
        Assert.DoesNotContain("outlaw-chief", careers);
        Assert.False(body.TryGetProperty("otherCareers", out _));
        Assert.False(body.TryGetProperty("creatureCareers", out _));
    }

    [Theory]
    [InlineData("?race=dwarf", 0)]
    [InlineData("?race=wood-elf", 0)]
    [InlineData("?race=halfling", 1)]
    [InlineData("?race=human", 2)]
    [InlineData("", null)]
    public async Task Options_CarryRandomTalentCount_FromTheRulesCore(string query, int? expected)
    {
        var client = await AuthedClientAsync(fixture, "char-opts-count");
        var body = await client.GetFromJsonAsync<JsonElement>("/api/characters/options" + query);
        var count = body.GetProperty("randomTalentCount");
        if (expected is null) Assert.Equal(JsonValueKind.Null, count.ValueKind);
        else Assert.Equal(expected, count.GetInt32());
    }

    [Fact]
    public async Task Options_UnknownRace_400()
    {
        var client = await AuthedClientAsync(fixture, "char-opts-bad");
        var err = await ErrorOf(await client.GetAsync("/api/characters/options?race=orc"));
        Assert.Equal("unknown_race", err.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Generate_PicksStartingCareer_ForRace_Ok()
    {
        var client = await AuthedClientAsync(fixture, "char-career-ok");
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male", race = "human", careerSlug = "outlaw" });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("outlaw", draft.GetProperty("careerSlug").GetString());
    }

    [Fact]
    public async Task Generate_PcCareerChoices_OfferTrappingGroups()
    {
        // 2026-11-17: a PC's starting career offers its trappings too (Outlaw: bow, jerkin, shield).
        var client = await AuthedClientAsync(fixture, "char-career-trappings");
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { sex = "male", race = "human", careerSlug = "outlaw" });
        response.EnsureSuccessStatusCode();
        var draft = await response.Content.ReadFromJsonAsync<JsonElement>();

        var options = draft.GetProperty("careerChoiceGroups").EnumerateArray()
            .Where(g => g.GetProperty("kind").GetString() == "trapping")
            .Select(g => g.GetProperty("options")[0]).ToList();
        Assert.Equal(["text:Bow with 10 Arrows", "text:Light Armour (Leather Jerkin)", "text:Shield"],
            options.Select(o => o.GetProperty("slug").GetString()).ToList());
        var bow = options[0];
        Assert.Equal("bow", Assert.Single(bow.GetProperty("items").EnumerateArray()).GetProperty("slug").GetString());
        Assert.Equal("10 Arrows", bow.GetProperty("remainder").GetString());
    }

    [Fact]
    public async Task Generate_PcDraft_CarriesCareerEquipment()
    {
        // 2026-11-18: the preview shows the chosen career trappings (Outlaw: bow, jerkin, shield, "10 Arrows").
        var client = await AuthedClientAsync(fixture, "char-career-equipment");
        var response = await client.PostAsJsonAsync("/api/characters/generate",
            new { sex = "male", race = "human", careerSlug = "outlaw", steps = new[] { "characteristics" } });
        response.EnsureSuccessStatusCode();
        var equipment = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("careerEquipment");

        Assert.Equal(["bow", "shield"], equipment.GetProperty("weapons").EnumerateArray().Select(w => w.GetProperty("slug").GetString()).ToList());
        Assert.Equal(["leather-jerkin"], equipment.GetProperty("armour").EnumerateArray().Select(a => a.GetProperty("slug").GetString()).ToList());
        Assert.Equal(["10 Arrows"], equipment.GetProperty("trappings").EnumerateArray().Select(t => t.GetProperty("name").GetString()).ToList());
    }

    [Fact]
    public async Task Generate_NonStartingBasicCareer_400_career_not_starting()
    {
        var client = await AuthedClientAsync(fixture, "char-career-notstarting");
        var err = await ErrorOf(await client.PostAsJsonAsync("/api/characters/generate", new { race = "wood-elf", careerSlug = "outlaw-chief" }));
        Assert.Equal("career_not_starting", err.GetProperty("code").GetString());
        Assert.Equal("careerSlug", err.GetProperty("field").GetString());
        Assert.Contains("Wood Elf", err.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Generate_CreatureCareerSlug_400()
    {
        var client = await AuthedClientAsync(fixture, "char-career-creature");
        var err = await ErrorOf(await client.PostAsJsonAsync("/api/characters/generate", new { race = "human", careerSlug = "brute" }));
        Assert.Equal("careerSlug", err.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Generate_RaceAndCareerInOneRequest_ValidatesAgainstNewRace()
    {
        var client = await AuthedClientAsync(fixture, "char-career-newrace");
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { race = "human" });
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        // Troll Slayer is on the Dwarf Table 2-5 column only: valid against the new race, not the old one.
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { draft, race = "dwarf", careerSlug = "troll-slayer" });
        response.EnsureSuccessStatusCode();
        var next = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("troll-slayer", next.GetProperty("careerSlug").GetString());
        var err = await ErrorOf(await client.PostAsJsonAsync("/api/characters/generate", new { draft, careerSlug = "troll-slayer" }));
        Assert.Equal("career_not_starting", err.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Generate_CareerWithoutRace_400_career_needs_race()
    {
        var client = await AuthedClientAsync(fixture, "char-career-norace");
        var err = await ErrorOf(await client.PostAsJsonAsync("/api/characters/generate", new { careerSlug = "outlaw" }));
        Assert.Equal("career_needs_race", err.GetProperty("code").GetString());
        Assert.Equal("careerSlug", err.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Generate_RaceChangeAfterPickedCareer_MarksCareerStale_NotError()
    {
        var client = await AuthedClientAsync(fixture, "char-career-racechange");
        var seed = await client.PostAsJsonAsync("/api/characters/generate", new { race = "human", steps = new[] { "career" } });
        var draft = await seed.Content.ReadFromJsonAsync<JsonElement>();
        var response = await client.PostAsJsonAsync("/api/characters/generate", new { draft, race = "dwarf" });
        response.EnsureSuccessStatusCode();
        var next = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Choice Invalid due to Changes Re-roll or Reselect", next.GetProperty("staleReasons").GetProperty("career").GetString());
        Assert.Contains("career", next.GetProperty("staleSteps").EnumerateArray().Select(s => s.GetString()));
        Assert.NotEqual(JsonValueKind.Null, draft.GetProperty("rolledCareerSlug").ValueKind);
        Assert.Equal(JsonValueKind.Null, next.GetProperty("rolledCareerSlug").ValueKind);
    }
}

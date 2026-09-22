using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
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
            careerChoiceSelections = new Dictionary<string, string> { ["skill:0"] = "common-knowledge" },
        });
        response.EnsureSuccessStatusCode();
        var updated = await response.Content.ReadFromJsonAsync<JsonElement>();

        var skillGroup0 = updated.GetProperty("careerChoiceGroups").EnumerateArray()
            .Single(g => g.GetProperty("kind").GetString() == "skill" && g.GetProperty("groupIndex").GetInt32() == 0);
        Assert.Equal("common-knowledge", skillGroup0.GetProperty("chosenSlug").GetString());
        Assert.Equal(before - 1, updated.GetProperty("unresolvedGroupCount").GetInt32());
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

        Assert.Equal(2, migrated.GetProperty("schemaVersion").GetInt32());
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
        Assert.Equal(2, nowV2.SchemaVersion);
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
}

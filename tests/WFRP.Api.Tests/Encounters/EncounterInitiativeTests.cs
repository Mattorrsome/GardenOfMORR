using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using WFRP.Rules.Dice;
using Xunit;
using static WFRP.Api.Tests.Encounters.EncounterEndpointsTests;

namespace WFRP.Api.Tests.Encounters;

/// <summary>
/// Encounter redesign slice 1: mode, start, set-initiative and Fortune-initiative routes. The seeded
/// `bandit` stat block has Ag 35; characters are built with a chosen Ag. Every d10 is preset per test
/// (no ties are set up, so no roll-off dice are consumed).
/// </summary>
[Collection(PostgresCollection.Name)]
public class EncounterInitiativeTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;
    private WebApplicationFactory<Program> _app = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString);
    }

    public async Task DisposeAsync()
    {
        if (_app is not null)
        {
            await _app.DisposeAsync();
        }

        await _factory.DisposeAsync();
    }

    // ---- POST /mode -------------------------------------------------------------------------------

    [Fact]
    public async Task EnterRun_Setup_RollsStatBlocksNpcsAndPcs_WhenSettingOff()
    {
        Dice(5, 3, 9); // bandit 35+5=40, NPC 40+3=43, PC 30+9=39
        var (client, ids) = await SignInWithCharactersAsync("run-off",
            Character("Villain", ag: 40, kind: "npc"), Character("Hero", ag: 30));
        var id = await EncounterWith(client, Bandit, CharacterRef(ids[0]), CharacterRef(ids[1]));

        var doc = (await Mode(client, id, "run")).GetProperty("document");

        Assert.Equal("run", doc.GetProperty("mode").GetString());
        Assert.Equal(["c2", "c1", "c3"], Ids(doc));
        Assert.Equal([43, 40, 39], Initiatives(doc));
    }

    [Fact]
    public async Task EnterRun_Setup_LeavesPcNull_WhenSettingOn()
    {
        Dice(5, 3);
        var (client, ids) = await SignInWithCharactersAsync("run-on",
            Character("Villain", ag: 40, kind: "npc"), Character("Hero", ag: 30));
        await PlayersRollTheirOwn(client);
        var id = await EncounterWith(client, Bandit, CharacterRef(ids[0]), CharacterRef(ids[1]));

        var doc = (await Mode(client, id, "run")).GetProperty("document");

        Assert.Equal(["c2", "c1", "c3"], Ids(doc));
        Assert.Equal([43, 40, null], Initiatives(doc));
    }

    [Fact]
    public async Task EnterRun_LogsEachRoll()
    {
        Dice(7);
        var client = await SignInAsync("run-log");
        var id = await EncounterWith(client, Bandit);

        var log = (await Mode(client, id, "run")).GetProperty("document").GetProperty("log");

        var line = Assert.Single(log.EnumerateArray());
        Assert.Equal("Bandit initiative: Ag 35 + 7 = 42", line.GetProperty("text").GetString());
        Assert.Equal("rolled", line.GetProperty("source").GetString());
    }

    [Fact]
    public async Task EnterRun_Combat_NewPcWithoutValue_Is400InitiativeRequired_NothingSaved()
    {
        Dice(5);
        var (client, ids) = await SignInWithCharactersAsync("run-combat-missing", Character("Hero"));
        await PlayersRollTheirOwn(client);
        var id = await EncounterWith(client, Bandit);
        await Mode(client, id, "run");
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null);
        await Mode(client, id, "edit");
        await AddCombatant(client, id, CharacterRef(ids[0]));
        var before = (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText();

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/mode", new { mode = "run" }, HttpStatusCode.BadRequest);

        Assert.Equal("initiative_required", error.GetProperty("code").GetString());
        Assert.Equal("c2", error.GetProperty("field").GetString());
        Assert.Equal(before, (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText());
    }

    [Fact]
    public async Task EnterRun_Combat_NewPcWithSuppliedValue_SlotsInWithoutMovingTurn()
    {
        Dice(5, 3); // c1 40, c2 38
        var (client, ids) = await SignInWithCharactersAsync("run-combat-supplied", Character("Hero"));
        await PlayersRollTheirOwn(client);
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");
        var started = Doc(await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null));
        started["mode"] = "edit";
        started["activeIndex"] = 1; // c2's turn
        await Put(client, id, started);
        await AddCombatant(client, id, CharacterRef(ids[0])); // c3, unset

        var doc = (await Mode(client, id, "run", new Dictionary<string, int> { ["c3"] = 45 })).GetProperty("document");

        Assert.Equal(["c3", "c1", "c2"], Ids(doc));
        Assert.Equal(2, doc.GetProperty("activeIndex").GetInt32()); // still c2
        Assert.Equal("combat", doc.GetProperty("phase").GetString());
    }

    [Fact]
    public async Task EnterEdit_ChangesOnlyMode()
    {
        Dice(5, 3);
        var client = await SignInAsync("edit-only");
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");
        var started = Doc(await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null));
        started["round"] = 3;
        started["activeIndex"] = 1;
        started["combatants"]![0]!["wounds"]!["current"] = 4;
        var before = Doc(await Put(client, id, started));

        var after = Doc(await Mode(client, id, "edit"));

        Assert.Equal("edit", after["mode"]!.GetValue<string>());
        after["mode"] = "run";
        Assert.True(JsonNode.DeepEquals(before, after), $"{before.ToJsonString()}\n{after.ToJsonString()}");
    }

    [Fact]
    public async Task SetModeRun_ManualEntryWithoutInitiative_IsNotRequired()
    {
        Dice(5);
        var client = await SignInAsync("run-manual-blank");
        var id = await EncounterWith(client, Bandit, new { @ref = new { type = "manual" }, label = "Ogre" });

        var doc = (await Mode(client, id, "run")).GetProperty("document");

        Assert.Equal(["c1", "c2"], Ids(doc));
        Assert.Null(Initiatives(doc)[1]);
    }

    [Fact]
    public async Task Start_ManualEntryBlankedByEndCombat_DoesNotBlock()
    {
        Dice(5);
        var client = await SignInAsync("start-manual-blank");
        var id = await EncounterWith(client, Bandit, new { @ref = new { type = "manual" }, label = "Ogre", initiative = 20 });
        await Mode(client, id, "run");
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null);
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/end", null);
        await Mode(client, id, "run", new Dictionary<string, int> { ["c1"] = 30 });

        var doc = (await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null)).GetProperty("document");

        Assert.Equal("combat", doc.GetProperty("phase").GetString());
        Assert.Equal(["c1", "c2"], Ids(doc));
    }
    // ---- POST /start ------------------------------------------------------------------------------

    [Fact]
    public async Task Start_WithNullInitiative_Is400()
    {
        Dice();
        var client = await SignInAsync("start-null");
        var id = await EncounterWith(client, Bandit);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/start", null, HttpStatusCode.BadRequest);

        Assert.Equal("initiative_required", error.GetProperty("code").GetString());
        Assert.Equal("c1", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Start_SetsCombatRound1Active0()
    {
        Dice(5, 3);
        var client = await SignInAsync("start-ok");
        var id = await EncounterWith(client, Bandit, Bandit);
        var ran = Doc(await Mode(client, id, "run"));
        ran["round"] = 3;
        ran["activeIndex"] = 1;
        await Put(client, id, ran);

        var doc = (await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null)).GetProperty("document");

        Assert.Equal("combat", doc.GetProperty("phase").GetString());
        Assert.Equal(1, doc.GetProperty("round").GetInt32());
        Assert.Equal(0, doc.GetProperty("activeIndex").GetInt32());
        var line = doc.GetProperty("log").EnumerateArray().Last();
        Assert.Equal("Round 1 begins", line.GetProperty("text").GetString());
        Assert.Equal("rolled", line.GetProperty("source").GetString());
    }

    [Fact]
    public async Task Start_Twice_Is400AlreadyStarted()
    {
        Dice(5);
        var client = await SignInAsync("start-twice");
        var id = await EncounterWith(client, Bandit);
        await Mode(client, id, "run");
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/start", null, HttpStatusCode.BadRequest);

        Assert.Equal("already_started", error.GetProperty("code").GetString());
    }

    // ---- POST /end --------------------------------------------------------------------------------

    [Fact]
    public async Task End_ResetsEveryCombatant_KeepsLabelsNotesLog()
    {
        Dice(5, 3);
        var client = await SignInAsync("end-ok");
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");
        var combat = Doc(await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null));
        combat["round"] = 3;
        var a = combat["combatants"]![0]!;
        a["wounds"] = new JsonObject { ["current"] = 0, ["max"] = 12 };
        a["conditions"] = new JsonArray("Prone");
        a["criticalValue"] = 4;
        a["initiative"] = 41;
        a["notes"] = "x";
        var before = Doc(await Put(client, id, combat));

        var doc = Doc(await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/end", null));

        Assert.Equal("edit", doc["mode"]!.GetValue<string>());
        Assert.Equal("setup", doc["phase"]!.GetValue<string>());
        Assert.Equal(1, doc["round"]!.GetValue<int>()); // schema floors round at 1
        Assert.Equal(0, doc["activeIndex"]!.GetValue<int>());
        foreach (var c in doc["combatants"]!.AsArray())
        {
            Assert.Equal(c!["wounds"]!["max"]!.GetValue<int>(), c["wounds"]!["current"]!.GetValue<int>());
            Assert.Empty(c["conditions"]!.AsArray());
            Assert.Equal(0, c["criticalValue"]!.GetValue<int>());
            Assert.Null(c["initiative"]);
        }

        var first = doc["combatants"]![0]!;
        var was = before["combatants"]![0]!;
        Assert.Equal(12, first["wounds"]!["current"]!.GetValue<int>());
        Assert.Equal("x", first["notes"]!.GetValue<string>());
        Assert.Equal(was["label"]!.GetValue<string>(), first["label"]!.GetValue<string>());
        Assert.True(JsonNode.DeepEquals(was["ref"], first["ref"]));
        var log = doc["log"]!.AsArray();
        Assert.Equal(before["log"]!.AsArray().Count + 1, log.Count);
        Assert.Equal("Combat ended after round 3. Combatants reset.", log.Last()!["text"]!.GetValue<string>());
    }

    [Fact]
    public async Task End_OutsideCombat_Is400NotInCombat()
    {
        Dice(5);
        var client = await SignInAsync("end-not-combat");
        var id = await EncounterWith(client, Bandit);
        var edit = (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText();

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/end", null, HttpStatusCode.BadRequest);
        Assert.Equal("not_in_combat", error.GetProperty("code").GetString());
        Assert.Equal(edit, (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText());

        await Mode(client, id, "run"); // run + setup
        var setup = (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText();
        error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/end", null, HttpStatusCode.BadRequest);
        Assert.Equal("not_in_combat", error.GetProperty("code").GetString());
        Assert.Equal(setup, (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText());
    }

    [Fact]
    public async Task End_OtherUsersEncounter_Is404()
    {
        Dice(5);
        var owner = await SignInAsync("end-owner");
        var id = await EncounterWith(owner, Bandit);
        await Mode(owner, id, "run");
        await SendOk(owner, HttpMethod.Post, $"/api/encounters/{id}/start", null);
        var other = await SignInAsync("end-other");

        var error = await SendError(other, HttpMethod.Post, $"/api/encounters/{id}/end", null, HttpStatusCode.NotFound);

        Assert.Equal("encounter_not_found", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task End_StaleIfMatch_Is409()
    {
        Dice(5);
        var client = await SignInAsync("end-stale");
        var id = await EncounterWith(client, Bandit);
        await Mode(client, id, "run");
        var stale = (await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null)).GetProperty("version").GetUInt32();
        await SetInitiative(client, id, "c1", 41); // moves the version on

        var response = await Send(client, HttpMethod.Post, $"/api/encounters/{id}/end", null, stale);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
    }

    // ---- PUT /combatants/{id}/initiative ----------------------------------------------------------

    [Fact]
    public async Task SetInitiative_ReSorts()
    {
        Dice(5, 3); // c1 40, c2 38
        var client = await SignInAsync("set-sort");
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");

        var doc = (await SetInitiative(client, id, "c2", 50)).GetProperty("document");

        Assert.Equal(["c2", "c1"], Ids(doc));
        Assert.Equal([50, 40], Initiatives(doc));
    }

    [Fact]
    public async Task SetInitiative_ActiveCombatantMoves_TurnFollowsIt()
    {
        Dice(5, 3);
        var client = await SignInAsync("set-follow");
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null); // c1 active

        var doc = (await SetInitiative(client, id, "c1", 10)).GetProperty("document");

        Assert.Equal(["c2", "c1"], Ids(doc));
        Assert.Equal(1, doc.GetProperty("activeIndex").GetInt32());
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(1000)]
    public async Task SetInitiative_OutOfRange_Is400(int value)
    {
        Dice();
        var client = await SignInAsync($"set-range-{value}");
        var id = await EncounterWith(client, Bandit);

        var error = await SendError(client, HttpMethod.Put, $"/api/encounters/{id}/combatants/c1/initiative",
            new { initiative = value }, HttpStatusCode.BadRequest);

        Assert.Equal("invalid_initiative", error.GetProperty("code").GetString());
    }

    // ---- POST /combatants/{id}/initiative/fortune -------------------------------------------------

    [Fact]
    public async Task FortuneInitiative_AddsD10AndReSorts()
    {
        Dice(5, 3, 9); // bandit 40, Hero 33, then Fortune +9 = 42
        var (client, ids) = await SignInWithCharactersAsync("fortune", Character("Hero"));
        var id = await EncounterWith(client, Bandit, CharacterRef(ids[0]));
        await Mode(client, id, "run");

        var doc = (await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/c2/initiative/fortune", null))
            .GetProperty("document");

        Assert.Equal(["c2", "c1"], Ids(doc));
        Assert.Equal([42, 40], Initiatives(doc));
        Assert.Equal("Hero spends Fortune: +9 initiative (33 → 42)",
            doc.GetProperty("log").EnumerateArray().Last().GetProperty("text").GetString());
    }

    [Fact]
    public async Task FortuneInitiative_StatBlock_Is400()
    {
        Dice(5);
        var client = await SignInAsync("fortune-statblock");
        var id = await EncounterWith(client, Bandit);
        await Mode(client, id, "run");

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/c1/initiative/fortune", null,
            HttpStatusCode.BadRequest);

        Assert.Equal("fortune_not_applicable", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task FortuneInitiative_PastMax_Is400InvalidInitiative_NothingSaved()
    {
        Dice(5, 9); // Hero 35, then Fortune +9 would be 1003
        var (client, ids) = await SignInWithCharactersAsync("fortune-max", Character("Hero"));
        var id = await EncounterWith(client, CharacterRef(ids[0]));
        await Mode(client, id, "run");
        var before = (await SetInitiative(client, id, "c1", 994)).GetProperty("document").GetRawText();

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants/c1/initiative/fortune", null,
            HttpStatusCode.BadRequest);

        Assert.Equal("invalid_initiative", error.GetProperty("code").GetString());
        Assert.Equal("initiative", error.GetProperty("field").GetString());
        Assert.Equal(before, (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText());
    }

    [Fact]
    public async Task EnterRun_UnknownSuppliedId_Is404WithItsField()
    {
        Dice();
        var client = await SignInAsync("run-unknown-id");
        var id = await EncounterWith(client, Bandit);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/mode",
            new { mode = "run", initiatives = new Dictionary<string, int> { ["c9"] = 30 } }, HttpStatusCode.NotFound);

        Assert.Equal("combatant_not_found", error.GetProperty("code").GetString());
        Assert.Equal("initiatives.c9", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task EnterRun_Combat_NpcRolledAheadOfActive_TurnStaysOnSameCombatant()
    {
        Dice(5, 3, 5); // c1 40, c2 38; then NPC 40+5=45
        var (client, ids) = await SignInWithCharactersAsync("run-combat-npc", Character("Villain", ag: 40, kind: "npc"));
        var id = await EncounterWith(client, Bandit, Bandit);
        await Mode(client, id, "run");
        var started = Doc(await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/start", null));
        started["mode"] = "edit";
        started["activeIndex"] = 1; // c2's turn
        await Put(client, id, started);
        await AddCombatant(client, id, CharacterRef(ids[0])); // c3, unset

        var doc = (await Mode(client, id, "run")).GetProperty("document");

        Assert.Equal(["c3", "c1", "c2"], Ids(doc));
        Assert.Equal([45, 40, 38], Initiatives(doc));
        Assert.Equal(2, doc.GetProperty("activeIndex").GetInt32()); // still c2
    }

    // ---- scoping and concurrency ------------------------------------------------------------------

    [Fact]
    public async Task InitiativeRoutes_OtherUsersEncounter_Is404()
    {
        Dice(5);
        var owner = await SignInAsync("scope-owner");
        var id = await EncounterWith(owner, Bandit);
        await Mode(owner, id, "run");
        var other = await SignInAsync("scope-other");

        foreach (var (method, url, body) in Routes(id))
        {
            var error = await SendError(other, method, url, body, HttpStatusCode.NotFound);
            Assert.Equal("encounter_not_found", error.GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task InitiativeRoutes_StaleIfMatch_Is409()
    {
        Dice(5, 3, 4); // bandit 40, Hero 33; the stale Fortune request still rolls before its save is refused
        var (client, ids) = await SignInWithCharactersAsync("stale", Character("Hero"));
        var id = await EncounterWith(client, Bandit, CharacterRef(ids[0]));
        var stale = (await Mode(client, id, "run")).GetProperty("version").GetUInt32();
        await SetInitiative(client, id, "c1", 41); // moves the version on

        foreach (var (method, url, body) in Routes(id))
        {
            var response = await Send(client, method, url, body, stale);
            Assert.True(response.StatusCode == HttpStatusCode.Conflict, $"{url}: {(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");
        }
    }

    // ---- plumbing ---------------------------------------------------------------------------------

    private static readonly object Bandit = new { @ref = new { type = "statblock", slug = "bandit" } };

    private static object CharacterRef(Guid id) => new { @ref = new { type = "character", id } };

    private static (HttpMethod, string, object?)[] Routes(Guid id) =>
    [
        (HttpMethod.Post, $"/api/encounters/{id}/mode", new { mode = "edit" }),
        (HttpMethod.Post, $"/api/encounters/{id}/start", null),
        (HttpMethod.Put, $"/api/encounters/{id}/combatants/c1/initiative", new { initiative = 20 }),
        (HttpMethod.Post, $"/api/encounters/{id}/combatants/c2/initiative/fortune", null),
    ];

    /// <summary>Every d10 the test will consume, in order; running out fails loudly.</summary>
    private void Dice(params int[] d10s) =>
        _app = _factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IDieSource>(new PresetDieSource(new NoMoreDice(), new Dictionary<int, IReadOnlyList<int>> { [10] = d10s }))));

    private sealed class NoMoreDice : IDieSource
    {
        public int Roll(int sides) => throw new InvalidOperationException($"The test supplied too few d{sides}s.");
    }

    private static Task<JsonElement> Mode(HttpClient client, Guid id, string mode, Dictionary<string, int>? initiatives = null) =>
        SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/mode", new { mode, initiatives });

    private static Task<JsonElement> SetInitiative(HttpClient client, Guid id, string combatantId, int initiative) =>
        SendOk(client, HttpMethod.Put, $"/api/encounters/{id}/combatants/{combatantId}/initiative", new { initiative });

    private static async Task PlayersRollTheirOwn(HttpClient client)
    {
        var response = await Send(client, HttpMethod.Put, "/api/settings/initiative", new { playersRollInitiative = true });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task<Guid> EncounterWith(HttpClient client, params object[] combatants)
    {
        var id = await CreateEncounter(client);
        foreach (var combatant in combatants)
        {
            await AddCombatant(client, id, combatant);
        }

        return id;
    }

    private static JsonObject Doc(JsonElement response) => JsonNode.Parse(response.GetProperty("document").GetRawText())!.AsObject();

    private static string[] Ids(JsonElement doc) =>
        [.. doc.GetProperty("combatants").EnumerateArray().Select(c => c.GetProperty("id").GetString()!)];

    private static int?[] Initiatives(JsonElement doc) =>
        [.. doc.GetProperty("combatants").EnumerateArray()
            .Select(c => c.GetProperty("initiative") is { ValueKind: JsonValueKind.Number } n ? n.GetInt32() : (int?)null)];

    private async Task<HttpClient> SignInAsync(string key)
    {
        var client = _app.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false,
        });
        using var scope = _app.Services.CreateScope();
        await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        return client;
    }

    private async Task<(HttpClient Client, Guid[] Ids)> SignInWithCharactersAsync(string key, params JsonObject[] documents)
    {
        var client = await SignInAsync(key);
        var ids = new List<Guid>();
        foreach (var document in documents)
        {
            ids.Add((await SendOk(client, HttpMethod.Post, "/api/characters", document, HttpStatusCode.Created)).GetProperty("id").GetGuid());
        }

        return (client, [.. ids]);
    }
}

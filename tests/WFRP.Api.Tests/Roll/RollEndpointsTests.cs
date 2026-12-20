using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Tests.Infrastructure;
using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Api.Tests.Roll;

/// <summary>Story 26 (CAP-14): the seven <c>/api/roll*</c> routes, driven by a scripted die source
/// so the four <c>Combat.md</c> worked examples replay exactly through HTTP.</summary>
[Collection(PostgresCollection.Name)]
public class RollEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    /// <summary>One queue for the whole factory; each test loads the dice it expects consumed.
    /// Exhaustion throws, so a test that consumes more dice than it scripted fails loudly.</summary>
    private sealed class ScriptedDice : IDieSource
    {
        public Queue<int> Rolls { get; } = new();

        public int Roll(int sides) => Rolls.Count > 0 ? Rolls.Dequeue() : throw new InvalidOperationException("ScriptedDice exhausted.");
    }

    private readonly ScriptedDice _dice = new();
    private ApiFactory _baseFactory = null!;

    private WebApplicationFactory<Program> _factory = null!;


    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _baseFactory = new ApiFactory(fixture.ConnectionString);
        _factory = _baseFactory.WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddScoped<IDieSource>(_ => _dice)));
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _baseFactory.DisposeAsync();
    }

    private void Dice(params int[] rolls)
    {
        _dice.Rolls.Clear();
        foreach (var r in rolls) _dice.Rolls.Enqueue(r);
    }

    // ---- POST /api/roll ---------------------------------------------------------------------

    [Fact]
    public async Task Expression_ShowsEveryDieAndTheTotal()
    {
        var client = await SignInAsync("expr");
        Dice(4, 6);

        var body = await PostOk(client, "/api/roll", new { expression = "2d10+30" });

        Assert.Equal([4, 6], Ints(body, "dice"));
        Assert.Equal(40, body.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Expression_GmSuppliedDice_UsedInsteadOfRolling()
    {
        var client = await SignInAsync("expr-gm");
        Dice();

        var body = await PostOk(client, "/api/roll", new { expression = "1d10", dice = new[] { 7 } });

        Assert.Equal(7, body.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task Expression_BadNotation_Is400InvalidExpression()
    {
        var client = await SignInAsync("expr-bad");

        await AssertError(client, "/api/roll", new { expression = "banana" }, HttpStatusCode.BadRequest, "invalid_expression");
    }

    [Fact]
    public async Task Test_ModifierApplied_SuppliedRollUsed()
    {
        var client = await SignInAsync("test");
        Dice();

        var body = await PostOk(client, "/api/roll", new { test = new { target = 42, modifier = -10 }, roll = 37 });

        Assert.Equal(37, body.GetProperty("roll").GetInt32());
        Assert.Equal(32, body.GetProperty("target").GetInt32());
        Assert.False(body.GetProperty("success").GetBoolean());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(101)]
    public async Task Test_SuppliedRollOutside1To100_Is400(int roll)
    {
        var client = await SignInAsync($"test-range-{roll}");

        await AssertError(client, "/api/roll", new { test = new { target = 42 }, roll }, HttpStatusCode.BadRequest, "invalid_die_value");
    }

    [Theory]
    [InlineData("WFRPCore:2-18", "female", 3, "Alexa")]
    [InlineData("WFRPCore:2-18", "male", 100, "Wolfgang")]
    [InlineData("WFRPCore:2-21", "male", 1, "Adam")]
    public async Task NameTables_RollAName(string code, string column, int roll, string expected)
    {
        var client = await SignInAsync($"names-{code[^3..]}-{column}-{roll}");

        var body = await PostOk(client, "/api/roll", new { tableCode = code, column, roll });

        Assert.Equal(expected, body.GetProperty("result").GetString());
    }

    [Theory]
    [InlineData(1, "Smelly Swamp")]
    [InlineData(100, "Mushroom Circle")]
    public async Task EncounterLocations_RollsANameWithNoColumn(int roll, string expected)
    {
        var client = await SignInAsync($"enc-loc-{roll}");

        var body = await PostOk(client, "/api/roll", new { tableCode = "WFRPCore:encounter-locations", roll });

        Assert.Equal(expected, body.GetProperty("result").GetString());
    }

    [Fact]
    public async Task Table_RollsTheTable_AndNamesTheRolledCode()
    {
        var client = await SignInAsync("table");
        Dice(50);

        var body = await PostOk(client, "/api/roll", new { tableCode = "WFRPCore:9-3" });

        Assert.Equal("WFRPCore:9-3", body.GetProperty("rolledCode").GetString());
        Assert.Equal(50, body.GetProperty("roll").GetInt32());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("result").GetString()));
    }

    [Fact]
    public async Task Table_UnknownCode_Is404TableNotFound()
    {
        var client = await SignInAsync("table-404");

        await AssertError(client, "/api/roll", new { tableCode = "WFRPCore:99-9" }, HttpStatusCode.NotFound, "table_not_found");
    }

    [Theory]
    [InlineData("WFRPCore:9-2")]
    [InlineData("WFRPCore:9-5")]
    public async Task Table_LookupTable_Is422NamingTheCode(string code)
    {
        var client = await SignInAsync($"lookup-{code}");

        var error = await AssertError(client, "/api/roll", new { tableCode = code }, (HttpStatusCode)422, "table_is_lookup");
        Assert.Contains(code, error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Table_StubFollowsSupersededBy_AndShowsBothCodes()
    {
        var client = await SignInAsync("stub");
        Dice(1);

        var body = await PostOk(client, "/api/roll", new { tableCode = "WFRPCore:11-1" });

        Assert.Equal("WFRPCore:11-1", body.GetProperty("requestedCode").GetString());
        Assert.Equal("OWB:2-1", body.GetProperty("rolledCode").GetString());
    }

    // ---- POST /api/roll/attack --------------------------------------------------------------

    [Fact]
    public async Task Attack_ArielsWorkedExample_25_LeftArm_11_9()
    {
        var (client, ids) = await SignInWithCharactersAsync("ariel",
            Character("Ariel", bs: 42, weapon: "longbow"),
            Character("Goblin", t: 25, armour: "leather-jerkin"));
        Dice(25, 8);

        var body = await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] },
            weaponSlug = "longbow",
            targetRef = new { kind = "character", id = ids[1] },
        });

        Assert.Equal("BS", body.GetProperty("characteristic").GetString());
        Assert.Equal(25, body.GetProperty("attackRoll").GetInt32());
        Assert.Equal(42, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("hit").GetBoolean());
        var hit = body.GetProperty("hitResult");
        Assert.Equal(52, hit.GetProperty("locationRoll").GetInt32());
        Assert.Equal("Left Arm", hit.GetProperty("location").GetString());
        Assert.Equal("OWB:AP-1", hit.GetProperty("tableCode").GetString());
        Assert.Equal([8], Ints(hit, "damageDice"));
        Assert.Equal(11, hit.GetProperty("damageBeforeReduction").GetInt32());
        Assert.Equal(2, hit.GetProperty("targetToughnessBonus").GetInt32());
        Assert.Equal(0, hit.GetProperty("armourPoints").GetInt32());
        Assert.Equal(9, hit.GetProperty("damageAfterReduction").GetInt32());
        Assert.Equal(0, body.GetProperty("modifier").GetInt32());
        Assert.False(hit.GetProperty("calledShot").GetBoolean());
        Assert.Contains("Armour Piercing", body.GetProperty("weapon").GetProperty("qualities").EnumerateArray().Select(q => q.GetString()));
    }

    [Fact]
    public async Task Attack_AimAndCalledShot_HeadIsHit_ModifierMinus10()
    {
        var (client, ids) = await SignInWithCharactersAsync("called-head",
            Character("Ariel", bs: 42, weapon: "longbow"),
            Character("Goblin", t: 25, armour: "leather-jerkin"));
        Dice(25, 8);

        var body = await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] },
            weaponSlug = "longbow",
            targetRef = new { kind = "character", id = ids[1] },
            aim = true, calledShot = true, calledLocation = "Head",
        });

        Assert.Equal(32, body.GetProperty("target").GetInt32());
        Assert.Equal(-10, body.GetProperty("modifier").GetInt32());
        Assert.True(body.GetProperty("hit").GetBoolean());
        var hit = body.GetProperty("hitResult");
        Assert.Equal("Head", hit.GetProperty("location").GetString());
        Assert.True(hit.GetProperty("calledShot").GetBoolean());
        Assert.Equal(52, hit.GetProperty("locationRoll").GetInt32());
        Assert.Equal(0, hit.GetProperty("armourPoints").GetInt32());
        Assert.Equal(9, hit.GetProperty("damageAfterReduction").GetInt32());
    }

    [Fact]
    public async Task Attack_Charge_Plus10()
    {
        var (client, ids) = await SignInWithCharactersAsync("charge", Character("Arnalf", ws: 50, s: 40, weapon: "hand-weapon"));
        Dice();

        var body = await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon",
            charge = true, attackRoll = 55, damageDice = new[] { 5 },
        });

        Assert.Equal(60, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("hit").GetBoolean());
        Assert.Equal(10, body.GetProperty("modifier").GetInt32());
    }

    [Fact]
    public async Task Attack_ChargeWithMissileWeapon_Is400()
    {
        var (client, ids) = await SignInWithCharactersAsync("charge-missile", Character("Ariel", bs: 42, weapon: "longbow"));

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "longbow", charge = true, attackRoll = 25 },
            HttpStatusCode.BadRequest, "charge-ranged");
    }

    [Fact]
    public async Task Attack_AimAndCharge_Is400()
    {
        var (client, ids) = await SignInWithCharactersAsync("aim-charge", Character("Arnalf", ws: 50, weapon: "hand-weapon"));

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon", aim = true, charge = true, attackRoll = 25 },
            HttpStatusCode.BadRequest, "aim-and-charge");
    }

    [Fact]
    public async Task Attack_CalledShotWithoutLocation_Is400()
    {
        var (client, ids) = await SignInWithCharactersAsync("called-none", Character("Arnalf", ws: 50, weapon: "hand-weapon"));

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon", calledShot = true, attackRoll = 25 },
            HttpStatusCode.BadRequest, "called-location-required");
    }

    [Fact]
    public async Task Attack_CalledLocationNotOnTargetTable_Is400()
    {
        var (client, ids) = await SignInWithCharactersAsync("called-tail",
            Character("Arnalf", ws: 50, weapon: "hand-weapon"), Character("Goblin", t: 25));

        await AssertError(client, "/api/roll/attack",
            new
            {
                attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon",
                targetRef = new { kind = "character", id = ids[1] },
                calledShot = true, calledLocation = "Tail", attackRoll = 25,
            },
            HttpStatusCode.BadRequest, "called-location-unknown");
    }

    [Fact]
    public async Task Attack_ArnalfsWorkedExample_FuryChainTotals32()
    {
        var (client, ids) = await SignInWithCharactersAsync("arnalf", Character("Arnalf", ws: 50, s: 40, weapon: "hand-weapon"));
        Dice(30, 10, 10, 10, 20, 8); // hit, damage 10, confirm 10 passes, damage 10, confirm 20 passes, damage 8

        var hit = (await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon",
        })).GetProperty("hitResult");

        Assert.Equal([10, 10, 8], Ints(hit, "damageDice"));
        Assert.Equal([10, 20], hit.GetProperty("furyConfirms").EnumerateArray().Select(c => c.GetProperty("roll").GetInt32()));
        Assert.Equal(32, hit.GetProperty("damageBeforeReduction").GetInt32());
        Assert.Equal(JsonValueKind.Null, hit.GetProperty("damageAfterReduction").ValueKind); // no target
    }

    [Fact]
    public async Task Attack_GmSuppliedDice_FuryConfirmFails_ChainStopsAndTheFailureIsShown()
    {
        var (client, ids) = await SignInWithCharactersAsync("fury-fail", Character("Arnalf", ws: 50, s: 40, weapon: "hand-weapon"));
        Dice();

        var hit = (await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon",
            attackRoll = 30, damageDice = new[] { 10 }, confirmRolls = new[] { 99 },
        })).GetProperty("hitResult");

        Assert.Equal([10], Ints(hit, "damageDice"));
        var confirm = Assert.Single(hit.GetProperty("furyConfirms").EnumerateArray());
        Assert.Equal(99, confirm.GetProperty("roll").GetInt32());
        Assert.False(confirm.GetProperty("passed").GetBoolean());
    }

    [Fact]
    public async Task Attack_Miss_HasNoLocationOrDamage()
    {
        var (client, ids) = await SignInWithCharactersAsync("miss", Character("Arnalf", ws: 50, weapon: "hand-weapon"));
        Dice(99);

        var body = await PostOk(client, "/api/roll/attack", new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon" });

        Assert.False(body.GetProperty("hit").GetBoolean());
        Assert.Equal(99, body.GetProperty("attackRoll").GetInt32());
        Assert.Equal(50, body.GetProperty("target").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("hitResult").ValueKind);
    }

    [Fact]
    public async Task Attack_HelplessTarget_AutoHits_AndTheBonusD10IsShownSeparately()
    {
        var (client, ids) = await SignInWithCharactersAsync("helpless",
            Character("Orc", ws: 30, s: 40, weapon: "hand-weapon"), Character("Jean-Pierre", t: 30));
        Dice(99, 5, 7);

        var body = await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon",
            targetRef = new { kind = "character", id = ids[1] }, targetHelpless = true, targetWoundsRemaining = 0,
        });

        Assert.True(body.GetProperty("autoHit").GetBoolean());
        Assert.True(body.GetProperty("hit").GetBoolean());
        var hit = body.GetProperty("hitResult");
        Assert.Equal(99, hit.GetProperty("locationRoll").GetInt32());
        Assert.Equal(7, hit.GetProperty("helplessBonusDie").GetInt32());
        Assert.Equal(4 + 5 + 7, hit.GetProperty("damageBeforeReduction").GetInt32());
        Assert.True(hit.GetProperty("criticalOffered").GetBoolean());
    }

    [Fact]
    public async Task Attack_Unarmed_SbMinus4_ArmourDoubled()
    {
        var (client, ids) = await SignInWithCharactersAsync("unarmed",
            Character("Brawler", ws: 50, s: 40), Character("Target", t: 30, armour: "leather-jerkin"));
        Dice(47, 9); // 47 -> 74 Body (leather jerkin 1 AP)

        var hit = (await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, targetRef = new { kind = "character", id = ids[1] },
        })).GetProperty("hitResult");

        Assert.True(hit.GetProperty("unarmed").GetBoolean());
        Assert.Equal(0, hit.GetProperty("flatDamage").GetInt32());
        Assert.Equal(1, hit.GetProperty("armourPoints").GetInt32());
        Assert.Equal(2, hit.GetProperty("effectiveArmourPoints").GetInt32());
        Assert.Equal(9 - 3 - 2, hit.GetProperty("damageAfterReduction").GetInt32());
    }

    [Theory]
    [InlineData(5, 8, true, 3)]
    [InlineData(8, 8, false, null)]
    [InlineData(7, 8, true, 1)]
    public async Task Attack_CriticalOfferedOnlyWhenDamageStrictlyExceedsRemainingWounds(int remaining, int expectedAfter, bool offered, int? cv)
    {
        var (client, ids) = await SignInWithCharactersAsync($"crit-{remaining}",
            Character("Ariel", bs: 42, weapon: "longbow"), Character("Goblin", t: 25));
        Dice(25, 7); // longbow 3 + 7 = 10, TB 2, no armour -> 8

        var hit = (await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "longbow",
            targetRef = new { kind = "character", id = ids[1] }, targetWoundsRemaining = remaining,
        })).GetProperty("hitResult");

        Assert.Equal(expectedAfter, hit.GetProperty("damageAfterReduction").GetInt32());
        Assert.Equal(offered, hit.GetProperty("criticalOffered").GetBoolean());
        Assert.Equal(cv, hit.GetProperty("criticalValue").ValueKind == JsonValueKind.Null ? null : hit.GetProperty("criticalValue").GetInt32());
    }

    [Fact]
    public async Task Attack_StatBlockTarget_UsesItsTableAndArmour_EvenWithOwbDisabled()
    {
        var (client, ids) = await SignInWithCharactersAsync("owb-off", Character("Ariel", bs: 42, weapon: "longbow"));
        Dice(37, 2); // 37 -> 73 Body; goblin leather jerkin 1 AP, TB 3

        var hit = (await PostOk(client, "/api/roll/attack?books=WFRPCore", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "longbow",
            targetRef = new { kind = "statBlock", slug = "goblin" },
        })).GetProperty("hitResult");

        Assert.Equal("Body", hit.GetProperty("location").GetString());
        Assert.Equal("OWB:AP-1", hit.GetProperty("tableCode").GetString());
        Assert.Equal(1, hit.GetProperty("armourPoints").GetInt32());
        Assert.Equal(3, hit.GetProperty("targetToughnessBonus").GetInt32());
        Assert.Equal(5 - 3 - 1, hit.GetProperty("damageAfterReduction").GetInt32());
    }

    [Fact]
    public async Task Attack_WritesNothingToAppDb()
    {
        var (client, ids) = await SignInWithCharactersAsync("no-write",
            Character("Ariel", bs: 42, weapon: "longbow"), Character("Goblin", t: 25));
        var before = await SnapshotAsync();
        Dice(25, 8);

        await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "longbow",
            targetRef = new { kind = "character", id = ids[1] }, targetWoundsRemaining = 1,
        });

        Assert.Equal(before, await SnapshotAsync());
    }

    [Fact]
    public async Task Attack_DanglingOrForeignAttacker_Is404ReferenceUnresolved()
    {
        var (_, ids) = await SignInWithCharactersAsync("owner", Character("Mine", ws: 40, weapon: "hand-weapon"));
        var intruder = await SignInAsync("intruder");

        foreach (var id in new[] { ids[0], Guid.NewGuid() })
        {
            var error = await AssertError(intruder, "/api/roll/attack",
                new { attackerRef = new { kind = "character", id } }, HttpStatusCode.NotFound, "reference_unresolved");
            Assert.Contains(id.ToString(), error.GetProperty("message").GetString());
        }
    }

    [Fact]
    public async Task Attack_WeaponNotCarried_Is400()
    {
        var (client, ids) = await SignInWithCharactersAsync("not-carried", Character("Ariel", bs: 42, weapon: "longbow"));

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "hand-weapon" },
            HttpStatusCode.BadRequest, "weapon_not_carried");
    }

    [Fact]
    public async Task Attack_StatBlockWithOnlyTheUnarmedRow_AttacksUnarmed_AndUnarmedIsNotACarriedWeapon()
    {
        var client = await SignInAsync("unarmed-row");
        Dice(1, 5);

        var hit = (await PostOk(client, "/api/roll/attack", new
        {
            attackerRef = new { kind = "statBlock", slug = "small-prey-animal" },
            targetRef = new { kind = "statBlock", slug = "goblin" },
        })).GetProperty("hitResult");
        Assert.True(hit.GetProperty("unarmed").GetBoolean());

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "statBlock", slug = "small-prey-animal" }, weaponSlug = "unarmed" },
            HttpStatusCode.BadRequest, "weapon_not_carried");
    }

    [Fact]
    public async Task Attack_NullToHitCharacteristic_Is400AbsentCharacteristic()
    {
        var (client, ids) = await SignInWithCharactersAsync("null-bs", Character("Blind", bs: null, weapon: "longbow"));
        Dice(10);

        await AssertError(client, "/api/roll/attack",
            new { attackerRef = new { kind = "character", id = ids[0] }, weaponSlug = "longbow" },
            HttpStatusCode.BadRequest, "absent-characteristic");
    }

    [Fact]
    public async Task Unauthenticated_Is401()
    {
        var client = _factory.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

        foreach (var route in new[] { "/api/roll", "/api/roll/attack", "/api/roll/hit-location", "/api/roll/critical", "/api/roll/insanity", "/api/roll/fear", "/api/roll/skill-test" })
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync(route, new { })).StatusCode);
        }
    }

    // ---- POST /api/roll/hit-location ---------------------------------------------------------

    [Fact]
    public async Task HitLocation_ReversesTheAttackRoll()
    {
        var client = await SignInAsync("hl");
        Dice();

        var body = await PostOk(client, "/api/roll/hit-location", new { tableCode = "OWB:AP-3", attackRoll = 5 });

        Assert.Equal(50, body.GetProperty("locationRoll").GetInt32());
        Assert.Equal("Body", body.GetProperty("location").GetString());
    }

    [Fact]
    public async Task HitLocation_NoAttackRoll_RollsAndShowsTheD100()
    {
        var client = await SignInAsync("hl-roll");
        Dice(95);

        var body = await PostOk(client, "/api/roll/hit-location", new { tableCode = "OWB:AP-3" });

        Assert.Equal(95, body.GetProperty("locationRoll").GetInt32());
        Assert.Equal("Left Rear Leg", body.GetProperty("location").GetString());
        Assert.Equal("Leg", body.GetProperty("criticalLocation").GetString());
    }

    [Fact]
    public async Task HitLocation_NotAHitLocationTable_Is400()
    {
        var client = await SignInAsync("hl-bad");

        await AssertError(client, "/api/roll/hit-location", new { tableCode = "WFRPCore:9-3" }, HttpStatusCode.BadRequest, "not_a_hit_location_table");
    }

    // ---- POST /api/roll/critical -------------------------------------------------------------

    [Fact]
    public async Task Critical_JeanPierresWorkedExample_Effect7_KnockedOut()
    {
        var client = await SignInAsync("jp");
        Dice();

        var body = await PostOk(client, "/api/roll/critical", new { location = "Head", criticalValue = 7, roll = 85 });

        Assert.Equal(7, body.GetProperty("effectNumber").GetInt32());
        Assert.StartsWith("Knocked out for 1d10 minutes.", body.GetProperty("effectText").GetString());
        Assert.Equal(1, body.GetProperty("insanityPointOffered").GetInt32());
    }

    [Fact]
    public async Task Critical_SuddenDeathWorkedExample_78AtPlus4_Effect6_Dead()
    {
        var client = await SignInAsync("sd");
        Dice(78);

        var body = await PostOk(client, "/api/roll/critical", new { criticalValue = 4, suddenDeath = true });

        Assert.Equal(78, body.GetProperty("roll").GetInt32());
        Assert.Equal(6, body.GetProperty("effectNumber").GetInt32());
        Assert.True(body.GetProperty("dead").GetBoolean());
    }

    [Fact]
    public async Task Critical_SuddenDeath_CriticalValue5_DeadRegardless_RollStillShown()
    {
        var client = await SignInAsync("sd5");
        Dice(1);

        var body = await PostOk(client, "/api/roll/critical", new { criticalValue = 5, suddenDeath = true });

        Assert.Equal(1, body.GetProperty("roll").GetInt32());
        Assert.True(body.GetProperty("dead").GetBoolean());
    }

    [Theory]
    [InlineData("Right Wing", "Wing")]
    [InlineData("Left Rear Leg", "Leg")]
    public async Task Critical_WingAndQuadrupedLeg_MapToTheirTables(string location, string expected)
    {
        var client = await SignInAsync($"crit-{expected}");
        Dice();

        var body = await PostOk(client, "/api/roll/critical", new { location, criticalValue = 1, roll = 1 });

        Assert.Equal(expected, body.GetProperty("criticalLocation").GetString());
        Assert.Equal(5, body.GetProperty("effectNumber").GetInt32());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("effectText").GetString()));
    }

    [Theory]
    [InlineData(7, 85, 7, "Wing is turned into a bloody ruin and the creature is considered helpless. Base of wing cut open.", false)]
    [InlineData(8, 75, 8, "Wing severed and creature considered helpless. Base of wing cut open.", true)]
    public async Task Critical_WingSevenAndEight_ReturnTheirComposedText(int criticalValue, int roll, int expectedEffect, string expectedStart, bool expectedPermanent)
    {
        var client = await SignInAsync($"wing-{expectedEffect}");
        Dice();

        // Table 6-3: +7 81-90 -> 7, +8 71-80 -> 8.
        var body = await PostOk(client, "/api/roll/critical", new { location = "Left Wing", criticalValue, roll });

        Assert.Equal(expectedEffect, body.GetProperty("effectNumber").GetInt32());
        Assert.StartsWith(expectedStart, body.GetProperty("effectText").GetString());
        Assert.Equal(expectedPermanent, body.GetProperty("isPermanent").GetBoolean());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(11)]
    public async Task Critical_ValueOutOfRange_Is400(int criticalValue)
    {
        var client = await SignInAsync($"cv-{criticalValue}");

        await AssertError(client, "/api/roll/critical", new { location = "Head", criticalValue, roll = 50 }, HttpStatusCode.BadRequest, "invalid_critical_value");
    }

    // ---- POST /api/roll/insanity -------------------------------------------------------------

    [Fact]
    public async Task Insanity_RollsTable91_AndResolvesTheInsanityRow()
    {
        var client = await SignInAsync("ins");
        Dice(1);

        var body = await PostOk(client, "/api/roll/insanity", new { });

        Assert.Equal(1, body.GetProperty("roll").GetInt32());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("slug").GetString()));
        Assert.False(string.IsNullOrEmpty(body.GetProperty("description").GetString()));
    }

    // ---- POST /api/roll/fear -----------------------------------------------------------------

    [Fact]
    public async Task Fear_FailedTest_FrightenedAndNoInsanityPoint()
    {
        var (client, ids) = await SignInWithCharactersAsync("fear", Character("Coward", wp: 31));
        Dice(99);

        var body = await PostOk(client, "/api/roll/fear", new { targetRef = new { kind = "character", id = ids[0] }, kind = "fear" });

        Assert.Equal(31, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("frightened").GetBoolean());
        Assert.Equal(0, body.GetProperty("insanityPointOffered").GetInt32());
    }

    [Fact]
    public async Task Fear_NullWillPower_Is400AbsentCharacteristic()
    {
        var (client, ids) = await SignInWithCharactersAsync("fear-null", Character("Mindless", wp: null));
        Dice(10);

        await AssertError(client, "/api/roll/fear", new { targetRef = new { kind = "character", id = ids[0] }, kind = "fear" },
            HttpStatusCode.BadRequest, "absent-characteristic");
    }

    [Fact]
    public async Task Terror_FailsAtFiveInsanity_OffersPointAndBreakingPoint()
    {
        var (client, ids) = await SignInWithCharactersAsync("terror", Character("Haunted", wp: 31, insanity: 5));
        Dice(99);

        var body = await PostOk(client, "/api/roll/fear", new { targetRef = new { kind = "character", id = ids[0] }, kind = "terror" });

        Assert.True(body.GetProperty("terrified").GetBoolean());
        Assert.Equal(1, body.GetProperty("insanityPointOffered").GetInt32());
        Assert.True(body.GetProperty("breakingPointOffered").GetBoolean());
        Assert.True(body.GetProperty("retryAllowed").GetBoolean());
    }

    [Fact]
    public async Task Terror_StatBlockTarget_BreakingPointFromItsIp()
    {
        var client = await SignInAsync("terror-sb");
        Dice(99);

        var body = await PostOk(client, "/api/roll/fear", new { targetRef = new { kind = "statBlock", slug = "goblin" }, kind = "terror" });

        Assert.Equal(30, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("terrified").GetBoolean());
        Assert.False(body.GetProperty("breakingPointOffered").GetBoolean()); // IP 0 + 1 < 6
    }

    // ---- POST /api/roll/skill-test -----------------------------------------------------------

    private static JsonArray Held(string slug, int mastery) =>
        new(new JsonObject { ["skillSlug"] = slug, ["spec"] = null, ["mastery"] = mastery, ["source"] = "career:outlaw" });

    [Fact]
    public async Task SkillTest_HeldSkill_TotalPlusDifficulty()
    {
        var (client, ids) = await SignInWithCharactersAsync("st-held", Character("Hans", skills: Held("perception", 10)));

        var body = await PostOk(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "perception", difficulty = "hard", roll = 15 });

        Assert.Equal(20, body.GetProperty("target").GetInt32());
        Assert.Equal(-20, body.GetProperty("modifier").GetInt32());
        Assert.Equal("hard", body.GetProperty("difficulty").GetString());
        Assert.True(body.GetProperty("trained").GetBoolean());
        Assert.Equal("Perception", body.GetProperty("skill").GetString());
        Assert.Equal("Int", body.GetProperty("characteristic").GetString());
        Assert.True(body.GetProperty("success").GetBoolean());
        Assert.Equal(0, body.GetProperty("degrees").GetInt32());
    }

    [Fact]
    public async Task SkillTest_DifficultyOmitted_IsAverage()
    {
        var (client, ids) = await SignInWithCharactersAsync("st-avg", Character("Hans", skills: Held("perception", 10)));

        var body = await PostOk(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "perception", roll = 15 });

        Assert.Equal(0, body.GetProperty("modifier").GetInt32());
        Assert.Equal("average", body.GetProperty("difficulty").GetString());
    }

    [Fact]
    public async Task SkillTest_StatBlock_UsesItsSkillTotal()
    {
        var client = await SignInAsync("st-sb");
        var detail = JsonDocument.Parse(await client.GetStringAsync("/api/statblocks/goblin")).RootElement;
        var skill = detail.GetProperty("skills").EnumerateArray().First(k => k.GetProperty("effectiveValue").ValueKind == JsonValueKind.Number);
        var total = skill.GetProperty("effectiveValue").GetInt32();

        var body = await PostOk(client, "/api/roll/skill-test", new
        {
            subjectRef = new { kind = "statBlock", slug = "goblin" },
            skillSlug = skill.GetProperty("slug").GetString(),
            specialisation = skill.GetProperty("specialisation").GetString(),
            difficulty = "easy", roll = 1,
        });

        Assert.Equal(total + 20, body.GetProperty("target").GetInt32());
        Assert.True(body.GetProperty("trained").GetBoolean());
    }

    [Fact]
    public async Task SkillTest_UnheldBasicSkill_HalfCharacteristic()
    {
        var (client, ids) = await SignInWithCharactersAsync("st-basic", Character("Hans"));

        var body = await PostOk(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "gamble", roll = 10 });

        Assert.Equal(15, body.GetProperty("target").GetInt32());
        Assert.False(body.GetProperty("trained").GetBoolean());
    }

    [Fact]
    public async Task SkillTest_UnheldAdvancedSkill_Is400WithTheRuleText()
    {
        var (client, ids) = await SignInWithCharactersAsync("st-adv", Character("Hans"));

        var error = await AssertError(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "heal", roll = 10 },
            HttpStatusCode.BadRequest, "advanced-untrained");
        Assert.Equal("Advanced skills cannot be attempted untrained.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task SkillTest_UnknownSkill_Is404()
    {
        var (client, ids) = await SignInWithCharactersAsync("st-unknown", Character("Hans"));

        await AssertError(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "no-such-skill", roll = 10 },
            HttpStatusCode.NotFound, "skill_not_found");
    }

    [Theory]
    [InlineData("impossible")]
    [InlineData("3")]
    public async Task SkillTest_BadDifficulty_Is400(string difficulty)
    {
        var (client, ids) = await SignInWithCharactersAsync($"st-bad-{difficulty}", Character("Hans"));

        var error = await AssertError(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "character", id = ids[0] }, skillSlug = "gamble", difficulty },
            HttpStatusCode.BadRequest, "invalid_difficulty");
        Assert.Equal("difficulty", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task SkillTest_DanglingSubject_Is404ReferenceUnresolved()
    {
        var (_, ids) = await SignInWithCharactersAsync("st-owner", Character("Mine"));
        var intruder = await SignInAsync("st-intruder");

        foreach (var id in new[] { ids[0], Guid.NewGuid() })
        {
            await AssertError(intruder, "/api/roll/skill-test",
                new { subjectRef = new { kind = "character", id }, skillSlug = "gamble" }, HttpStatusCode.NotFound, "reference_unresolved");
        }
    }

    [Fact]
    public async Task SkillTest_SuppliedRollOutOfRange_Is400()
    {
        var client = await SignInAsync("st-range");

        await AssertError(client, "/api/roll/skill-test",
            new { subjectRef = new { kind = "statBlock", slug = "goblin" }, skillSlug = "gamble", roll = 0 },
            HttpStatusCode.BadRequest, "invalid_die_value");
    }

    // ---- plumbing ----------------------------------------------------------------------------

    private static int[] Ints(JsonElement e, string property) => [.. e.GetProperty(property).EnumerateArray().Select(x => x.GetInt32())];

    private static async Task<JsonElement> PostOk(HttpClient client, string url, object body)
    {
        var response = await client.PostAsJsonAsync(url, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

    private static async Task<JsonElement> AssertError(HttpClient client, string url, object body, HttpStatusCode status, string code)
    {
        var response = await client.PostAsJsonAsync(url, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == status, $"{(int)response.StatusCode}: {text}");
        var error = JsonDocument.Parse(text).RootElement;
        Assert.Equal(code, error.GetProperty("code").GetString());
        return error;
    }

    private async Task<string> SnapshotAsync()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var rows = await db.Characters.AsNoTracking().OrderBy(c => c.Id).Select(c => new { c.Id, c.UpdatedUtc, c.Document }).ToListAsync();
        return JsonSerializer.Serialize(rows);
    }

    private async Task<HttpClient> SignInAsync(string key)
    {
        var client = _factory.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });
        using var scope = _factory.Services.CreateScope();
        await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        return client;
    }

    private async Task<(HttpClient Client, Guid[] Ids)> SignInWithCharactersAsync(string key, params JsonObject[] documents)
    {
        var client = await SignInAsync(key);
        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var ids = new List<Guid>();
        foreach (var document in documents)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "/api/characters")
            {
                Content = new StringContent(document.ToJsonString(), Encoding.UTF8, "application/json")
            };
            request.Headers.Add("X-XSRF-TOKEN", token);
            var response = await client.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, text);
            ids.Add(JsonDocument.Parse(text).RootElement.GetProperty("id").GetGuid());
        }

        return (client, [.. ids]);
    }

    /// <summary>Same valid shape as `CharacterInsanityEndpointsTests.ValidCharacter`, with no
    /// advances so every characteristic is exactly what the test names.</summary>
    private static JsonObject Character(
        string name, int? ws = 30, int? bs = 30, int s = 30, int t = 30, int? wp = 30, int insanity = 0,
        string? weapon = null, string? armour = null, JsonArray? skills = null) => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = name,
        ["kind"] = "pc",
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = ws, ["BS"] = bs, ["S"] = s, ["T"] = t, ["Ag"] = 30, ["Int"] = 30,
            ["WP"] = wp, ["Fel"] = 30, ["A"] = 1, ["W"] = 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2
        },
        ["advances"] = new JsonObject(),
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = skills ?? new JsonArray(),
        ["talents"] = new JsonArray(),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = weapon is null
                ? new JsonArray()
                : new JsonArray(new JsonObject { ["weaponSlug"] = weapon, ["craftsmanship"] = "Common", ["equipped"] = true }),
            ["armour"] = armour is null
                ? new JsonArray()
                : new JsonArray(new JsonObject { ["armourSlug"] = armour, ["craftsmanship"] = "Common" }),
            ["trappings"] = new JsonArray(),
            ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 }
        },
        ["spells"] = new JsonArray(),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = 12, ["insanity"] = insanity, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 0, ["spent"] = 0 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null
    };
}

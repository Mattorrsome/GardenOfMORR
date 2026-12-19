using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Data;
using WFRP.Api.Encounters;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Encounters;

/// <summary>
/// Story 27 (CAP-13): encounter documents and the two server-only operations. Numbers come from the
/// seeded `bandit` stat block (W 12, TB 3, AP 1/1/1/0 head/arms/body/legs) and from characters the test
/// builds itself (W 12, T 30 so TB 3).
/// </summary>
[Collection(PostgresCollection.Name)]
public class EncounterEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    private ApiFactory _factory = null!;

    public async Task InitializeAsync()
    {
        await fixture.ResetDatabaseAsync();
        _factory = new ApiFactory(fixture.ConnectionString);
    }

    public async Task DisposeAsync() => await _factory.DisposeAsync();

    // ---- create / list ---------------------------------------------------------------------------

    [Fact]
    public async Task Create_BuildsAnEmptyV2Document()
    {
        var client = await SignInAsync("create");

        var body = await SendOk(client, HttpMethod.Post, "/api/encounters", new { name = "Ambush" }, HttpStatusCode.Created);

        Assert.Equal(3, body.GetProperty("schemaVersion").GetInt32());
        var doc = body.GetProperty("document");
        Assert.Equal(3, doc.GetProperty("schemaVersion").GetInt32());
        Assert.Equal("Ambush", doc.GetProperty("name").GetString());
        Assert.Equal("edit", doc.GetProperty("mode").GetString());
        Assert.Equal("setup", doc.GetProperty("phase").GetString());
        Assert.Equal(1, doc.GetProperty("round").GetInt32());
        Assert.Equal(0, doc.GetProperty("activeIndex").GetInt32());
        Assert.Equal(0, doc.GetProperty("combatants").GetArrayLength());
        Assert.Equal(0, doc.GetProperty("log").GetArrayLength());
    }

    [Theory]
    [InlineData("")]
    [InlineData(null)]
    public async Task Create_EmptyName_Is400(string? name)
    {
        var client = await SignInAsync($"create-bad-{name ?? "null"}");

        var error = await SendError(client, HttpMethod.Post, "/api/encounters", new { name }, HttpStatusCode.BadRequest);
        Assert.Equal("schema_validation_failed", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Create_OverlongName_Is400()
    {
        var client = await SignInAsync("create-long");

        await SendError(client, HttpMethod.Post, "/api/encounters", new { name = new string('x', 201) }, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task List_IsCallersOwnNewestFirst()
    {
        var client = await SignInAsync("list-a");
        var other = await SignInAsync("list-b");
        await CreateEncounter(client, "First");
        var second = await CreateEncounter(client, "Second");
        await AddCombatant(client, second, new { @ref = new { type = "statblock", slug = "bandit" } });
        await CreateEncounter(other, "Not yours");

        var list = await Get(client, "/api/encounters");

        Assert.Equal(["Second", "First"], list.EnumerateArray().Select(e => e.GetProperty("name").GetString()!).ToArray());
        Assert.Equal(1, list[0].GetProperty("combatantCount").GetInt32());
        Assert.Equal(1, list[0].GetProperty("round").GetInt32());
    }

    // ---- add combatant ---------------------------------------------------------------------------

    [Fact]
    public async Task Add_StatBlockTimesFour_LabelsAndSeedsWoundsFromW()
    {
        var client = await SignInAsync("add4");
        var id = await CreateEncounter(client);

        var body = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" }, label = "Bandit", count = 4 });

        var slots = body.GetProperty("document").GetProperty("combatants").EnumerateArray().ToArray();
        Assert.Equal(["c1", "c2", "c3", "c4"], slots.Select(s => s.GetProperty("id").GetString()!).ToArray());
        Assert.Equal(["Bandit #1", "Bandit #2", "Bandit #3", "Bandit #4"], slots.Select(s => s.GetProperty("label").GetString()!).ToArray());
        Assert.All(slots, s =>
        {
            Assert.Equal(12, s.GetProperty("wounds").GetProperty("max").GetInt32());
            Assert.Equal(12, s.GetProperty("wounds").GetProperty("current").GetInt32());
            Assert.Equal(0, s.GetProperty("criticalValue").GetInt32());
            Assert.Equal("", s.GetProperty("notes").GetString());
            Assert.Equal(JsonValueKind.Null, s.GetProperty("initiative").ValueKind);
        });

        var resolution = body.GetProperty("resolutions").GetProperty("c1");
        Assert.Equal("resolved", resolution.GetProperty("status").GetString());
        Assert.Equal("statBlock", resolution.GetProperty("rollRef").GetProperty("kind").GetString());
        Assert.Equal("bandit", resolution.GetProperty("rollRef").GetProperty("slug").GetString());
        Assert.Equal("Unhurt", resolution.GetProperty("woundState").GetString());
        Assert.Equal("bandit", resolution.GetProperty("statBlock").GetProperty("slug").GetString());
    }

    [Fact]
    public async Task Add_CasterStatBlock_ResolvesWithItsLoresAndSpells()
    {
        var client = await SignInAsync("add-caster");
        var id = await CreateEncounter(client);

        var body = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "necrarch" } });

        var statBlock = body.GetProperty("resolutions").GetProperty("c1").GetProperty("statBlock");
        Assert.Equal(2, statBlock.GetProperty("lores").GetArrayLength());
        Assert.Equal(2, statBlock.GetProperty("spells").GetArrayLength());
    }

    [Fact]
    public async Task Add_UnlabelledCountOne_UsesTheReferentName()
    {
        var client = await SignInAsync("add-name");
        var id = await CreateEncounter(client);

        var body = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        Assert.Equal("Bandit", body.GetProperty("document").GetProperty("combatants")[0].GetProperty("label").GetString());
    }

    [Fact]
    public async Task Add_UnknownSlug_Is400UnresolvedNamingItAndTheField()
    {
        var client = await SignInAsync("add-unknown");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "statblock", slug = "no-such-beast" } }, HttpStatusCode.BadRequest);

        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Contains("no-such-beast", error.GetProperty("message").GetString());
        Assert.Equal("ref", error.GetProperty("field").GetString());
        Assert.Equal(0, (await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetProperty("combatants").GetArrayLength());
    }

    [Fact]
    public async Task Add_OwnCharacter_StartsAtSheetWounds_MaxIsCurrentW()
    {
        var (client, ids) = await SignInWithCharactersAsync("add-pc", Character("Hero", wounds: 9));
        var id = await CreateEncounter(client);

        var body = await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var slot = body.GetProperty("document").GetProperty("combatants")[0];
        Assert.Equal(12, slot.GetProperty("wounds").GetProperty("max").GetInt32());
        Assert.Equal(9, slot.GetProperty("wounds").GetProperty("current").GetInt32());
        var resolution = body.GetProperty("resolutions").GetProperty("c1");
        Assert.Equal("character", resolution.GetProperty("rollRef").GetProperty("kind").GetString());
        Assert.Equal(ids[0], resolution.GetProperty("rollRef").GetProperty("id").GetGuid());
        Assert.Equal(2, resolution.GetProperty("characterState").GetProperty("fortune").GetInt32());
        Assert.Equal(2, resolution.GetProperty("characterState").GetProperty("fate").GetInt32());
        Assert.Equal("LightlyWounded", resolution.GetProperty("woundState").GetString());
    }

    [Fact]
    public async Task Add_PaddedCharacterName_SharesTheTrimmedCounter()
    {
        var (client, ids) = await SignInWithCharactersAsync("add-padded", Character(" Rat "), Character("Rat"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });
        var body = await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[1] } });

        var doc = body.GetProperty("document");
        Assert.Equal(2, doc.GetProperty("nameCounters").GetProperty("Rat").GetInt32());
        Assert.Equal(new[] { "Rat #1", "Rat #2" },
            doc.GetProperty("combatants").EnumerateArray().Select(c => c.GetProperty("label").GetString()));
    }

    [Fact]
    public async Task Add_ForeignCharacter_Is400Unresolved()
    {
        var (_, theirs) = await SignInWithCharactersAsync("add-foreign-owner", Character("Theirs"));
        var client = await SignInAsync("add-foreign");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "character", id = theirs[0] } }, HttpStatusCode.BadRequest);

        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(21)]
    public async Task Add_CountOutsideOneToTwenty_Is400(int count)
    {
        var client = await SignInAsync($"add-count-{count}");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "statblock", slug = "bandit" }, count }, HttpStatusCode.BadRequest);

        Assert.Equal("invalid_count", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Add_StatBlockWithNoWounds_Is400AbsentCharacteristic()
    {
        // A stat block carrying no Wounds is rare in the seed; the character path proves the same refusal
        // end to end when W is absent from the sheet (AD-14).
        var (c2, ids) = await SignInWithCharactersAsync("add-no-w-pc", Character("Nowound", wounds: 0, noWounds: true));
        var id2 = await CreateEncounter(c2);

        var error = await SendError(c2, HttpMethod.Post, $"/api/encounters/{id2}/combatants",
            new { @ref = new { type = "character", id = ids[0] } }, HttpStatusCode.BadRequest);

        Assert.Equal("absent-characteristic", error.GetProperty("code").GetString());
        Assert.Equal(0, (await Get(c2, $"/api/encounters/{id2}")).GetProperty("document").GetProperty("combatants").GetArrayLength());
    }

    [Fact]
    public async Task Add_AfterADrop_TakesTheSmallestUnusedId()
    {
        var client = await SignInAsync("add-gap");
        var id = await CreateEncounter(client);
        var three = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" }, count = 3 });
        var doc = JsonNode.Parse(three.GetProperty("document").GetRawText())!.AsObject();
        doc["combatants"]!.AsArray().RemoveAt(1); // c2 leaves
        await Put(client, id, doc);

        var body = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        Assert.Equal(["c1", "c3", "c2"], body.GetProperty("document").GetProperty("combatants")
            .EnumerateArray().Select(s => s.GetProperty("id").GetString()!).ToArray());
    }

    [Fact]
    public async Task Add_DisabledBookStatBlock_StillAdded_FlagsTheBook()
    {
        var client = await SignInAsync("add-disabled");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var body = await Get(client, $"/api/encounters/{id}?books=OWB");

        var resolution = body.GetProperty("resolutions").GetProperty("c1");
        Assert.Equal("resolved", resolution.GetProperty("status").GetString());
        Assert.Equal("WFRPCore", resolution.GetProperty("disabledBookCode").GetString());
    }

    // ---- manual entries ---------------------------------------------------------------------------

    [Fact]
    public async Task AddManual_InsertsByInitiative_KeepsActiveTurn()
    {
        var (client, id, doc) = await EncounterWithBandits("manual-insert", count: 3);
        doc["combatants"]![0]!["initiative"] = 50;
        doc["combatants"]![1]!["initiative"] = 40;
        doc["combatants"]![2]!["initiative"] = 30;
        doc["activeIndex"] = 1; // c2's turn
        await Put(client, id, doc);

        // Equal initiative: the existing combatant stays ahead of the manual entry. Count is ignored.
        var body = await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "  Ogre  ", initiative = 40, count = 5 });

        var document = body.GetProperty("document");
        var slots = document.GetProperty("combatants").EnumerateArray().ToArray();
        Assert.Equal(["c1", "c2", "c4", "c3"], slots.Select(s => s.GetProperty("id").GetString()!).ToArray());
        Assert.Equal(1, document.GetProperty("activeIndex").GetInt32());
        var manual = slots[2];
        Assert.Equal("Ogre", manual.GetProperty("label").GetString());
        Assert.Equal(40, manual.GetProperty("initiative").GetInt32());
        Assert.Equal("manual", manual.GetProperty("ref").GetProperty("type").GetString());
        Assert.Single(manual.GetProperty("ref").EnumerateObject());
        Assert.Equal(0, manual.GetProperty("wounds").GetProperty("current").GetInt32());
        Assert.Equal(0, manual.GetProperty("wounds").GetProperty("max").GetInt32());
        Assert.Equal(0, manual.GetProperty("conditions").GetArrayLength());
        Assert.Equal(0, manual.GetProperty("criticalValue").GetInt32());
        Assert.Equal("", manual.GetProperty("notes").GetString());

        // Inserted ahead of the active slot: activeIndex follows the same combatant.
        var first = await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "Dragon", initiative = 99 });
        Assert.Equal("c5", first.GetProperty("document").GetProperty("combatants")[0].GetProperty("id").GetString());
        Assert.Equal(2, first.GetProperty("document").GetProperty("activeIndex").GetInt32());
    }

    [Fact]
    public async Task AddManual_NoLabel_Is400()
    {
        var client = await SignInAsync("manual-nolabel");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "manual" }, label = "  ", initiative = 10 }, HttpStatusCode.BadRequest);

        Assert.Equal("manual_label_required", error.GetProperty("code").GetString());
        Assert.Equal("label", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task AddManual_WithoutInitiative_AppendsLastWithNullInitiative()
    {
        var (client, id, doc) = await EncounterWithBandits("manual-noinit", count: 2);
        doc["combatants"]![0]!["initiative"] = 50;
        doc["combatants"]![1]!["initiative"] = 40;
        doc["activeIndex"] = 1;
        await Put(client, id, doc);

        var body = await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "Ogre" });

        var document = body.GetProperty("document");
        var slots = document.GetProperty("combatants").EnumerateArray().ToArray();
        Assert.Equal(["c1", "c2", "c3"], slots.Select(s => s.GetProperty("id").GetString()!).ToArray());
        Assert.Equal(JsonValueKind.Null, slots[2].GetProperty("initiative").ValueKind);
        Assert.Equal(1, document.GetProperty("activeIndex").GetInt32());
    }
    [Theory]
    [InlineData(-1)]
    [InlineData(1000)]
    public async Task AddManual_InitiativeOutOfRange_IsInvalidInitiative(int initiative)
    {
        var client = await SignInAsync($"manual-range{initiative}");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "manual" }, label = "Ogre", initiative }, HttpStatusCode.BadRequest);

        Assert.Equal("invalid_initiative", error.GetProperty("code").GetString());
        Assert.Equal("initiative", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Resolution_Character_UnarmedDamageIsSbMinus4()
    {
        var (client, ids) = await SignInWithCharactersAsync("unarmed-pc", Character("Hero", wounds: 12));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var r = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal(3, r.GetProperty("character").GetProperty("characteristics").GetProperty("sb").GetInt32()); // fixture S 30
        Assert.Equal(-1, r.GetProperty("unarmedDamage").GetInt32());
        Assert.False(r.GetProperty("hasNaturalWeapon").GetBoolean());
    }

    [Fact]
    public async Task Resolution_NaturalWeapon_SuppressesUnarmed()
    {
        var client = await SignInAsync("unarmed-natural");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bestigor" } }); // horns (Natural) + hand weapon

        var r = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.True(r.GetProperty("hasNaturalWeapon").GetBoolean());
    }

    [Fact]
    public async Task Resolution_SavedCharacterWithNaturalWeaponSlug_HasNaturalWeapon()
    {
        var hero = Character("Biter", wounds: 12);
        hero["equipment"]!["weapons"]!.AsArray().Add(new JsonObject { ["weaponSlug"] = "teeth", ["craftsmanship"] = "Common", ["equipped"] = true });
        var (client, ids) = await SignInWithCharactersAsync("unarmed-pc-natural", hero);
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var r = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.True(r.GetProperty("hasNaturalWeapon").GetBoolean());
    }

    [Fact]
    public async Task Resolution_UnresolvedOrManual_UnarmedNull()
    {
        var client = await SignInAsync("unarmed-null");
        var manualId = await CreateEncounter(client);
        await AddCombatant(client, manualId, new { @ref = new { type = "manual" }, label = "Ogre", initiative = 12 });
        var danglingId = await CreateEncounter(client);
        await AddCombatant(client, danglingId, new { @ref = new { type = "statblock", slug = "bandit" } });
        await RewriteRefDirectly(danglingId, new JsonObject { ["type"] = "statblock", ["slug"] = "gone-beast" });

        foreach (var encounter in new[] { manualId, danglingId })
        {
            var r = (await Get(client, $"/api/encounters/{encounter}")).GetProperty("resolutions").GetProperty("c1");
            Assert.Equal(JsonValueKind.Null, r.GetProperty("unarmedDamage").ValueKind);
            Assert.False(r.GetProperty("hasNaturalWeapon").GetBoolean());
        }
    }

    [Fact]
    public async Task Get_ManualSlot_ResolvesAsManual()
    {
        var client = await SignInAsync("manual-get");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "Ogre", initiative = 12 });

        var r = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal("manual", r.GetProperty("status").GetString());
        Assert.Equal("Unhurt", r.GetProperty("woundState").GetString());
        foreach (var field in new[] { "kind", "name", "rollRef", "character", "statBlock", "disabledBookCode", "characterState", "missingId", "hitLocations", "hitLocationTableCode", "hitLocationTable" })
        {
            Assert.Equal(JsonValueKind.Null, r.GetProperty(field).ValueKind);
        }
    }

    [Fact]
    public async Task Put_InitiativeOutOfOrder_Is400()
    {
        var (client, id, doc) = await EncounterWithBandits("put-init-order", count: 2);
        doc["combatants"]![0]!["initiative"] = 10;
        doc["combatants"]![1]!["initiative"] = 20;

        var error = await PutError(client, id, doc);

        Assert.Equal("initiative_order", error.GetProperty("code").GetString());
        Assert.Equal("combatants[1].initiative", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Put_NonNullInitiativeAfterNull_Is400()
    {
        var (client, id, doc) = await EncounterWithBandits("put-init-null-first", count: 2);
        doc["combatants"]![1]!["initiative"] = 20;

        Assert.Equal("initiative_order", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Put_NullInitiativeInCombat_Is400()
    {
        var (client, id, doc) = await EncounterWithBandits("put-init-missing", count: 2);
        doc["mode"] = "run";
        doc["phase"] = "combat";
        doc["combatants"]![0]!["initiative"] = 20;

        var error = await PutError(client, id, doc);

        Assert.Equal("initiative_missing", error.GetProperty("code").GetString());
        Assert.Equal("combatants[1].initiative", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Put_NullInitiativeInEditModeCombat_IsAccepted()
    {
        var (client, id, doc) = await EncounterWithBandits("put-init-edit", count: 2);
        doc["phase"] = "combat";

        await Put(client, id, doc);
    }

    [Fact]
    public async Task Put_ManualWithNullInitiative_IsAccepted()
    {
        var client = await SignInAsync("put-manual-null");
        var id = await CreateEncounter(client);
        var body = await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "Ogre", initiative = 12 });
        var doc = JsonNode.Parse(body.GetProperty("document").GetRawText())!.AsObject();
        doc["combatants"]![0]!["initiative"] = null;

        await Put(client, id, doc);
        Assert.Empty(doc["nameCounters"]!.AsObject());
        doc["combatants"]![0]!["baseName"] = "Ogre";
        await PutError(client, id, doc);
    }

    [Fact]
    public async Task Damage_ManualSlot_Is400()
    {
        var client = await SignInAsync("manual-dmg");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "manual" }, label = "Ogre", initiative = 12 });

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5, ignoreArmour = true }, HttpStatusCode.BadRequest);

        Assert.Equal("manual_combatant", error.GetProperty("code").GetString());
    }

    // ---- apply damage ----------------------------------------------------------------------------

    [Theory]
    // name, startWounds, raw, location, ignoreArmour, reduced, woundsAfter, critical, cv, expectedStoredCv
    [InlineData("no-crit", 12, 11, "Left Leg", false, 8, 4, false, null, 0)]
    [InlineData("absorbed", 9, 4, "Head", false, 0, 9, false, null, 0)]
    [InlineData("ignore-armour-keeps-tb", 12, 11, "Head", true, 8, 4, false, null, 0)]
    [InlineData("exceeds", 4, 11, "Left Leg", false, 8, 0, true, 4, 4)]
    [InlineData("at-zero", 0, 8, "Left Leg", false, 5, 0, true, 5, 5)]
    [InlineData("huge", 0, 17, "Left Leg", false, 14, 0, true, 10, 10)]
    public async Task Damage_ReducesByTbAndArmourAtLocation_FloorsAndOffersCritical(
        string key, int start, int raw, string? location, bool ignore, int reduced, int after, bool crit, int? cv, int storedCv)
    {
        var client = await SignInAsync($"dmg-{key}");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });
        await SetWounds(client, id, start);

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = raw, location, ignoreArmour = ignore });

        Assert.Equal(reduced, body.GetProperty("reduced").GetInt32());
        Assert.Equal(after, body.GetProperty("woundsAfter").GetInt32());
        Assert.Equal(crit, body.GetProperty("criticalOffered").GetBoolean());
        Assert.Equal(cv, body.GetProperty("criticalValue").ValueKind == JsonValueKind.Null ? null : body.GetProperty("criticalValue").GetInt32());
        Assert.Equal(crit ? 1 : 0, body.GetProperty("insanityPointOffered").GetInt32());
        var slot = body.GetProperty("encounter").GetProperty("document").GetProperty("combatants")[0];
        Assert.Equal(after, slot.GetProperty("wounds").GetProperty("current").GetInt32());
        Assert.Equal(storedCv, slot.GetProperty("criticalValue").GetInt32());
        var log = body.GetProperty("encounter").GetProperty("document").GetProperty("log");
        Assert.Equal(1, log.GetArrayLength());
        Assert.Equal("rolled", log[0].GetProperty("source").GetString());
        Assert.Equal(body.GetProperty("working").GetString(), log[0].GetProperty("text").GetString());
    }

    [Fact]
    public async Task Damage_LandingExactlyOnZero_OffersNothingAndLeavesCriticalValue()
    {
        var client = await SignInAsync("dmg-exact");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });
        await SetWounds(client, id, 4, criticalValue: 2);

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 7, location = "Left Leg" }); // 7 - 3 - 0 = 4 = remaining

        Assert.Equal(4, body.GetProperty("reduced").GetInt32());
        Assert.Equal(0, body.GetProperty("woundsAfter").GetInt32());
        Assert.False(body.GetProperty("criticalOffered").GetBoolean());
        Assert.Equal(2, body.GetProperty("encounter").GetProperty("document").GetProperty("combatants")[0].GetProperty("criticalValue").GetInt32());
    }

    [Fact]
    public async Task Damage_OneMoreThanRemaining_OffersCriticalValueOne_Insanity_NotApplied()
    {
        var (client, ids) = await SignInWithCharactersAsync("dmg-cv1", Character("Hero", wounds: 4, insanity: 5));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 8, ignoreArmour = true }); // 8 - 3 = 5 = remaining + 1

        Assert.True(body.GetProperty("criticalOffered").GetBoolean());
        Assert.Equal(1, body.GetProperty("criticalValue").GetInt32());
        Assert.Equal(1, body.GetProperty("insanityPointOffered").GetInt32());
        Assert.True(body.GetProperty("breakingPointOffered").GetBoolean()); // 5 + 1 >= 6
        Assert.Equal(5, (await Get(client, $"/api/characters/{ids[0]}")).GetProperty("document").GetProperty("state").GetProperty("insanity").GetInt32());
    }

    [Fact]
    public async Task Damage_ArmourAtLocationComesFromTheCharactersArmour()
    {
        var (client, ids) = await SignInWithCharactersAsync("dmg-armour", Character("Hero", wounds: 12, armour: "leather-jerkin"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 10, location = "Body" });

        Assert.True(body.GetProperty("armourPoints").GetInt32() > 0);
        Assert.Equal(3, body.GetProperty("toughnessBonus").GetInt32());
        Assert.Equal(10 - 3 - body.GetProperty("armourPoints").GetInt32(), body.GetProperty("reduced").GetInt32());
    }

    [Fact]
    public async Task Damage_Unarmed_DoublesArmourPoints()
    {
        var client = await SignInAsync("dmg-unarmed");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 10, location = "Head", unarmed = true }); // Head AP 1 doubled to 2

        Assert.Equal(2, body.GetProperty("armourPoints").GetInt32());
        Assert.Equal(5, body.GetProperty("reduced").GetInt32()); // 10 - 3 - 2
    }

    [Fact]
    public async Task Get_CharacterCombatant_HasHitLocations()
    {
        var (client, ids) = await SignInWithCharactersAsync("hl-char", Character("Hero", wounds: 12));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal(["Head", "Right Arm", "Left Arm", "Body", "Right Leg", "Left Leg"],
            res.GetProperty("hitLocations").EnumerateArray().Select(e => e.GetString()).ToArray());
    }

    [Fact]
    public async Task Get_StatBlockCombatant_HasItsOwnHitLocations()
    {
        var client = await SignInAsync("hl-sb");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "centigor" } }); // OWB:AP-5

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal(["Head", "Right Arm", "Left Arm", "Body", "Right Front Leg", "Left Front Leg", "Right Rear Leg", "Left Rear Leg"],
            res.GetProperty("hitLocations").EnumerateArray().Select(e => e.GetString()).ToArray());
    }

    [Fact]
    public async Task Get_StatBlockCombatant_HasHitLocationTableWithArmour()
    {
        var client = await SignInAsync("hlt-sb");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal("OWB:AP-1", res.GetProperty("hitLocationTableCode").GetString());
        var rows = res.GetProperty("hitLocationTable").EnumerateArray().ToArray();
        Assert.Equal(6, rows.Length);
        Assert.Equal(1, rows[0].GetProperty("rollMin").GetInt32());
        Assert.Equal(15, rows[0].GetProperty("rollMax").GetInt32());
        Assert.Equal("Head", rows[0].GetProperty("location").GetString());
        Assert.Equal(1, rows[0].GetProperty("armourPoints").GetInt32());
        Assert.Equal(100, rows[^1].GetProperty("rollMax").GetInt32());
    }

    [Fact]
    public async Task Get_CharacterCombatant_HasHitLocationTableWithArmour()
    {
        var (client, ids) = await SignInWithCharactersAsync("hlt-char", Character("Hero", wounds: 12, armour: "leather-jerkin"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal("OWB:AP-1", res.GetProperty("hitLocationTableCode").GetString());
        var ap = res.GetProperty("hitLocationTable").EnumerateArray()
            .ToDictionary(r => r.GetProperty("location").GetString()!, r => r.GetProperty("armourPoints").GetInt32());
        Assert.Equal(1, ap["Body"]);
        Assert.Equal(0, ap["Head"]);
    }

    [Fact]
    public async Task Get_Resolution_CarriesToughnessBonusAndRowSoak_ForCharacterAndStatBlock()
    {
        var (client, ids) = await SignInWithCharactersAsync("soak", Character("Hero", wounds: 12, armour: "leather-jerkin"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var resolutions = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions");
        foreach (var c in resolutions.EnumerateObject())
        {
            var tb = c.Value.GetProperty("toughnessBonus").GetInt32();
            var rows = c.Value.GetProperty("hitLocationTable").EnumerateArray().ToArray();
            Assert.NotEmpty(rows);
            Assert.All(rows, r => Assert.Equal(tb + r.GetProperty("armourPoints").GetInt32(), r.GetProperty("soak").GetInt32()));
        }
    }

    [Fact]
    public async Task Get_StatBlockCombatant_HitLocationTableIsItsOwn()
    {
        var client = await SignInAsync("hlt-own");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "centigor" } });

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal("OWB:AP-5", res.GetProperty("hitLocationTableCode").GetString());
        Assert.Equal(["Head", "Right Arm", "Left Arm", "Body", "Right Front Leg", "Left Front Leg", "Right Rear Leg", "Left Rear Leg"],
            res.GetProperty("hitLocationTable").EnumerateArray().Select(r => r.GetProperty("location").GetString()).ToArray());
    }

    [Fact]
    public async Task Get_HitLocationTable_IgnoresBookFilter()
    {
        var (client, ids) = await SignInWithCharactersAsync("hlt-filter", Character("Hero", wounds: 12));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });
        var put = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = new[] { new { code = "WFRPCore", enabled = true }, new { code = "NDM", enabled = false } } }),
        };
        put.Headers.Add("X-XSRF-TOKEN", await TestAuth.GetAntiforgeryTokenAsync(client));
        (await client.SendAsync(put)).EnsureSuccessStatusCode();

        var res = (await Get(client, $"/api/encounters/{id}")).GetProperty("resolutions").GetProperty("c1");

        Assert.Equal(6, res.GetProperty("hitLocationTable").GetArrayLength());
    }

    [Fact]
    public async Task Damage_UnknownLocation_Is400()
    {
        var client = await SignInAsync("dmg-badloc");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" }, count = 2 });

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5, location = "bdy" }, HttpStatusCode.BadRequest);

        Assert.Equal("unknown_location", error.GetProperty("code").GetString());
        Assert.Equal("location", error.GetProperty("field").GetString());
        Assert.Contains("for Bandit #1:", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Damage_LocationIsCaseAndSpaceInsensitive()
    {
        var client = await SignInAsync("dmg-looseloc");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var body = await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5, location = " body " });

        Assert.Equal("Body", body.GetProperty("location").GetString());
    }

    [Fact]
    public async Task Damage_IgnoreArmour_IgnoresBogusLocation()
    {
        var client = await SignInAsync("dmg-ignoreloc");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5, location = "bdy", ignoreArmour = true });
    }

    [Fact]
    public async Task Damage_MissingLocation_Is400()
    {
        var client = await SignInAsync("dmg-noloc");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5 }, HttpStatusCode.BadRequest);

        Assert.Equal("location_required", error.GetProperty("code").GetString());
    }

    [Fact]
    public async Task Damage_UnknownCombatant_Is404()
    {
        var client = await SignInAsync("dmg-nocombatant");
        var id = await CreateEncounter(client);

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c9", amount = 5, ignoreArmour = true }, HttpStatusCode.NotFound);

        Assert.Equal("combatant_not_found", error.GetProperty("code").GetString());
    }

    // ---- unresolved reference --------------------------------------------------------------------

    [Fact]
    public async Task DeletedCharacter_GetStays200_StateByteIdentical_DamageIs404_WoundsStillEditable()
    {
        var (client, ids) = await SignInWithCharactersAsync("dangling", Character("Doomed", wounds: 9), Character("Kept"));
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[0] } });
        await AddCombatant(client, id, new { @ref = new { type = "character", id = ids[1] } });
        var before = await Get(client, $"/api/encounters/{id}");

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var delete = await TestAuth.DeleteWithTokenAsync(client, $"/api/characters/{ids[0]}", token);
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);

        var after = await Get(client, $"/api/encounters/{id}");
        Assert.Equal(
            before.GetProperty("document").GetProperty("combatants")[0].GetRawText(),
            after.GetProperty("document").GetProperty("combatants")[0].GetRawText());
        var gone = after.GetProperty("resolutions").GetProperty("c1");
        Assert.Equal("unresolved", gone.GetProperty("status").GetString());
        Assert.Equal(ids[0].ToString(), gone.GetProperty("missingId").GetString());
        Assert.Equal("LightlyWounded", gone.GetProperty("woundState").GetString());
        Assert.Equal("resolved", after.GetProperty("resolutions").GetProperty("c2").GetProperty("status").GetString());

        var error = await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 5, ignoreArmour = true }, HttpStatusCode.NotFound);
        Assert.Equal("reference_unresolved", error.GetProperty("code").GetString());
        Assert.Contains(ids[0].ToString(), error.GetProperty("message").GetString());

        // GM edits wounds directly: PUT keeps the dangling ref and still saves.
        var doc = JsonNode.Parse(after.GetProperty("document").GetRawText())!.AsObject();
        doc["combatants"]![0]!["wounds"]!["current"] = 2;
        var saved = await Put(client, id, doc);
        Assert.Equal(2, saved.GetProperty("document").GetProperty("combatants")[0].GetProperty("wounds").GetProperty("current").GetInt32());
        Assert.Equal("unresolved", saved.GetProperty("resolutions").GetProperty("c1").GetProperty("status").GetString());
        Assert.Equal("HeavilyWounded", saved.GetProperty("resolutions").GetProperty("c1").GetProperty("woundState").GetString());
    }

    [Fact]
    public async Task DeletedStatBlockSlug_IsUnresolvedToo()
    {
        var client = await SignInAsync("dangling-slug");
        var id = await CreateEncounter(client);
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });
        await RewriteRefDirectly(id, new JsonObject { ["type"] = "statblock", ["slug"] = "gone-beast" });

        var body = await Get(client, $"/api/encounters/{id}");

        var r = body.GetProperty("resolutions").GetProperty("c1");
        Assert.Equal("unresolved", r.GetProperty("status").GetString());
        Assert.Equal("gone-beast", r.GetProperty("missingId").GetString());
    }

    // ---- PUT pipeline: invariants, references, schema --------------------------------------------

    [Fact]
    public async Task Put_WoundsAboveMax_IsRefusedNamingTheField()
    {
        var (client, id, doc) = await EncounterWithBandits("put-wounds");
        doc["combatants"]![0]!["wounds"]!["current"] = 13;

        var error = await PutError(client, id, doc);

        Assert.Equal("wounds_out_of_bounds", error.GetProperty("code").GetString());
        Assert.Equal("combatants[0].wounds.current", error.GetProperty("field").GetString());
    }

    [Fact]
    public async Task Put_ActiveIndexOutOfRange_IsRefused()
    {
        var (client, id, doc) = await EncounterWithBandits("put-index", count: 3);
        doc["activeIndex"] = 3;

        Assert.Equal("active_index_out_of_range", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Put_EmptyListWithIndexZero_IsAccepted()
    {
        var client = await SignInAsync("put-empty");
        var id = await CreateEncounter(client);
        var doc = JsonNode.Parse((await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText())!.AsObject();

        await Put(client, id, doc);
    }

    [Fact]
    public async Task Put_DuplicateSlotIds_AreRefusedEvenWhenTheSlotsDiffer()
    {
        var (client, id, doc) = await EncounterWithBandits("put-dup", count: 2);
        doc["combatants"]![1]!["id"] = "c1";
        doc["combatants"]![1]!["label"] = "Different";

        Assert.Equal("duplicate_combatant_id", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData(" heavily  WOUNDED ")]
    [InlineData("Lightly Wounded")]
    [InlineData("LIGHTLY\tWOUNDED")]
    public async Task Put_WoundDerivedCondition_IsRefused(string condition)
    {
        var (client, id, doc) = await EncounterWithBandits("put-cond");
        doc["combatants"]![0]!["conditions"] = new JsonArray(condition);

        Assert.Equal("derived_condition", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("Stunned")]
    [InlineData("Helpless")]
    [InlineData("Prone")]
    public async Task Put_CircumstanceConditions_AreAccepted(string condition)
    {
        var (client, id, doc) = await EncounterWithBandits($"put-ok-{condition}");
        doc["combatants"]![0]!["conditions"] = new JsonArray(condition);

        var saved = await Put(client, id, doc);

        Assert.Equal(condition, saved.GetProperty("document").GetProperty("combatants")[0].GetProperty("conditions")[0].GetString());
    }

    [Theory]
    [InlineData("yesterday", false)]
    [InlineData("1727900000", false)]
    [InlineData("2026-10-02T21:14:00Z", true)]
    [InlineData("2026-10-02T21:14:00.123Z", true)]
    [InlineData("2026-10-02T21:14:00+00:00", true)]
    [InlineData("2026-10-02T21:14:00+02:00", false)]
    public async Task Put_LogTimestamp_MustBeIso8601Utc(string ts, bool accepted)
    {
        var (client, id, doc) = await EncounterWithBandits($"put-ts-{ts.GetHashCode()}");
        doc["log"] = new JsonArray(new JsonObject { ["ts"] = ts, ["text"] = "GM note", ["source"] = "manual" });

        if (accepted)
        {
            await Put(client, id, doc);
        }
        else
        {
            Assert.Equal("invalid_log_timestamp", (await PutError(client, id, doc)).GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task Put_ForeignCharacterRef_IsRefusedAndNothingPersists()
    {
        var (_, theirs) = await SignInWithCharactersAsync("put-foreign-owner", Character("Theirs"));
        var (client, id, doc) = await EncounterWithBandits("put-foreign");
        doc["combatants"]![0]!["ref"] = new JsonObject { ["type"] = "character", ["id"] = theirs[0].ToString() };

        var error = await PutError(client, id, doc);

        Assert.Equal("unresolved_reference", error.GetProperty("code").GetString());
        Assert.Equal("combatants[0].ref", error.GetProperty("field").GetString());
        var stored = await Get(client, $"/api/encounters/{id}");
        Assert.Equal("statblock", stored.GetProperty("document").GetProperty("combatants")[0].GetProperty("ref").GetProperty("type").GetString());
    }

    [Fact]
    public async Task Put_UnknownSlug_IsRefused()
    {
        var (client, id, doc) = await EncounterWithBandits("put-slug");
        doc["combatants"]![0]!["ref"] = new JsonObject { ["type"] = "statblock", ["slug"] = "nope" };

        Assert.Equal("unresolved_reference", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Put_SchemaVersionFour_IsRefusedBySchema()
    {
        var (client, id, doc) = await EncounterWithBandits("put-v4");
        doc["schemaVersion"] = 4;

        Assert.Equal("schema_validation_failed", (await PutError(client, id, doc)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Document_HoldsNoStatBlockOrRuleText_OnlyWoundsMaxIsDerived()
    {
        var (client, id, _) = await EncounterWithBandits("shape");
        await SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/damage", new { combatantId = "c1", amount = 9, location = "Left Leg" });

        var stored = await StoredDocument(id);

        Assert.Equal(["activeIndex", "combatants", "log", "mode", "name", "nameCounters", "phase", "round", "schemaVersion"],
            stored.AsObject().Select(p => p.Key).Order().ToArray());
        Assert.Equal(["baseName", "conditions", "criticalValue", "id", "initiative", "label", "notes", "ref", "wounds"],
            stored["combatants"]![0]!.AsObject().Select(p => p.Key).Order().ToArray());
    }

    // ---- ownership, auth -------------------------------------------------------------------------

    [Fact]
    public async Task OtherUsersEncounter_Is404ForGetPutDeleteAndOperations()
    {
        var (owner, id, doc) = await EncounterWithBandits("owner");
        var intruder = await SignInAsync("intruder");

        await SendError(intruder, HttpMethod.Get, $"/api/encounters/{id}", null, HttpStatusCode.NotFound);
        await SendError(intruder, HttpMethod.Put, $"/api/encounters/{id}", doc, HttpStatusCode.NotFound);
        await SendError(intruder, HttpMethod.Delete, $"/api/encounters/{id}", null, HttpStatusCode.NotFound);
        await SendError(intruder, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "statblock", slug = "bandit" } }, HttpStatusCode.NotFound);
        await SendError(intruder, HttpMethod.Post, $"/api/encounters/{id}/damage",
            new { combatantId = "c1", amount = 1, ignoreArmour = true }, HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.OK, (await owner.GetAsync($"/api/encounters/{id}")).StatusCode);
    }

    [Fact]
    public async Task Unauthenticated_Is401()
    {
        var client = _factory.CreateAuthClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/encounters")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync($"/api/encounters/{Guid.NewGuid()}")).StatusCode);
    }

    [Fact]
    public async Task Writes_WithoutAntiforgeryToken_Are400()
    {
        var (client, id, doc) = await EncounterWithBandits("csrf");

        foreach (var request in new[]
        {
            new HttpRequestMessage(HttpMethod.Post, "/api/encounters") { Content = JsonContent.Create(new { name = "x" }) },
            new HttpRequestMessage(HttpMethod.Put, $"/api/encounters/{id}") { Content = new StringContent(doc.ToJsonString(), Encoding.UTF8, "application/json") },
            new HttpRequestMessage(HttpMethod.Delete, $"/api/encounters/{id}"),
            new HttpRequestMessage(HttpMethod.Post, $"/api/encounters/{id}/combatants") { Content = JsonContent.Create(new { @ref = new { type = "statblock", slug = "bandit" } }) },
            new HttpRequestMessage(HttpMethod.Post, $"/api/encounters/{id}/damage") { Content = JsonContent.Create(new { combatantId = "c1", amount = 1, ignoreArmour = true }) },
        })
        {
            var response = await client.SendAsync(request);
            var error = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("invalid_antiforgery_token", error.GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task Delete_RemovesTheRow()
    {
        var client = await SignInAsync("delete");
        var id = await CreateEncounter(client);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        Assert.Equal(HttpStatusCode.NoContent, (await TestAuth.DeleteWithTokenAsync(client, $"/api/encounters/{id}", token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/encounters/{id}")).StatusCode);
    }

    // ---- migration on read -----------------------------------------------------------------------

    [Theory]
    [InlineData(1, "put")]
    [InlineData(1, "add")]
    [InlineData(1, "initiative")]
    [InlineData(1, "damage")]
    [InlineData(2, "put")]
    [InlineData(2, "add")]
    [InlineData(2, "initiative")]
    [InlineData(2, "damage")]
    public async Task LegacyRows_UpgradeInMemory_AndPersistOnNextWrite(int version, string operation)
    {
        var (client, id, doc) = await EncounterWithBandits($"legacy-{version}-{operation}", 2);
        doc["schemaVersion"] = version;
        doc.Remove("nameCounters");
        doc["log"] = new JsonArray(new JsonObject { ["ts"] = "2026-10-02T21:14:00Z", ["text"] = "Bandit A", ["source"] = "manual" });
        if (version == 1)
        {
            doc.Remove("mode");
            doc.Remove("phase");
        }
        foreach (var slot in doc["combatants"]!.AsArray().OfType<JsonObject>())
        {
            slot.Remove("baseName");
            slot["label"] = slot["id"]!.GetValue<string>() == "c1" ? "Bandit A" : "Bandit B";
            if (version == 1)
                slot.Remove("initiative");
        }
        await RewriteRow(id, row =>
        {
            row.SchemaVersion = version;
            row.Document = doc.ToJsonString();
        });

        var url = $"/api/encounters/{id}";
        var body = await Get(client, url);
        Assert.Equal(3, body.GetProperty("schemaVersion").GetInt32());
        Assert.True(JsonNode.DeepEquals(doc, await StoredDocument(id)));
        var migrated = JsonNode.Parse(body.GetProperty("document").GetRawText())!.AsObject();
        Assert.Equal("Bandit #1", migrated["combatants"]![0]!["label"]!.GetValue<string>());
        switch (operation)
        {
            case "put": await Put(client, id, migrated); break;
            case "add": await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } }); break;
            case "initiative": await SendOk(client, HttpMethod.Post, $"{url}/mode", new { mode = "run", initiatives = new { c1 = 20, c2 = 10 } }); break;
            case "damage": await SendOk(client, HttpMethod.Post, $"{url}/damage", new { combatantId = "c1", amount = 1, ignoreArmour = true }); break;
        }

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var saved = (await db.Encounters.FindAsync(id))!;
        Assert.Equal(3, saved.SchemaVersion);
        var stored = JsonNode.Parse(saved.Document)!;
        Assert.Equal(3, stored["schemaVersion"]!.GetValue<int>());
        Assert.True(JsonNode.DeepEquals(doc["log"]![0], stored["log"]![0]));
        Assert.Equal(operation == "add" ? 3 : 2, stored["nameCounters"]!["Bandit"]!.GetValue<int>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task BatchAndSuccessiveAdds_RetainCounterAfterLastRemoval(bool batch)
    {
        var client = await SignInAsync($"history-{batch}");
        var id = await CreateEncounter(client);
        var url = $"/api/encounters/{id}";
        var item = new { @ref = new { type = "statblock", slug = "bandit" }, label = " Goblin " };
        if (batch)
            await SendOk(client, HttpMethod.Post, $"{url}/combatants/batch", new { items = new[] { item, item, item } });
        else
            for (var i = 0; i < 3; i++)
                await AddCombatant(client, id, item);

        var doc = (await StoredDocument(id)).AsObject();
        var slots = doc["combatants"]!.AsArray();
        Assert.Equal(new[] { "Goblin #1", "Goblin #2", "Goblin #3" }, slots.Select(s => s!["label"]!.GetValue<string>()));
        slots.RemoveAt(2);
        await Put(client, id, doc);
        slots.Clear();
        await Put(client, id, doc);
        var reloaded = (await Get(client, url)).GetProperty("document");
        Assert.Equal(3, reloaded.GetProperty("nameCounters").GetProperty("Goblin").GetInt32());
        var next = await AddCombatant(client, id, item);
        Assert.Equal("Goblin #4", next.GetProperty("document").GetProperty("combatants")[0].GetProperty("label").GetString());
    }

    [Fact]
    public async Task StaleAndTamperedEdits_LeaveDocumentUnchanged()
    {
        var (client, id, old) = await EncounterWithBandits("tamper");
        var url = $"/api/encounters/{id}";
        var version = (await Get(client, url)).GetProperty("version").GetUInt32();
        await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" } });
        var before = await StoredDocument(id);
        var stale = await Send(client, HttpMethod.Put, url, old, version);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        var tampered = await Send(client, HttpMethod.Put, url, old);
        Assert.Equal(HttpStatusCode.BadRequest, tampered.StatusCode);
        var decimalCounter = before.DeepClone().AsObject();
        decimalCounter["nameCounters"]!["Bandit"] = JsonNode.Parse("2.0");
        await PutError(client, id, decimalCounter);
        foreach (var field in new[] { "id", "label", "baseName" })
        {
            var edit = before.DeepClone().AsObject();
            edit["combatants"]![0]![field] = "Fake";
            await PutError(client, id, edit);
        }
        Assert.True(JsonNode.DeepEquals(before, await StoredDocument(id)));
    }

    [Fact]
    public async Task ExhaustedCounter_IsRefusedAtomically()
    {
        var (client, id, doc) = await EncounterWithBandits("full-counter");
        doc["nameCounters"]!["Bandit"] = int.MaxValue;
        await RewriteRow(id, row => row.Document = doc.ToJsonString());
        await SendError(client, HttpMethod.Post, $"/api/encounters/{id}/combatants",
            new { @ref = new { type = "statblock", slug = "bandit" } }, HttpStatusCode.BadRequest);
        Assert.True(JsonNode.DeepEquals(doc, await StoredDocument(id)));
    }

    [Fact]
    public async Task MalformedLegacyRows_ReturnMigrationFailureForGetAndList()
    {
        var client = await SignInAsync("malformed-legacy");
        var id = await CreateEncounter(client);
        foreach (var (version, json) in new[]
        {
            (1, "null"), (1, "{}"), (1, """{"combatants":[null]}"""),
            (2, "{}"), (2, """{"combatants":[null]}"""),
            (2, """{"combatants":[{"label":"Rat"}]}"""),
            (2, """{"combatants":[{"ref":{}}]}"""),
            (2, """{"combatants":[{"ref":{"type":"character"}}]}"""),
        })
        {
            await RewriteRow(id, row =>
            {
                row.SchemaVersion = version;
                row.Document = json;
            });
            foreach (var path in new[] { $"/api/encounters/{id}", "/api/encounters" })
            {
                var error = await SendError(client, HttpMethod.Get, path, null, HttpStatusCode.BadRequest);
                Assert.Equal("encounter_migration_failed", error.GetProperty("code").GetString());
            }
        }
    }

    [Fact]
    public async Task StaleRow_WithNoStep_IsMigrationFailed_NeverDropped()
    {
        var client = await SignInAsync("migrate-missing");
        var id = await CreateEncounter(client);
        EncounterMigrations.Unregister(0);
        await RewriteRow(id, row => row.SchemaVersion = 0);

        var error = await SendError(client, HttpMethod.Get, $"/api/encounters/{id}", null, HttpStatusCode.BadRequest);

        Assert.Equal("encounter_migration_failed", error.GetProperty("code").GetString());
        Assert.Contains("schemaVersion 0", error.GetProperty("message").GetString());
        Assert.Equal(1, await RowCount()); // never dropped
    }

    // ---- plumbing --------------------------------------------------------------------------------

    private async Task<(HttpClient Client, Guid Id, JsonObject Doc)> EncounterWithBandits(string key, int count = 1)
    {
        var client = await SignInAsync(key);
        var id = await CreateEncounter(client);
        var body = await AddCombatant(client, id, new { @ref = new { type = "statblock", slug = "bandit" }, label = "Bandit", count });
        return (client, id, JsonNode.Parse(body.GetProperty("document").GetRawText())!.AsObject());
    }

    private async Task SetWounds(HttpClient client, Guid id, int current, int criticalValue = 0)
    {
        var doc = JsonNode.Parse((await Get(client, $"/api/encounters/{id}")).GetProperty("document").GetRawText())!.AsObject();
        doc["combatants"]![0]!["wounds"]!["current"] = current;
        doc["combatants"]![0]!["criticalValue"] = criticalValue;
        await Put(client, id, doc);
    }

    internal static async Task<Guid> CreateEncounter(HttpClient client, string name = "Test encounter") =>
        (await SendOk(client, HttpMethod.Post, "/api/encounters", new { name }, HttpStatusCode.Created)).GetProperty("id").GetGuid();

    internal static Task<JsonElement> AddCombatant(HttpClient client, Guid id, object body) =>
        SendOk(client, HttpMethod.Post, $"/api/encounters/{id}/combatants", body);

    internal static Task<JsonElement> Put(HttpClient client, Guid id, JsonObject doc) =>
        SendOk(client, HttpMethod.Put, $"/api/encounters/{id}", doc);

    private static Task<JsonElement> PutError(HttpClient client, Guid id, JsonObject doc) =>
        SendError(client, HttpMethod.Put, $"/api/encounters/{id}", doc, HttpStatusCode.BadRequest);

    internal static async Task<JsonElement> Get(HttpClient client, string url)
    {
        var response = await client.GetAsync(url);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

    internal static async Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string url, object? body, uint? ifMatch = null)
    {
        var request = new HttpRequestMessage(method, url);
        if (body is not null)
        {
            request.Content = body is JsonNode node
                ? new StringContent(node.ToJsonString(), Encoding.UTF8, "application/json")
                : JsonContent.Create(body);
        }

        request.Headers.Add("X-XSRF-TOKEN", await TestAuth.GetAntiforgeryTokenAsync(client));
        if (ifMatch is { } version)
        {
            request.Headers.TryAddWithoutValidation("If-Match", $"\"{version}\"");
        }

        return await client.SendAsync(request);
    }

    internal static async Task<JsonElement> SendOk(
        HttpClient client, HttpMethod method, string url, object? body, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await Send(client, method, url, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        return JsonDocument.Parse(text).RootElement;
    }

    internal static async Task<JsonElement> SendError(HttpClient client, HttpMethod method, string url, object? body, HttpStatusCode expected)
    {
        var response = await Send(client, method, url, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{(int)response.StatusCode}: {text}");
        return text.Length == 0 ? default : JsonDocument.Parse(text).RootElement;
    }

    private async Task<HttpClient> SignInAsync(string key)
    {
        var client = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false,
        });
        using var scope = _factory.Services.CreateScope();
        await TestAuth.CompleteFirstLoginAsync(client, scope.ServiceProvider.GetRequiredService<AppDbContext>(), "Google", key, key);
        return client;
    }

    private async Task<(HttpClient Client, Guid[] Ids)> SignInWithCharactersAsync(string key, params JsonObject[] documents)
    {
        var client = await SignInAsync(key);
        var ids = new List<Guid>();
        foreach (var document in documents)
        {
            var created = await SendOk(client, HttpMethod.Post, "/api/characters", document, HttpStatusCode.Created);
            ids.Add(created.GetProperty("id").GetGuid());
        }

        return (client, [.. ids]);
    }

    private async Task<JsonNode> StoredDocument(Guid id)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return JsonNode.Parse((await db.Encounters.FindAsync(id))!.Document)!;
    }

    private async Task RewriteRow(Guid id, Action<EncounterDocument> change)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = (await db.Encounters.FindAsync(id))!;
        change(row);
        await db.SaveChangesAsync();
    }

    private Task RewriteRefDirectly(Guid id, JsonObject reference) => RewriteRow(id, row =>
    {
        var doc = JsonNode.Parse(row.Document)!.AsObject();
        doc["combatants"]![0]!["ref"] = reference;
        row.Document = doc.ToJsonString();
    });

    private async Task<int> RowCount()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions.CountAsync(db.Encounters);
    }

    /// <summary>Same valid shape as the roll tests' character: no advances, so W 12 and T 30 (TB 3) exactly.</summary>
    internal static JsonObject Character(
        string name, int wounds = 12, int insanity = 0, string? armour = null, bool noWounds = false, int ag = 30, string kind = "pc") => new()
    {
        ["schemaVersion"] = 4,
        ["name"] = name,
        ["kind"] = kind,
        ["race"] = "human",
        ["sex"] = "female",
        ["books"] = new JsonArray("WFRPCore"),
        ["baseCharacteristics"] = new JsonObject
        {
            ["WS"] = 30, ["BS"] = 30, ["S"] = 30, ["T"] = 30, ["Ag"] = ag, ["Int"] = 30,
            ["WP"] = 30, ["Fel"] = 30, ["A"] = 1, ["W"] = noWounds ? null : 12, ["M"] = 4, ["Mag"] = 0, ["IP"] = 0, ["FP"] = 2,
        },
        ["advances"] = new JsonObject(),
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = false, ["advancesTaken"] = new JsonObject(), ["purchases"] = new JsonArray() }),
        ["freeAdvance"] = null,
        ["skills"] = new JsonArray(),
        ["talents"] = new JsonArray(),
        ["equipment"] = new JsonObject
        {
            ["weapons"] = new JsonArray(),
            ["armour"] = armour is null
                ? new JsonArray()
                : new JsonArray(new JsonObject { ["armourSlug"] = armour, ["craftsmanship"] = "Common" }),
            ["trappings"] = new JsonArray(),
            ["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 },
        },
        ["spells"] = new JsonArray(),
        ["vampire"] = null,
        ["insanities"] = new JsonArray(),
        ["injuries"] = new JsonArray(),
        ["state"] = new JsonObject { ["wounds"] = wounds, ["insanity"] = insanity, ["fate"] = 2, ["fortune"] = 2 },
        ["xp"] = new JsonObject { ["total"] = 0, ["spent"] = 0 },
        ["notes"] = "",
        ["shallyaMercyUsed"] = false,
        ["statBlockSlug"] = null,
    };
}

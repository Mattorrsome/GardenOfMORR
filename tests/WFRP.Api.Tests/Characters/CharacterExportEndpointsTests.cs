using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using WFRP.Api.Characters;
using WFRP.Api.Data;
using WFRP.Api.Endpoints.Characters;
using WFRP.Api.Export;
using WFRP.Api.Tests.Infrastructure;
using Xunit;

namespace WFRP.Api.Tests.Characters;

/// <summary>Never launches a browser: returns a canned outcome and records what it was asked for.</summary>
public sealed class FakePdfRenderer(PdfOutcome outcome) : IPdfRenderer
{
    public int Calls { get; private set; }
    public Guid? LastId { get; private set; }
    public KeyValuePair<string, string>? LastCookie { get; private set; }

    public Task<PdfOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        Calls++;
        LastId = characterId;
        LastCookie = sessionCookie;
        return Task.FromResult(outcome);
    }
}

public sealed class FakeCharacterImageRenderer(ImageOutcome outcome) : ICharacterImageRenderer
{
    public int Calls { get; private set; }
    public Guid? LastId { get; private set; }

    public Task<ImageOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct)
    {
        Calls++;
        LastId = characterId;
        return Task.FromResult(outcome);
    }
}

/// <summary>Story 24's I/O & Edge-Case Matrix for `/statblock`, `/export.md` and `/export.pdf`.</summary>
[Collection(PostgresCollection.Name)]
public class CharacterExportEndpointsTests(PostgresFixture fixture) : IAsyncLifetime
{
    public Task InitializeAsync() => fixture.ResetDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    private static readonly byte[] FakePdf = Encoding.ASCII.GetBytes("%PDF-fake");

    /// <summary>A signed-in client, its user id and a scope for inserting rows directly.</summary>
    private static async Task<(HttpClient Client, Guid UserId, AppDbContext Db)> SignInAsync(
        Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> factory, string subject)
    {
        var client = factory.CreateClient(new()
        {
            BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false,
        });
        var db = factory.Services.CreateScope().ServiceProvider.GetRequiredService<AppDbContext>();
        var userId = await TestAuth.CompleteFirstLoginAsync(client, db, "Google", subject, subject);
        return (client, userId, db);
    }

    private static async Task<Guid> InsertAsync(AppDbContext db, Guid ownerId, JsonObject document)
    {
        var row = new CharacterDocument
        {
            Id = Guid.NewGuid(), OwnerId = ownerId, SchemaVersion = 3, Name = document["name"]!.GetValue<string>(),
            Document = document.ToJsonString(), CreatedUtc = DateTime.UtcNow, UpdatedUtc = DateTime.UtcNow,
        };
        db.Characters.Add(row);
        await db.SaveChangesAsync();
        return row.Id;
    }

    private static async Task<JsonElement> GetJsonAsync(HttpClient client, string url)
    {
        var response = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    // ---- /statblock ----------------------------------------------------------------------
    [Fact]
    public async Task Statblock_NpcFromBestiary_ShowsTheEntrysSpecialRulesAndArmour()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-entry");
        var doc = ExportFixtures.Character("Bestigor");
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "bestigor";
        doc["equipment"]!["armour"] = new JsonArray();
        var id = await InsertAsync(db, userId, doc);
        var entry = await GetJsonAsync(client, "/api/statblocks/bestigor");

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        Assert.Equal(
            entry.GetProperty("specialRules").EnumerateArray().Select(r => r.GetProperty("slug").GetString()),
            body.GetProperty("specialRules").EnumerateArray().Select(r => r.GetProperty("slug").GetString()));
        Assert.NotEqual(0, body.GetProperty("specialRules").GetArrayLength());
        var armourNames = body.GetProperty("armour").EnumerateArray().Select(a => a.GetProperty("name").GetString()).ToList();
        Assert.All(entry.GetProperty("armour").EnumerateArray(), a => Assert.Contains(a.GetProperty("armourText").GetString(), armourNames));
        Assert.Equal(0, body.GetProperty("lores").GetArrayLength());
    }

    [Fact]
    public async Task ExportMd_NpcFromBestiary_ListsTheEntrysSpecialRulesAndLores()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-entry-md");
        var doc = ExportFixtures.Character("Lahmian");
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "lahmian";
        var id = await InsertAsync(db, userId, doc);
        var entry = await GetJsonAsync(client, "/api/statblocks/lahmian");

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");

        Assert.Contains("## Special Rules", md);
        Assert.Contains("## Lores", md);
        Assert.All(entry.GetProperty("specialRules").EnumerateArray(), r => Assert.Contains(r.GetProperty("name").GetString()!, md));
        Assert.All(entry.GetProperty("lores").EnumerateArray(), l => Assert.Contains(l.GetProperty("name").GetString()!, md));
    }

    [Fact]
    public async Task Statblock_ASkillSavedTwice_IsOneRow_TakenAgain()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-skill-twice");
        var doc = ExportFixtures.Character("Hans");
        doc["skills"] = new JsonArray(
            new JsonObject { ["skillSlug"] = "gossip", ["spec"] = null, ["mastery"] = 0, ["source"] = "race:human" },
            new JsonObject { ["skillSlug"] = "gossip", ["spec"] = null, ["mastery"] = 0, ["source"] = "career:boatman" });
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var gossip = Assert.Single(body.GetProperty("skills").EnumerateArray(), s => s.GetProperty("slug").GetString() == "gossip");
        Assert.Equal(10, gossip.GetProperty("mastery").GetInt32());
    }

    [Fact]
    public async Task Statblock_TextTrappings_AreListedWithTheTrappings()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-text-trappings");
        var doc = ExportFixtures.Character("Brute");
        doc["kind"] = "npc";
        doc["textTrappings"] = new JsonArray(new JsonObject { ["text"] = "Flail", ["quantity"] = 1 });
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        Assert.Contains("Flail", body.GetProperty("trappings").EnumerateArray().Select(t => t.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task Statblock_RetiredStatBlockSlug_RendersWithoutEntryContent()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-entry-retired");
        var doc = ExportFixtures.Character("Gone");
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "no-longer-in-the-bestiary";
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        Assert.Equal(0, body.GetProperty("specialRules").GetArrayLength());
        Assert.Equal(0, body.GetProperty("lores").GetArrayLength());
        Assert.Equal(["Leather Jack"], body.GetProperty("armour").EnumerateArray().Select(a => a.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task Statblock_HandWeaponAtSb4_CarriesResolvedDamage_AndMarkdownShowsIt()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-dmg");
        var doc = ExportFixtures.Character();
        doc["baseCharacteristics"]!["S"] = 40;
        doc["equipment"]!["weapons"] = JsonNode.Parse("""[{"weaponSlug":"hand-weapon","craftsmanship":"Common","equipped":true}]""");
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        Assert.Equal(4, body.GetProperty("weapons")[0].GetProperty("damage").GetInt32());
        Assert.Contains("Dmg 1d10+4", await client.GetStringAsync($"/api/characters/{id}/export.md"));
    }


    [Fact]
    public async Task Statblock_UnknownWeaponSlug_DamageIsNull()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-unknown-weapon");
        var doc = ExportFixtures.Character();
        doc["equipment"]!["weapons"] = JsonNode.Parse("""[{"weaponSlug":"no-such-weapon","craftsmanship":"Common","equipped":true}]""");
        var id = await InsertAsync(db, userId, doc);

        var weapon = (await GetJsonAsync(client, $"/api/characters/{id}/statblock")).GetProperty("weapons")[0];

        Assert.Equal(JsonValueKind.Null, weapon.GetProperty("damage").ValueKind);
        Assert.Equal("", weapon.GetProperty("damageFormula").GetString());
    }

    [Fact]
    public async Task StatBlock_VeryStrongHeld_RaisesStartingStrength()
    {
        // 2026-11-17: Very Strong "modifies your starting profile" -- S 30 + 5, no advance; SB from it.
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-very-strong");
        var doc = ExportFixtures.Character();
        doc["talents"]!.AsArray().Add(new JsonObject { ["talentSlug"] = "very-strong", ["times"] = 1, ["source"] = "table:2-4" });
        var id = await InsertAsync(db, userId, doc);

        var profile = (await GetJsonAsync(client, $"/api/characters/{id}/statblock")).GetProperty("characteristics");

        Assert.Equal(35, profile.GetProperty("s").GetInt32());
        Assert.Equal(3, profile.GetProperty("sb").GetInt32());
        Assert.Equal(41, profile.GetProperty("ws").GetInt32()); // untouched: base 31 + advance 10
    }

    [Fact]
    public async Task StatBlock_BestiaryTalent_AddsNoStartingBonus()
    {
        // A bestiary entry's printed profile already includes its own talents (Footpad prints Very Strong).
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-bestiary-talent");
        var doc = ExportFixtures.Character();
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "footpad";
        doc["talents"]!.AsArray().Add(new JsonObject { ["talentSlug"] = "very-strong", ["times"] = 1, ["source"] = "statblock:footpad" });
        var id = await InsertAsync(db, userId, doc);

        var profile = (await GetJsonAsync(client, $"/api/characters/{id}/statblock")).GetProperty("characteristics");

        Assert.Equal(30, profile.GetProperty("s").GetInt32());
    }

    [Fact]
    public async Task Statblock_OwnedPc_EnrichesSkillsWeaponsArmourAndProfile()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-pc");
        var id = await InsertAsync(db, userId, ExportFixtures.Character());

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var profile = body.GetProperty("characteristics");
        Assert.Equal(41, profile.GetProperty("ws").GetInt32()); // base 31 + advance 10
        Assert.Equal(38, profile.GetProperty("ag").GetInt32()); // base 33 + advance 5
        Assert.Equal(3, profile.GetProperty("sb").GetInt32());
        Assert.Equal(3, profile.GetProperty("tb").GetInt32());

        var skill = body.GetProperty("skills")[0];
        Assert.Equal("Ag", skill.GetProperty("characteristic").GetString());
        Assert.Equal(48, skill.GetProperty("effectiveValue").GetInt32()); // Ag 38 + mastery 10
        Assert.NotEmpty(skill.GetProperty("description").GetString()!);

        var weapon = body.GetProperty("weapons")[0];
        Assert.Equal("SB-4", weapon.GetProperty("damageFormula").GetString());
        Assert.Equal(3, weapon.GetProperty("qualities").GetArrayLength());
        Assert.All(weapon.GetProperty("qualities").EnumerateArray(),
            q => Assert.NotEmpty(q.GetProperty("description").GetString()!));

        Assert.Equal("Leather Jack", body.GetProperty("armour")[0].GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, skill.GetProperty("disabledBookCode").ValueKind);
    }

    [Fact]
    public async Task Statblock_NullCharacteristic_StaysNull_AndItsSkillsHaveNoEffectiveValue()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-null");
        var doc = ExportFixtures.Character();
        doc["baseCharacteristics"]!["Int"] = null;
        ((JsonArray)doc["skills"]!).Add(new JsonObject
        {
            ["skillSlug"] = "evaluate", ["spec"] = null, ["mastery"] = 0, ["source"] = "career:outlaw",
        });
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        Assert.Equal(JsonValueKind.Null, body.GetProperty("characteristics").GetProperty("int").ValueKind);
        var evaluate = body.GetProperty("skills").EnumerateArray().Single(s => s.GetProperty("slug").GetString() == "evaluate");
        Assert.Equal(JsonValueKind.Null, evaluate.GetProperty("effectiveValue").ValueKind);

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.Equal("| 41% | 28% | 30% | 34% | 38% | – | 31% | 27% |", md.Split('\n')[8]); // the absent Int is an en dash, not 0% (after the Career line)
        Assert.Contains("–", md);
    }

    [Fact]
    public async Task Statblock_SlugFromADisabledBook_IsStillReturned_WithDisabledBookCode()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-disabled");
        var doc = ExportFixtures.Character();
        ((JsonArray)doc["talents"]!).Add(new JsonObject { ["talentSlug"] = "focussed-strike", ["times"] = 1, ["source"] = "x" });
        var id = await InsertAsync(db, userId, doc);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var put = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = new[] { new { code = "WFRPCore", enabled = true }, new { code = "NDM", enabled = false } } }),
        };
        put.Headers.Add("X-XSRF-TOKEN", token);
        (await client.SendAsync(put)).EnsureSuccessStatusCode();

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var talent = body.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "focussed-strike");
        Assert.Equal("NDM", talent.GetProperty("disabledBookCode").GetString());
        Assert.NotEmpty(talent.GetProperty("description").GetString()!);
        var rover = body.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "rover");
        Assert.Equal(JsonValueKind.Null, rover.GetProperty("disabledBookCode").ValueKind);
    }

    // ---- skill totals: talent bonuses (2026-11-03) ------------------------------------------------

    [Fact]
    public async Task Statblock_AlwaysOnTalentBonus_FoldsIntoTheSkill_AndExportMdBoldsTheTotal()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-keen");
        var doc = ExportFixtures.Character();
        ((JsonArray)doc["talents"]!).Add(new JsonObject { ["talentSlug"] = "keen-senses", ["times"] = 1, ["source"] = "x" });
        ((JsonArray)doc["skills"]!).Add(new JsonObject { ["skillSlug"] = "perception", ["spec"] = null, ["mastery"] = 0, ["source"] = "x" });
        var id = await InsertAsync(db, userId, doc);

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var perception = body.GetProperty("skills").EnumerateArray().Single(s => s.GetProperty("slug").GetString() == "perception");
        Assert.Equal(20, perception.GetProperty("bonus").GetInt32());
        Assert.Equal(49, perception.GetProperty("effectiveValue").GetInt32()); // Int 29 + Keen Senses 20

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.Contains("Int + 20% = **49%**", md);
        Assert.Contains("Ag + 10% = **48%**", md); // Concealment: mastery only
    }

    [Fact]
    public async Task Statblock_ConditionalTalent_CarriesLines_ForHeldAndMissingSkills()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-rover");
        var id = await InsertAsync(db, userId, ExportFixtures.Character());

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var rover = body.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "rover");
        var lines = rover.GetProperty("lines").EnumerateArray().ToList();
        Assert.Equal(58, lines[0].GetProperty("total").GetInt32()); // Concealment: Ag 38 + 10 + 10
        Assert.True(lines[1].GetProperty("halved").GetBoolean()); // Silent Move not held: ½ Ag
        Assert.Equal(29, lines[1].GetProperty("total").GetInt32());

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.Contains("Concealment (rural): Ag + 20% = **58%**", md);
        Assert.Contains("Silent Move (rural): ½ Ag + 10% = **29%**", md);
        ExportFixtures.AssertMarkdownCarriesProjection(body, md);
    }

    [Fact]
    public async Task Statblock_TalentFromADisabledBook_StillGrantsItsLines()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-disabled-lines");
        var doc = ExportFixtures.Character();
        ((JsonArray)doc["talents"]!).Add(new JsonObject { ["talentSlug"] = "focussed-strike", ["times"] = 1, ["source"] = "x" });
        var id = await InsertAsync(db, userId, doc);

        var token = await TestAuth.GetAntiforgeryTokenAsync(client);
        var put = new HttpRequestMessage(HttpMethod.Put, "/api/settings/books")
        {
            Content = JsonContent.Create(new { books = new[] { new { code = "WFRPCore", enabled = true }, new { code = "NDM", enabled = false } } }),
        };
        put.Headers.Add("X-XSRF-TOKEN", token);
        (await client.SendAsync(put)).EnsureSuccessStatusCode();

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var talent = body.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "focussed-strike");
        var line = talent.GetProperty("lines")[0];
        Assert.Equal("WS", line.GetProperty("characteristic").GetString());
        Assert.Equal(61, line.GetProperty("total").GetInt32()); // WS 41 + 20

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.Contains("WS (aimed melee attack) + 20% = **61%**", md);
    }

    [Fact]
    public async Task Statblock_Caster_CarriesSpellsInsanityTrappingsAndMoney()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-caster");
        var id = await InsertAsync(db, userId, ExportFixtures.Caster());

        var body = await GetJsonAsync(client, $"/api/characters/{id}/statblock");

        var spells = body.GetProperty("spells");
        Assert.Equal(2, spells.GetArrayLength());
        Assert.Equal(6, spells[0].GetProperty("castingNumber").GetInt32());
        Assert.Contains("magic missile", spells[0].GetProperty("description").GetString());

        var insanity = body.GetProperty("insanities")[0];
        Assert.Equal("Saw the Ruinous Powers", insanity.GetProperty("gainedFrom").GetString());
        Assert.NotEmpty(insanity.GetProperty("description").GetString()!);

        Assert.Equal(2, body.GetProperty("trappings")[0].GetProperty("quantity").GetInt32());
        Assert.Equal(3, body.GetProperty("money").GetProperty("gc").GetInt32());
        Assert.Equal(5, body.GetProperty("money").GetProperty("s").GetInt32());
        Assert.Equal(0, body.GetProperty("money").GetProperty("p").GetInt32());

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.Contains("## Spells", md);
        Assert.Contains("## Insanities", md);
        Assert.Contains("Rags ×2", md);
        Assert.Contains("**Money:** 3 gc, 5 s, 0 p", md);
        Assert.Contains("Gained from: Saw the Ruinous Powers", md);
    }

    [Fact]
    public async Task Statblock_Injuries_CarryNameDescriptionLocation_AndExportMdListsThemAfterInsanities()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-injury");
        var doc = ExportFixtures.Caster();
        doc["injuries"] = JsonNode.Parse("""
            [{"injurySlug":"lost-hand","location":"Arm"},{"injurySlug":"lost-arm","location":"Arm"},
             {"injurySlug":"lost-arm","location":"Arm"},{"injurySlug":"gone-injury","location":"Leg"}]
            """);
        var id = await InsertAsync(db, userId, doc);

        var response = await client.GetAsync($"/api/characters/{id}/statblock");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var injuries = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("injuries");

        Assert.Equal(4, injuries.GetArrayLength()); // both arms display twice
        var hand = injuries[0];
        Assert.Equal("lost-hand", hand.GetProperty("slug").GetString());
        Assert.Equal("Lost Hand", hand.GetProperty("name").GetString());
        Assert.Contains("requiring two hands", hand.GetProperty("description").GetString());
        Assert.Equal("Arm", hand.GetProperty("location").GetString());
        Assert.Equal(JsonValueKind.Null, hand.GetProperty("disabledBookCode").ValueKind);
        Assert.Equal("Lost Arm", injuries[2].GetProperty("name").GetString());
        Assert.Equal("Gone Injury", injuries[3].GetProperty("name").GetString());
        Assert.Equal("", injuries[3].GetProperty("description").GetString());

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        Assert.True(md.IndexOf("## Injuries", StringComparison.Ordinal) > md.IndexOf("## Insanities", StringComparison.Ordinal));
        Assert.Contains("- **Lost Hand** (Location: Arm): -20% penalty on Skill and Characteristic Tests requiring two hands", md);
        Assert.Contains("- **Gone Injury** (Location: Leg)\n", md);
        ExportFixtures.AssertMarkdownCarriesProjection(await GetJsonAsync(client, $"/api/characters/{id}/statblock"), md);
    }

    [Fact]
    public async Task EmptySections_AreAbsentFromMarkdown_ButMoneyStillPrints()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-empty");
        var doc = ExportFixtures.Character();
        doc["spells"] = new JsonArray();
        doc["insanities"] = new JsonArray();
        doc["equipment"]!["trappings"] = new JsonArray();
        doc["equipment"]!["money"] = new JsonObject { ["gc"] = 0, ["s"] = 0, ["p"] = 0 };
        var id = await InsertAsync(db, userId, doc);

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");

        Assert.DoesNotContain("## Spells", md);
        Assert.DoesNotContain("## Insanities", md);
        Assert.DoesNotContain("## Injuries", md);
        Assert.DoesNotContain("## Trappings", md);
        var statblock = await GetJsonAsync(client, $"/api/characters/{id}/statblock");
        Assert.Equal(0, statblock.GetProperty("injuries").GetArrayLength());
        Assert.Contains("**Money:** 0 gc, 0 s, 0 p", md);
    }

    [Fact]
    public async Task Statblock_SlugThatNoLongerResolves_IsKeptWithTitleCasedNameAndEmptyDescription()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-unresolved");
        var doc = ExportFixtures.Character();
        ((JsonArray)doc["talents"]!).Add(new JsonObject { ["talentSlug"] = "long-retired-talent", ["times"] = 1, ["source"] = "x" });
        ((JsonArray)doc["spells"]!).Add(new JsonObject { ["spellSlug"] = "gone-spell" });
        var id = await InsertAsync(db, userId, doc);

        var response = await client.GetAsync($"/api/characters/{id}/statblock");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var talent = body.GetProperty("talents").EnumerateArray().Single(t => t.GetProperty("slug").GetString() == "long-retired-talent");
        Assert.Equal("Long Retired Talent", talent.GetProperty("name").GetString());
        Assert.Equal("", talent.GetProperty("description").GetString());
        Assert.Contains(body.GetProperty("spells").EnumerateArray(), s => s.GetProperty("name").GetString() == "Gone Spell");
    }

    // ---- export.md -----------------------------------------------------------------------

    [Fact]
    public async Task ExportMd_SpecialisedSkill_ReadsSkillColonCapitalisedSpecialisation()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-spec");
        var doc = ExportFixtures.Character();
        ((JsonArray)doc["skills"]!).Add(new JsonObject
        {
            ["skillSlug"] = "common-knowledge", ["spec"] = "the Empire", ["mastery"] = 0, ["source"] = "career:outlaw",
        });
        var id = await InsertAsync(db, userId, doc);

        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");

        Assert.Contains("**Common Knowledge: The Empire**", md);
    }

    [Fact]
    public void CareerLine_FormatsCurrentAndEarlier()
    {
        Assert.Null(CharacterStatBlockProjection.CareerLine([]));
        Assert.Equal("Sergeant", CharacterStatBlockProjection.CareerLine([("Sergeant", false)]));
        Assert.Equal(
            "Sergeant · Earlier: Mercenary (Completed), Rat Catcher (Left)",
            CharacterStatBlockProjection.CareerLine([("Rat Catcher", false), ("Mercenary", true), ("Sergeant", false)]));
    }

    [Fact]
    public async Task ExportMarkdown_IncludesCareerLine()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-career");
        var doc = ExportFixtures.Character("Grethe Vogel");
        doc["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "outlaw", ["completed"] = true, ["advancesTaken"] = new JsonObject() },
            new JsonObject { ["careerSlug"] = "vagabond", ["completed"] = false, ["advancesTaken"] = new JsonObject() });
        var id = await InsertAsync(db, userId, doc);

        var statblock = await GetJsonAsync(client, $"/api/characters/{id}/statblock");
        var md = await (await client.GetAsync($"/api/characters/{id}/export.md")).Content.ReadAsStringAsync();

        Assert.Equal("Vagabond · Earlier: Outlaw (Completed)", statblock.GetProperty("career").GetString());
        Assert.Contains("**Career:** Vagabond · Earlier: Outlaw (Completed)", md);
    }

    [Fact]
    public async Task ExportMd_OwnedCharacter_IsMarkdownAttachment_WithEveryDescriptionInline()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-md");
        var id = await InsertAsync(db, userId, ExportFixtures.Character("Grethe Vogel"));

        var response = await client.GetAsync($"/api/characters/{id}/export.md");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/markdown; charset=utf-8", response.Content.Headers.ContentType!.ToString());
        Assert.Equal("attachment", response.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal("grethe-vogel.md", response.Content.Headers.ContentDisposition.FileName);

        var md = await response.Content.ReadAsStringAsync();
        Assert.Contains("# Grethe Vogel", md);
        Assert.DoesNotContain("expand", md, StringComparison.OrdinalIgnoreCase);

        var statblock = await GetJsonAsync(client, $"/api/characters/{id}/statblock");
        ExportFixtures.AssertMarkdownCarriesProjection(statblock, md);
    }

    [Fact]
    public async Task ExportTxt_ReturnsPlainTextWithoutMarkup()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-txt");
        var id = await InsertAsync(db, userId, ExportFixtures.Character("Grethe Vogel"));

        var response = await client.GetAsync($"/api/characters/{id}/export.txt");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/plain; charset=utf-8", response.Content.Headers.ContentType!.ToString());
        Assert.Equal("grethe-vogel.txt", response.Content.Headers.ContentDisposition!.FileName);
        var txt = await response.Content.ReadAsStringAsync();
        Assert.Contains("GRETHE VOGEL", txt);
        Assert.Contains("WS", txt);
        Assert.DoesNotContain("**", txt);
        Assert.DoesNotContain("#", txt);
        Assert.DoesNotContain("|", txt);
    }

    [Fact]
    public async Task ExportTxt_CarriesEverySectionAndValueTheMarkdownDoes()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-txt-parity");
        var doc = ExportFixtures.Caster();
        doc["name"] = "Lahmian";
        doc["kind"] = "npc";
        doc["statBlockSlug"] = "lahmian";
        var id = await InsertAsync(db, userId, doc);

        var projection = await GetJsonAsync(client, $"/api/characters/{id}/statblock");
        var md = await client.GetStringAsync($"/api/characters/{id}/export.md");
        var txt = await client.GetStringAsync($"/api/characters/{id}/export.txt");

        ExportFixtures.AssertMarkdownCarriesProjection(projection, txt, plain: true);
        var mdSections = md.Split('\n').Where(l => l.StartsWith("## ")).Select(l => l[3..]).ToList();
        Assert.Contains("Lores", mdSections);
        Assert.All(mdSections, s => Assert.Contains($"\n{s}\n\n", txt));
    }

    [Fact]
    public async Task ExportMd_NeverCallsThePdfRenderer()
    {
        var renderer = new FakePdfRenderer(PdfOutcome.Ok(FakePdf));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPdfRenderer>(renderer)));
        var (client, userId, db) = await SignInAsync(factory, "exp-md-norender");
        var id = await InsertAsync(db, userId, ExportFixtures.Character());

        (await client.GetAsync($"/api/characters/{id}/export.md")).EnsureSuccessStatusCode();

        Assert.Equal(0, renderer.Calls);
    }

    [Theory]
    [InlineData("Grethe Vogel", "grethe-vogel.md")]
    [InlineData("../../x\"; \r\n", "x.md")]
    [InlineData("???", "character.md")]
    [InlineData("", "character.md")]
    public void FileName_IsReducedToSlugCharacters_WithAFixedFallback(string name, string expected) =>
        Assert.Equal(expected, CharacterExportEndpoints.FileName(name, "md"));

    [Fact]
    public async Task ExportMd_HostileName_YieldsSanitisedFilename_AndNoHeaderInjection()
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, userId, db) = await SignInAsync(factory, "exp-hostile");
        var id = await InsertAsync(db, userId, ExportFixtures.Character("../../x\"; \r\n"));

        var response = await client.GetAsync($"/api/characters/{id}/export.md");

        Assert.Equal("x.md", response.Content.Headers.ContentDisposition!.FileName);
        Assert.False(response.Headers.Contains("Injected"));
        var md = await response.Content.ReadAsStringAsync();
        Assert.StartsWith("# ../../x\"; ", md); // the name is one line; a newline cannot start a new block
    }

    // ---- export.pdf (fake renderer) -------------------------------------------------------

    [Fact]
    public async Task ExportPdf_ReturnsPdfAttachment_AndHandsTheRendererTheCharacterIdAndSessionCookie()
    {
        var renderer = new FakePdfRenderer(PdfOutcome.Ok(FakePdf));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPdfRenderer>(renderer)));
        var (client, userId, db) = await SignInAsync(factory, "exp-pdf");
        var id = await InsertAsync(db, userId, ExportFixtures.Character("Grethe Vogel"));

        var response = await client.GetAsync($"/api/characters/{id}/export.pdf");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/pdf", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("grethe-vogel.pdf", response.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(FakePdf, await response.Content.ReadAsByteArrayAsync());
        Assert.Equal(id, renderer.LastId);
        Assert.NotNull(renderer.LastCookie);
        Assert.StartsWith(".AspNetCore.Session", renderer.LastCookie!.Value.Key);
    }

    [Fact]
    public async Task ExportPdf_RendererFailure_Is503PdfUnavailable_WhileMarkdownStillWorks()
    {
        var renderer = new FakePdfRenderer(PdfOutcome.Fail("no chromium"));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPdfRenderer>(renderer)));
        var (client, userId, db) = await SignInAsync(factory, "exp-503");
        var id = await InsertAsync(db, userId, ExportFixtures.Character());

        var pdf = await client.GetAsync($"/api/characters/{id}/export.pdf");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, pdf.StatusCode);
        var envelope = await pdf.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pdf_unavailable", envelope.GetProperty("code").GetString());
        Assert.Contains("Markdown", envelope.GetProperty("message").GetString());
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/characters/{id}/export.md")).StatusCode);
    }

    // ---- export.png (fake renderer) -------------------------------------------------------

    [Fact]
    public async Task ExportPng_ReturnsPng()
    {
        var renderer = new FakeCharacterImageRenderer(ImageOutcome.Ok(FakePdf));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<ICharacterImageRenderer>(renderer)));
        var (client, userId, db) = await SignInAsync(factory, "exp-png");
        var id = await InsertAsync(db, userId, ExportFixtures.Character("Grethe Vogel"));

        var response = await client.GetAsync($"/api/characters/{id}/export.png");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("image/png", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("grethe-vogel.png", response.Content.Headers.ContentDisposition!.FileName);
        Assert.Equal(FakePdf, await response.Content.ReadAsByteArrayAsync());
        Assert.Equal(id, renderer.LastId);
    }

    [Fact]
    public async Task ExportPng_RendererFails_503ImageUnavailable()
    {
        var renderer = new FakeCharacterImageRenderer(ImageOutcome.Fail("no chromium"));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<ICharacterImageRenderer>(renderer)));
        var (client, userId, db) = await SignInAsync(factory, "exp-png-503");
        var id = await InsertAsync(db, userId, ExportFixtures.Character());

        var response = await client.GetAsync($"/api/characters/{id}/export.png");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        var envelope = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("image_unavailable", envelope.GetProperty("code").GetString());
        Assert.Contains("Markdown", envelope.GetProperty("message").GetString());
    }

    // ---- ownership / auth / routing -------------------------------------------------------

    [Theory]
    [InlineData("statblock")]
    [InlineData("export.md")]
    [InlineData("export.txt")]
    [InlineData("export.pdf")]
    [InlineData("export.png")]
    public async Task AnotherUsersCharacter_Is404_OnEveryExportRoute(string route)
    {
        var renderer = new FakePdfRenderer(PdfOutcome.Ok(FakePdf));
        await using var baseFactory = new ApiFactory(fixture.ConnectionString);
        await using var factory = baseFactory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPdfRenderer>(renderer)));
        var (_, ownerId, db) = await SignInAsync(factory, $"exp-owner-{route}");
        var id = await InsertAsync(db, ownerId, ExportFixtures.Character());
        var (intruder, _, _) = await SignInAsync(factory, $"exp-intruder-{route}");

        Assert.Equal(HttpStatusCode.NotFound, (await intruder.GetAsync($"/api/characters/{id}/{route}")).StatusCode);
        Assert.Equal(0, renderer.Calls);
    }

    [Theory]
    [InlineData("statblock")]
    [InlineData("export.md")]
    [InlineData("export.txt")]
    [InlineData("export.pdf")]
    [InlineData("export.png")]
    public async Task Unauthenticated_Is401_OnEveryExportRoute(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var client = factory.CreateAuthClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync($"/api/characters/{Guid.NewGuid()}/{route}")).StatusCode);
    }

    [Theory]
    [InlineData("statblock")]
    [InlineData("export.md")]
    [InlineData("export.txt")]
    [InlineData("export.pdf")]
    [InlineData("export.png")]
    public async Task UnknownAndMalformedIds_Are404(string route)
    {
        await using var factory = new ApiFactory(fixture.ConnectionString);
        var (client, _, _) = await SignInAsync(factory, $"exp-404-{route}");

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/characters/{Guid.NewGuid()}/{route}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/characters/abc/{route}")).StatusCode);
    }

    // ---- static hosting -------------------------------------------------------------------

    [Fact]
    public async Task SpaDeepLink_ServesIndexHtml_ButUnknownApiPathStaysA404NotIndexHtml()
    {
        var spa = Directory.CreateTempSubdirectory("wfrp-spa-");
        File.WriteAllText(Path.Combine(spa.FullName, "index.html"), "<!doctype html><title>SPA-INDEX</title>");
        try
        {
            await using var baseFactory = new ApiFactory(fixture.ConnectionString);
            await using var factory = baseFactory.WithWebHostBuilder(b =>
                b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?> { ["Spa:Directory"] = spa.FullName })));
            var client = factory.CreateClient(new() { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

            var deepLink = await client.GetAsync($"/characters/{Guid.NewGuid()}/print");
            Assert.Equal(HttpStatusCode.OK, deepLink.StatusCode);
            Assert.Contains("SPA-INDEX", await deepLink.Content.ReadAsStringAsync());

            var root = await client.GetAsync("/");
            Assert.Contains("SPA-INDEX", await root.Content.ReadAsStringAsync());

            var api = await client.GetAsync("/api/nope");
            Assert.Equal(HttpStatusCode.NotFound, api.StatusCode);
            Assert.DoesNotContain("SPA-INDEX", await api.Content.ReadAsStringAsync());
        }
        finally
        {
            spa.Delete(recursive: true);
        }
    }

    // ---- AD-10: the filter-ignoring seam is centralised -----------------------------------

    [Fact]
    public void Handlers_NeverTouchIgnoreQueryFilters_TheResolverOwnsIt()
    {
        var source = File.ReadAllText(Path.Combine(
            RulesDbArtifact.RepoRoot, "src", "WFRP.Api", "Endpoints", "Characters", "CharacterExportEndpoints.cs"));
        Assert.DoesNotContain("IgnoreQueryFilters", source);
    }
}

internal static class ExportFixtures
{
    /// <summary>Built only from slugs in the real seed: concealment/rover/buckler/leather-jack/rags/magic-dart/the-beast-within.</summary>
    public static JsonObject Character(string name = "Grethe Vogel") => JsonNode.Parse($$$"""
        {
          "schemaVersion": 4, "name": {{{JsonSerializer.Serialize(name)}}}, "kind": "pc", "race": "human", "sex": "female",
          "books": ["WFRPCore"],
          "baseCharacteristics": {"WS":31,"BS":28,"S":30,"T":34,"Ag":33,"Int":29,"WP":31,"Fel":27,"A":1,"W":12,"M":4,"Mag":0,"IP":0,"FP":2},
          "advances": {"WS":10,"Ag":5,"W":2},
          "careerHistory": [{"careerSlug":"outlaw","completed":false,"advancesTaken":{}, "purchases": []}],
          "freeAdvance": null,
          "skills": [{"skillSlug":"concealment","spec":null,"mastery":10,"source":"career:outlaw"}],
          "talents": [{"talentSlug":"rover","times":1,"source":"career:outlaw"}],
          "equipment": {
            "weapons": [{"weaponSlug":"buckler","craftsmanship":"Common","equipped":true}],
            "armour": [{"armourSlug":"leather-jack","craftsmanship":"Common"}],
            "trappings": [{"trappingSlug":"rags","quantity":1}],
            "money": {"gc":3,"s":12,"p":4}
          },
          "spells": [], "vampire": null, "insanities": [], "injuries": [],
          "state": {"wounds":12,"insanity":0,"fate":2,"fortune":2},
          "xp": {"total":400,"spent":300}, "notes": "", "shallyaMercyUsed": false, "statBlockSlug": null
        }
        """)!.AsObject();

    public static JsonObject Caster()
    {
        var doc = Character();
        doc["spells"] = JsonNode.Parse("""[{"spellSlug":"magic-dart"},{"spellSlug":"sleep"}]""");
        doc["insanities"] = JsonNode.Parse("""[{"insanitySlug":"the-beast-within","gainedFrom":"Saw the Ruinous Powers"}]""");
        doc["equipment"]!["trappings"] = JsonNode.Parse("""[{"trappingSlug":"rags","quantity":2}]""");
        doc["equipment"]!["money"] = JsonNode.Parse("""{"gc":3,"s":5,"p":0}""");
        return doc;
    }

    private static readonly string[] TextProperties =
    [
        "name", "description", "characteristic", "specialisation", "specialRule", "range", "reload",
        "type", "locationsCovered", "castingTime", "target", "duration", "ingredient", "gainedFrom", "location",
        "condition",
    ];

    /// <summary>The drift guard: every name, description and value in the projection shows up in the
    /// Markdown (or, <paramref name="plain"/>, the text export: no bold, title uppercased). Numbers are
    /// checked in the form the writer prints them.</summary>
    public static void AssertMarkdownCarriesProjection(JsonElement projection, string markdown, bool plain = false)
    {
        void Walk(JsonElement e)
        {
            switch (e.ValueKind)
            {
                case JsonValueKind.Object:
                    foreach (var p in e.EnumerateObject())
                    {
                        if (p.Value.ValueKind == JsonValueKind.String && TextProperties.Contains(p.Name) && p.Value.GetString()!.Length > 0)
                        {
                            Assert.True(markdown.Contains(p.Value.GetString()!, plain ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal), $"Markdown is missing {p.Name}='{p.Value.GetString()}'");
                        }
                        else if (p.Name == "effectiveValue" && p.Value.ValueKind == JsonValueKind.Number)
                        {
                            Assert.Contains($"{p.Value.GetInt32()}%", markdown);
                        }
                        else if (p.Name == "total" && p.Value.ValueKind == JsonValueKind.Number)
                        {
                            Assert.Contains(plain ? $"{p.Value.GetInt32()}%" : $"**{p.Value.GetInt32()}%**", markdown);
                        }
                        else if (p.Name == "castingNumber" && p.Value.ValueKind == JsonValueKind.Number)
                        {
                            Assert.Contains($"CN {p.Value.GetInt32()}", markdown);
                        }
                        else if (p.Name == "money")
                        {
                            Assert.Contains($"{p.Value.GetProperty("gc").GetInt32()} gc, {p.Value.GetProperty("s").GetInt32()} s, {p.Value.GetProperty("p").GetInt32()} p", markdown);
                        }

                        Walk(p.Value);
                    }

                    break;
                case JsonValueKind.Array:
                    foreach (var item in e.EnumerateArray())
                    {
                        Walk(item);
                    }

                    break;
            }
        }

        Walk(projection);
    }
}

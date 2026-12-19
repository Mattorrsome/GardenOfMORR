using System.Text.Json.Nodes;
using WFRP.Api.Characters;
using WFRP.Api.Data.Rules.Entities;
using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export.Sheet;
using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Api.Tests.Export;

public class CharacterSheetProjectionTests
{
    private static readonly CharacteristicsDto Profile =
        new(41, 38, 35, 42, 33, 30, 36, 29, 1, 13, 3, 4, 4, 0, 0, 2);

    private static JsonObject Doc(string race = "human") => new()
    {
        ["race"] = race,
        ["sex"] = "male",
        ["xp"] = new JsonObject { ["total"] = 1250, ["spent"] = 1100 },
        ["careerHistory"] = new JsonArray(
            new JsonObject { ["careerSlug"] = "bounty-hunter", ["completed"] = true, ["advancesTaken"] = new JsonObject { ["WS"] = 20 } },
            new JsonObject { ["careerSlug"] = "watchman", ["completed"] = false, ["advancesTaken"] = new JsonObject { ["WS"] = 5 } }),
    };

    private static ResolvedRules Rules(
        Dictionary<string, Weapon>? weapons = null, Dictionary<string, Armour>? armour = null,
        Dictionary<string, Trapping>? trappings = null, Dictionary<string, Skill>? skills = null) => new(
        skills ?? new(), new Dictionary<string, Talent>(), weapons ?? new(), armour ?? new(), trappings ?? new(), new Dictionary<string, Spell>(),
        new Dictionary<string, Insanity>(), new Dictionary<string, PermanentInjury>(), new Dictionary<string, SkillDef>(), null, [],
        new Dictionary<string, string> { ["bounty-hunter"] = "Bounty Hunter", ["watchman"] = "Watchman" });

    private static CharacterStatBlockDto Dto(
        CharacteristicsDto? c = null, IReadOnlyList<CharacterSkillDto>? skills = null,
        IReadOnlyList<CharacterTalentDto>? talents = null, IReadOnlyList<CharacterWeaponDto>? weapons = null,
        IReadOnlyList<CharacterArmourDto>? armour = null, IReadOnlyList<CharacterSpellDto>? spells = null,
        IReadOnlyList<CharacterTrappingDto>? trappings = null) => new(
        Guid.NewGuid(), "Gunther Klopp", c ?? Profile, skills ?? [], talents ?? [], weapons ?? [], armour ?? [],
        spells ?? [], trappings ?? [], new CharacterMoneyDto(12, 3, 4), [], [], [], []);

    private static readonly IReadOnlyList<ProfileRowDto> Rows =
    [
        new("WS", 31, null, 10, 25, 41), new("Ag", 28, null, 0, 5, 33), new("W", 12, null, 3, 1, 13),
        new("SB", 3, null, null, null, 3),
    ];

    private static CharacterSheet Sheet(
        JsonObject? doc = null, CharacterStatBlockDto? dto = null, ResolvedRules? rules = null, IReadOnlyList<ProfileRowDto>? rows = null) =>
        CharacterSheetProjection.Build(doc ?? Doc(), dto ?? Dto(), rules ?? Rules(), rows ?? Rows);

    private static CharacterSkillDto Skill(string name, int mastery = 0, int? total = 40, string? spec = null) =>
        new(name.ToLowerInvariant().Replace(' ', '-'), name, spec, "Ag", mastery, total, "", null, 0);

    [Fact]
    public void Fate_IsSavedStateFate_ProfileFpUntouched()
    {
        var doc = Doc();
        doc["state"] = new JsonObject { ["fate"] = 1 };
        var s = Sheet(doc);
        Assert.Equal(1, s.Fate);
        Assert.Equal(2, s.Combat.FP);
        Assert.Null(Sheet().Fate);
    }

    [Fact]
    public void CareerPath_IsHistoryInOrder() => Assert.Equal("Bounty Hunter → Watchman", Sheet().CareerPath);

    [Fact]
    public void Experience_TotalSpentUnspent() => Assert.Equal("Total 1250 · Spent 1100 · Unspent 150", Sheet().Experience);

    [Fact]
    public void Identity_NameRaceGender()
    {
        var s = Sheet();
        Assert.Equal(("Gunther Klopp", "Human", "Male"), (s.Name, s.Race, s.Gender));
    }

    [Fact]
    public void Profile_Advance_IsCurrentCareerScheme()
    {
        var p = Sheet().Profile;
        Assert.Equal("+10", p["WS"].Advance);
        Assert.Equal("—", p["Ag"].Advance);
        Assert.Equal("+3", p["W"].Advance);
        Assert.Null(p["SB"].Advance);
        Assert.Equal((31, 41), (p["WS"].Starting, p["WS"].Current));
    }

    [Fact]
    public void BoxesTicked_CurrentCareerOnly() => Assert.Equal(1, Sheet().Profile["WS"].BoxesTicked); // 5 in current / 5, not 25 total

    [Fact]
    public void BoxesTicked_CappedAtSchemeBoxes()
    {
        var doc = Doc();
        doc["careerHistory"]![1]!["advancesTaken"] = new JsonObject { ["WS"] = 15, ["Ag"] = 5 };

        var p = Sheet(doc).Profile;

        Assert.Equal(2, p["WS"].BoxesTicked); // ceiling +10 = 2 boxes
        Assert.Equal(0, p["Ag"].BoxesTicked); // no advance here
    }

    [Fact]
    public void Skill_OnSheet_MatchedByPrintedName()
    {
        var s = Sheet(dto: Dto(skills: [Skill("perception")])).Skills.Single();
        Assert.Equal(("Perception", true, true), (s.Name, s.Basic, s.OnSheet));
    }

    [Fact]
    public void Skill_Advanced_OnSheetNotBasic()
    {
        var s = Sheet(dto: Dto(skills: [Skill("Channelling")])).Skills.Single();
        Assert.Equal((true, false), (s.OnSheet, s.Basic));
    }

    [Fact]
    public void Skill_Specialised_IsOffSheet()
    {
        var rules = Rules(skills: new() { ["speak-language"] = new Skill { Slug = "speak-language", Type = "Basic" } });
        var s = Sheet(dto: Dto(skills: [new("speak-language", "Speak Language", "Reikspiel", "Int", 0, 30, "", null, 0)]), rules: rules).Skills.Single();
        Assert.Equal(("Speak Language (Reikspiel)", false, true), (s.Name, s.OnSheet, s.Basic));
    }

    [Fact]
    public void Mastery_SetsPlus10Plus20()
    {
        var skills = Sheet(dto: Dto(skills: [Skill("Charm", 0), Skill("Gossip", 10), Skill("Haggle", 20)])).Skills;
        Assert.Equal([(false, false), (true, false), (true, true)], skills.Select(s => (s.Plus10, s.Plus20)));
    }

    [Fact]
    public void RelatedTalents_FromTalentLinesNamingSkill()
    {
        var talent = new CharacterTalentDto("dealmaker", "Dealmaker", 1, "", null,
            [new TestLineDto("Haggle", "Fel", false, 10, 50, null)]);
        var other = new CharacterTalentDto("hardy", "Hardy", 1, "", null, []);

        var s = Sheet(dto: Dto(skills: [Skill("Haggle")], talents: [talent, other])).Skills.Single();

        Assert.Equal("Dealmaker", s.RelatedTalents);
    }

    [Fact]
    public void Weapon_GroupFromRulesRow_QualityNamesOnly()
    {
        var row = new Weapon { Slug = "crossbow", Name = "Crossbow", Class = "Missile", GroupName = "Crossbow", DamageFormula = "3", Range = "30/60", Reload = "1 Full", Encumbrance = 30 };
        var w = CharacterStatBlockProjection.WeaponDto("crossbow", row, "Common", true, 3, null) with
        {
            Qualities = [new WeaponQualityDto("impact", "Impact", "Roll two d10.", "core")],
        };

        var sheet = Sheet(dto: Dto(weapons: [w]), rules: Rules(weapons: new() { ["crossbow"] = row }));

        Assert.Equal(new SheetWeapon("Crossbow", "Crossbow", "3", "30/60", "1 Full", "Impact"), sheet.Weapons.Single());
    }

    [Fact]
    public void ArmourPoints_PerLocation()
    {
        var jack = new Armour { Slug = "jack", Name = "Leather Jack", Type = "Light", LocationsCovered = "[\"Arms\",\"Body\"]", ArmourPoints = 1, Encumbrance = 20 };
        var cap = new Armour { Slug = "cap", Name = "Leather Cap", Type = "Leather", LocationsCovered = "[\"Head\"]", ArmourPoints = 1, Encumbrance = 10 };
        var a = new[]
        {
            CharacterStatBlockProjection.ArmourDto("jack", jack, "Common", null),
            CharacterStatBlockProjection.ArmourDto("cap", cap, "Common", null),
        };

        var s = Sheet(dto: Dto(armour: a), rules: Rules(armour: new() { ["jack"] = jack, ["cap"] = cap }));

        Assert.Equal(new SheetArmourPoints(1, 1, 1, 1, 0, 0), s.ArmourPoints);
        Assert.Equal(new SheetArmour("Leather Jack", "Arms, Body", 20, 1), s.Armour[0]);
    }

    [Fact]
    public void DodgeBlow_IsSkillTotal()
    {
        Assert.Equal("33%", Sheet(dto: Dto(skills: [Skill("Dodge Blow", total: 33)])).DodgeBlow);
        Assert.Null(Sheet().DodgeBlow);
    }

    [Fact]
    public void Movement_UsesRules() => Assert.Equal(Movement.Rates(4, 3, false), Sheet().Movement);

    [Fact]
    public void Wounds_IsTotalW() => Assert.Equal(13, Sheet().Wounds);

    [Fact]
    public void TotalEnc_SumsTrappingsWeaponsArmour_MaxEnc_IsEncumbranceLimit()
    {
        var lantern = new Trapping { Slug = "lantern", Name = "Lantern", Encumbrance = 10 };
        var sword = new Weapon { Slug = "sword", Name = "Sword", DamageFormula = "SB", Encumbrance = 100 };
        var jack = new Armour { Slug = "jack", Name = "Jack", LocationsCovered = "[\"Body\"]", ArmourPoints = 1, Encumbrance = 20 };
        var dto = Dto(
            trappings: [new("lantern", "Lantern", 2, null), new("", "Letter", 1, null)],
            weapons: [CharacterStatBlockProjection.WeaponDto("sword", sword, "Common", true, 3, null)],
            armour: [CharacterStatBlockProjection.ArmourDto("jack", jack, "Common", null)]);
        var rules = Rules(new() { ["sword"] = sword }, new() { ["jack"] = jack }, new() { ["lantern"] = lantern });

        var s = Sheet(dto: dto, rules: rules);

        Assert.Equal(140, s.TotalEnc);
        Assert.Equal(350, s.MaxEnc);
        Assert.Equal([new SheetTrapping("Lantern ×2", 20), new SheetTrapping("Letter", null)], s.Trappings);
        Assert.Equal(700, Sheet(Doc("dwarf"), Dto(new CharacteristicsDto(41, 38, 35, 42, 33, 30, 36, 29, 1, 13, 3, 4, 4, 0, 0, 2))).MaxEnc);
    }

    [Fact]
    public void AbsentCharacteristic_StaysNull()
    {
        var s = Sheet(dto: Dto(new CharacteristicsDto(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null)));
        Assert.Null(s.MaxEnc);
        Assert.Null(s.Movement);
        Assert.Null(s.Wounds);
        Assert.Equal(new SheetCombatScores(null, null, null, null, null, null), s.Combat);
    }

    [Fact]
    public void EmptyCharacter_DoesNotThrow()
    {
        var s = CharacterSheetProjection.Build([], Dto(), Rules(), []);
        Assert.Equal(("", "", "", "Total 0 · Spent 0 · Unspent 0"), (s.Race, s.Gender, s.CareerPath, s.Experience));
        Assert.Equal(16, s.Profile.Count);
    }

    [Fact]
    public void NoCareer_ProfileFromBaseAndCurrentCharacteristics()
    {
        var doc = new JsonObject { ["baseCharacteristics"] = new JsonObject { ["WS"] = 31, ["S"] = 35 } };

        var p = Sheet(doc, rows: []).Profile;

        Assert.Equal(new SheetProfileColumn(31, null, 41, 0), p["WS"]);
        Assert.Equal(new SheetProfileColumn(35, null, 35, 0), p["S"]);
        Assert.Equal(new SheetProfileColumn(3, null, 3, 0), p["SB"]);
    }

    [Fact]
    public void NonAsciiNames_Survive()
    {
        var dto = Dto(skills: [Skill("Charm")]) with { Name = "Jürgen Müller-Äpfel" };
        Assert.Equal("Jürgen Müller-Äpfel", Sheet(dto: dto).Name);
    }

    [Fact]
    public void Spells_Present_OnlyForCasters()
    {
        var spell = new CharacterSpellDto("fireball", "Fireball", 9, "1 Half", null, null, null, "Sulphur", null, "Burns.", null);

        var s = Sheet(dto: Dto(spells: [spell]));

        Assert.Equal(new SheetSpell("Fireball", 9, "1 Half", "Sulphur", "Burns."), s.Spells.Single());
        Assert.Empty(Sheet().Spells);
    }
}

using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Skill totals and conditional test lines (docs/superpowers/specs/2026-11-03-skill-totals-design.md).</summary>
public class TestTotalsTests
{
    private static readonly IReadOnlyDictionary<string, int?> Profile = new Dictionary<string, int?>
    {
        ["WS"] = 27, ["S"] = 41, ["Ag"] = 37, ["Int"] = 30, ["Fel"] = 25, ["WP"] = null,
    };

    private static readonly IReadOnlyDictionary<string, SkillDef> Catalog = new[]
    {
        new SkillDef("intimidate", "Intimidate", "S", IsBasic: true),
        new SkillDef("silent-move", "Silent Move", "Ag", IsBasic: true),
        new SkillDef("concealment", "Concealment", "Ag", IsBasic: true),
        new SkillDef("perception", "Perception", "Int", IsBasic: true),
        new SkillDef("torture", "Torture", "Fel", IsBasic: false),
        new SkillDef("channelling", "Channelling", "WP", IsBasic: false),
        new SkillDef("speak-language", "Speak Language", "Int", IsBasic: false),
        new SkillDef("trade", "Trade", "Int", IsBasic: false),
        new SkillDef("command", "Command", "WP", IsBasic: true),
    }.ToDictionary(s => s.Slug);

    private static TestBonus Skill(string slug, int bonus, string? condition = null, string[]? specs = null) =>
        new(slug, specs, null, bonus, condition);

    private static TestBonus Char(string key, int bonus, string condition) => new(null, null, key, bonus, condition);

    private static readonly BonusSource Menacing = new("menacing", [Skill("intimidate", 10), Skill("torture", 10)]);
    private static readonly BonusSource Beasts = new("silent-as-the-beasts-of-the-woods", [Skill("silent-move", 20), Skill("concealment", 10)]);
    private static readonly HeldSkill[] Bestigor = [new("intimidate", null, 10), new("silent-move", null, 0), new("concealment", null, 0)];

    private static TestTotalsResult Compute(IReadOnlyList<HeldSkill> skills, params BonusSource[] sources) =>
        TestTotals.Compute(Profile, skills, sources, Catalog);

    [Fact]
    public void Bestigor_FoldsAlwaysOnBonusesIntoSkills()
    {
        var result = Compute(Bestigor, Menacing, Beasts);

        Assert.Equal([new SkillTotal(20, 61), new SkillTotal(20, 57), new SkillTotal(10, 47)], result.Skills);
        Assert.False(result.Lines.ContainsKey("menacing")); // Torture: advanced, not held
    }

    [Fact]
    public void ConditionalSkillBonus_StacksOnTheAlwaysOnTotal_InTheSourcesEntry()
    {
        var rover = new BonusSource("rover", [Skill("concealment", 10, "rural"), Skill("silent-move", 10, "rural")]);

        var result = Compute(Bestigor, Menacing, Beasts, rover);

        Assert.Equal(
            [new TestLine("Concealment", "Ag", false, 20, 57, "rural"), new TestLine("Silent Move", "Ag", false, 30, 67, "rural")],
            result.Lines["rover"]);
        Assert.Equal(new SkillTotal(20, 57), result.Skills[1]); // a conditional never changes the skill
    }

    [Fact]
    public void AlwaysOnBonus_ForAMissingBasicSkill_IsAHalvedLine()
    {
        var result = Compute([], new BonusSource("keen-senses", [Skill("perception", 20)]));

        Assert.Equal([new TestLine("Perception", "Int", true, 20, 35, null)], result.Lines["keen-senses"]);
    }

    [Fact]
    public void MissingAdvancedSkill_HasNoLine()
    {
        var result = Compute([], new BonusSource("aethyric-attunement", [Skill("channelling", 10)]));

        Assert.Empty(result.Lines);
    }

    [Fact]
    public void CharacteristicBonus_AndPenalty()
    {
        var result = Compute(
            [],
            new BonusSource("night-goblins", [Char("WS", 5, "vs Dwarfs")]),
            new BonusSource("frenzy", [Char("WS", -10, "frenzied")]));

        Assert.Equal([new TestLine(null, "WS", false, 5, 32, "vs Dwarfs")], result.Lines["night-goblins"]);
        Assert.Equal([new TestLine(null, "WS", false, -10, 17, "frenzied")], result.Lines["frenzy"]);
    }

    [Fact]
    public void NullCharacteristic_NoLine_NullTotal()
    {
        var result = Compute([new HeldSkill("command", null, 0)], new BonusSource("stout-hearted", [Char("WP", 10, "Fear")]));

        Assert.Empty(result.Lines);
        Assert.Equal([new SkillTotal(0, null)], result.Skills);
    }

    [Fact]
    public void SpecialisedSkills_EachGetTheBonus()
    {
        var result = Compute(
            [new HeldSkill("speak-language", "Reikspiel", 0), new HeldSkill("speak-language", "Dark Tongue", 10)],
            new BonusSource("linguistics", [Skill("speak-language", 10)]),
            new BonusSource("seasoned-traveller", [Skill("speak-language", 10)]));

        Assert.Equal([new SkillTotal(20, 50), new SkillTotal(30, 60)], result.Skills);
    }

    [Fact]
    public void SpecialisationScopedBonus_OnlyMatchingSpecialisation()
    {
        var result = Compute(
            [new HeldSkill("trade", "Artist", 0), new HeldSkill("trade", "Smith", 0)],
            new BonusSource("artistic", [Skill("trade", 20, specs: ["artist"])]));

        Assert.Equal([new SkillTotal(20, 50), new SkillTotal(0, 30)], result.Skills);
    }

    [Fact]
    public void DuplicateSource_CountsOnce()
    {
        var result = Compute([new HeldSkill("intimidate", null, 0)], Menacing, Menacing);

        Assert.Equal([new SkillTotal(10, 51)], result.Skills);
    }

    [Fact]
    public void ConditionalLine_NamesTheSpecialisation()
    {
        var result = Compute(
            [new HeldSkill("speak-language", "Reikspiel", 0)],
            new BonusSource("mimic-ish", [Skill("speak-language", 10, "accents")]));

        Assert.Equal([new TestLine("Speak Language (Reikspiel)", "Int", false, 10, 40, "accents")], result.Lines["mimic-ish"]);
    }
}

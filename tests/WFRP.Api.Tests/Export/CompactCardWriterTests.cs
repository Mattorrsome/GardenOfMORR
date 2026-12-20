using WFRP.Api.Endpoints.Rules.Dtos;
using WFRP.Api.Export;
using Xunit;

namespace WFRP.Api.Tests.Export;

public class CompactCardWriterTests
{
    private static readonly ExportDescriptions Off = new(false, false, false);
    private static readonly ExportDescriptions On = new(true, true, true);

    private static CompactCard Gunther(CharacteristicsDto? profile = null) => new(
        "Gunther Klopp", "Human, Watchman (ex-Bounty Hunter), Male",
        profile ?? new CharacteristicsDto(41, 38, 35, 42, 33, 30, 36, 29, 1, 13, 3, 4, 4, 0, 0, 2),
        [new("Dodge Blow", 33), new("Perception", 40)],
        [new("Strike Mighty Blow", "+1 damage with melee attacks."), new("Sharpshooter", "+10 Ballistic Skill.")],
        [new("Frenzy", "Goes berserk.")],
        [new("Hand Weapon", "WS 41", "4", null, null, []),
         new("Crossbow", "BS 38", "4", "30/60", "1 Full", [new("Impact", "Roll two d10 for damage.")])],
        ["Leather Jack"], "Head 0 · Arms 1 · Body 1 · Legs 0",
        [new("Fireball (CN 9)", "Hurls a ball of fire.")],
        ["Frenzy of the Wind"], ["Lost Hand (Arm)"], ["Lantern", "Manacles"], "12 gc, 0 s, 0 p");

    private static string Md(CompactCard c, ExportDescriptions? d = null) => CompactCardWriter.Write(c, d ?? Off, plain: false);

    [Fact]
    public void Markdown_ProfileValuesPlain_SkillTotalsBold()
    {
        var md = Md(Gunther());

        Assert.Contains("| 41 |", md);
        Assert.DoesNotContain("| **41** |", md); // profile cells are never bold
        Assert.DoesNotContain("| 41% |", md);
        Assert.Contains("Perception **40**", md);
    }

    [Fact]
    public void Fate_LineWhenSet_AbsentWhenNull()
    {
        Assert.Contains("\n**Fate:** 1\n", Md(Gunther() with { Fate = 1 }));
        Assert.Contains("\nFate: 1\n", CompactCardWriter.Write(Gunther() with { Fate = 1 }, Off, plain: true));
        Assert.DoesNotContain("Fate", Md(Gunther()));
    }

    [Fact]
    public void Skills_NeverDescribed()
    {
        var md = Md(Gunther(), On);

        // The skill rows carry only name and total, whatever is ticked.
        Assert.Contains("**Skills:** Dodge Blow **33**, Perception **40**\n", md);
    }

    [Fact]
    public void TalentsTickOff_OneCommaLine() =>
        Assert.Contains("**Talents:** Strike Mighty Blow, Sharpshooter\n", Md(Gunther()));

    [Fact]
    public void TalentsTickOn_EntryPerLineWithDescription()
    {
        var md = Md(Gunther(), new(true, false, false));

        Assert.Contains("- Strike Mighty Blow: +1 damage with melee attacks.", md);
        Assert.DoesNotContain("Strike Mighty Blow, Sharpshooter", md);
    }

    [Fact]
    public void Weapon_Format() =>
        Assert.Contains("Crossbow (BS **38**, Dmg **4**, 30/60, 1 Full; Impact)", Md(Gunther()));

    [Fact]
    public void QualitiesTickOn_DescribesEachQuality()
    {
        Assert.DoesNotContain("Roll two d10", Md(Gunther()));
        Assert.Contains("Impact: Roll two d10 for damage.", Md(Gunther(), new(false, true, false)));
    }

    [Fact]
    public void SpecialRules_AlwaysFullText() =>
        Assert.Contains("Frenzy: Goes berserk.", Md(Gunther()));

    [Fact]
    public void Spells_NameAndCn_DescriptionOnlyWithTick()
    {
        var off = Md(Gunther());
        Assert.Contains("**Spells:** Fireball (CN 9)\n", off);
        Assert.DoesNotContain("Hurls a ball of fire.", off);
        Assert.Contains("Fireball (CN 9): Hurls a ball of fire.", Md(Gunther(), new(false, false, true)));
    }

    [Fact]
    public void Insanities_Injuries_Trappings_NamesOnly()
    {
        var md = Md(Gunther(), On);

        Assert.Contains("**Insanities:** Frenzy of the Wind\n", md);
        Assert.Contains("**Injuries:** Lost Hand (Arm)\n", md);
        Assert.Contains("**Trappings:** Lantern, Manacles\n", md);
        Assert.Contains("**Money:** 12 gc, 0 s, 0 p\n", md);
    }

    [Fact]
    public void AbsentCharacteristic_IsEnDash() =>
        Assert.Contains("| 41 | – | 35 |", Md(Gunther(new CharacteristicsDto(41, null, 35, 42, 33, 30, 36, 29, 1, 13, 3, 4, 4, 0, 0, 2))));

    [Fact]
    public void Plain_HasNoMarkup()
    {
        var txt = CompactCardWriter.Write(Gunther(), On, plain: true);

        Assert.DoesNotContain("**", txt);
        Assert.DoesNotContain("#", txt);
        Assert.DoesNotContain("|", txt);
        Assert.Contains("GUNTHER KLOPP", txt);
        Assert.Contains("Perception 40", txt);
        Assert.Contains("Crossbow (BS 38, Dmg 4, 30/60, 1 Full; Impact)", txt);
    }

    [Fact]
    public void EmptyRows_Omitted()
    {
        var bare = Gunther() with
        {
            Identity = null, Skills = [], Talents = [], SpecialRules = [], Weapons = [], Armour = [], ArmourPoints = null,
            Spells = [], Insanities = [], Injuries = [], Trappings = [], Money = null,
        };
        var md = Md(bare, On);

        foreach (var label in new[] { "Skills:", "Talents:", "Special Rules:", "Weapons:", "Armour:", "Spells:", "Insanities:", "Injuries:", "Trappings:", "Money:" })
        {
            Assert.DoesNotContain(label, md);
        }
    }

    [Fact]
    public void Identity_ShownUnderTheName()
    {
        var md = Md(Gunther());

        Assert.StartsWith("# Gunther Klopp\n\n*Human, Watchman (ex-Bounty Hunter), Male*\n", md);
    }
}

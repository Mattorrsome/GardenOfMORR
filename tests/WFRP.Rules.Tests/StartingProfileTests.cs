using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Talents that "modify your starting profile" (2026-11-17): Very Strong S +5, Hardy W +1, ….</summary>
public class StartingProfileTests
{
    private static readonly Dictionary<string, IReadOnlyList<ProfileBonus>> Catalog = new()
    {
        ["very-strong"] = [new ProfileBonus("S", 5)],
        ["hardy"] = [new ProfileBonus("W", 1)],
        ["fleet-footed"] = [new ProfileBonus("M", 1)],
    };

    [Fact]
    public void Apply_AddsEachBonusToItsKey()
    {
        var starting = StartingProfile.Apply(
            new Dictionary<string, int?> { ["S"] = 31, ["T"] = 30, ["W"] = 11 },
            [new ProfileBonus("S", 5), new ProfileBonus("W", 1)]);

        Assert.Equal(36, starting["S"]);
        Assert.Equal(30, starting["T"]);
        Assert.Equal(12, starting["W"]);
    }

    [Fact]
    public void Apply_NullBaseStaysNull()
    {
        var starting = StartingProfile.Apply(new Dictionary<string, int?> { ["S"] = null }, [new ProfileBonus("S", 5)]);

        Assert.Null(starting["S"]);
    }

    [Fact]
    public void BonusesFor_SameTalentTwice_CountsOnce()
    {
        var bonuses = StartingProfile.BonusesFor(
            [new HeldTalent("very-strong", "race:human"), new HeldTalent("very-strong", "table:2-4")], Catalog);

        Assert.Equal([("very-strong", new ProfileBonus("S", 5))], bonuses);
    }

    [Fact]
    public void BonusesFor_StatblockSource_AddsNothing()
    {
        // A bestiary entry's printed profile already includes its talents.
        var bonuses = StartingProfile.BonusesFor([new HeldTalent("very-strong", "statblock:footpad")], Catalog);

        Assert.Empty(bonuses);
    }

    [Fact]
    public void BonusesFor_StatblockAndCareerRow_AddsNothing()
    {
        // A footpad who also takes Lightning Reflexes from Thug: the printed profile already has it.
        var bonuses = StartingProfile.BonusesFor(
            [new HeldTalent("very-strong", "statblock:footpad"), new HeldTalent("very-strong", "career:thug")], Catalog);

        Assert.Empty(bonuses);
    }

    [Fact]
    public void BonusesFor_HardyAndFleetFooted_RaiseWAndM()
    {
        var bonuses = StartingProfile.BonusesFor(
            [new HeldTalent("hardy", "table:2-4"), new HeldTalent("fleet-footed", null), new HeldTalent("savvy", null)], Catalog);

        Assert.Equal([new ProfileBonus("W", 1), new ProfileBonus("M", 1)], bonuses.Select(b => b.Bonus));
    }
}

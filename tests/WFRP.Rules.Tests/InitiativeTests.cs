using WFRP.Rules.Combat;
using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Rules.Tests;

public class InitiativeTests
{
    private static PresetDieSource D10(params int[] values) =>
        new(new FixedSeedDieSource(1), new Dictionary<int, IReadOnlyList<int>> { [10] = values });

    private static InitiativeEntry E(int? init, int? ag = null) => new(init, ag);

    [Fact]
    public void Roll_AddsD10ToAgility() =>
        Assert.Equal((7, 38), Initiative.Roll(31, D10(7)));

    [Fact]
    public void Insert_HigherInitiativeGoesFirst() =>
        Assert.Equal(1, Initiative.InsertionIndex([E(20), E(10)], E(15), D10()));

    [Fact]
    public void Insert_NullInitiativeGoesLast()
    {
        Assert.Equal(2, Initiative.InsertionIndex([E(20), E(null)], E(null), D10()));
        Assert.Equal(1, Initiative.InsertionIndex([E(20), E(null)], E(5), D10()));
    }

    [Fact]
    public void Insert_EqualInitiative_HigherAgilityFirst()
    {
        Assert.Equal(0, Initiative.InsertionIndex([E(12, 30)], E(12, 40), D10()));
        Assert.Equal(1, Initiative.InsertionIndex([E(12, 30)], E(12, 20), D10()));
    }

    [Fact]
    public void Insert_EqualInitiativeEqualAgility_RollOffThenStable()
    {
        var dice = D10(3, 8);
        Assert.Equal(1, Initiative.InsertionIndex([E(12, 30)], E(12, 30), dice));
        Assert.Equal(2, Initiative.InsertionIndex([E(12, 30), E(12, 30)], E(5, 10), dice));
    }

    [Fact]
    public void Insert_RollOffTieRerolls() =>
        Assert.Equal(0, Initiative.InsertionIndex([E(12, 30)], E(12, 30), D10(4, 4, 9, 2)));

    [Fact]
    public void Insert_ManualEntrySortsAfterEqualCombatants()
    {
        Assert.Equal(1, Initiative.InsertionIndex([E(12, 30)], E(12, null), D10()));
        Assert.Equal(0, Initiative.InsertionIndex([E(12, null)], E(12, 30), D10()));
    }
}

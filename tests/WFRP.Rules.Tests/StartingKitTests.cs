using WFRP.Rules.Dice;
using WFRP.Rules.Generation;
using Xunit;

namespace WFRP.Rules.Tests;

public class StartingKitTests
{
    [Fact]
    public void Items_AreTheUniversalKit_InOrder()
    {
        StartingKitItem[] expected =
        [
            new(StartingKitItemKind.Weapon, "dagger", null, 1),
            new(StartingKitItemKind.Weapon, "hand-weapon", null, 1),
            new(StartingKitItemKind.Trapping, "cloak", null, 1),
            new(StartingKitItemKind.Trapping, "backpack", null, 1),
            new(StartingKitItemKind.Trapping, "blanket", null, 1),
            new(StartingKitItemKind.Trapping, "tankard-wooden", null, 1),
            new(StartingKitItemKind.Trapping, "cutlery-wooden", null, 1),
            new StartingKitItem(StartingKitItemKind.Text, null, "Common clothing (shirt, breeches, worn boots)", 1),
        ];
        Assert.Equal(expected, StartingKit.Items);
    }

    [Fact]
    public void RollStartingMoney_IsTwoD10_Summed()
    {
        var dice = new QueueDieSource(3, 9);
        Assert.Equal(12, StartingKit.RollStartingMoney(dice));
    }

    [Fact]
    public void RollStartingMoney_StaysIn2To20()
    {
        var dice = new FixedSeedDieSource(7);
        for (var i = 0; i < 1000; i++) Assert.InRange(StartingKit.RollStartingMoney(dice), 2, 20);
    }

    private sealed class QueueDieSource(params int[] values) : IDieSource
    {
        private readonly Queue<int> _values = new(values);

        public int Roll(int sides)
        {
            Assert.Equal(10, sides);
            return _values.Dequeue();
        }
    }
}

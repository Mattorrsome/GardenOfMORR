using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Rules.Tests;

public class DieExpressionTests
{
    [Fact]
    public void D100_RollsOneDieOfHundredSides()
    {
        var dieSource = new FixedSeedDieSource(1);
        var roll = DieExpression.Evaluate("d100", dieSource);

        Assert.Single(roll.Dice);
        Assert.InRange(roll.Dice[0], 1, 100);
        Assert.Equal(roll.Dice[0], roll.Total);
    }

    [Fact]
    public void OneD10_RollsOneDieOfTenSides()
    {
        var dieSource = new FixedSeedDieSource(1);
        var roll = DieExpression.Evaluate("1d10", dieSource);

        Assert.Single(roll.Dice);
        Assert.InRange(roll.Dice[0], 1, 10);
        Assert.Equal(roll.Dice[0], roll.Total);
    }

    [Fact]
    public void TwoD10Plus30_SumsBothDiceThenAddsModifier()
    {
        var dieSource = new StubDieSource(sides => sides == 10 ? 7 : throw new InvalidOperationException());
        var roll = DieExpression.Evaluate("2d10+30", dieSource);

        Assert.Equal(new[] { 7, 7 }, roll.Dice);
        Assert.Equal(44, roll.Total); // 7 + 7 + 30
    }

    [Theory]
    [InlineData("+5%", 5)]
    [InlineData("-5%", -5)]
    public void PercentLiteral_AddsOrSubtractsTheLiteralValue(string notation, int expected)
    {
        var dieSource = new StubDieSource(_ => throw new InvalidOperationException("should not roll"));
        var roll = DieExpression.Evaluate(notation, dieSource);

        Assert.Empty(roll.Dice);
        Assert.Equal(expected, roll.Total);
    }

    [Fact]
    public void Plus1d10Percent_RollsOneDieAndAddsItsResult()
    {
        var dieSource = new StubDieSource(sides => sides == 10 ? 6 : throw new InvalidOperationException());
        var roll = DieExpression.Evaluate("+1d10%", dieSource);

        Assert.Equal(new[] { 6 }, roll.Dice);
        Assert.Equal(6, roll.Total);
    }

    [Fact]
    public void Garbage_Throws()
    {
        var dieSource = new StubDieSource(_ => throw new InvalidOperationException());
        Assert.Throws<FormatException>(() => DieExpression.Evaluate("garbage", dieSource));
    }

    private sealed class StubDieSource(Func<int, int> roll) : IDieSource
    {
        public int Roll(int sides) => roll(sides);
    }
}

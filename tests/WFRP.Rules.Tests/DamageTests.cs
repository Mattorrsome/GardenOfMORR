using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class DamageTests
{
    [Fact]
    public void EvaluateDamageFormula_HandlesEveryCaseInTheFixture()
    {
        var cases = FixtureFile.DerivedValues().GetProperty("damageFormula");

        foreach (var testCase in cases.EnumerateArray())
        {
            var formula = testCase.GetProperty("formula").GetString()!;
            var strengthBonus = testCase.GetProperty("strengthBonus").GetInt32();
            var expected = testCase.GetProperty("expected").GetInt32();

            Assert.Equal(expected, Damage.EvaluateDamageFormula(formula, strengthBonus));
        }
    }

    [Theory]
    [InlineData("SB", 4, 4)]
    [InlineData("SB+1", 4, 5)]
    [InlineData("SB-3", 4, 1)]
    [InlineData("3", 0, 3)]
    [InlineData("0", 0, 0)]
    public void EvaluateDamageFormula_HandlesBothPrintedShapes(string formula, int sb, int expected)
    {
        Assert.Equal(expected, Damage.EvaluateDamageFormula(formula, sb));
    }

    [Fact]
    public void EvaluateDamageFormula_GarbageThrows()
    {
        Assert.Throws<FormatException>(() => Damage.EvaluateDamageFormula("garbage", 4));
    }

    [Fact]
    public void DamageTaken_ArielsWorkedExample()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("damageTaken")[0];

        var damage = fixture.GetProperty("damage").GetInt32();
        var tb = fixture.GetProperty("tb").GetInt32();
        var armourPoints = fixture.GetProperty("armourPoints").GetInt32();
        var expected = fixture.GetProperty("expected").GetInt32();

        Assert.Equal(expected, Damage.DamageTaken(damage, tb, armourPoints));
    }

    [Fact]
    public void DamageTaken_NeverGoesBelowZero()
    {
        Assert.Equal(0, Damage.DamageTaken(damage: 2, tb: 5, armourPoints: 3));
    }
}

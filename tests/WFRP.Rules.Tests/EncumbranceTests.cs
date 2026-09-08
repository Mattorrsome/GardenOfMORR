using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class EncumbranceTests
{
    [Fact]
    public void EncumbranceLimit_HasThreeMultiplierVariants()
    {
        var cases = FixtureFile.DerivedValues().GetProperty("encumbranceLimit");

        foreach (var testCase in cases.EnumerateArray())
        {
            var strength = testCase.GetProperty("strength").GetInt32();
            var carrierKind = Enum.Parse<CarrierKind>(testCase.GetProperty("carrierKind").GetString()!);
            var expected = testCase.GetProperty("expectedLimit").GetInt32();

            Assert.Equal(expected, Encumbrance.EncumbranceLimit(strength, carrierKind));
        }
    }

    [Fact]
    public void OwnEncumbranceValue_IsStrengthPlusToughnessTimesTen()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("ownEncumbranceValue")[0];

        var strength = fixture.GetProperty("strength").GetInt32();
        var toughness = fixture.GetProperty("toughness").GetInt32();
        var expected = fixture.GetProperty("expectedValue").GetInt32();

        Assert.Equal(expected, Encumbrance.OwnEncumbranceValue(strength, toughness));
    }

    [Fact]
    public void MovementPenalty_IsOneFullFiftyOver()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("movementPenalty")[0];

        var carried = fixture.GetProperty("carried").GetInt32();
        var limit = fixture.GetProperty("limit").GetInt32();
        var expected = fixture.GetProperty("expectedPenalty").GetInt32();

        Assert.Equal(expected, Encumbrance.MovementPenalty(carried, limit));
    }

    [Theory]
    [InlineData(450, 450, 0)]
    [InlineData(400, 450, 0)]
    [InlineData(499, 450, 0)]
    [InlineData(500, 450, -1)]
    [InlineData(600, 450, -3)]
    public void MovementPenalty_NeverPositiveAndFloorDivides(int carried, int limit, int expected)
    {
        Assert.Equal(expected, Encumbrance.MovementPenalty(carried, limit));
    }
}

using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class CharacteristicsTests
{
    [Fact]
    public void StrengthAndToughnessBonus_AreTheFirstDigit()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("strengthToughnessBonus")[0];

        var strength = fixture.GetProperty("strength").GetInt32();
        var toughness = fixture.GetProperty("toughness").GetInt32();

        Assert.Equal(fixture.GetProperty("expectedStrengthBonus").GetInt32(), Characteristics.StrengthBonus(strength));
        Assert.Equal(fixture.GetProperty("expectedToughnessBonus").GetInt32(), Characteristics.ToughnessBonus(toughness));
    }

    [Fact]
    public void CurrentCharacteristic_IsStartingPlusAdvances()
    {
        Assert.Equal(45, Characteristics.CurrentCharacteristic(starting: 30, advances: 15));
    }

    [Fact]
    public void EffectiveSkillValue_IsCharacteristicPlusMastery()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("effectiveSkillValue")[0];

        var characteristic = fixture.GetProperty("characteristic").GetInt32();
        var mastery = fixture.GetProperty("mastery").GetInt32();
        var expected = fixture.GetProperty("expected").GetInt32();

        Assert.Equal(expected, Characteristics.EffectiveSkillValue(characteristic, mastery));
    }
}

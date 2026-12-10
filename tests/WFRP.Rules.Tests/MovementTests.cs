using WFRP.Rules.Derived;
using Xunit;

namespace WFRP.Rules.Tests;

public class MovementTests
{
    [Fact] public void Rates_M4_SB3() => Assert.Equal(new MovementRates(4, 4, 8, 16, 24, 7, 3), Movement.Rates(4, 3, armourPenalty: false));
    [Fact] public void Rates_ArmourPenalty_LowersArmouredOnly() => Assert.Equal(3, Movement.Rates(4, 3, true).Armoured);
    [Fact] public void HeavyBodyArmour_Penalises() => Assert.True(Movement.HasArmourPenalty([("Heavy", "breastplate")], sturdy: false));
    [Fact] public void HelmetOnly_NoPenalty() => Assert.False(Movement.HasArmourPenalty([("Heavy", "helmet"), ("Light", "leather-jack")], false));
    [Fact] public void Sturdy_NoPenalty() => Assert.False(Movement.HasArmourPenalty([("Heavy", "full-plate-armour")], sturdy: true));
}

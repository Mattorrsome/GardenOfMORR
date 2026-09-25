using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers story 20's `SlaughterMargin`: the `RequiresMagicalWeapon` structural check (the
/// I/O matrix's "magic-weapon-gated creature", "ordinary creature", and "unrelated caveat" rows)
/// and the `MapToLabel` win-rate thresholds. `RunMonteCarlo` itself is exercised end-to-end by
/// `DuelSimulatorTests` and the corpus-wide calibration build gate.</summary>
public class SlaughterMarginTests
{
    [Theory]
    [InlineData("Hard (Impossible without a magic weapon or spells)")] // Wraith
    [InlineData("Average (Impossible without a magic weapon or spells)")] // Ghost
    public void RequiresMagicalWeapon_TrueForTheExactCaveatText(string printed)
    {
        Assert.True(SlaughterMargin.RequiresMagicalWeapon(printed));
    }

    [Theory]
    [InlineData("Easy (Routine for Night Goblin Fanatics)")] // unrelated caveat, not this pattern
    [InlineData("Average")] // plain label, no caveat
    [InlineData("Impossible")] // Dragon: bare label, no caveat -- not this structural check
    public void RequiresMagicalWeapon_FalseWithoutTheExactCaveatText(string printed)
    {
        Assert.False(SlaughterMargin.RequiresMagicalWeapon(printed));
    }

    [Fact]
    public void RequiresMagicalWeapon_FalseForNull()
    {
        Assert.False(SlaughterMargin.RequiresMagicalWeapon(null));
    }

    [Theory]
    [InlineData(1.0, "Very Easy")]
    [InlineData(0.99, "Very Easy")]
    [InlineData(0.95, "Easy")]
    [InlineData(0.70, "Routine")]
    [InlineData(0.50, "Average")]
    [InlineData(0.20, "Challenging")]
    [InlineData(0.05, "Hard")]
    [InlineData(0.005, "Very Hard")]
    [InlineData(0.0, "Impossible")]
    public void MapToLabel_MatchesTheDocumentedThresholds(double winRate, string expected)
    {
        Assert.Equal(expected, SlaughterMargin.MapToLabel(winRate));
    }
}

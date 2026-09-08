using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>
/// The two chi-square distribution fixtures this story owns: d100 uniformity and 2d10-sum
/// uniformity (`verification.md` §2). The third listed fixture, Table AP-1 hit-location band
/// reversal, belongs to story 19 (combat resolution) and is deliberately NOT built here — see
/// this story's Design Notes.
/// </summary>
public class DiceDistributionTests
{
    private const int SampleSize = 100_000;
    private const int FixedSeed = 20260907;

    [Fact]
    public void D100_IsUniform_ChiSquareUnderThreshold()
    {
        var dieSource = new FixedSeedDieSource(FixedSeed);
        var buckets = new int[100]; // values 1..100

        for (var i = 0; i < SampleSize; i++)
        {
            var roll = DieExpression.Evaluate("d100", dieSource).Total;
            buckets[roll - 1]++;
        }

        var expected = SampleSize / 100.0;
        var chiSquare = buckets.Sum(observed => Math.Pow(observed - expected, 2) / expected);

        // df = 99, p = 0.001
        Assert.True(chiSquare < 148.2, $"chi-square {chiSquare} was not under 148.2 (df=99)");
    }

    [Fact]
    public void TwoD10Sum_MatchesTriangularDistribution_ChiSquareUnderThreshold()
    {
        var dieSource = new FixedSeedDieSource(FixedSeed);
        var buckets = new int[19]; // sums 2..20

        for (var i = 0; i < SampleSize; i++)
        {
            var sum = DieExpression.Evaluate("2d10", dieSource).Total;
            buckets[sum - 2]++;
        }

        double chiSquare = 0;
        for (var s = 2; s <= 20; s++)
        {
            var ways = s <= 11 ? s - 1 : 21 - s; // triangular ways for two d10, 100 total outcomes
            var expected = SampleSize * ways / 100.0;
            var observed = buckets[s - 2];
            chiSquare += Math.Pow(observed - expected, 2) / expected;
        }

        // df = 18, p = 0.001
        Assert.True(chiSquare < 42.31, $"chi-square {chiSquare} was not under 42.31 (df=18)");
    }
}

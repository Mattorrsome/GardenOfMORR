using WFRP.Rules.Combat;
using WFRP.Rules.Dice;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers story 19's four `Combat.md` worked examples (Ariel, Arnalf, Jean-Pierre,
/// Sudden Death) plus the I/O & Edge-Case Matrix -- worked examples and matrix boundary cases
/// are read from the shared fixture file; a few additional unit-level edge cases use inline
/// literals.</summary>
public class CombatTests
{
    /// <summary>Returns a fixed sequence of rolls regardless of <c>sides</c> -- same pattern
    /// as <c>GenerationTests.QueueDieSource</c>.</summary>
    private sealed class QueueDieSource(IEnumerable<int> rolls) : IDieSource
    {
        private readonly Queue<int> _rolls = new(rolls);

        public int Roll(int sides) => _rolls.Count > 0
            ? _rolls.Dequeue()
            : throw new InvalidOperationException("QueueDieSource exhausted.");
    }

    [Fact]
    public void ReverseRoll_HandlesEveryCaseInTheFixture()
    {
        var cases = FixtureFile.DerivedValues().GetProperty("hitLocationReversal");

        foreach (var testCase in cases.EnumerateArray())
        {
            var attackRoll = testCase.GetProperty("attackRoll").GetInt32();
            var expected = testCase.GetProperty("expected").GetInt32();

            Assert.Equal(expected, HitLocation.ReverseRoll(attackRoll));
        }
    }

    [Fact]
    public void EvaluateCritical_HandlesEveryCaseInTheFixture()
    {
        var cases = FixtureFile.DerivedValues().GetProperty("criticalTrigger");

        foreach (var testCase in cases.EnumerateArray())
        {
            var damage = testCase.GetProperty("damage").GetInt32();
            var woundsRemaining = testCase.GetProperty("woundsRemaining").GetInt32();
            var expectedIsCritical = testCase.GetProperty("expectedIsCritical").GetBoolean();
            var expectedCriticalValueProp = testCase.GetProperty("expectedCriticalValue");
            int? expectedCriticalValue = expectedCriticalValueProp.ValueKind == System.Text.Json.JsonValueKind.Null
                ? null
                : expectedCriticalValueProp.GetInt32();

            var (isCritical, criticalValue) = CriticalHits.EvaluateCritical(damage, woundsRemaining);

            Assert.Equal(expectedIsCritical, isCritical);
            Assert.Equal(expectedCriticalValue, criticalValue);
        }
    }

    [Fact]
    public void EvaluateCritical_WoundsFloorAtZero_NeverGoesNegative()
    {
        // A character already at 0 wounds takes further damage -- still classifies cleanly,
        // never a negative "wounds remaining" input.
        var (isCritical, criticalValue) = CriticalHits.EvaluateCritical(damage: 1, woundsRemaining: 0);

        Assert.True(isCritical);
        Assert.Equal(1, criticalValue);
    }

    [Fact]
    public void RollDamageWithUlricsFury_ArnalfsWorkedExample()
    {
        var fixture = FixtureFile.DerivedValues().GetProperty("ulricsFury")[0];

        var flatDamage = fixture.GetProperty("flatDamage").GetInt32();
        var toHitTargetPercent = fixture.GetProperty("toHitTargetPercent").GetInt32();
        var dieQueue = fixture.GetProperty("dieQueue").EnumerateArray().Select(e => e.GetInt32());
        var expectedTotal = fixture.GetProperty("expectedTotal").GetInt32();

        var dice = new QueueDieSource(dieQueue);

        Assert.Equal(expectedTotal, AttackDamage.RollDamageWithUlricsFury(flatDamage, toHitTargetPercent, dice));
    }

    [Fact]
    public void RollDamageWithUlricsFury_StopsAsSoonAsToHitRerollFails()
    {
        // d10 reads 10 (would trigger a re-roll), but the to-hit re-roll (d100) misses --
        // Ulric's Fury never unleashes.
        var dice = new QueueDieSource([10, 99]);

        Assert.Equal(14, AttackDamage.RollDamageWithUlricsFury(flatDamage: 4, toHitTargetPercent: 50, dice));
    }

    [Fact]
    public void UnarmedDamage_IsStrengthBonusMinusFour()
    {
        Assert.Equal(0, AttackDamage.UnarmedDamage(strengthBonus: 4));
    }

    [Fact]
    public void EffectiveArmourPoints_DoublesForUnarmedAttacks()
    {
        Assert.Equal(6, AttackDamage.EffectiveArmourPoints(armourPoints: 3, isUnarmedAttack: true));
        Assert.Equal(3, AttackDamage.EffectiveArmourPoints(armourPoints: 3, isUnarmedAttack: false));
    }
}

using WFRP.Rules.Combat;
using WFRP.Rules.Insanity;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Story 22's I/O & Edge-Case Matrix and acceptance criteria: Fear/Terror tests, the
/// Insanity Point ratchet and breaking-point evaluator, per-disorder overrides, the Critical Hit
/// IP-gain hook, and the two mechanical cure paths.</summary>
public class InsanityTests
{
    // -- Fear / Terror --------------------------------------------------------------------------

    [Fact]
    public void FearTest_Success_NoInsanityPointCost()
    {
        var result = FearTerror.FearTest(willPower: 40, modifier: 0, roll: 30);

        Assert.True(result.IsSuccess);
        Assert.True(result.Value.Success);
    }

    [Fact]
    public void FearTest_AbsentWillPower_Refuses()
    {
        var result = FearTerror.FearTest(willPower: null, modifier: 0, roll: 1);

        Assert.False(result.IsSuccess);
        Assert.Equal("absent-characteristic", result.Refusal!.Code);
    }

    [Fact]
    public void TerrorTest_Failed_TerrifiesAndGainsOneInsanityPoint()
    {
        var result = FearTerror.TerrorTest(willPower: 30, modifier: 0, roll: 99);

        Assert.True(result.IsSuccess);
        Assert.True(result.Value.Terrified);
        Assert.Equal(1, result.Value.InsanityPointsGained);
    }

    [Fact]
    public void TerrorTest_Succeeded_NotTerrifiedAndNoInsanityPointGain()
    {
        var result = FearTerror.TerrorTest(willPower: 60, modifier: 0, roll: 1);

        Assert.True(result.IsSuccess);
        Assert.False(result.Value.Terrified);
        Assert.Equal(0, result.Value.InsanityPointsGained);
    }

    [Fact]
    public void TerrorTest_AbsentWillPower_Refuses()
    {
        var result = FearTerror.TerrorTest(willPower: null, modifier: 0, roll: 1);

        Assert.False(result.IsSuccess);
        Assert.Equal("absent-characteristic", result.Refusal!.Code);
    }

    [Fact]
    public void NestedOffer_FailedTerrorRetryLandingSix_ArmsBreakingPointOffer_WhileStillTerrified()
    {
        // Design Notes' nested-offer example: a Terror retry fails, +1 IP lands at 6, and the
        // breaking-point offer arms in the same round while the character is still terrified.
        var retry = FearTerror.TerrorTest(willPower: 30, modifier: 0, roll: 99);
        Assert.True(retry.Value.Terrified);

        var breakingPointOffered = InsanityPoints.IsBreakingPointOffered(
            insanityPointsBeforeGain: 5, retry.Value.InsanityPointsGained);

        Assert.True(breakingPointOffered);
    }

    // -- Breaking-point ratchet ------------------------------------------------------------------

    [Fact]
    public void CriticalHitLandingSix_OffersBreakingPointTest()
    {
        // Acceptance criterion: IP=5, Critical Hit suffered -> IP becomes 6, breaking-point offered.
        var gain = CriticalHits.InsanityPointsGained(isCritical: true);

        Assert.Equal(1, gain);
        Assert.True(InsanityPoints.IsBreakingPointOffered(insanityPointsBeforeGain: 5, gain));
    }

    [Fact]
    public void NoCriticalHit_NeverOffersBreakingPointTest()
    {
        var gain = CriticalHits.InsanityPointsGained(isCritical: false);

        Assert.Equal(0, gain);
        Assert.False(InsanityPoints.IsBreakingPointOffered(insanityPointsBeforeGain: 5, gain));
    }

    [Theory]
    [InlineData(0, 5, false)]  // 0 -> 5, below threshold
    [InlineData(5, 1, true)]   // 5 -> 6, lands exactly at threshold
    [InlineData(11, 1, true)]  // already at 11 (a prior gain), further gain to 12 still offers
    [InlineData(6, 1, true)]   // parked at 6, a NEW gain to 7 re-arms the offer (Design Notes)
    public void IsBreakingPointOffered_OnlyWhenAGainLandsAtSixOrAbove(int before, int gain, bool expected)
    {
        Assert.Equal(expected, InsanityPoints.IsBreakingPointOffered(before, gain));
    }

    [Theory]
    [InlineData(-6)] // Surgery/Drugs/Shallya: a LOSS never offers, regardless of resulting total
    [InlineData(0)]
    public void IsBreakingPointOffered_NeverFiresOnDownwardOrZeroMovement(int nonPositiveGain)
    {
        Assert.False(InsanityPoints.IsBreakingPointOffered(insanityPointsBeforeGain: 12, nonPositiveGain));
    }

    [Fact]
    public void Ratchet_WorkedExample_TwelveFailsToSix_ThenStopsUntilNextGain()
    {
        // Design Notes' ratchet worked example: IP=12, fails breaking-point -> IP=6, disorder
        // gained, STOPS (no re-test while parked at 6+ with no further gain).
        const int afterFailure = 12 - InsanityPoints.BreakingPointThreshold;
        Assert.Equal(6, afterFailure);

        // Parked at 6 with no new gain: nothing re-evaluates on its own (this is a pure per-event
        // check, not a persisted flag) -- there is simply no gain event to feed it.
        // Next gain to 7 arms the next offer:
        Assert.True(InsanityPoints.IsBreakingPointOffered(afterFailure, gainAmount: 1));
    }

    // -- Disorder gate and per-disorder overrides ------------------------------------------------

    [Fact]
    public void HasDisorder_EmptyInsanities_False()
    {
        Assert.False(InsanityPoints.HasDisorder([]));
    }

    [Fact]
    public void HasDisorder_AnyHeldDisorder_True()
    {
        Assert.True(InsanityPoints.HasDisorder(["the-fear"]));
    }

    [Fact]
    public void EligibleBreakingPointPaths_PreFirstDisorder_OffersOrdinaryAndBothBypasses()
    {
        var offers = InsanityPoints.EligibleBreakingPointPaths([]);

        Assert.Equal(3, offers.Count);
        Assert.Contains(offers, o => o.Path == BreakingPointPath.Ordinary && o.DisorderSlug is null);
        Assert.Contains(offers, o => o.Path == BreakingPointPath.GloriousCorruptionBypass
            && o.DisorderSlug == "the-glorious-corruption");
        Assert.Contains(offers, o => o.Path == BreakingPointPath.HostOfFiendsBypass
            && o.DisorderSlug == "host-of-fiends");
    }

    [Fact]
    public void EligibleBreakingPointPaths_AlreadyHoldingGloriousCorruption_OnlyOrdinaryOffered()
    {
        // Acceptance criterion: a character already holding the-glorious-corruption, on a later
        // gain to 6+, is offered only the ordinary breaking-point test -- the bypass applies only
        // pre-first-disorder, and this character has already gained one.
        var offers = InsanityPoints.EligibleBreakingPointPaths(["the-glorious-corruption"]);

        Assert.Single(offers);
        Assert.Equal(BreakingPointPath.Ordinary, offers[0].Path);
    }

    [Fact]
    public void OverridesWithSuicideFixation_HeartOfDespairHeld_True()
    {
        Assert.True(InsanityPoints.OverridesWithSuicideFixation(["heart-of-despair"]));
    }

    [Fact]
    public void OverridesWithSuicideFixation_NotHeld_False()
    {
        Assert.False(InsanityPoints.OverridesWithSuicideFixation(["the-fear"]));
    }

    // -- Surgery ----------------------------------------------------------------------------------

    [Theory]
    [InlineData(true)]  // successful Heal test
    [InlineData(false)] // botched Heal test
    public void Surgery_AlwaysReducesPatientToZeroWounds_RegardlessOfTestOutcome(bool succeeds)
    {
        // Acceptance criterion: Surgery reduces IP; Wounds are set to 0 regardless of the
        // Heal Wounds/Surgery test outcome.
        var roll = succeeds ? 1 : 100;
        var result = InsanityCures.ApplySurgery(
            intelligence: 40, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Challenging, roll, d10Roll: 0);

        Assert.True(result.IsSuccess);
        Assert.Equal(0, result.Value.WoundsAfter);
        Assert.Equal(succeeds, result.Value.Test.Success);
        Assert.Equal(!succeeds, result.Value.Botched);
    }

    [Fact]
    public void Surgery_ChallengingTier_SuccessLosesOneInsanityPoint()
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 40, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Challenging, roll: 1, d10Roll: 0);

        Assert.True(result.Value.Test.Success);
        Assert.Equal(1, result.Value.InsanityPointsLost);
        Assert.False(result.Value.CuresADisorder);
    }

    [Fact]
    public void Surgery_HardTier_SuccessLosesTheD10Roll()
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 60, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Hard, roll: 1, d10Roll: 7);

        Assert.True(result.Value.Test.Success);
        Assert.Equal(7, result.Value.InsanityPointsLost);
    }

    [Theory]
    [InlineData(0, 1)]    // below the die's range -- clamped up to the minimum possible roll
    [InlineData(-5, 1)]
    [InlineData(11, 10)]  // above the die's range -- clamped down to the maximum possible roll
    [InlineData(100, 10)]
    public void Surgery_HardTier_D10RollOutOfRange_IsClamped(int suppliedD10Roll, int expectedInsanityPointsLost)
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 60, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Hard, roll: 1, d10Roll: suppliedD10Roll);

        Assert.Equal(expectedInsanityPointsLost, result.Value.InsanityPointsLost);
    }

    [Fact]
    public void Surgery_VeryHardTier_SuccessCuresADisorder_NoFlatInsanityPointLoss()
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 70, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.VeryHard, roll: 1, d10Roll: 0);

        Assert.True(result.Value.Test.Success);
        Assert.True(result.Value.CuresADisorder);
        Assert.Equal(0, result.Value.InsanityPointsLost);
    }

    [Fact]
    public void Surgery_SurgeryTalent_AddsTenPercentToTheHealTest()
    {
        // Roll of 45 fails an untalented Challenging test at Int 40 (target 40) but succeeds with
        // the Surgery talent's +10% (target 50).
        var withoutTalent = InsanityCures.ApplySurgery(
            intelligence: 40, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Challenging, roll: 45, d10Roll: 0);
        var withTalent = InsanityCures.ApplySurgery(
            intelligence: 40, isHealTrained: true, hasSurgeryTalent: true,
            SurgeryDifficulty.Challenging, roll: 45, d10Roll: 0);

        Assert.False(withoutTalent.Value.Test.Success);
        Assert.True(withTalent.Value.Test.Success);
    }

    [Fact]
    public void Surgery_UntrainedHeal_Refuses()
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 40, isHealTrained: false, hasSurgeryTalent: false,
            SurgeryDifficulty.Challenging, roll: 1, d10Roll: 0);

        Assert.False(result.IsSuccess);
        Assert.Equal("advanced-untrained", result.Refusal!.Code);
    }

    [Fact]
    public void Surgery_LossNeverOffersABreakingPointTest()
    {
        var result = InsanityCures.ApplySurgery(
            intelligence: 60, isHealTrained: true, hasSurgeryTalent: false,
            SurgeryDifficulty.Hard, roll: 1, d10Roll: 4);

        var offered = InsanityPoints.IsBreakingPointOffered(
            insanityPointsBeforeGain: 8, gainAmount: -result.Value.InsanityPointsLost);

        Assert.False(offered);
    }

    // -- Drugs ------------------------------------------------------------------------------------

    [Fact]
    public void Drugs_Success_SuppressesForOneWeek()
    {
        var result = InsanityCures.ApplyDrugs(intelligence: 60, isTradeApothecaryTrained: true, roll: 1);

        Assert.True(result.Value.Test.Success);
        Assert.True(result.Value.SuppressesForOneWeek);
    }

    [Fact]
    public void Drugs_Failure_NeverCures()
    {
        var result = InsanityCures.ApplyDrugs(intelligence: 40, isTradeApothecaryTrained: true, roll: 99);

        Assert.False(result.Value.Test.Success);
        Assert.False(result.Value.SuppressesForOneWeek);
    }

    [Fact]
    public void Drugs_UntrainedTradeApothecary_Refuses()
    {
        var result = InsanityCures.ApplyDrugs(intelligence: 60, isTradeApothecaryTrained: false, roll: 1);

        Assert.False(result.IsSuccess);
        Assert.Equal("advanced-untrained", result.Refusal!.Code);
    }
}

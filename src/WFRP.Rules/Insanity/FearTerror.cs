using WFRP.Rules.Tests;

namespace WFRP.Rules.Insanity;

/// <summary>
/// A resolved Terror test: the underlying Will Power test, whether it left the character
/// Terrified, and the Insanity Points gained (0 on success, 1 on a failure -- Chapter IX's own
/// rule, never a die roll).
/// </summary>
public sealed record TerrorOutcome(TestResult Test, bool Terrified, int InsanityPointsGained);

/// <summary>
/// Chapter IX's Fear and Terror tests. Both are Will Power characteristic tests -- reusing
/// <see cref="SkillTest.Test"/> at <see cref="SkillType.Basic"/>/<c>isTrained: true</c>, the same
/// characteristic-test convention <c>DuelSimulator.cs</c> already uses (target is just
/// characteristic + modifier; skill type/training never apply to a characteristic). They differ
/// only in what a failure costs: Fear costs nothing but the round's approach/attack; Terror costs
/// 1 Insanity Point and leaves the character Terrified.
/// </summary>
public static class FearTerror
{
    /// <summary>
    /// Fear: a failed test means the character cannot willingly approach or attack the fearsome
    /// source this round. No Insanity Point cost -- that is Terror's rule, not Fear's.
    /// </summary>
    public static Result<TestResult> FearTest(int? willPower, int modifier, int roll) =>
        SkillTest.Test(willPower, SkillType.Basic, isTrained: true, modifier, roll);

    /// <summary>
    /// Terror: a failed test Terrifies the character (must flee) and grants 1 Insanity Point.
    /// A character still Terrified next round MAY retry (never MUST, spec's own rule) -- a retry is
    /// just another <see cref="TerrorTest"/> call; its own failure grants another 1 IP, and the
    /// caller composes that gain against <see cref="InsanityPoints.IsBreakingPointOffered"/> to see
    /// whether the breaking-point offer now nests in the same round (spec's nested-offer example).
    /// </summary>
    public static Result<TerrorOutcome> TerrorTest(int? willPower, int modifier, int roll)
    {
        var test = SkillTest.Test(willPower, SkillType.Basic, isTrained: true, modifier, roll);
        if (!test.IsSuccess)
        {
            return Result<TerrorOutcome>.Refuse(test.Refusal!);
        }

        var terrified = !test.Value.Success;
        return Result<TerrorOutcome>.Success(new TerrorOutcome(test.Value, terrified, terrified ? 1 : 0));
    }
}

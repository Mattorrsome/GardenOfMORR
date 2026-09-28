using WFRP.Rules.Tests;

namespace WFRP.Rules.Insanity;

/// <summary>Which Table 9-2 tier the surgeon attempts -- trading a harder Heal test for a bigger
/// cure. Modifiers are the standard WFRP2e test-difficulty ladder (Chapter 1): Challenging is the
/// unmodified baseline, Hard is -20%, Very Hard is -30%.</summary>
public enum SurgeryDifficulty
{
    Challenging,
    Hard,
    VeryHard,
}

/// <summary>
/// A resolved Surgery attempt (Chapter IX, Table 9-2/9-3). <c>WoundsAfter</c> is always 0 -- the
/// patient is reduced to 0 Wounds by the operation itself, regardless of the test's outcome (this
/// story's own frozen rule) -- never conditional on <c>Test.Success</c>. On success,
/// <c>InsanityPointsLost</c>/<c>CuresADisorder</c> carry the chosen tier's Table 9-2 result; a
/// failed test is a botched surgery (Table 9-3) and <c>Botched</c> is the whole of what this
/// primitive says about it -- that table's five rows are GM-narrated prose with no
/// <c>resultRef</c> to hang a mechanic off (unlike the Insanity/PermanentInjury slugs this story
/// models), so resolving it is <c>GET /api/tables/WFRPCore:9-3</c> plus a manual roll, not this
/// engine's job.
/// </summary>
public sealed record SurgeryOutcome(TestResult Test, int WoundsAfter, int InsanityPointsLost, bool CuresADisorder, bool Botched);

/// <summary>
/// A resolved Drugs attempt (Table 9-4). <c>SuppressesForOneWeek</c> is true only on success --
/// Drugs never cures (this story's own frozen rule), it only masks the Insanity Points for a
/// week. A failed test is Quack Medicine (Table 9-4's own botch column), again GM-narrated prose
/// this primitive does not model.
/// </summary>
public sealed record DrugsOutcome(TestResult Test, bool SuppressesForOneWeek);

/// <summary>
/// Chapter IX's two mechanical cure paths (the two Shallyan prayers are not modelled here -- their
/// spell slugs are not yet identified in the magic seed, spec's own acknowledged gap). Both reduce
/// Insanity Points, which is a LOSS: composing either outcome's IP change against
/// <see cref="InsanityPoints.IsBreakingPointOffered"/> always reports "not offered" for a loss, so
/// no extra suppression is needed here for that rule.
/// </summary>
public static class InsanityCures
{
    /// <summary>Surgery: a Heal (Int, Advanced) test, +10% with the Surgery talent, at the chosen
    /// Table 9-2 tier's modifier, taking 1d10 hours. <paramref name="d10Roll"/> is needed only for
    /// the Hard tier's "loses 1d10 Insanity Points" result -- pass 0 for the other two tiers, where
    /// it goes unused.</summary>
    public static Result<SurgeryOutcome> ApplySurgery(
        int? intelligence, bool isHealTrained, bool hasSurgeryTalent, SurgeryDifficulty tier, int roll, int d10Roll)
    {
        var tierModifier = tier switch
        {
            SurgeryDifficulty.Challenging => 0,
            SurgeryDifficulty.Hard => -20,
            SurgeryDifficulty.VeryHard => -30,
            _ => throw new ArgumentOutOfRangeException(nameof(tier)),
        };
        var modifier = tierModifier + (hasSurgeryTalent ? 10 : 0);

        var test = SkillTest.Test(intelligence, SkillType.Advanced, isHealTrained, modifier, roll);
        if (!test.IsSuccess)
        {
            return Result<SurgeryOutcome>.Refuse(test.Refusal!);
        }

        if (!test.Value.Success)
        {
            return Result<SurgeryOutcome>.Success(new SurgeryOutcome(
                test.Value, WoundsAfter: 0, InsanityPointsLost: 0, CuresADisorder: false, Botched: true));
        }

        var (insanityPointsLost, curesADisorder) = tier switch
        {
            SurgeryDifficulty.Challenging => (1, false),
            // d10Roll is caller-supplied and unvalidated by any SkillTest.Test refusal path (unlike
            // roll/modifier above) -- clamped here so a malformed value can never inflate the loss
            // past what 1d10 can actually roll.
            SurgeryDifficulty.Hard => (Math.Clamp(d10Roll, 1, 10), false),
            SurgeryDifficulty.VeryHard => (0, true),
            _ => throw new ArgumentOutOfRangeException(nameof(tier)),
        };

        return Result<SurgeryOutcome>.Success(new SurgeryOutcome(
            test.Value, WoundsAfter: 0, insanityPointsLost, curesADisorder, Botched: false));
    }

    /// <summary>Drugs: a Trade (Apothecary) test at Very Hard (-30%), fixed -- the spec's own
    /// frozen rule gives one difficulty, not a chosen tier like Surgery's Table 9-2.</summary>
    public static Result<DrugsOutcome> ApplyDrugs(int? intelligence, bool isTradeApothecaryTrained, int roll)
    {
        var test = SkillTest.Test(intelligence, SkillType.Advanced, isTradeApothecaryTrained, modifier: -30, roll);
        if (!test.IsSuccess)
        {
            return Result<DrugsOutcome>.Refuse(test.Refusal!);
        }

        return Result<DrugsOutcome>.Success(new DrugsOutcome(test.Value, SuppressesForOneWeek: test.Value.Success));
    }
}

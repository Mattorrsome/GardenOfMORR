namespace WFRP.Rules.Tests;

/// <summary>Whether a skill is Basic (attemptable untrained, at half characteristic) or Advanced.</summary>
public enum SkillType
{
    Basic,
    Advanced,
}

/// <summary>
/// A completed skill/characteristic test: the roll, the target it was made against,
/// whether it succeeded, and the degrees of success (positive) or failure (positive,
/// only meaningful when <see cref="Success"/> is false).
/// </summary>
public sealed record TestResult(int Roll, int Target, bool Success, int Degrees);

/// <summary>
/// The Basic/Advanced skill test rule (`Character Rules Summary.md:289-294`).
/// </summary>
public static class SkillTest
{
    /// <summary>
    /// Resolves and scores a skill or characteristic test.
    ///
    /// <c>characteristic</c> is checked first, before skill type or training: a <c>null</c>
    /// characteristic (e.g. a Skeleton's absent Intelligence) always refuses, regardless of
    /// anything else (spine AD-14). Otherwise: a trained skill of either type tests at
    /// <c>characteristic + modifier</c>; an untrained Basic skill tests at half the
    /// characteristic, rounded up, plus modifier; an untrained Advanced skill refuses —
    /// no roll happens at any target.
    /// </summary>
    public static Result<TestResult> Test(
        int? characteristic,
        SkillType skillType,
        bool isTrained,
        int modifier,
        int roll)
    {
        if (characteristic is null)
        {
            return Result<TestResult>.Refuse(
                "absent-characteristic",
                "A test cannot be made against an absent characteristic.",
                "characteristic");
        }

        int target;
        if (isTrained)
        {
            target = characteristic.Value + modifier;
        }
        else if (skillType == SkillType.Basic)
        {
            target = (int)Math.Ceiling(characteristic.Value / 2.0) + modifier;
        }
        else
        {
            return Result<TestResult>.Refuse(
                "advanced-untrained",
                "Advanced skills cannot be attempted untrained.",
                "isTrained");
        }

        var diff = target - roll;
        var success = diff >= 0;
        var degrees = Math.Abs(diff) / 10;

        return Result<TestResult>.Success(new TestResult(roll, target, success, degrees));
    }
}

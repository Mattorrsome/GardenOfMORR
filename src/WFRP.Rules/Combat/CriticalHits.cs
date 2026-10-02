using WFRP.Rules.Generation;

namespace WFRP.Rules.Combat;

/// <summary>
/// Critical Hit trigger and Critical Value (`Combat.md` "Critical Hits"). Pure classification
/// of an already-computed damage/wounds-remaining pair -- no dice, no table lookup.
/// </summary>
public static class CriticalHits
{
    /// <summary>
    /// A Critical Hit triggers when damage strictly exceeds wounds remaining (never when wounds
    /// merely reach 0). <c>CriticalValue</c> is the leftover damage after all wounds are lost,
    /// clamped to 1-10.
    /// </summary>
    public static (bool IsCritical, int? CriticalValue) EvaluateCritical(int damage, int woundsRemaining)
    {
        if (damage <= woundsRemaining)
        {
            return (false, null);
        }

        var leftover = damage - woundsRemaining;
        return (true, Math.Clamp(leftover, 1, 10));
    }

    /// <summary>
    /// "1 Insanity Point per Critical Hit suffered" (Chapter IX) -- additive only, wiring
    /// <see cref="EvaluateCritical"/>'s classification straight into the gain amount
    /// <c>WFRP.Rules.Insanity.InsanityPoints.IsBreakingPointOffered</c> takes, without this file
    /// needing to know anything about Insanity Points beyond the flat +1 a critical always offers.
    /// </summary>
    public static int InsanityPointsGained(bool isCritical) => isCritical ? 1 : 0;

    /// <summary>Table 6-3's column for a Critical Value: <c>+1</c>..<c>+10</c> (`data-model.md` §1.8).</summary>
    public static string Table63Column(int criticalValue) => $"+{criticalValue}";

    /// <summary>
    /// The Critical Effect number (1-10) a d100 <paramref name="roll"/> gives under the
    /// <paramref name="criticalValue"/> column of Table 6-3 -- <paramref name="column"/> is that
    /// column's slice (<see cref="Table63Column"/>). A Critical Value outside +1..+10 refuses.
    /// </summary>
    public static Result<int> CriticalEffectNumber(int criticalValue, IReadOnlyList<RandomTableEntry> column, int roll)
    {
        if (criticalValue is < 1 or > 10)
        {
            return Result<int>.Refuse(
                "invalid_critical_value", "A Critical Value runs from +1 to +10.", "criticalValue");
        }

        return Result<int>.Success(int.Parse(RandomTableRoll.Resolve(column, roll)));
    }

    /// <summary>
    /// Sudden Death Critical Hits (`Combat.md` "Sudden Death Critical Hits"): roll on Table 6-3 as
    /// usual and ignore the effect -- 1-5 has no effect, 6-10 slays, and any Critical Value of +5
    /// or more slays no matter the roll. The book's rule, separate from
    /// <c>DuelSimulator</c>'s own 1d10 shortcut (story 26 Design Notes).
    /// </summary>
    public static bool SuddenDeath(int criticalValue, int effectNumber) => criticalValue >= 5 || effectNumber >= 6;

    /// <summary>
    /// Which critical-effect table a hit-location result belongs to: Head (6-6), Arm (6-4), Leg
    /// (6-5, front and rear legs alike), Body (6-7), Wing (AP-7). Checked in the same order
    /// <c>MarginBaker</c> always matched location names. <c>null</c> for a body part no table covers.
    /// </summary>
    public static string? CriticalLocation(string hitLocation)
    {
        if (hitLocation.Contains("Head")) return "Head";
        if (hitLocation.Contains("Wing")) return "Wing";
        if (hitLocation.Contains("Arm")) return "Arm";
        if (hitLocation.Contains("Body")) return "Body";
        if (hitLocation.Contains("Leg")) return "Leg";
        return null;
    }
}

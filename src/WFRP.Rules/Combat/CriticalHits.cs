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
}

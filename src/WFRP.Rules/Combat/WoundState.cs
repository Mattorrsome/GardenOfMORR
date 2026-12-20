using WFRP.Rules.Derived;

namespace WFRP.Rules.Combat;

/// <summary>Derived wound state (`Combat.md:210-213`). Never stored; derived from wounds on each read.</summary>
public enum WoundStatus
{
    Unhurt,
    LightlyWounded,
    HeavilyWounded,
    AtZero,
}

public static class WoundState
{
    /// <summary>"Heavily Wounded" is 3 wounds or fewer remaining (`Combat.md:211`).</summary>
    public const int HeavilyWoundedAt = 3;

    /// <summary>AtZero only when a real maximum is exhausted (max 0 is Unhurt, not dead).</summary>
    public static WoundStatus Classify(int current, int max) =>
        current == 0 && max > 0 ? WoundStatus.AtZero
        : current >= max ? WoundStatus.Unhurt
        : current <= HeavilyWoundedAt ? WoundStatus.HeavilyWounded
        : WoundStatus.LightlyWounded;
}

/// <summary>One damage application: the reduced damage, the floored wounds and the critical trigger.</summary>
public sealed record DamageApplicationResult(
    int Raw, int ToughnessBonus, int ArmourPoints, int Reduced, int WoundsBefore, int WoundsAfter,
    bool CriticalOffered, int? CriticalValue);

public static class DamageApplication
{
    /// <summary>What a hit must beat before any wound lands: Toughness Bonus + armour points.</summary>
    public static int Soak(int toughnessBonus, int armourPoints) => toughnessBonus + armourPoints;

    /// <summary>
    /// Raw damage -> <see cref="Damage.DamageTaken"/> (TB + AP) -> wounds floored at 0 ->
    /// <see cref="CriticalHits.EvaluateCritical"/> (strictly exceeds remaining wounds). The caller
    /// decides which armour points apply (location, unarmed doubling, ignore-armour).
    /// </summary>
    public static DamageApplicationResult Apply(int rawDamage, int toughnessBonus, int armourPoints, int woundsBefore)
    {
        var reduced = Math.Max(0, rawDamage - Soak(toughnessBonus, armourPoints));
        var (critical, value) = CriticalHits.EvaluateCritical(reduced, woundsBefore);
        return new DamageApplicationResult(
            rawDamage, toughnessBonus, armourPoints, reduced, woundsBefore,
            Math.Max(0, woundsBefore - reduced), critical, value);
    }
}

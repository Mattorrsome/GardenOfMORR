using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Simulation;
using WFRP.Rules.Tests;

namespace WFRP.Rules.Combat;

/// <summary>
/// Everything after a hit lands (`Combat.md` "Making an Attack" steps 2-5, "Ulric's Fury",
/// "Unarmed Combat", "Critical Hits"), in roll order. <c>Location</c> is the hit-location band's
/// result text (null when no band covers the roll -- a data gap the simulator has always treated as
/// unarmoured). Reduction and the critical trigger are null/false when the target's TB is unknown
/// (an attack with no target stops at damage before reduction).
/// </summary>
public sealed record HitWorking(
    int LocationRoll,
    string? Location,
    int ArmourPoints,
    int EffectiveArmourPoints,
    bool IsUnarmed,
    int FlatDamage,
    UlricsFuryWorking Fury,
    int? HelplessBonusDie,
    int DamageBeforeReduction,
    int? DamageAfterReduction,
    bool IsCritical,
    int? CriticalValue);

/// <summary>One attack: the to-hit test as rolled, whether a helpless target made it an automatic
/// hit, and -- only on a hit -- the full <see cref="HitWorking"/>.</summary>
public sealed record AttackWorking(TestResult Test, bool AutoHit, bool Hit, HitWorking? HitResult);

/// <summary>
/// The single-attack sequence, over primitives (AD-1). <see cref="ResolveHit"/> is the composition
/// <c>DuelSimulator.Attack</c> used to inline -- extracted so the simulator and <c>/api/roll/attack</c>
/// share one sequence; the simulator keeps its own to-hit and reaction steps around it.
/// </summary>
public static class AttackResolution
{
    /// <summary>Weapon Skill for melee, Ballistic Skill for ranged (`Combat.md` "Making an Attack"
    /// step 1). Unarmed (<c>null</c>) is melee.</summary>
    public static bool UsesBallisticSkill(string? weaponClass) => weaponClass == "Missile";

    /// <summary>
    /// Rolls to hit at <paramref name="toHitCharacteristic"/> + <paramref name="modifier"/> with the
    /// given <paramref name="attackRoll"/>, then -- on a hit -- <see cref="ResolveHit"/> with that
    /// same roll reversed for location and the test's own target for Ulric's Fury confirms. A
    /// helpless target is hit automatically; the roll still exists for location (never a second roll).
    /// </summary>
    public static Result<AttackWorking> Resolve(
        int? toHitCharacteristic,
        int modifier,
        int attackRoll,
        IReadOnlyList<HitLocationBand> locations,
        string? damageFormula,
        int strengthBonus,
        int? targetToughnessBonus,
        bool targetHelpless,
        int? woundsRemaining,
        IDieSource dice)
    {
        var test = SkillTest.Test(toHitCharacteristic, SkillType.Basic, isTrained: true, modifier, attackRoll);
        if (!test.IsSuccess)
        {
            return Result<AttackWorking>.Refuse(test.Refusal!);
        }

        var hit = targetHelpless || test.Value.Success;
        var hitResult = hit
            ? ResolveHit(attackRoll, locations, damageFormula, strengthBonus, test.Value.Target,
                targetToughnessBonus, targetHelpless, woundsRemaining, dice)
            : null;

        return Result<AttackWorking>.Success(new AttackWorking(test.Value, targetHelpless, hit, hitResult));
    }

    /// <summary>
    /// Location (reversed attack roll), armour there (doubled if unarmed), damage (formula or SB-4,
    /// plus 1d10 with Ulric's Fury at <paramref name="toHitTarget"/>, plus 1d10 more if helpless),
    /// then -- when the target's TB is known -- reduction and the strictly-exceeds critical trigger
    /// (when <paramref name="woundsRemaining"/> is known too). Dice are consumed in exactly the order
    /// <c>DuelSimulator</c> always consumed them.
    /// </summary>
    public static HitWorking ResolveHit(
        int attackRoll,
        IReadOnlyList<HitLocationBand> locations,
        string? damageFormula,
        int strengthBonus,
        int toHitTarget,
        int? targetToughnessBonus,
        bool targetHelpless,
        int? woundsRemaining,
        IDieSource dice)
    {
        var locationRoll = HitLocation.ReverseRoll(attackRoll);
        var band = locations.FirstOrDefault(b => locationRoll >= b.RollMin && locationRoll <= b.RollMax);
        var armourPoints = band?.ArmourPoints ?? 0;
        var isUnarmed = damageFormula is null;
        var effectiveArmourPoints = AttackDamage.EffectiveArmourPoints(armourPoints, isUnarmed);

        var flatDamage = isUnarmed
            ? AttackDamage.UnarmedDamage(strengthBonus)
            : Damage.EvaluateDamageFormula(damageFormula!, strengthBonus);

        var fury = AttackDamage.RollUlricsFury(flatDamage, toHitTarget, dice);
        int? helplessBonus = targetHelpless ? dice.Roll(10) : null; // `rules-engine.md` §4
        var totalDamage = fury.Total + (helplessBonus ?? 0);

        int? damageTaken = targetToughnessBonus is { } tb
            ? Damage.DamageTaken(totalDamage, tb, effectiveArmourPoints)
            : null;
        var (isCritical, criticalValue) = damageTaken is { } taken && woundsRemaining is { } wounds
            ? CriticalHits.EvaluateCritical(taken, wounds)
            : (false, null);

        return new HitWorking(
            locationRoll, band?.Location, armourPoints, effectiveArmourPoints, isUnarmed, flatDamage, fury,
            helplessBonus, totalDamage, damageTaken, isCritical, criticalValue);
    }
}

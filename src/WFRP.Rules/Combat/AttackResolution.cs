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
    int? CriticalValue,
    bool CalledShot = false);

/// <summary>One attack: the to-hit test as rolled, whether a helpless target made it an automatic
/// hit, and -- only on a hit -- the full <see cref="HitWorking"/>.</summary>
public sealed record AttackWorking(TestResult Test, bool AutoHit, bool Hit, HitWorking? HitResult, int Modifier);

/// <summary>Optional attack choices: Aim (+10), Charge (+10, melee only), Called shot (-20, names a location).</summary>
public sealed record AttackOptions(bool Aim = false, bool Charge = false, bool CalledShot = false, string? CalledLocation = null);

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
        IDieSource dice,
        AttackOptions? options = null,
        bool ranged = false)
    {
        var total = modifier;
        string? calledLocation = null;
        if (options is not null)
        {
            var optionsModifier = OptionsModifier(options, ranged);
            if (!optionsModifier.IsSuccess)
            {
                return Result<AttackWorking>.Refuse(optionsModifier.Refusal!);
            }

            total += optionsModifier.Value;
            if (options.CalledShot)
            {
                calledLocation = options.CalledLocation;
                if (!locations.Any(b => string.Equals(b.Location, calledLocation, StringComparison.OrdinalIgnoreCase)))
                {
                    return Result<AttackWorking>.Refuse(
                        "called-location-unknown",
                        $"'{calledLocation}' is not on the target's hit-location table.",
                        "options");
                }
            }
        }

        var test = SkillTest.Test(toHitCharacteristic, SkillType.Basic, isTrained: true, total, attackRoll);
        if (!test.IsSuccess)
        {
            return Result<AttackWorking>.Refuse(test.Refusal!);
        }

        var hit = targetHelpless || test.Value.Success;
        var hitResult = hit
            ? ResolveHit(attackRoll, locations, damageFormula, strengthBonus, test.Value.Target,
                targetToughnessBonus, targetHelpless, woundsRemaining, dice, calledLocation)
            : null;

        return Result<AttackWorking>.Success(new AttackWorking(test.Value, targetHelpless, hit, hitResult, total));
    }

    /// <summary>Aim +10, Charge +10 (melee only), Called shot -20. Aim and Charge exclude each other;
    /// a called shot names its location and only a called shot does.</summary>
    public static Result<int> OptionsModifier(AttackOptions options, bool ranged)
    {
        if (options.Aim && options.Charge)
        {
            return Result<int>.Refuse("aim-and-charge", "Aim and Charge cannot be combined on one attack.", "options");
        }

        if (options.Charge && ranged)
        {
            return Result<int>.Refuse("charge-ranged", "Only a melee attack can Charge.", "options");
        }

        if (options.CalledShot && string.IsNullOrWhiteSpace(options.CalledLocation))
        {
            return Result<int>.Refuse("called-location-required", "A called shot names the location it aims at.", "options");
        }

        if (!options.CalledShot && options.CalledLocation is not null)
        {
            return Result<int>.Refuse("called-location-without-shot", "A location is only named for a called shot.", "options");
        }

        return Result<int>.Success((options.Aim ? 10 : 0) + (options.Charge ? 10 : 0) + (options.CalledShot ? -20 : 0));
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
        IDieSource dice,
        string? calledLocation = null)
    {
        var locationRoll = HitLocation.ReverseRoll(attackRoll);
        var band = calledLocation is null
            ? locations.FirstOrDefault(b => locationRoll >= b.RollMin && locationRoll <= b.RollMax)
            : locations.FirstOrDefault(b => string.Equals(b.Location, calledLocation, StringComparison.OrdinalIgnoreCase));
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
            helplessBonus, totalDamage, damageTaken, isCritical, criticalValue,
            calledLocation is not null);
    }
}

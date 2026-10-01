using WFRP.Rules.Dice;

namespace WFRP.Rules.Combat;

/// <summary>
/// Unarmed damage, doubled armour points against unarmed attacks, and Ulric's Fury damage
/// rolls (`Combat.md` "Unarmed Combat", "Ulric's Fury").
/// </summary>
public static class AttackDamage
{
    /// <summary>Unarmed attacks inflict SB-4 damage.</summary>
    public static int UnarmedDamage(int strengthBonus) => strengthBonus - 4;

    /// <summary>Armour Points count double against unarmed attacks; compute the doubled value
    /// before calling <see cref="WFRP.Rules.Derived.Damage.DamageTaken"/>.</summary>
    public static int EffectiveArmourPoints(int armourPoints, bool isUnarmedAttack) =>
        isUnarmedAttack ? armourPoints * 2 : armourPoints;

    /// <summary>
    /// Rolls 1d10 damage on top of <paramref name="flatDamage"/>, unleashing Ulric's Fury: a
    /// damage die reading 10 triggers a fresh to-hit roll at the same target (percentile,
    /// success = roll &lt;= <paramref name="toHitTargetPercent"/>); on success, roll and add
    /// another 1d10, repeating while the new die reads 10.
    /// </summary>
    public static int RollDamageWithUlricsFury(int flatDamage, int toHitTargetPercent, IDieSource dice) =>
        RollUlricsFury(flatDamage, toHitTargetPercent, dice).Total;

    /// <summary>
    /// <see cref="RollDamageWithUlricsFury"/> with its working kept: every damage die in order, and
    /// every confirm roll with whether it passed (a failed confirm ends the chain and is still shown).
    /// Dice are consumed in exactly the same order.
    /// </summary>
    public static UlricsFuryWorking RollUlricsFury(int flatDamage, int toHitTargetPercent, IDieSource dice)
    {
        var damageDice = new List<int> { dice.Roll(10) };
        var confirms = new List<UlricsFuryConfirm>();

        while (damageDice[^1] == 10)
        {
            var confirm = dice.Roll(100);
            var passed = confirm <= toHitTargetPercent;
            confirms.Add(new UlricsFuryConfirm(confirm, passed));
            if (!passed)
            {
                break;
            }

            damageDice.Add(dice.Roll(10));
        }

        return new UlricsFuryWorking(damageDice, confirms, flatDamage + damageDice.Sum());
    }
}

/// <summary>One Ulric's Fury confirm: the fresh to-hit roll and whether it succeeded.</summary>
public sealed record UlricsFuryConfirm(int Roll, bool Passed);

/// <summary>An Ulric's Fury damage roll's full working: every d10 in order, every confirm roll,
/// and the total including the flat damage.</summary>
public sealed record UlricsFuryWorking(IReadOnlyList<int> DamageDice, IReadOnlyList<UlricsFuryConfirm> Confirms, int Total);

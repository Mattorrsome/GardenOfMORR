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
    public static int RollDamageWithUlricsFury(int flatDamage, int toHitTargetPercent, IDieSource dice)
    {
        var total = flatDamage;
        var d = dice.Roll(10);
        total += d;

        while (d == 10 && dice.Roll(100) <= toHitTargetPercent)
        {
            d = dice.Roll(10);
            total += d;
        }

        return total;
    }
}

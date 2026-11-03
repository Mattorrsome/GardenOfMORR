using WFRP.Rules.Combat;
using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Story 29a: the duel projection moved out of MarginBake so the margin endpoint shares it
/// (AD-13). Weapon choice, parry/dodge availability and armour-resolved hit-location bands.</summary>
public class DuelCombatantTests
{
    private static readonly (int, int, string)[] Biped = [(1, 15, "Head"), (16, 100, "Body")];

    [Fact]
    public void ForDuel_PicksTheBestDamageMeleeWeapon_IgnoringMissile_AndCanParry()
    {
        var c = Combatant.ForDuel(
            ws: 41, ag: 30, sb: 3, tb: 3, wounds: 12, attacks: 1,
            weapons: [("Melee", "SB-1", false), ("Missile", "10", false), ("Melee", "SB", false)],
            armour: [new LocationArmour(Head: 0, Arms: 0, Body: 2, Legs: 0)],
            hitLocations: Biped, dodgeBlowMastery: null);

        Assert.Equal("SB", c.DamageFormula);
        Assert.True(c.CanParry);
        Assert.Null(c.DodgeBlowBonus);
        Assert.Equal([new HitLocationBand(1, 15, 0, "Head"), new HitLocationBand(16, 100, 2, "Body")], c.HitLocations);
        Assert.Equal((41, 30, 3, 3, 12, 1), (c.WS, c.Ag, c.SB, c.TB, c.MaxWounds, c.Attacks));
    }

    [Fact]
    public void ForDuel_NoMeleeWeapon_IsUnarmed_NoParry_DodgeFromMastery_AndMissingStatsDefault()
    {
        var c = Combatant.ForDuel(
            ws: null, ag: null, sb: null, tb: null, wounds: null, attacks: null,
            weapons: [("Missile", "10", false)], armour: [], hitLocations: [], dodgeBlowMastery: 10);

        Assert.Null(c.DamageFormula);
        Assert.False(c.CanParry);
        Assert.Equal(10, c.DodgeBlowBonus);
        Assert.Equal((0, 0, 1, 1), (c.SB, c.TB, c.MaxWounds, c.Attacks));
    }

    [Fact]
    public void ForDuel_NaturalWeapon_AttacksButCannotParry()
    {
        var c = Combatant.ForDuel(
            ws: 30, ag: 30, sb: 3, tb: 3, wounds: 10, attacks: 1,
            weapons: [("Melee", "SB", true)], armour: [], hitLocations: Biped, dodgeBlowMastery: null);

        Assert.Equal("SB", c.DamageFormula);
        Assert.False(c.CanParry);
    }

    [Fact]
    public void ForDuel_NaturalPlusHandWeapon_ParriesWithTheHandWeapon()
    {
        var c = Combatant.ForDuel(
            ws: 30, ag: 30, sb: 3, tb: 3, wounds: 10, attacks: 1,
            weapons: [("Melee", "SB-1", true), ("Melee", "SB", false)], armour: [], hitLocations: Biped, dodgeBlowMastery: null);

        Assert.True(c.CanParry);
    }

    [Fact]
    public void ForDuel_UnarmedRowOnly_IsUnarmed_NoParry()
    {
        var c = Combatant.ForDuel(
            ws: 30, ag: 30, sb: 3, tb: 3, wounds: 10, attacks: 1,
            weapons: [("Melee", null, false)], armour: [], hitLocations: Biped, dodgeBlowMastery: null);

        Assert.Null(c.DamageFormula);
        Assert.False(c.CanParry);
    }
}

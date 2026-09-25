using WFRP.Rules.Dice;
using WFRP.Rules.Simulation;
using Xunit;

namespace WFRP.Rules.Tests;

/// <summary>Covers story 20's `DuelSimulator`: round cap, Sudden Death resolution paths, the
/// multi-attack loop, the helpless-escalation edge case, and the parry/dodge reactions. Every
/// queued-dice test gives the side not under test <c>Attacks: 0</c> so it never consumes a roll of
/// its own and the queue can be traced by hand.</summary>
public class DuelSimulatorTests
{
    /// <summary>Same pattern as <c>CombatTests.QueueDieSource</c> / <c>GenerationTests.QueueDieSource</c>.</summary>
    private sealed class QueueDieSource(IEnumerable<int> rolls) : IDieSource
    {
        private readonly Queue<int> _rolls = new(rolls);

        public int Roll(int sides) => _rolls.Count > 0
            ? _rolls.Dequeue()
            : throw new InvalidOperationException("QueueDieSource exhausted.");
    }

    private sealed class ConstantDieSource(int value) : IDieSource
    {
        public int Roll(int sides) => value;
    }

    private static readonly IReadOnlyList<HitLocationBand> NoArmour = [new HitLocationBand(1, 100, 0)];

    private static Combatant Inert(int? ws, int attacks, int maxWounds, string? damageFormula) =>
        new(ws, Ag: 1, SB: 0, TB: 0, maxWounds, attacks, damageFormula, NoArmour, CanParry: false, DodgeBlowBonus: null);

    [Fact]
    public void RunDuel_NeitherSideEverHits_ReachesTheRoundCap_AndCountsAsACreatureWin()
    {
        // WS 1 -> target 1; a constant roll of 50 always misses, forever, for both sides.
        var soldier = Inert(ws: 1, attacks: 1, maxWounds: 10, damageFormula: "SB");
        var creature = Inert(ws: 1, attacks: 1, maxWounds: 10, damageFormula: "SB");

        var outcome = DuelSimulator.RunDuel(soldier, creature, new ConstantDieSource(50));

        Assert.Equal(Winner.Creature, outcome.Winner);
        Assert.Equal(100, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_CriticalValueAtLeastFive_KillsOutright_NoSuddenDeathRollConsumed()
    {
        var soldier = Inert(ws: 100, attacks: 1, maxWounds: 10, damageFormula: "9");
        var creature = Inert(ws: 1, attacks: 0, maxWounds: 1, damageFormula: null); // never counter-attacks

        // attack roll (hits at target 100), damage d10 = 5 -> total 14, CV = 10 (>= 5): dead, no
        // Sudden Death roll consumed. Queue is exactly these two values.
        var dice = new QueueDieSource([50, 5]);

        var outcome = DuelSimulator.RunDuel(soldier, creature, dice);

        Assert.Equal(Winner.Soldier, outcome.Winner);
        Assert.Equal(1, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_LowCriticalValue_SuddenDeathRollOfSixToTen_Kills()
    {
        var soldier = Inert(ws: 100, attacks: 1, maxWounds: 10, damageFormula: "1");
        var creature = Inert(ws: 1, attacks: 0, maxWounds: 3, damageFormula: null);

        // attack roll (hits), damage d10 = 3 -> total 4, CV = 4-3 = 1 (< 5), Sudden Death roll = 6 (dead).
        var dice = new QueueDieSource([50, 3, 6]);

        var outcome = DuelSimulator.RunDuel(soldier, creature, dice);

        Assert.Equal(Winner.Soldier, outcome.Winner);
        Assert.Equal(1, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_LowCriticalValue_SurvivesHelpless_ThenTheNextHitIsAutomaticAndAlwaysCrits()
    {
        var soldier = Inert(ws: 100, attacks: 1, maxWounds: 10, damageFormula: "1");
        var creature = Inert(ws: 1, attacks: 0, maxWounds: 3, damageFormula: null); // never counter-attacks

        // Round 1: attack roll (hits), damage d10 = 3 -> total 4, CV = 1 (< 5), Sudden Death roll =
        // 5 (survives at 0 wounds, helpless -- the fight continues into round 2).
        // Round 2: the creature is helpless -- only a location roll is spent (no to-hit test), then
        // damage d10 and the helpless +1d10 (both queued as 50, since any total > 0 against 0
        // wounds always crits and clamps to CV 10, killing outright with no Sudden Death roll).
        var dice = new QueueDieSource([50, 3, 5, /* round 2: */ 50, 50, 50]);

        var outcome = DuelSimulator.RunDuel(soldier, creature, dice);

        Assert.Equal(Winner.Soldier, outcome.Winner);
        Assert.Equal(2, outcome.Rounds); // proves the duel survived past round 1, then resolved automatically
    }

    [Fact]
    public void RunDuel_BothOfTheAttackersTwoAttacksFireInTheSameRound()
    {
        var soldier = Inert(ws: 100, attacks: 2, maxWounds: 10, damageFormula: "1");
        var creature = Inert(ws: 1, attacks: 0, maxWounds: 3, damageFormula: null); // never counter-attacks

        // Attack #1: roll (hits), d10 = 1 -> total 2, damage taken 2 <= 3 wounds remaining: not
        // critical, wounds 3 -> 1. Attack #2 (same round): roll (hits), d10 = 5 -> total 6, damage
        // taken 6 > 1 wound remaining: critical, CV = 5 -- dead. If only one attack fired per
        // round, this would take two rounds instead of one.
        var dice = new QueueDieSource([50, 1, 50, 5]);

        var outcome = DuelSimulator.RunDuel(soldier, creature, dice);

        Assert.Equal(Winner.Soldier, outcome.Winner);
        Assert.Equal(1, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_ParryNegatesTheHit_WhenAvailableAndItSucceeds()
    {
        var attacker = Inert(ws: 100, attacks: 1, maxWounds: 10, damageFormula: "9");
        var defender = new Combatant(
            WS: 100, Ag: 1, SB: 0, TB: 0, MaxWounds: 1, Attacks: 0, DamageFormula: null,
            HitLocations: NoArmour, CanParry: true, DodgeBlowBonus: null);

        // WS 100 means any roll 1-100 succeeds -- the attack always hits and the parry always
        // succeeds, so no damage roll is ever reached (a bug that skipped the parry, or that let it
        // fail, would exhaust the two-per-round budget or take damage the assertions below rule out).
        var outcome = DuelSimulator.RunDuel(attacker, defender, new ConstantDieSource(50));

        // The defender is never actually damaged -- the duel runs out the round cap as a stalemate.
        Assert.Equal(Winner.Creature, outcome.Winner);
        Assert.Equal(100, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_DodgeBlowNegatesTheHit_WhenParryIsUnavailable()
    {
        var attacker = Inert(ws: 100, attacks: 1, maxWounds: 10, damageFormula: "9");
        var defender = new Combatant(
            WS: 100, Ag: 100, SB: 0, TB: 0, MaxWounds: 1, Attacks: 0, DamageFormula: null,
            HitLocations: NoArmour, CanParry: false, DodgeBlowBonus: 0);

        var outcome = DuelSimulator.RunDuel(attacker, defender, new ConstantDieSource(50));

        Assert.Equal(Winner.Creature, outcome.Winner);
        Assert.Equal(100, outcome.Rounds);
    }

    [Fact]
    public void RunDuel_UnarmedAttacker_DealsStrengthBonusMinusFour_AgainstDoubledArmour()
    {
        var armouredBand = new List<HitLocationBand> { new(1, 100, ArmourPoints: 2) };
        var attacker = new Combatant(
            WS: 100, Ag: 1, SB: 6, TB: 0, MaxWounds: 10, Attacks: 1, DamageFormula: null,
            HitLocations: NoArmour, CanParry: false, DodgeBlowBonus: null);
        var defender = new Combatant(
            WS: 1, Ag: 1, SB: 0, TB: 1, MaxWounds: 10, Attacks: 0, DamageFormula: null,
            HitLocations: armouredBand, CanParry: false, DodgeBlowBonus: null);

        // Unarmed damage is SB-4 = 2 (`AttackDamage.UnarmedDamage`), plus a constant "d10" of 3
        // (never 10, so Ulric's Fury never triggers) = 5 total. Armour counts double against
        // unarmed attacks: the band's 2 AP becomes 4 effective, plus 1 TB = 5 absorbed, so damage
        // taken is exactly 0 every round. Without the doubling it would be 5-1-2=2 taken per round,
        // killing the 10-wound defender well inside the round cap -- so reaching the cap proves both
        // the SB-4 formula and the doubled armour took effect.
        var outcome = DuelSimulator.RunDuel(attacker, defender, new ConstantDieSource(3));

        Assert.Equal(Winner.Creature, outcome.Winner);
        Assert.Equal(100, outcome.Rounds);
    }

    [Fact]
    public void RunMonteCarlo_MirrorMatch_WinRateIsCloseToFiftyPercent()
    {
        // An identical combatant fighting itself, with the round-parity first-mover alternation
        // (`DuelSimulator.RunDuel`) removing the systematic first-strike bias a fixed attack order
        // would otherwise give the "soldier" role -- over enough iterations, win rate should land
        // close to 50%.
        var combatant = new Combatant(
            WS: 45, Ag: 40, SB: 4, TB: 4, MaxWounds: 14, Attacks: 1, DamageFormula: "SB",
            HitLocations: [new HitLocationBand(1, 100, ArmourPoints: 1)], CanParry: true, DodgeBlowBonus: 0);

        var result = SlaughterMargin.RunMonteCarlo(
            combatant, combatant, iterations: 5000, seed: 42, new FixedSeedDieSource(seed: 42));

        Assert.InRange(result.WinRate, 0.40, 0.60);
    }

    [Fact]
    public void RunMonteCarlo_AggregatesWinRateAndMedianRounds_OverAKnownScriptedSequence()
    {
        var soldier = new Combatant(
            WS: 50, Ag: 1, SB: 0, TB: 0, MaxWounds: 1, Attacks: 1, DamageFormula: "9",
            HitLocations: NoArmour, CanParry: false, DodgeBlowBonus: null);
        var creature = new Combatant(
            WS: 50, Ag: 1, SB: 0, TB: 0, MaxWounds: 1, Attacks: 1, DamageFormula: "9",
            HitLocations: NoArmour, CanParry: false, DodgeBlowBonus: null);

        // 3 scripted duels, 1 wound each side so any landed hit (9 + 1d10) is an instant kill
        // (CV always clamps to 10, no Sudden Death roll consumed):
        //  duel 1: soldier hits (roll 30 <= WS 50) round 1 -- soldier win, round 1.
        //  duel 2: soldier misses (roll 99), creature hits back -- creature win (soldier loss), round 1.
        //  duel 3: both miss round 1; round 2 flips first mover to the creature (round-parity
        //          alternation) -- creature misses too, then soldier hits -- soldier win, round 2.
        // 2/3 soldier wins; rounds = [1, 1, 2], median = 1.
        var dice = new QueueDieSource([
            30, 4,          // duel 1
            99, 30, 4,      // duel 2
            99, 99,         // duel 3, round 1 (both miss)
            99, 30, 4,      // duel 3, round 2 (creature misses, soldier hits and kills)
        ]);

        var result = SlaughterMargin.RunMonteCarlo(soldier, creature, iterations: 3, seed: 777, dice);

        Assert.Equal(2.0 / 3.0, result.WinRate, precision: 10);
        Assert.Equal(1, result.MedianRounds);
        Assert.Equal(777, result.Seed);
    }
}

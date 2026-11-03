using WFRP.Rules.Combat;
using WFRP.Rules.Derived;
using WFRP.Rules.Dice;
using WFRP.Rules.Tests;

namespace WFRP.Rules.Simulation;

/// <summary>
/// One band of a hit-location table (`Combat.md` "Making an Attack" step 2), pre-resolved to the
/// armour points that apply at that band. The caller (a test, or DW-61's endpoint) resolves this
/// from the StatBlock's <c>HitLocationTableCode</c> table before constructing a <see cref="Combatant"/>
/// -- <c>WFRP.Rules</c> never touches EF/StatBlock entities (AD-1). <c>Location</c> is the band's
/// result text (`Left Arm`), carried for the attack working <c>/api/roll/attack</c> returns.
/// </summary>
public sealed record HitLocationBand(int RollMin, int RollMax, int ArmourPoints, string? Location = null);

/// <summary>
/// One melee combatant in a <see cref="DuelSimulator"/> duel -- pre-resolved, DB-free data. The
/// caller picks the attack weapon (best melee <c>DamageFormula</c> available; <c>null</c> means
/// unarmed) and whether a Parry (any melee weapon carried) or Dodge Blow (skill trained, its
/// mastery bonus) reaction is available.
/// </summary>
public sealed record Combatant(
    int? WS,
    int? Ag,
    int SB,
    int TB,
    int MaxWounds,
    int Attacks,
    string? DamageFormula,
    IReadOnlyList<HitLocationBand> HitLocations,
    bool CanParry,
    int? DodgeBlowBonus)
{
    /// <summary>
    /// The one projection from sheet primitives to a duel <see cref="Combatant"/> (story 29a, moved
    /// from MarginBake so the margin endpoint and the bake share it -- AD-13). Attack weapon =
    /// best-damage melee weapon carried, natural included (first wins a tie; unarmed if none). A
    /// null damage formula is an unarmed row: never the attack weapon, never a parry. Parry iff a
    /// non-natural melee weapon is carried -- natural weapons can never parry; Dodge Blow iff the skill is trained (its mastery). Each hit-location row
    /// is pre-resolved to the armour at that location. Missing SB/TB default 0, W/A default 1.
    /// </summary>
    public static Combatant ForDuel(
        int? ws, int? ag, int? sb, int? tb, int? wounds, int? attacks,
        IEnumerable<(string Class, string? DamageFormula, bool Natural)> weapons,
        IReadOnlyList<LocationArmour> armour,
        IEnumerable<(int RollMin, int RollMax, string Location)> hitLocations,
        int? dodgeBlowMastery)
    {
        var strengthBonus = sb ?? 0;
        var melee = weapons.Where(w => w.Class == "Melee" && w.DamageFormula is not null).ToList();
        var best = melee
            .Select(w => (w.DamageFormula, Damage: Damage.EvaluateDamageFormula(w.DamageFormula!, strengthBonus)))
            .OrderByDescending(x => x.Damage)
            .Select(x => x.DamageFormula)
            .FirstOrDefault();

        return new Combatant(
            WS: ws,
            Ag: ag,
            SB: strengthBonus,
            TB: tb ?? 0,
            MaxWounds: wounds ?? 1,
            Attacks: attacks ?? 1,
            DamageFormula: best,
            HitLocations: [.. hitLocations.Select(h => new HitLocationBand(h.RollMin, h.RollMax, HitLocation.ArmourAt(h.Location, armour), h.Location))],
            CanParry: melee.Any(w => !w.Natural),
            DodgeBlowBonus: dodgeBlowMastery);
    }
}

public enum Winner
{
    Soldier,
    Creature,
}

public sealed record DuelOutcome(Winner Winner, int Rounds);

/// <summary>
/// Monte-Carlo duel resolution for the Slaughter Margin (story 20): a straight one-on-one melee
/// fight, both sides looping their own <c>A</c> attacks per round, Sudden Death as the only death
/// rule. `rules-engine.md` §4's combat algorithm, minus everything the story's frozen boundaries
/// exclude (ranged/magic/Fate, initiative, and any parry/dodge decision beyond "always attempt if
/// available, once per round each").
/// </summary>
public static class DuelSimulator
{
    private const int RoundCap = 100;

    public static DuelOutcome RunDuel(Combatant soldier, Combatant creature, IDieSource dice)
    {
        var state = new DuelState(soldier.MaxWounds, creature.MaxWounds);

        for (var round = 1; round <= RoundCap; round++)
        {
            state.ResetRoundReactions();

            // ponytail: no initiative/order rule is given anywhere in this story -- attacks
            // interleave fairly (one each per phase, up to the higher attack count) rather than
            // letting either side finish its whole volley first. Who goes first within a phase
            // alternates by round parity so neither side keeps a systematic first-mover edge
            // across many rounds (a fixed "soldier always first" order would bias the win rate).
            var soldierFirst = round % 2 == 1;
            var phases = Math.Max(soldier.Attacks, creature.Attacks);
            for (var phase = 0; phase < phases && state.BothAlive; phase++)
            {
                if (soldierFirst)
                {
                    if (phase < soldier.Attacks && state.BothAlive)
                    {
                        Attack(soldier, creature, state, attackerIsSoldier: true, dice);
                    }

                    if (phase < creature.Attacks && state.BothAlive)
                    {
                        Attack(creature, soldier, state, attackerIsSoldier: false, dice);
                    }
                }
                else
                {
                    if (phase < creature.Attacks && state.BothAlive)
                    {
                        Attack(creature, soldier, state, attackerIsSoldier: false, dice);
                    }

                    if (phase < soldier.Attacks && state.BothAlive)
                    {
                        Attack(soldier, creature, state, attackerIsSoldier: true, dice);
                    }
                }
            }

            if (state.CreatureDead)
            {
                return new DuelOutcome(Winner.Soldier, round);
            }

            if (state.SoldierDead)
            {
                return new DuelOutcome(Winner.Creature, round);
            }
        }

        // A pathological stalemate is a conservative creature win, per the story's boundaries.
        return new DuelOutcome(Winner.Creature, RoundCap);
    }

    private static void Attack(Combatant attacker, Combatant defender, DuelState state, bool attackerIsSoldier, IDieSource dice)
    {
        var defenderIsSoldier = !attackerIsSoldier;
        var defenderWounds = state.GetWounds(defenderIsSoldier);
        var helpless = defenderWounds <= 0;

        int locationRoll;
        if (helpless)
        {
            // Automatic hit -- no to-hit test, but the attack roll still exists for hit-location
            // purposes (`HitLocation.ReverseRoll` reverses "the existing attack roll", never a
            // second roll).
            locationRoll = dice.Roll(100);
        }
        else
        {
            var attackRoll = dice.Roll(100);
            var hit = SkillTest.Test(attacker.WS, SkillType.Basic, isTrained: true, modifier: 0, attackRoll);
            if (!hit.IsSuccess || !hit.Value.Success)
            {
                return; // miss
            }

            if (Reacts(defender, state, defenderIsSoldier, dice))
            {
                return; // parried or dodged
            }

            locationRoll = attackRoll;
        }

        // Location -> armour -> damage + Ulric's Fury -> helpless bonus -> reduction -> critical:
        // the shared per-hit sequence (story 26), same dice in the same order as ever.
        var resolved = AttackResolution.ResolveHit(
            locationRoll, defender.HitLocations, attacker.DamageFormula, attacker.SB, attacker.WS ?? 0,
            defender.TB, helpless, defenderWounds, dice);

        if (resolved.IsCritical)
        {
            ResolveSuddenDeath(state, defenderIsSoldier, resolved.CriticalValue!.Value, dice);
        }
        else
        {
            state.SetWounds(defenderIsSoldier, defenderWounds - resolved.DamageAfterReduction!.Value);
        }
    }

    /// <summary>
    /// One reaction per single attack, never both (`rules-engine.md` §4: "Parry and dodge are each
    /// once per round and cannot both apply to one attack"): Parry is preferred when available and
    /// unused this round, Dodge Blow only when Parry is not. Each is its own once-per-round
    /// allowance. A failed Parry deliberately does NOT fall back to a Dodge Blow attempt on that
    /// same attack -- that would apply both reactions to one attack, which the rule above forbids.
    /// </summary>
    private static bool Reacts(Combatant defender, DuelState state, bool defenderIsSoldier, IDieSource dice)
    {
        if (defender.CanParry && !state.GetParryUsed(defenderIsSoldier))
        {
            state.SetParryUsed(defenderIsSoldier);
            var roll = dice.Roll(100);
            var result = SkillTest.Test(defender.WS, SkillType.Basic, isTrained: true, modifier: 0, roll);
            return result.IsSuccess && result.Value.Success;
        }

        if (defender.DodgeBlowBonus is { } bonus && !state.GetDodgeUsed(defenderIsSoldier))
        {
            state.SetDodgeUsed(defenderIsSoldier);
            var roll = dice.Roll(100);
            var result = SkillTest.Test(defender.Ag, SkillType.Advanced, isTrained: true, bonus, roll);
            return result.IsSuccess && result.Value.Success;
        }

        return false;
    }

    private static void ResolveSuddenDeath(DuelState state, bool defenderIsSoldier, int criticalValue, IDieSource dice)
    {
        if (criticalValue >= 5)
        {
            state.Kill(defenderIsSoldier);
            return;
        }

        var roll = dice.Roll(10);
        if (roll >= 6)
        {
            state.Kill(defenderIsSoldier);
        }
        else
        {
            state.SetWounds(defenderIsSoldier, 0); // survives, helpless, fight continues
        }
    }

    private sealed class DuelState(int soldierWounds, int creatureWounds)
    {
        public bool SoldierDead { get; private set; }
        public bool CreatureDead { get; private set; }
        public bool BothAlive => !SoldierDead && !CreatureDead;

        private int _soldierWounds = soldierWounds;
        private int _creatureWounds = creatureWounds;
        private bool _soldierParryUsed;
        private bool _soldierDodgeUsed;
        private bool _creatureParryUsed;
        private bool _creatureDodgeUsed;

        public void ResetRoundReactions()
        {
            _soldierParryUsed = false;
            _soldierDodgeUsed = false;
            _creatureParryUsed = false;
            _creatureDodgeUsed = false;
        }

        public int GetWounds(bool soldier) => soldier ? _soldierWounds : _creatureWounds;

        public void SetWounds(bool soldier, int value)
        {
            if (soldier) _soldierWounds = value; else _creatureWounds = value;
        }

        public bool GetParryUsed(bool soldier) => soldier ? _soldierParryUsed : _creatureParryUsed;

        public void SetParryUsed(bool soldier)
        {
            if (soldier) _soldierParryUsed = true; else _creatureParryUsed = true;
        }

        public bool GetDodgeUsed(bool soldier) => soldier ? _soldierDodgeUsed : _creatureDodgeUsed;

        public void SetDodgeUsed(bool soldier)
        {
            if (soldier) _soldierDodgeUsed = true; else _creatureDodgeUsed = true;
        }

        public void Kill(bool soldier)
        {
            if (soldier) SoldierDead = true; else CreatureDead = true;
        }
    }
}

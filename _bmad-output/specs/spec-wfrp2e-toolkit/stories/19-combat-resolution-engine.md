---
title: 'Combat resolution engine'
type: 'feature'
created: '2026-09-25'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '4b4785814658a586c44e1a0b6e64e8166e99620b'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `WFRP.Rules` has no combat resolution logic. Story 20's slaughter-margin simulator and story 26's roll endpoints both need the full book-correct hit-location, damage, and critical sequence, even though the GM runs combat manually today.

**Approach:** Add a `Combat` feature area to `WFRP.Rules` as small pure functions (matching `Damage.cs`/`Characteristics.cs` style — no new aggregate type), reusing `IDieSource`, `DieExpression`, `Damage.DamageTaken`, and `RandomTableRoll.Resolve`. Transcribe the four `Combat.md` worked examples into `tests/fixtures/derived-values.fixture.json` as the single source of truth both `WFRP.Rules.Tests` and a future Vitest suite read.

## Boundaries & Constraints

**Always:**
- Hit-location reversal: pad the attack roll to two digits, reverse the pair; roll `100` is a special case → location `1`. This transforms the *existing* to-hit roll — it is never a second roll.
- Ulric's Fury is unbounded: a damage die reading `10` triggers a second to-hit roll at the same target; on success, roll and add another `1d10`, repeating while the new die reads `10`.
- Critical trigger is `damage strictly exceeds remaining wounds` (never `wounds reached 0`). `CriticalValue` = leftover damage clamped to `1..10`.
- Wounds floor at `0`, never negative.
- Damage reduction = `Damage - TB - AP(location)`, minimum 0 — reuse `Damage.DamageTaken` as-is; do not modify it.
- Unarmed damage is `SB - 4`; armour points count *double* against an unarmed attack (compute the doubled AP before calling `Damage.DamageTaken`).
- All new logic takes primitives / `IDieSource`, never an EF entity or a `Character`/`Creature` type (AD-1) — `WFRP.Api` projects stat blocks into primitives at the call site, same as `NpcGenerationEndpoints.ProjectTableAsync`.
- Reuse `RandomTableRoll.Resolve` for the critical-effect table lookup; callers pre-filter `WFRPCore:6-3` entries by `columnKey == "+{CriticalValue}"` before projecting — no new table-lookup code in `WFRP.Rules`.
- The four `Combat.md` worked examples (Ariel, Arnalf, Jean-Pierre, Sudden Death) go into `tests/fixtures/derived-values.fixture.json` as new top-level keys, read by xUnit — never re-transcribed as literals in test code.

**Ask First:** none identified — all rules are decided in the story text and `Combat.md`.

**Never:**
- No round/turn-economy tracking (parry/dodge once-per-round, whose-turn-is-it) — that is caller state, out of scope for this pure-function engine.
- No grappling, no ranged-specific modifiers table, no initiative/movement rules (Table 6-1/6-2) — not required by story 19's scope.
- Do not touch `Damage.cs`'s existing `DamageTaken` signature or behavior.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Hit location, mid roll | attack roll 25 | reversed location roll 52 (Left Arm per AP-1) | N/A |
| Hit location, single digit | attack roll 5 | padded "05" → reversed 50 | N/A |
| Hit location, roll 100 | attack roll 100 | location 1 (special case, not 00) | N/A |
| Critical boundary, exact | damage 9, wounds remaining 9 | not critical, wounds → 0 | N/A |
| Critical boundary, exceeds | damage 10, wounds remaining 9 | critical, CriticalValue 1 | N/A |
| Critical at 0 wounds | damage 3, wounds remaining 0 | critical, CriticalValue min(10, 3) = 3 | N/A |
| Ulric's Fury chain | base 4, d10 rolls 10,10,8, both re-rolls hit | total damage 32 | N/A |
| Unarmed vs armour | SB 4 → damage 0 base, AP 3, unarmed | effective AP 6 before reduction | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Dice/IDieSource.cs`, `DieExpression.cs` -- reuse for all rolls, no ambient `Random`
- `src/WFRP.Rules/Derived/Damage.cs` L23-50 -- reuse `EvaluateDamageFormula`, `DamageTaken` unmodified
- `src/WFRP.Rules/Derived/Characteristics.cs` L22-25 -- reuse `StrengthBonus`/`ToughnessBonus`
- `src/WFRP.Rules/Generation/RandomTableRoll.cs` L12-26 -- reuse `Resolve(entries, roll)` for critical-effect table
- `src/WFRP.Rules/Results.cs` -- `Result<T>`/`RuleRefusal`, unused here (all inputs are pre-validated primitives, no refusal path exists in this story)
- `tests/WFRP.Rules.Tests/FixedSeedDieSource.cs`, `GenerationTests.cs` L16-23 `QueueDieSource` -- reuse for scripted Ulric's Fury / hit-location test rolls
- `tests/fixtures/derived-values.fixture.json` L21-23 -- Ariel's `damageTaken` case already present; extend, don't duplicate
- `tests/WFRP.Rules.Tests/FixtureFile.cs` L8-9 -- `FixtureFile.DerivedValues()` JsonElement accessor, reuse

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Rules/Combat/HitLocation.cs` -- add `ReverseRoll(int attackRoll) -> int` -- pad-to-two-digits-and-reverse with the roll-100 special case
- [x] `src/WFRP.Rules/Combat/CriticalHits.cs` -- add `EvaluateCritical(int damage, int woundsRemaining) -> (bool IsCritical, int? CriticalValue)` -- strictly-exceeds trigger, 1-10 clamp
- [x] `src/WFRP.Rules/Combat/AttackDamage.cs` -- add `UnarmedDamage(int strengthBonus)`, `EffectiveArmourPoints(int armourPoints, bool isUnarmedAttack)`, `RollDamageWithUlricsFury(int flatDamage, int toHitTargetPercent, IDieSource dice)`
- [x] `tests/fixtures/derived-values.fixture.json` -- add `hitLocationReversal`, `ulricsFury`, `criticalTrigger` top-level keys transcribing all four `Combat.md` worked examples (Ariel, Arnalf, Jean-Pierre, Sudden Death)
- [x] `tests/WFRP.Rules.Tests/CombatTests.cs` -- new file, xUnit, reads the fixture; covers all four worked examples plus the I/O matrix edge cases (critical-exact-boundary non-crit, wounds-floor-at-zero, roll-100 special case)

**Acceptance Criteria:**
- Given attack roll 25, when `HitLocation.ReverseRoll` runs, then it returns 52.
- Given attack roll 100, when `HitLocation.ReverseRoll` runs, then it returns 1.
- Given damage equal to remaining wounds, when `CriticalHits.EvaluateCritical` runs, then `IsCritical` is false.
- Given damage exceeding remaining wounds, when `CriticalHits.EvaluateCritical` runs, then `CriticalValue` is clamped to 1-10 and never null.
- Given Arnalf's fixture inputs, when `AttackDamage.RollDamageWithUlricsFury` runs with a scripted `QueueDieSource` producing 10,10,8 and successful re-rolls, then total damage is 32.
- Given an unarmed attack with AP 3, when `AttackDamage.EffectiveArmourPoints` runs, then it returns 6.

## Design Notes

Ulric's Fury needs a to-hit re-roll, not just a damage re-roll, so `RollDamageWithUlricsFury` takes `toHitTargetPercent` and calls `dice.Roll(100)` internally for the re-roll check (WFRP percentile: success = roll ≤ target). Example:

```
total = flatDamage
d = dice.Roll(10); total += d
while (d == 10 && dice.Roll(100) <= toHitTargetPercent) {
    d = dice.Roll(10); total += d
}
```

`EvaluateCritical` is pure (no dice) — it only classifies an already-computed damage/wounds pair, matching Combat.md's "trigger is damage exceeded remaining wounds, never wounds reached 0."

## Verification

**Commands:**
- `dotnet build` -- expects 0 errors, 0 warnings from new code
- `dotnet test tests/WFRP.Rules.Tests` -- expects all tests pass including new `CombatTests.cs`

## Suggested Review Order

**Hit location**

- Entry point: pad-and-reverse the existing attack roll, with the roll-100 special case.
  [`HitLocation.cs:13`](../../../../src/WFRP.Rules/Combat/HitLocation.cs#L13)

**Critical hit trigger**

- Pure classification of an already-computed damage/wounds pair — strictly-exceeds trigger, 1-10 clamp.
  [`CriticalHits.cs:14`](../../../../src/WFRP.Rules/Combat/CriticalHits.cs#L14)

**Damage and Ulric's Fury**

- Unbounded fury loop: damage die of 10 re-triggers a to-hit roll, chains while it keeps reading 10.
  [`AttackDamage.cs:25`](../../../../src/WFRP.Rules/Combat/AttackDamage.cs#L25)

- Unarmed damage (SB-4) and doubled armour points against unarmed attacks.
  [`AttackDamage.cs:12`](../../../../src/WFRP.Rules/Combat/AttackDamage.cs#L12)

**Fixtures and tests**

- Combat.md's four worked examples plus the I/O matrix boundary cases, transcribed once as shared truth.
  [`derived-values.fixture.json:34`](../../../../tests/fixtures/derived-values.fixture.json#L34)

- Fixture-driven coverage of every worked example and matrix edge case.
  [`CombatTests.cs:9`](../../../../tests/WFRP.Rules.Tests/CombatTests.cs#L9)

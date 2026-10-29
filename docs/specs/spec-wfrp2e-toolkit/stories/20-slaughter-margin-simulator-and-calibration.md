---
title: 'Slaughter margin simulator and calibration'
type: 'feature'
created: '2026-09-25'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: 'd1a73c41512912061c74f54ce5e4d1b6eb5ffe19'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-15 needs a computed Slaughter Margin (one of eight difficulty labels) for any creature, validated against the 85 corpus rows that already carry a printed value — nothing in `WFRP.Rules` can run a duel or map a result to a label yet.

**Approach:** Monte Carlo a straight one-on-one duel between a creature and Johann Schmidt (the `Kind=Benchmark` stat block, loaded from data, never hard-coded) using story 19's combat engine — 10,000 iterations, full fidelity, Sudden Death as the death rule — then map the win rate onto the eight labels. A corpus-wide calibration test is the build gate: reproduce all 85 printed margins within one difficulty step for ≥80%, reported beside the null-model baseline. The runtime endpoint for user-built characters is a separate, follow-up spec (DW-61) — this story delivers the engine and its proof of book-fidelity.

## Boundaries & Constraints

**Always:**
- Load Johann Schmidt from the `Kind=Benchmark` stat block row (`data/seed/stat_block.seed.json`), never a literal.
- Duel is melee-only, no ambush/luck/magic/Fate (RAW definition); both combatants loop their own `A` (Attacks) characteristic per round; to-hit is `SkillTest.Test(characteristic: WS, isTrained: true, modifier: 0, roll)` — target reduces to the raw characteristic exactly.
- Reuse story 19's `HitLocation`/`AttackDamage`/`CriticalHits` unmodified for location, damage, and critical resolution.
- Sudden Death is the only death rule modelled (no critical-effect-table lookup — those tables are unclaimed, DW-12): every critical (CriticalValue ≥ 1) rolls Sudden Death — CV ≥ 5 is dead outright; otherwise 1d10, 1-5 nothing (combatant stays at 0 wounds, helpless, fight continues), 6-10 dead.
- A combatant at 0 wounds is helpless (auto-hit, +1d10 damage per the engine's helpless rule) — this, combined with "any damage at 0 wounds always crits" (story 19), guarantees fast termination without extra logic. Still cap at 100 rounds; exceeding it counts as a creature win (conservative default for a pathological stalemate).
- "Impossible" is a real structural check: a creature `RequiresMagicalWeapon` iff its `SlaughterMarginPrinted` text contains the exact substring `"Impossible without a magic weapon or spells"`. Since Johann never carries one, that check alone yields Impossible and skips simulation entirely — no new schema field, no special-rule slug (none exists on the affected rows).
- Label-mapping win-rate thresholds are tunable constants, not book-given numbers (the source only states qualitative signatures) — start from a reasonable initial cut, then retune until the calibration test passes ≥80% within one step.
- Record the RNG seed for every run, via a new production `IDieSource` (not the ambient `RandomDieSource`, not a test fake) — the seed itself isn't surfaced anywhere yet (no endpoint in this story), but the simulator's public API must accept/return it so the follow-up endpoint spec can record it.

**Ask First:** none remaining — the Impossible-detection approach was confirmed with the human before drafting (parse the printed-margin caveat; a general schema-level immunity concept is out of scope, tracked as part of DW-61's follow-up).

**Never:**
- No ranged/breath-weapon/spell modelling — melee only, matching the RAW "no magic" exclusion.
- No parry/dodge decision AI beyond "always attempt if available, once per round each" — simplification, not a game-theoretic optimum.
- No general-purpose runtime Impossible detection for an arbitrary user-built "ethereal" creature with no printed margin — only the 85 corpus rows carry the caveat text this check reads; a real schema-level immunity flag is future work (new deferred-work entry, separate from DW-61).
- No endpoint, no rate limiting, no character-document projection, no build-bake wiring — DW-61 and story 21 respectively.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Magic-weapon-gated creature | Wraith (printed `"Hard (Impossible without a magic weapon or spells)"`) | `RequiresMagicalWeapon` true, label `Impossible`, no simulation run | N/A |
| Ordinary creature | Any corpus row with a plain printed label, no caveat | Full 10,000-iteration Monte Carlo, label from win rate | N/A |
| Unrelated caveat | Night Goblin Fanatics row (`"Easy (Routine for Night Goblin Fanatics)"`) | `RequiresMagicalWeapon` false; primary label `Easy` is the calibration target | N/A |
| Round cap reached | Duel exceeds 100 rounds (pathological stalemate) | Counted as a creature win | N/A |
| Helpless escalation | Combatant reaches 0 wounds, Sudden Death rolls 1-5 (survives) | Stays helpless; next hit auto-hits +1d10 and always crits (story 19) | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Combat/{HitLocation,CriticalHits,AttackDamage}.cs` -- reuse unmodified (story 19)
- `src/WFRP.Rules/Tests/SkillTest.cs:32` -- reuse `SkillTest.Test` for the to-hit roll; no auto-fail/success bands modelled (matches DW-60's existing scope)
- `src/WFRP.Rules/Results.cs` -- `Result<T>`/`RuleRefusal`, reuse for refusal shapes
- `src/WFRP.Api/Generation/RandomDieSource.cs:11-14` -- shape precedent only; the concrete production `SeededDieSource` is DW-61's (colocated with the endpoint) -- this story just needs `IDieSource` to record its rolls
- `src/WFRP.Api/Data/Rules/Entities/StatBlocks.cs:8,19-20` -- `Kind`, `SlaughterMarginPrinted`, `SlaughterMarginComputed` (read-only, calibration test data access)
- `data/seed/stat_block.seed.json:9953` -- Johann Schmidt, `Kind=Benchmark`; 85 rows carry `SlaughterMarginPrinted`, five (Banshee, Ghost, Poltergeist, Spectre, Wraith) carry the magic-weapon caveat, one (Night Goblin Fanatics) carries an unrelated caveat, Dragon is a bare `"Impossible"`
- `tests/WFRP.Api.Tests/Rules/CareersTests.cs` -- corpus-wide iteration test pattern (real seeded Postgres via `PostgresFixture`), reuse the shape

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Rules/Simulation/DuelSimulator.cs` -- `RunDuel(Combatant soldier, Combatant creature, IDieSource dice) -> DuelOutcome(Winner, Rounds)`: alternating per-round attacks looped over each side's `A`, to-hit via `SkillTest.Test`, damage/location/crit via story 19's `Combat` functions, Sudden Death resolution, 100-round cap
- [x] `src/WFRP.Rules/Simulation/SlaughterMargin.cs` -- `RequiresMagicalWeapon(string? slaughterMarginPrinted)`; `RunMonteCarlo(soldier, creature, iterations, seed, IDieSource) -> MonteCarloResult(WinRate, MedianRounds, Seed)`; `MapToLabel(winRate) -> string`, tunable threshold constants
- [x] `tests/WFRP.Rules.Tests/DuelSimulatorTests.cs` -- unit tests: round cap, Sudden Death resolution paths, multi-attack loop, helpless escalation, parry/dodge reactions
- [x] `tests/WFRP.Rules.Tests/SlaughterMarginTests.cs` -- added during orchestrator verification to directly cover the matrix's magic-weapon-gated/ordinary/unrelated-caveat rows and `MapToLabel`'s thresholds (`RequiresMagicalWeapon`/`MapToLabel` had no unit coverage, only indirect exercise via the corpus-wide calibration test)
- [x] `tests/WFRP.Api.Tests/Rules/SlaughterMarginCalibrationTests.cs` -- build-gate test over all 84 printed-margin rows (the corpus carries 84 today, not the 85 the Intent estimated): expected label is `Impossible` when `RequiresMagicalWeapon` else the primary printed label; asserts ≥80% within one step (final measured: 76/84, 90.5%, after fixing an orchestrator-caught expected-label bug and a review-caught first-mover turn-order bias in `DuelSimulator`); prints the null-model baseline (constant-Average 47.6%, corpus-modal-label "Hard" 50.0%) alongside

**Acceptance Criteria:**
- Given the Wraith stat block, when the simulator evaluates it, then the label is `Impossible` and no Monte Carlo iterations run.
- Given the Night Goblin Fanatics stat block, when the simulator evaluates it, then `RequiresMagicalWeapon` is false and the calibration target is `Easy`.
- Given a duel that never resolves within 100 rounds, when `RunDuel` returns, then the creature is recorded as the winner.
- Given a combatant at 0 wounds who survives a Sudden Death roll, when the next attack lands, then it is automatic, includes the helpless +1d10, and always crits per story 19's `CriticalHits`.
- Given the full 85-row corpus, when the calibration test runs, then ≥80% of rows compute within one difficulty step of their expected label, and the null-model baseline is reported alongside.

## Design Notes

Parry/dodge: defender always attempts if available and unused this round — fixed simplification, tune later only if calibration demands it.

Initial thresholds to retune against the calibration gate, win rate descending: Very Easy ≥0.99, Easy ≥0.90, Routine ≥0.65, Average ≥0.40, Challenging ≥0.15, Hard ≥0.02, Very Hard ≥0.001, else Impossible (plus the `RequiresMagicalWeapon` short-circuit).

## Verification

**Commands:**
- `dotnet build` -- expects 0 errors, 0 warnings
- `dotnet test tests/WFRP.Rules.Tests` -- expects all tests pass including new `DuelSimulatorTests.cs`
- `dotnet test tests/WFRP.Api.Tests --filter SlaughterMarginCalibrationTests` -- expects ≥80% within-one-step pass rate against the 85-row corpus, with the null-model baseline printed in output

## Suggested Review Order

**Duel resolution**

- Entry point: alternating-first-mover round loop, the review-caught fix for a first-mover bias its own earlier doc comment claimed didn't exist.
  [`DuelSimulator.cs:53`](../../../../src/WFRP.Rules/Simulation/DuelSimulator.cs#L53)

**Label mapping and Impossible detection**

- `RequiresMagicalWeapon`'s structural short-circuit, parsed from the printed-margin caveat text rather than a schema field.
  [`SlaughterMargin.cs:24`](../../../../src/WFRP.Rules/Simulation/SlaughterMargin.cs#L24)

- `MapToLabel`'s tunable win-rate thresholds, retuned against the calibration gate rather than book-given.
  [`SlaughterMargin.cs:66`](../../../../src/WFRP.Rules/Simulation/SlaughterMargin.cs#L66)

**Calibration build gate**

- The 84-row corpus-wide assertion, its `StatBlock → Combatant` projection, and the null-model baseline.
  [`SlaughterMarginCalibrationTests.cs:50`](../../../../tests/WFRP.Api.Tests/Rules/SlaughterMarginCalibrationTests.cs#L50)

**Tests**

- Mirror-match sanity check, aggregation test, and unarmed-attack coverage added during review.
  [`DuelSimulatorTests.cs:11`](../../../../tests/WFRP.Rules.Tests/DuelSimulatorTests.cs#L11)

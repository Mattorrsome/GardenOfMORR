---
title: 'Story 9 — Rules engine core: dice, tests and derived values'
type: 'feature'
created: '2026-09-07'
status: 'ready'
baseline_commit: 'f45b76481049b37722306e13016252b51936e851'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/verification.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Nothing in `WFRP.Rules` exists yet — every prior story lives in the Python ingest side. `stories.yaml` (as renumbered — see Design Notes) puts this story before the API (now story 13), because story 13's enrichment obligation (a stat block's `skills[].effectiveValue`, spine AD-13) requires a real computation to call, and the API is forbidden from doing that arithmetic itself ("enrichment is assembled here, never calculated here"). This story stands up the `WFRP.Rules` project and delivers everything under `rules-engine.md` §1 (dice) and §2 (derived values): dice notation and structured roll results, degrees of success/failure, the Basic/Advanced skill-test rule, and every derived-value formula in that section's table — SB/TB, current characteristic, `DamageFormula` evaluation, damage-taken reduction, encumbrance (including the Dwarf and dray-animal variants), and movement penalty. It also lands the shared `Result<T>`/`RuleRefusal` shape (spine AD-3) that every later story's refusals reuse, and the `Trade (X)` characteristic-resolution function `DW-16` names this story's trigger for.

**Approach:** A standalone C# class library, `src/WFRP.Rules/`, with zero `ProjectReference` entries and no ASP.NET or EF package reference (AD-1) — enforced by a build-time check, not by convention. Pure functions over immutable values; every function needing randomness takes an `IDieSource` parameter (AD-2); every rule-level refusal returns a `Result<T>` carrying a `RuleRefusal` with the rule text verbatim, never an exception (AD-3) — exceptions stay reserved for programmer error (a malformed `DamageFormula` string, which the read-only rules artifact should never contain since story 8 already validated it at build time, is exactly that: a data-corruption bug, not a game-legal outcome). `WFRP.Rules.Tests` (xUnit) proves it: chi-square distribution tests over 100k samples at a fixed seed, and derived-value tests against the book's own worked numbers.

**Combat is explicitly out of scope**, per this story's own title. `rules-engine.md` §4's hit-location reversal (pad-and-reverse the attack roll, read Table AP-1) and its accompanying chi-square fixture belong to story 19 (Combat resolution engine) even though `verification.md` §2 lists all three chi-square fixtures — including the AP-1 band — under one "Rules engine" heading: that heading spans every story that touches `WFRP.Rules`, not this one alone, exactly as the same section already spans story 15's advancement-validation tests. This story implements only the **d100 uniformity** and **2d10 sum** fixtures, which are pure dice-notation properties with no combat mechanic attached.

## Boundaries & Constraints

**Always:**
- **`WFRP.Rules.csproj` has zero `<ProjectReference>` entries and no `Microsoft.AspNetCore.*` or `Microsoft.EntityFrameworkCore.*` package reference.** Add a test (reading the `.csproj` XML directly, or via `dotnet list package`) that fails the build the day this drifts — AD-1 exists precisely because code review alone does not catch it.
- **No `Random.Shared`, `DateTime.Now`, or `Guid.NewGuid` anywhere in `src/WFRP.Rules/`.** Every function needing a die takes an `IDieSource` (`int Roll(int sides)`, or equivalent) as a parameter. Tests inject a fixed-seed `System.Random`-backed implementation; that is explicit injection, not the ambient use AD-2 forbids.
- **Every rule-level refusal is a returned `Result<T>` value carrying a `RuleRefusal { Code, Message, Field }`, never a thrown exception** — an absent-characteristic test, an Advanced skill attempted untrained. `Message` is the verbatim rule text the UI will show (spine AD-3; the shape mirrors `api-surface.md`'s stated error envelope: a stable code, the rule text, and the field it concerns). This is the ONE shared type this story ships that every later story's refusals (advancement, generation, combat, vampire overlay) reuse — get its shape right once here rather than re-deriving it per story.
- **`Test()` never rolls against an absent characteristic.** `characteristic: int?` — a `null` input returns the absent-characteristic refusal (AD-14) and the function does not fall back to zero.
- **Unskilled use of a Basic skill tests half the characteristic, rounded up** (`Character Rules Summary.md:289-290`); **Advanced skills return a refusal when attempted untrained**, never a rolled test at any target.
- **Degrees of success/failure**: every full 10% the roll is below target is one degree of success; every full 10% above is one degree of failure (`Character Rules Summary.md:294`). A roll exactly equal to the target is a success at zero degrees. Every roll returns a structured result (roll, target, success flag, degrees) — never a bare number or a bare boolean.
- **`Trade (X)`'s characteristic is resolved by specialisation, never read from `Skill.Characteristic`.** Per `DW-16`, the `Trade` skill row's own `Characteristic` field stays the schema-required placeholder and is wrong for six of the seven specialisations. Add `ResolveTradeCharacteristic(specialisation, tradeCharacteristics)`, a **pure** function taking the specialisation string and an injected `IReadOnlyDictionary<string,string>` (the caller — the imperative shell — loads `data/mappings/trade_characteristics.json` and passes it in; this library does no file IO of its own, matching how every other rules-DB fact already arrives as a parameter rather than a lookup). An unlisted specialisation is a refusal, not a crash — the book prints exactly seven, and a caller passing a novel one is a real, nameable rule question, not a corrupt state.
- **`EvaluateDamageFormula` accepts both printed shapes**: `SB`, `SB+N`, `SB-N` (melee/thrown), and a bare non-negative integer literal (missile weapons — `data-model.md` §1.3). Anything else throws (an artifact-corruption bug, not a refusal — story 8 already validated every `DamageFormula` string against its schema before this library ever sees one).
- **`DamageTaken(damage, tb, armourPoints)` computes `max(0, damage - tb - armourPoints)`** and nothing more — it does not resolve *which* armour points apply (double-counting for unarmed attacks is story 19's concern, since it depends on which weapon was used, a combat-resolution fact this story has no model of).
- **Encumbrance carries the Dwarf and dray-animal multiplier variants** (`Equipment.md:14-18`): standard `S × 10`, Dwarf `S × 20`, dray animal `S × 30`. Movement penalty is `-1` per full 50 points the carried total exceeds the limit (`Equipment.md:15`), floor-divided, never negative beyond the natural zero.
- **A skill's effective value is `characteristic + mastery`**, mastery ∈ `{0, 10, 20}` (`Character Rules Summary.md:300`). This is the exact function story 13's `effectiveValue` enrichment field calls into — implement and unit-test it here so story 13 has nothing left to compute.
- **One committed fixture file** (`tests/fixtures/derived-values.fixture.json`) carries every derived-value worked example as data, per spine AD-13's "one committed fixture file, not transcribed constants." `WFRP.Rules.Tests` reads it now; the eventual `WFRP.Web` Vitest suite (whichever story adds the mirrored TypeScript derivations) reads the same file later — do not hand-duplicate the numbers into a second literal set.
- **`global.json` pins the .NET 10 SDK** (`stack.md`: .NET 10 LTS, supported to 2028-11-10). `WFRP.sln` references `src/WFRP.Rules/` and `tests/WFRP.Rules.Tests/`, matching `stack.md`'s repository layout.

**Ask First:** none anticipated — this story's scope is fully bounded by `rules-engine.md` §1-2 and the already-resolved renumbering (see Design Notes). Flag a genuinely new structural question if one surfaces (e.g. a derived-value formula this scope doesn't already name).

**Never:** any part of §3 Advancement (story 15), §3a-3c Tests/Fear/Terror/Insanity/Fate beyond the bare `Test()` primitive (story 22 and the roll endpoints, story 26), §4 Combat resolution including hit-location reversal and its chi-square fixture (story 19), §5 Slaughter Margin (story 20), §6 Randomisation (story 16); anything touching `WFRP.Api`, `RulesDbContext`, or a database of any kind (story 13+); embedding `trade_characteristics.json`'s contents as a hardcoded literal inside `WFRP.Rules` (creates the second owner `DW-16` and AD-13 both exist to prevent — inject it instead).

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error Handling |
|---|---|---|---|
| d100 uniformity | 100,000 rolls, fixed seed | χ² < 148.2 (df=99, p=0.001) | N/A |
| 2d10 sum uniformity | 100,000 rolls, fixed seed | χ² < 42.31 (df=18, p=0.001) | N/A |
| Basic skill, untrained | characteristic=42, untrained | target = 21 (ceil(42/2)) | N/A |
| Advanced skill, untrained | any characteristic | refusal, "cannot be attempted untrained" | Result, not exception |
| Test against absent characteristic | characteristic=null | refusal, absent-characteristic rule text | Result, not exception |
| Roll exactly on target | roll=target | success, 0 degrees | N/A |
| Roll 23 below target | target - roll = 23 | success, 2 degrees | N/A |
| Roll 31 above target | roll - target = 31 | failure, 3 degrees | N/A |
| `Trade (Gunsmith)` | specialisation="Gunsmith", mapping injected | resolves to Ag | N/A |
| `Trade (Cartographer)` | specialisation not in the printed seven | refusal, names the specialisation | Result, not exception |
| `DamageFormula = "SB+1"`, SB=4 | evaluate | 5 | N/A |
| `DamageFormula = "3"` (Bow) | evaluate | 3 | N/A |
| `DamageFormula = "garbage"` | evaluate | throws (data-corruption) | Exception, not Result |
| Ariel's example (worked, `Combat.md:110-113`) | damage=11, TB=2, AP=0 | 9 | N/A |
| SB/TB from S=34/T=29 | derive | SB=3, TB=2 | N/A |
| Encumbrance limit, Human S=45 | derive | 450 | N/A |
| Encumbrance limit, Dwarf S=45 | derive | 900 | N/A |
| Encumbrance limit, dray S=45 | derive | 1350 | N/A |
| Own encumbrance value, S=34/T=29 | derive | 630 | N/A |
| Carried 520 vs limit 450 | derive movement penalty | -1 (one full 50 over) | N/A |
| Skill effective value, characteristic=35, mastery=20 | derive | 55 | N/A |

## Code Map

**New in `src/WFRP.Rules/`:**
- `WFRP.Rules.csproj` — no `ProjectReference`, no ASP.NET/EF package.
- `Results.cs` — `Result<T>` and `RuleRefusal { Code, Message, Field }`.
- `Dice/IDieSource.cs`, `Dice/DieExpression.cs` — parses/evaluates `d100`, `1d10`, `2d10+30`, `+X%`, `+1d10%`; returns a structured roll (dice shown + total), never a bare number.
- `Tests/SkillTest.cs` — `Test(characteristic, skillType, isTrained, modifier, roll) -> Result<TestResult>`; degrees-of-success/failure calculation; the Basic-half/Advanced-refusal rule.
- `Tests/TradeResolution.cs` — `ResolveTradeCharacteristic(specialisation, tradeCharacteristics) -> Result<Characteristic>`.
- `Derived/Characteristics.cs` — `StrengthBonus`, `ToughnessBonus`, `CurrentCharacteristic`, `EffectiveSkillValue`.
- `Derived/Damage.cs` — `EvaluateDamageFormula`, `DamageTaken`.
- `Derived/Encumbrance.cs` — `EncumbranceLimit(strength, carrierKind)`, `OwnEncumbranceValue`, `MovementPenalty`.

**New in `tests/WFRP.Rules.Tests/`:** one test file per module above, plus `DiceDistributionTests.cs` (the two chi-square fixtures this story owns) and a project-structure test asserting AD-1's zero-`ProjectReference` rule.

**New:** `tests/fixtures/derived-values.fixture.json` (the committed fixture — SB/TB pairs, encumbrance cases, damage-formula cases, Ariel's worked example, effective-value cases); `global.json`; `WFRP.sln`.

## Tasks & Acceptance

**Execution:**
- [ ] `global.json`, `WFRP.sln`, `src/WFRP.Rules/WFRP.Rules.csproj` (net10.0, no disallowed references) + the AD-1 build-check test
- [ ] `Results.cs` — `Result<T>`, `RuleRefusal`
- [ ] `Dice/` — `IDieSource`, dice-notation parser/evaluator, structured roll result
- [ ] `Tests/SkillTest.cs` — target resolution (half-round-up unskilled Basic, Advanced-untrained refusal, absent-characteristic refusal), degrees of success/failure
- [ ] `Tests/TradeResolution.cs` — injected-mapping `Trade (X)` resolution, unlisted-specialisation refusal
- [ ] `Derived/Characteristics.cs`, `Derived/Damage.cs`, `Derived/Encumbrance.cs` — every formula in the Code Map
- [ ] `tests/fixtures/derived-values.fixture.json` — every worked number in the I/O matrix, keyed for a future TypeScript reader
- [ ] `tests/WFRP.Rules.Tests/` — one xUnit file per module, reading the fixture file where applicable, plus `DiceDistributionTests.cs`

**Acceptance Criteria:**
- Given 100,000 d100 rolls at a fixed seed, chi-square goodness-of-fit against uniform(1..100) is under 148.2 (df=99).
- Given 100,000 2d10-sum rolls at the same fixed seed, chi-square against the triangular 2..20 distribution is under 42.31 (df=18).
- Given a Basic skill and characteristic 42 with `isTrained=false`, `Test` resolves target 21.
- Given an Advanced skill with `isTrained=false`, `Test` returns a refusal, never a rolled result.
- Given `characteristic=null`, `Test` returns the absent-characteristic refusal regardless of skill type or training.
- Given `Trade (Gunsmith)` and the real mapping file's contents injected, `ResolveTradeCharacteristic` returns `Ag`.
- Given every `(formula, sb) -> expected` pair in the fixture file, `EvaluateDamageFormula` matches exactly, including the flat-integer missile-weapon shape.
- Given Ariel's worked example (`Combat.md:110-113`: damage 11, TB 2, no armour on the arm), `DamageTaken` returns 9.
- Given S=45 for a Human, Dwarf, and dray animal, `EncumbranceLimit` returns 450, 900, and 1350 respectively.
- Given carried=520 against limit=450, `MovementPenalty` returns -1.
- Given characteristic=35 and mastery=20, `EffectiveSkillValue` returns 55.
- `WFRP.Rules.csproj` has zero `ProjectReference` entries and no ASP.NET/EF package reference — asserted by a passing test, not by inspection alone.

## Design Notes

**Why this story was renumbered ahead of the API.** `stories.yaml` originally sequenced "Rules API with book filtering and enrichment" as story 9 and "Rules engine core" as story 13. Scoping the API story first surfaced a real ordering defect: `api-surface.md` and spine AD-13 require every enrichment value, including a stat block's skill `effectiveValue`, to be computed in `WFRP.Rules` and merely returned by the API — but `WFRP.Rules` did not exist yet. Rather than have the API stub arithmetic it is explicitly forbidden from owning (AD-13's whole point), the two stories were swapped: this document now occupies slot 9, and the API work is `stories/13-rules-api-with-book-filtering-and-enrichment.md`, once written. `verification.md`'s one cross-reference ("story 13, spine AD-2") was corrected to "story 9" as part of the swap; no other spec file named either story number specifically enough to need a change.

**Why `Trade`'s characteristic resolution is an injected-dictionary function, not a hardcoded table.** `WFRP.Rules` does no file IO (AD-1's "no framework reference" extends, by the same logic, to "no ambient data source" — every rules-DB fact this library needs already arrives as a parameter, e.g. `DamageFormula` strings). Hardcoding the seven `Trade` specialisations a second time inside this library would create exactly the two-owners problem AD-13 and `DW-16` both exist to prevent: `data/mappings/trade_characteristics.json` already owns this fact, and a caller that loads it once and injects it keeps `WFRP.Rules` pure while keeping the data single-sourced.

**Why the AP-1 hit-location chi-square fixture is NOT built here despite `verification.md` §2 listing it under "Rules engine."** That heading is the whole `WFRP.Rules` test layer across every story that touches it — the same section already carries story 15's advancement-validation assertions, which this story obviously does not implement either. Hit-location reversal is combat mechanics with no meaning outside the to-hit/damage sequence `rules-engine.md` §4 and `stories.yaml`'s story 19 both describe in full; building it here would pre-empt that story's own spec.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Rules.Tests/` — expected: all tests pass, including the two chi-square fixtures and every derived-value/fixture-file case.
- `dotnet build WFRP.sln` — expected: clean build, `net10.0`.
- The AD-1 project-reference test, run as part of the above — expected: passes (zero disallowed references today; guards against future drift).

## Suggested Review Order

**Start here — the two load-bearing shared types every later story reuses**
- `Result<T>` / `RuleRefusal` (`Results.cs`) — get the shape right once.
- `IDieSource` and the dice-notation evaluator.

**The rule with a real trap**
- `Test()`'s three branches (trained, unskilled-Basic-half, Advanced-untrained-refusal) and the absent-characteristic short-circuit, checked against `Character Rules Summary.md:289-294`.

**The DW-16 trigger**
- `ResolveTradeCharacteristic`'s injected-dictionary design — confirm it takes the mapping as a parameter rather than reading the file or hardcoding the seven values.

**Arithmetic, proven against the book**
- `EvaluateDamageFormula` (both shapes), `DamageTaken` against Ariel's example, encumbrance's three multiplier variants, `EffectiveSkillValue`.

**The statistics**
- The two chi-square fixtures and the σ reasoning in `verification.md` §2 — confirm the AP-1 band is deliberately absent, not forgotten.

**Deferred, not built here**
- Advancement (story 15), Fear/Terror/Insanity beyond the bare `Test()` primitive (story 22), full combat resolution and hit-location reversal (story 19), slaughter margin (story 20), randomisation (story 16), `WFRP.Api`/`RulesDbContext` (story 13).

</frozen-after-approval>

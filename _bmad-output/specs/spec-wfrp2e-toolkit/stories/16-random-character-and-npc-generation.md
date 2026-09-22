---
title: 'Story 16 — Random character and NPC generation'
type: 'feature'
created: '2026-09-21'
status: 'done'
baseline_commit: '4424588ab29954acb598ad6e1e38663ca9b039bc'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/15-advancement-engine.md'
  - '{project-root}/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `WFRPCore`'s character generation is nine dependent steps (`rules-engine.md` §6) that nothing in `WFRP.Rules` implements yet — story 15 built the purchase-legality engine those steps must reuse (Free Advance, NPC advance spend), and story 9 built the dice/derived primitives, but the tables, race data and choice-group resolution are all new.

**Approach:** Build the nine generation steps as independent, individually-callable pure functions in `WFRP.Rules.Generation`, each taking already-resolved plain data (never a slug lookup, never IO — AD-1) plus an injected `IDieSource`. Choice-group resolution (career skill/talent/trapping picks) lives here, in the core, never the client (AD-16). NPC auto-advance-spend reuses story 15's `CareerScheme` ceilings directly, bypassing the xp ledger entirely.

## Boundaries & Constraints

**Always:**
- Every function is a plain `WFRP.Rules` static method: no `ProjectReference`, no EF entity, no IO, `Result<T>`/plain value out (`ProjectStructureTests.cs`'s existing AD-1 check).
- Nine steps, each individually overridable: (1) sex, (2) race, (3) characteristics (Table 2-1 by race, `2d10 + racial base`, Shallya's Mercy available), (4) wounds (2-2, `1d10` by race) and fate points (2-3, `1d10` by race), (5) random talents (2-4: Human 2, Halfling 1, Dwarf/Wood Elf 0), (6) racial skills/talents (fixed grant, no legality question — caller-side lookup, no new engine code), (7) starting career (2-5, `d100` by race, optionally rolled twice with the caller choosing), (8) career choice-group resolution, (9) Free Advance.
- All roll-range tables (sex, race, 2-2, 2-3, 2-4, 2-5 — confirmed identical structure per `data-model.md:138`) resolve through one generic `RandomTableRoll.Resolve(entries, roll)`, fed already-race-filtered `RandomTableEntry(RollMin, RollMax, Result)` rows the caller projects from `RulesDbContext` (mirrors `CareerSummary`'s division of labour, story 15). `WFRP.Rules` never embeds book content (race characteristic bases, wounds/fate/talent/career values) — only the mechanics that are true regardless of sourcebook (die sizes, xp costs, step sizes) are constants, matching `AdvanceKeys.StepFor`'s existing precedent.
- Race-invariant chargen facts confirmed from `Character Rules Summary.md:71-90` (Table 2-1) are hardcoded: Attacks starts at 1, Magic at 0, Insanity Points at 0, for every race, every time — never a caller input.
- `RandomTalentCount(Race)` (2/1/0/0) is a `WFRP.Rules` constant lookup, same category as `AdvanceKeys.StepFor` — a universal game-mechanic fact tied to race identity, not sourcebook content.
- `Wood Elf` is `Race.WoodElf`, a first-class enum member — never a mapped/derived label over a generic Elf (`rules-engine.md:239`).
- Choice-group resolution: given `ChoiceGroup(GroupIndex, AlternativeSlugs)` rows (caller-projected from `CareerSkillOption`/`CareerTalentOption`/`CareerTrappingOption`, grouped by `GroupIndex` per `data-model.md:36-47`), resolve each group from an explicit caller selection if supplied, else by die roll if a die source is supplied for randomisation, else leave it **unresolved** — a legitimate persisted state, never silently filled (AD-16). A single-alternative group has no real choice and always resolves.
- Free Advance extends story 15's engine: add `AdvancePurchase.FreeAdvance(AdvanceKey Key, bool AlreadyUsed)` and an `AdvancementEngine` branch that refuses with `"free-advance-exhausted"` when `AlreadyUsed` is true, else checks the same scheme-ceiling rule as `CharacteristicAdvance` but charges **zero** xp (`rules-engine.md:78,96` — Free Advance consumes scheme headroom exactly like a purchased advance, but is never paid for, and is granted exactly once per character, ever, mirroring `SkillPurchase.AlreadyKnown`/`ShallyaMercy.alreadyUsed`'s "already done" shape).
- Shallya's Mercy (story 15's `ShallyaMercy.Offer`/`Apply`) is invoked here, per rolled Main Profile characteristic below 11, never inside `ShallyaMercy.cs` itself. Exactly one use per character, ever — the caller tracks `alreadyUsed` and picks which eligible characteristic (if any) to apply it to; this story does not decide that for the caller beyond documenting a default (Design Notes).
- NPC auto-advance-spend never touches the xp ledger: given a `CareerScheme` and a target advance-step count, greedily fill each `AdvanceKey` to its ceiling in the fixed order the enum declares them (`WS BS S T Ag Int WP Fel A W M Mag`), stopping once the count is exhausted or every ceiling is reached — deterministic and tested, not randomised.
- Duplicate random-talent rolls (Table 2-4 rolled twice landing on the same talent) are a legal outcome — the corpus specifies no reroll rule, so none is added.
- Add `tests/WFRP.Rules.Tests/GenerationTests.cs` covering the full I/O matrix, following the existing flat-file-per-topic convention (`AdvancementTests.cs`, `ShallyaMercyTests.cs`).

**Never:**
- No `WFRP.Api` endpoint, no `RulesDbContext` projection code, no `WFRP.Web` work — this story is `WFRP.Rules` only (CAP-7's "Lives in" per the spine's capability map, matching story 15's precedent of shipping a library with no consumer yet).
- No ingestion of Table 2-1 or the two new sex/race tables into `random_table.seed.json` — out of scope for this story; tests supply literal Table 2-1/2-2/2-3/2-4/2-5 values as fixtures (same pattern `AdvancementTests.cs` already uses for `CareerScheme`), and whichever future story wires this engine to real data (NPC Maker or Character Builder UI) ingests them then.
- No Vampire generation path (`NDM:7-1/7-2/7-4`) — CAP-6, a separate story; this story's Shallya's Mercy plumbing must stay structurally impossible to reach from a vampire path (already enforced by `ShallyaMercy.Offer`'s `CharacterKind` check), but nothing here builds the vampire tables themselves.
- No career-entry-cost logic beyond what story 15 already built — starting career assignment is not a purchase and does not go through `AdvancementEngine.Advance`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Sex/race roll | Roll within a table's range | Resolves to the matching `Result` string | N/A |
| Roll falls in a gap | Roll not covered by any entry | Throws — data corruption, not a game outcome | `InvalidOperationException` |
| Characteristic roll | Race base 20, roll `2d10` = 7 | Value = 27 | N/A |
| Shallya's Mercy eligible | Main Profile roll totals to a value from a `2d10` roll below 11, not yet used, non-vampire | `ShallyaMercy.Offer` succeeds; caller may `Apply` | N/A |
| Shallya's Mercy already used | Second attempt for the same character | `ShallyaMercy.Offer` refuses (story 15 behavior, reused as-is) | `RuleRefusal("shallya-mercy-exhausted", ...)` |
| Wounds/Fate roll | `1d10` roll against race column | Resolves to the printed value for that race and range | N/A |
| Random talents, Human | `RandomTalentCount(Race.Human)` = 2 | Two `d100` rolls resolved independently, duplicates allowed | N/A |
| Random talents, Dwarf/Wood Elf | `RandomTalentCount` = 0 | No rolls made | N/A |
| Starting career, roll twice | Two `d100` rolls against the race column | Both resolved; caller picks one (not decided here) | N/A |
| Career choice group, explicit selection | Caller supplies a `GroupIndex` → slug map | That slug wins, no roll made | N/A |
| Career choice group, randomised | No explicit selection, die source supplied | One alternative picked by roll, uniformly | N/A |
| Career choice group, neither supplied | No selection, no die source | Group stays unresolved (`null`) — legitimate persisted state | N/A |
| Career choice group, single alternative | `AlternativeSlugs.Count == 1` | Resolves to that slug regardless of selection/die source | N/A |
| Free Advance within scheme | `advances[k] = 0`, scheme ceiling ≥ step | Success, advance total increases by step, **0 xp charged** | N/A |
| Free Advance exceeds scheme | Scheme ceiling is 0 (dash) or already at ceiling | Refused, same message shape as a purchased advance | `RuleRefusal("advance-exceeds-scheme", ...)` |
| NPC advance spend, partial budget | Target count smaller than total scheme headroom | Advances fill in enum order until the count is exhausted | N/A |
| NPC advance spend, budget exceeds scheme | Target count larger than total scheme headroom | Every characteristic reaches its ceiling; remainder of the count goes unspent | N/A |
| Randomise-all composition | Every step run in sequence with a die source | Every choice group resolved, racial grant applied, Free Advance within the starting career's scheme — a legal character (component test) | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Advancement/CareerScheme.cs` -- `CareerScheme`, `AdvanceKey` (declared enum order this story's NPC spend iterates), `AdvanceKeys.StepFor` -- the precedent for hardcoding a universal mechanic constant vs. taking content as caller data
- `src/WFRP.Rules/Advancement/AdvancePurchase.cs`, `Advancement.cs` -- extend with `FreeAdvance(AdvanceKey Key, bool AlreadyUsed)`; `ChargeXp`/`AdvanceCharacteristic`'s existing ceiling check is the one to mirror at zero cost, and `SkillPurchase.AlreadyKnown`/`ShallyaMercy.alreadyUsed` are the one to mirror for the one-time-use refusal
- `src/WFRP.Rules/Advancement/ShallyaMercy.cs` -- `Offer`/`Apply`, reused as-is; this story is its first real caller (its own doc comment says so)
- `src/WFRP.Rules/Derived/Characteristics.cs` -- `Characteristic` enum (Main Profile only, 8 values) -- the type `RaceCharacteristicsProfile.MainProfileBases` is keyed by
- `src/WFRP.Rules/Dice/DieExpression.cs`, `IDieSource.cs` -- `Evaluate("2d10", dieSource)` for characteristics; raw `dieSource.Roll(10)`/`Roll(100)` for the range tables
- `src/WFRP.Api/Data/Rules/Entities/RandomTables.cs` -- `RandomTableEntry(ColumnKey, RollMin, RollMax, Result, ResultRef)` -- the EF shape `RandomTableRoll.Resolve`'s plain entry type is projected from (never referenced directly, AD-1)
- `src/WFRP.Api/Data/Rules/Entities/Careers.cs` -- `CareerSkillOption`/`CareerTalentOption`/`CareerTrappingOption`, all `GroupIndex`-keyed -- the EF shape `ChoiceGroup` is projected from; the existing comment "Resolution is AD-16's, not the API's" is this story
- `Sources/Character Rules Summary.md:71-161` -- Tables 2-1 through 2-5, verbatim, verified above -- the literal values `GenerationTests.cs`'s fixtures must match
- `_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md` §6 -- the authoritative rule text this story implements
- `tests/WFRP.Rules.Tests/AdvancementTests.cs`, `ShallyaMercyTests.cs` -- naming/structure precedent, and the literal `CareerScheme` fixture-construction pattern this story's tests reuse for Table 2-1/2-2/2-3/2-4/2-5 fixtures
- `tests/WFRP.Rules.Tests/ProjectStructureTests.cs` -- the existing AD-1 enforcement test this story's code must keep passing

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Rules/Generation/RandomTableRoll.cs` -- `RandomTableEntry(int RollMin, int RollMax, string Result)`; `RandomTableRoll.Resolve(IReadOnlyList<RandomTableEntry>, int roll) -> string`, throwing on an unmatched roll -- the one resolver every roll-range table (sex, race, 2-2 through 2-5) shares
- [x] `src/WFRP.Rules/Generation/Race.cs` -- `Race` enum (`Human, Halfling, Dwarf, WoodElf`); `RaceFacts.RandomTalentCount(Race)` constant lookup
- [x] `src/WFRP.Rules/Generation/CharacteristicGeneration.cs` -- `RaceCharacteristicsProfile(IReadOnlyDictionary<Characteristic, int> MainProfileBases, int Movement)`; `CharacteristicGeneration.RollMainProfile(profile, dieSource) -> IReadOnlyDictionary<Characteristic, (int Roll, int Value)>` via `DieExpression.Evaluate("2d10", ...)`; fixed constants for Attacks/Magic/Insanity Points
- [x] `src/WFRP.Rules/Generation/ChoiceGroup.cs` -- `ChoiceGroup(int GroupIndex, IReadOnlyList<string> AlternativeSlugs)`; `ChoiceGroupResolution.Resolve(groups, explicitSelections, randomiseWith) -> IReadOnlyDictionary<int, string?>` per the Always-section rules
- [x] `src/WFRP.Rules/Generation/NpcAdvanceSpending.cs` -- `Spend(CareerScheme scheme, int targetAdvanceCount) -> IReadOnlyDictionary<AdvanceKey, int>`, enum-order greedy fill, no xp involved
- [x] `src/WFRP.Rules/Advancement/AdvancePurchase.cs` -- add `FreeAdvance(AdvanceKey Key, bool AlreadyUsed)` case
- [x] `src/WFRP.Rules/Advancement/Advancement.cs` -- add the zero-cost Free Advance branch, same ceiling check as `AdvanceCharacteristic`
- [x] `tests/WFRP.Rules.Tests/GenerationTests.cs` -- every I/O Matrix row, with Table 2-1 through 2-5 values taken verbatim from `Character Rules Summary.md:71-161`
- [x] `tests/WFRP.Rules.Tests/AdvancementTests.cs` -- add the two Free Advance rows (within scheme, exceeds scheme)

**Acceptance Criteria:**
- Given a race's Table 2-1 base and a `2d10` roll, when characteristics are generated, then the value is `base + roll` for every Main Profile characteristic, and Attacks/Magic/Insanity Points are always 1/0/0.
- Given a roll below 11 on a Main Profile characteristic, an unused Shallya's Mercy, and a non-vampire character, when offered, then story 15's existing `ShallyaMercy.Offer` succeeds unchanged; every other combination refuses exactly as story 15 already specifies.
- Given a career's choice groups, when resolved with an explicit selection, a die source, or neither, then each group resolves to that selection, a uniformly-rolled alternative, or stays `null` respectively — never invented.
- Given a Free Advance request within the starting career's scheme, when applied, then the advance total increases by the correct step and **no xp is charged**; given one that would exceed the scheme, then it is refused with the same rule text shape as a purchased advance.
- Given an NPC's career scheme and a target advance count, when spent, then every characteristic fills toward its ceiling in enum order until the count or every ceiling is exhausted, and no xp state is read or written.
- Given all nine steps run in sequence with a supplied die source (a component test), then the result is a legal character: every choice group resolved, the racial grant applied, and Free Advance within scheme.

## Design Notes

**Shallya's Mercy selection among multiple eligible characteristics** has no book rule (a player would simply choose); this story's helper functions do not choose on the caller's behalf. For deterministic randomise-all/NPC generation, `GenerationTests.cs`'s component test applies it to whichever eligible characteristic rolled lowest (maximises the benefit) — documented here as the suggested default for a future orchestrating caller, not enforced by any `WFRP.Rules` function.

**NPC advance-spend order** (enum declaration order `WS BS S T Ag Int WP Fel A W M Mag`) is an implementation default with no single correct book answer — any legal spend is legal. Fixing one deterministic order keeps the function pure and testable; a future caller needing a different prioritisation passes a different `CareerScheme` view or calls `AdvancementEngine.Advance` purchases directly instead of this convenience function.

**No orchestrating "generate everything" function is added.** Each of the nine steps is independently callable per `rules-engine.md`'s "every step individually overridable," and AD-16 keeps choice presentation client-side — a monolithic pipeline function would just be one more thing to override around. `GenerationTests.cs`'s randomise-all test composes the nine functions directly, proving they compose without needing production code to do it for them.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Rules.Tests` -- expect all pass, including new `GenerationTests.cs` and the two new `AdvancementTests.cs` rows
- `dotnet build` -- expect 0 warnings/errors
- `dotnet test tests/WFRP.Rules.Tests --filter ProjectStructureTests` -- expect the AD-1 no-`ProjectReference` check to still pass

## Suggested Review Order

**The generic table resolver and race facts**

- `RandomTableRoll.Resolve` -- the single shared resolver every roll-range table goes through; throws on an unmatched roll.
  [`RandomTableRoll.cs:14`](../../../../src/WFRP.Rules/Generation/RandomTableRoll.cs#L14)

- `Race` enum and `RandomTalentCount` -- confirm Wood Elf is first-class, and the 2/1/0/0 counts match `Character Rules Summary.md:109-135`.
  [`Race.cs:6`](../../../../src/WFRP.Rules/Generation/Race.cs#L6)

**Characteristics and Shallya's Mercy wiring**

- `CharacteristicGeneration.RollMainProfile` -- confirm the fixed Attacks/Magic/Insanity Points constants and the `2d10 + base` math against Table 2-1.
  [`CharacteristicGeneration.cs:23`](../../../../src/WFRP.Rules/Generation/CharacteristicGeneration.cs#L23)

**Choice groups -- the AD-16 core**

- `ChoiceGroupResolution.Resolve` -- explicit selection, die-source randomisation, and the unresolved-is-legitimate path.
  [`ChoiceGroup.cs:16`](../../../../src/WFRP.Rules/Generation/ChoiceGroup.cs#L16)

- Empty-group guard, added in review: an `AlternativeSlugs.Count == 0` group throws rather than indexing a die roll into an empty list.
  [`ChoiceGroup.cs:24`](../../../../src/WFRP.Rules/Generation/ChoiceGroup.cs#L24)

- Explicit-selection validation, added in review: a selection not among `AlternativeSlugs` falls through instead of being accepted as resolved.
  [`ChoiceGroup.cs:36`](../../../../src/WFRP.Rules/Generation/ChoiceGroup.cs#L36)

**Free Advance and NPC spend -- extending story 15's engine**

- `GrantFreeAdvance`'s dispatch case, then the zero-cost ceiling check itself.
  [`Advancement.cs:56`](../../../../src/WFRP.Rules/Advancement/Advancement.cs#L56)

- One-time-use guard, added in review: refuses with `"free-advance-exhausted"` before the ceiling check, mirroring `SkillPurchase.AlreadyKnown`.
  [`Advancement.cs:152`](../../../../src/WFRP.Rules/Advancement/Advancement.cs#L152)

- `NpcAdvanceSpending.Spend` -- enum-order greedy fill, no xp ledger touched.
  [`NpcAdvanceSpending.cs:11`](../../../../src/WFRP.Rules/Generation/NpcAdvanceSpending.cs#L11)

**Peripherals**

- Full I/O-matrix coverage including the randomise-all component test and the review-added guard/coverage tests.
  [`GenerationTests.cs`](../../../../tests/WFRP.Rules.Tests/GenerationTests.cs)
- The `FreeAdvance` test rows, including the new `AlreadyUsed` and Secondary-key cases.
  [`AdvancementTests.cs`](../../../../tests/WFRP.Rules.Tests/AdvancementTests.cs)

## Spec Change Log

- **2026-09-22**: Code review found `FreeAdvance(AdvanceKey Key)` had no one-time-use guard,
  inconsistent with the "already done" shape already established by `SkillPurchase.AlreadyKnown`
  and `ShallyaMercy.Offer`'s `alreadyUsed` parameter elsewhere in this same story/engine.
  Amended to `FreeAdvance(AdvanceKey Key, bool AlreadyUsed)`, refusing with
  `"free-advance-exhausted"` before the ceiling check when `AlreadyUsed` is true. Avoids a
  caller granting more than one free characteristic bump across different keys with no
  engine-level refusal.

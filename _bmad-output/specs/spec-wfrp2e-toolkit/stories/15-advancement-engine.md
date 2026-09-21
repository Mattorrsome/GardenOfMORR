---
title: 'Story 15 — Advancement engine'
type: 'feature'
created: '2026-09-21'
status: 'implemented'
baseline_commit: '65c1b3be1ca73b1fc35c9e7011d9f4d8b748e7dc'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/14-character-document-persistence-and-schema-versioning.md'
  - '{project-root}/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 14 gives a character document a place to record `advances`, `xp`, `careerHistory` and `freeAdvance`, but nothing checks whether a given purchase against those fields is legal under the book's rules. Without this, any client could hand-write an out-of-scheme advance, an over-cap skill mastery, or an illegal Advanced-career entry straight into a saved document.

**Approach:** Build the pure `WFRP.Rules` advancement engine that `rules-engine.md` §3 specifies: a function that takes a character's current advancement state plus a proposed purchase and a career scheme, and returns either the updated state or a `RuleRefusal` naming the exact rule violated. Per `ARCHITECTURE-SPINE.md`'s capability map, **CAP-9 advancement "Lives in" `WFRP.Rules` only** — this story is the engine, not its wiring. No new API endpoint ships in this story; `POST /api/characters/{id}/advance` (named in `SPEC.md`'s CAP-9 success criteria) is explicitly deferred to story 23 (Character Builder UI, CAP-8), which `stories.yaml:780-784` describes as "reusing the generation and advancement engines" — confirming the engine is built once, here, and consumed later.

## Boundaries & Constraints

**Always:**
- Every advancement function lives in `WFRP.Rules`, has zero `ProjectReference`s, takes no `RulesDbContext`/EF entity, no ambient state, no IO — plain records/primitives in, `Result<T>`/`RuleRefusal` out, per `ProjectStructureTests.cs`'s existing AD-1 enforcement and the `Advance(character, purchase) → Result<Character>` shape `rules-engine.md:5` names explicitly.
- A career's advance scheme is **the maximum total advance above the Starting Profile currently available**, never a per-purchase allowance and never stacked across careers held. For each characteristic: `advance = current − starting` (already stored as `advances[k]` per story 14); a purchase is legal only while `advance + step ≤ currentCareerScheme[k]`, where `step` is +5 for a Main Profile characteristic (`WS BS S T Ag Int WP Fel`) and +1 for the advanceable Secondary Profile characteristics (`A W M Mag`). A scheme value of 0 (the book's dash) permits nothing. (`rules-engine.md:63-74`, worked example included.)
- Scheme headroom **never resets** on re-entering a previously-held career, and `careerHistory[].advancesTaken` is **provenance only** — legality reads only the running total in `advances[k]` and the current career's scheme, never the history list. (`rules-engine.md:80`)
- `advances.IP` and `advances.FP` remain forbidden — no purchase path may ever target them (already schema-enforced by story 14; the engine must not introduce a code path that could).
- Skill purchase: 100 xp for a skill the current career offers, not already known. Skill mastery: 100 xp per +10, hard cap at mastery 20 (three times total: the initial grant plus two +10 purchases), enforced **globally per skill, not per career**. (`Character Rules Summary.md:300`, `rules-engine.md:83`)
- Talent purchase: 100 xp for a talent the current career offers.
- Career entry has exactly **three branches**, and the engine must implement all three, including the refusal:
  1. Target is in the current career's `CareerExit` set → 100 xp, legal.
  2. Target is a **Basic** career not in that set → 200 xp, legal, flagged for GM approval (permitted-and-marked, same treatment as Special Training below — never gated).
  3. Target is an **Advanced** career not in that set → **refused outright**, citing the rule text; never falls through to branch 2. (`rules-engine.md:84-92`, `Character Rules Summary.md:212,231`)
- **Special Training**: a skill or talent the current career does not offer may still be bought, at 200 xp instead of 100, permitted and flagged (not gated). This is the one legal way outside the scheme. (`rules-engine.md:99`)
- **Trappings are an entry precondition**, flagged not blocked: the engine reports whether the profession's required trappings are held, but never refuses career entry on their absence. (`rules-engine.md:94`)
- **Scheme completion is advice only** and is never enforced as a precondition for changing career. (`rules-engine.md:95`)
- The **Free Advance** at character creation is one +5% Main or +1 Secondary characteristic, must fall within the starting career's scheme, and consumes scheme headroom exactly like any other advance. (`rules-engine.md:78,96`)
- **Shallya's Mercy**: offered exactly once per character, at generation only, for one Main Profile characteristic (never Secondary — Wounds and Fate Points come off `1d10` charts and are explicitly out of scope), replacing a roll with `base + 11`, and only where that replacement is an increase (i.e. only where the roll came in below 11). **Vampires never receive it.** The engine exposes this as a pure query/apply pair; it is *invoked* by story 16 (generation) and Vampire creation must not call it at all — the engine itself must make the vampire exclusion structurally obvious, not rely on the caller remembering to skip it. (`rules-engine.md:97-98`, `Vampire Rules.md:35`)
- Every refusal is a `RuleRefusal` carrying the rule text verbatim for the UI — e.g. `"Outlaw's advance scheme allows WS +10% above your Starting Profile, and you have already taken +10%."` — never a generic/templated message and never a thrown exception. (`rules-engine.md:82`, AD-3)
- Add `tests/WFRP.Rules.Tests/AdvancementTests.cs`, following the existing flat-file-per-topic convention (`SkillTestTests.cs`, `CharacteristicsTests.cs`), covering the full I/O matrix below plus the worked career-scheme-ordering example from `rules-engine.md:67-72` (both purchase orders must land on the same +10% total, never +15%).
- The engine's single entry point is `Advance(character, purchase) -> Result<AdvanceOutcome>`, matching `rules-engine.md:5`'s literal signature, where `purchase` is a discriminated `AdvancePurchase` union (characteristic / skill / talent / mastery / career-entry / special-training) and `AdvanceOutcome` carries the updated advancement state plus any of `RequiresGmApproval`, `IsSpecialTraining`, `TrappingsIncomplete` set true on the success path — never a separate caller-side flagging step.
- This story also closes the three `advances`-related write-time invariants `character.v1.schema.json`'s `$comment` names but story 14 left unenforced, by extending `src/WFRP.Api/Characters/CharacterInvariants.cs`: `freeAdvance` (if present) must be a key of `advances`; for every characteristic `k`, `sum(careerHistory[].advancesTaken[k]) <= advances[k]`; and `advances[k]` requires `baseCharacteristics[k]` non-null. These are document-consistency checks at the PUT write boundary (`WFRP.Api`), distinct from the purchase-legality checks in `WFRP.Rules` above — they check that a persisted document is internally consistent, not that a specific purchase was legal to make. The fourth documented invariant (`baseCharacteristics.W` null implies `state.wounds` is 0) is unrelated to advancement and stays out of scope.

**Never:**
- No new API endpoint, no `MapGroup`, no `Endpoints/Characters/` changes — `POST /api/characters/{id}/advance` is story 23's job, per the Intent section above.
- No `WFRP.Web` client work.
- No changes to `character.v1.schema.json` or `CharacterSchemaValidator.cs` — the document shape is frozen by story 14; this story only adds logic that *decides* whether a change to that shape's `advances`/`xp`/`careerHistory` fields is legal.
- No random-generation wiring (rolling dice for a random advance count, spending it automatically for an NPC) — that is story 16's "automatic advance spending for NPCs," which *consumes* this story's engine but is out of scope here.
- No Fear/Terror/Insanity mechanics (`rules-engine.md` §3a/§3b) — separate capability, CAP-10, story 19+.
- No career-graph/shortest-path logic (`CareerExit` traversal beyond "is this target an exit of the current career") — that's CAP-12, story 25.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Legal Main Profile advance | `advances.WS = 5`, scheme `WS: 10`, buying +5% | `Result.Success`, new `advances.WS = 10`, 100 xp charged | N/A |
| Out-of-scheme advance | `advances.WS = 10`, scheme `WS: 10`, buying +5% | Refused, names the ceiling verbatim | `RuleRefusal("advance-exceeds-scheme", ...)` |
| Dash scheme entry | Scheme has no `WS` key (or value 0), buying any WS advance | Refused — 0 permits nothing | `RuleRefusal` |
| Scheme-ordering worked example | Career A scheme `WS: 10` bought first (two +5%), then career B scheme `WS: 5` entered | Second career offers nothing; total stays +10%, not +15% | Refused for any further WS purchase under career B |
| Reversed order | Career B (`WS: 5`) first, one +5% bought, then career A (`WS: 10`) entered | One more +5% legal; total lands at +10% | N/A for the legal purchase |
| Re-entering a career already held | `advances.WS` already at that career's ceiling from a prior stint | Refused — headroom does not reset | `RuleRefusal` |
| Skill mastery at cap | `mastery = 20` | Refused — cap is 20 | `RuleRefusal("mastery-cap", ...)` |
| Skill mastery below cap | `mastery = 10` | Success, `mastery = 20`, 100 xp charged | N/A |
| Career entry via `CareerExit` | Target is in current career's exit set | Success, 100 xp | N/A |
| Career entry, Basic non-exit | Target is a Basic career, not an exit | Success, 200 xp, flagged for GM approval | N/A |
| Career entry, Advanced non-exit | Target is an Advanced career, not an exit | **Refused outright** — never falls to the 200xp branch | `RuleRefusal("advanced-career-not-exit", ...)` |
| Special Training | Skill/talent the current career does not offer | Success, 200 xp, flagged | N/A |
| Trappings absent on career entry | Entry is otherwise legal, required trappings not held | Success, flagged as trappings-incomplete — entry still proceeds | N/A |
| Scheme incomplete on career change | Current scheme not fully bought out | Career change proceeds — advice only, never a precondition | N/A |
| Shallya's Mercy, roll below 11 | Main Profile roll of e.g. 8, `base + 11 = ` higher value | Offered/applied — replacement is an increase | N/A |
| Shallya's Mercy, roll ≥ 11 | Main Profile roll of 11 or higher | Not offered — replacement would be a downgrade | Refused if applied anyway |
| Shallya's Mercy, Secondary Profile | Wounds or Fate Points roll | Not offered — Main Profile only | Refused if attempted |
| Shallya's Mercy, Vampire | Any roll, `kind` marked vampire path | Never offered, regardless of roll | Refused/unavailable structurally |
| Shallya's Mercy, second use | Already applied once for this character | Refused — exactly once per character, ever | `RuleRefusal("shallya-mercy-exhausted", ...)` |
| Forbidden advance target | Purchase targets IP or FP | Refused — no such purchase path exists | `RuleRefusal` or compile-time impossibility |
| Insufficient xp | Purchase costs more than `xp.total - xp.spent` | Refused, names the shortfall | `RuleRefusal("insufficient-xp", ...)` |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Results.cs` -- `Result<T>`/`RuleRefusal`, the return shape every engine function uses (AD-3)
- `src/WFRP.Rules/Derived/Characteristics.cs` -- `CurrentCharacteristic(starting, advances)`, `Characteristic` enum (`WS BS S T Ag Int WP Fel`) -- the Main Profile vocabulary this story's `step = +5` applies to; note the Secondary Profile advanceable set (`A W M Mag`) has no existing enum and this story likely needs one
- `src/WFRP.Rules/Tests/SkillTest.cs` -- sibling pure-function precedent: `Result<T>`-returning static class, refusal-first checks, no IO -- the shape to mirror for the advancement engine's own static class(es)
- `src/WFRP.Api/Data/Rules/Entities/Careers.cs` -- `Career`, `CareerAdvance` (`Stat`, `Value` -- `Value` is the scheme ceiling, e.g. Outlaw's `WS` row is `Value: 10`, verified against `data/schema/career.seed.schema.json`'s `advance` `$def`), `CareerExit` (self-referencing edge table) -- the EF shape this story's plain `WFRP.Rules` scheme/exit types must be projectable from, but never reference directly (AD-1)
- `src/WFRP.Api/Filtering/CareerReferences.cs` -- precedent for how a `Career` row's slug identity is resolved from `RulesDbContext`; this story does not call it (no DB access in `WFRP.Rules`) but a future caller (story 23) will use an equivalent projection to build this story's plain scheme input
- `data/schema/character.v1.schema.json` -- `advances`, `xp`, `careerHistory`, `freeAdvance` field definitions (frozen, read-only reference) and the `$comment` naming the eight cross-field invariants, three of which are this story's "Ask First" item
- `src/WFRP.Api/Characters/CharacterInvariants.cs` -- story 14's existing write-time invariant checks (`xp.spent <= xp.total`, forbidden `advances.IP`/`FP`) -- extended by this story with the three `advances`-consistency invariants
- `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs` -- story 14's I/O-matrix test file -- extended with the three new invariant rows
- `_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md` §3 -- the full, already-verified rule text this story implements; read as the authoritative source, not `stories.yaml`'s summary of it
- `tests/WFRP.Rules.Tests/SkillTestTests.cs`, `CharacteristicsTests.cs` -- naming/structure precedent for the new `AdvancementTests.cs`
- `tests/WFRP.Rules.Tests/ProjectStructureTests.cs` -- the existing AD-1 enforcement test (no `ProjectReference` from `WFRP.Rules`) this story's code must keep passing

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Rules/Advancement/CareerScheme.cs` -- plain record(s): `CareerScheme` (characteristic → ceiling, sparse), `CareerSummary` (slug, `Basic`/`Advanced` type, exit-slug set, scheme) -- the caller-supplied projection of a `Career` row, owned by `WFRP.Rules`, never referencing the EF entity
- [x] `src/WFRP.Rules/Advancement/AdvancePurchase.cs` -- the discriminated union input type: `CharacteristicAdvance`, `SkillPurchase`, `SkillMastery`, `TalentPurchase`, `CareerEntry`, `SpecialTraining` cases, each carrying only the plain data its legality check needs
- [x] `src/WFRP.Rules/Advancement/AdvanceOutcome.cs` -- the success value: updated advancement totals/xp spend plus `RequiresGmApproval`, `IsSpecialTraining`, `TrappingsIncomplete` flags, each defaulting false and set true only on the branch that earns them
- [x] `src/WFRP.Rules/Advancement/Advancement.cs` -- single `Advance(AdvancementState character, AdvancePurchase purchase) -> Result<AdvanceOutcome>` dispatcher (matches `rules-engine.md:5`) that pattern-matches on `purchase` and delegates to one internal legality check per case: characteristic-advance (`advance = current - starting`, `advance + step <= scheme[k]`), skill/talent purchase (career-offers-it check, or Special Training's 200xp out-of-scheme path), skill mastery (cap 20, step 10), career-entry (three branches, Advanced-non-exit refusal) -- each internal check returns `Result<AdvanceOutcome>` with a verbatim `RuleRefusal` on failure
- [x] `src/WFRP.Rules/Advancement/ShallyaMercy.cs` -- pure offer/apply pair: given a Main Profile roll and `kind`/vampire flag and a per-character "already used" flag, decide whether the mercy is offered and compute the replacement, never callable a second time for the same character and never for a vampire or a Secondary Profile roll
- [x] `src/WFRP.Api/Characters/CharacterInvariants.cs` -- add the three `advances`-consistency checks (`freeAdvance` is a key of `advances`; `sum(careerHistory[].advancesTaken[k]) <= advances[k]`; `advances[k]` requires `baseCharacteristics[k]` non-null), each returning the existing `ErrorEnvelope` shape on violation
- [x] `tests/WFRP.Rules.Tests/AdvancementTests.cs` -- covers every I/O Matrix row, including the worked scheme-ordering example in both orders
- [x] `tests/WFRP.Rules.Tests/ShallyaMercyTests.cs` -- covers the four Shallya's Mercy matrix rows
- [x] `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs` -- covers the three new invariant-violation rows against the existing PUT pipeline

**Acceptance Criteria:**
- Given a character whose current career's scheme permits `advance + step`, when the characteristic advance is purchased, then the engine returns success with the new total advance and correct xp cost.
- Given a character whose current career's scheme does not permit `advance + step` (dash, exhausted headroom, or wrong tier), when purchased, then the engine refuses with rule text naming the ceiling.
- Given the worked example (`WS +10%` career then `WS +5%` career, and the reverse order), when both +5% advances are bought each order, then both orders legally reach `+10%` total and neither order can legally reach `+15%`.
- Given a target career in the current career's `CareerExit` set, a Basic non-exit, and an Advanced non-exit, when career entry is attempted, then the engine returns 100xp-success, 200xp-success-flagged, and refusal respectively — the Advanced case never falls through to the 200xp branch.
- Given a skill/talent the current career does not offer, when purchased as Special Training, then the engine returns success at 200xp, flagged.
- Given a Main Profile roll below 11 for a non-vampire character that has not yet used Shallya's Mercy, when offered, then the engine proposes `base + 11`; given a roll of 11+, a Secondary Profile roll, a vampire, or a character that already used it, the engine never offers it.
- Given a character document whose `careerHistory[].advancesTaken` sum for a characteristic exceeds its `advances` total, whose `freeAdvance` names a characteristic absent from `advances`, or whose `advances[k]` is set while `baseCharacteristics[k]` is null, when PUT, then `CharacterInvariants` refuses citing the violated invariant and persists nothing.

## Design Notes

The engine's purchase functions take **already-resolved plain data** — a `CareerScheme`, a set of exit slugs, a set of skill/talent slugs the career offers — never a slug the function itself would have to look up. Slug resolution against `RulesDbContext` stays entirely in `WFRP.Api` (AD-1, AD-11), same division of labour story 14 already established between `CharacterReferenceValidator` (resolves) and `CharacterInvariants` (checks pure invariants over already-validated data).

`CareerAdvance.Value` in the EF entity is confirmed (via `data/schema/career.seed.schema.json`'s `advance` `$def`) to store the printed number verbatim — e.g. Outlaw's `WS +10%` row is `{Stat: "WS", Value: 10}` — which is exactly the scheme ceiling `rules-engine.md` describes, not a per-purchase step. No transformation is needed between the seed data and the engine's `CareerScheme` shape beyond projecting the EF rows into the plain record.

Because `WFRP.Rules` has zero knowledge of Postgres or the character document's JSON shape, this story produces a **library with no consumer yet**. That is intentional and matches story 9's precedent (`WFRP.Rules` rules-engine core shipped before story 13's API wired it up) — wiring happens in story 23 once the Character Builder UI needs to call it, and in story 16 for NPC auto-spend.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Rules.Tests` -- expect all pass, including new `AdvancementTests.cs`/`ShallyaMercyTests.cs`
- `dotnet test tests/WFRP.Api.Tests` -- expect all pass, including the three new invariant rows in `CharacterEndpointsTests.cs`
- `dotnet build` -- expect 0 warnings/errors
- `dotnet test tests/WFRP.Rules.Tests --filter ProjectStructureTests` -- expect the AD-1 no-`ProjectReference` check to still pass

## Suggested Review Order

**The engine's shape -- purchase union, dispatcher, and the career-scheme math**

- `AdvanceKey` (the twelve advanceable characteristics; IP/FP have no member, so a forbidden target is a compile error, not a runtime refusal), `CareerScheme`/`CareerSummary` (the caller-resolved projection of a `Career` row -- scheme, exit slugs, offered skill/talent slugs).
  [`CareerScheme.cs:8`](../../../../src/WFRP.Rules/Advancement/CareerScheme.cs#L8)

- The six-case purchase union, each case carrying only the plain data its own legality check needs.
  [`AdvancePurchase.cs`](../../../../src/WFRP.Rules/Advancement/AdvancePurchase.cs)

- `AdvancementEngine.Advance` -- the single dispatcher (`rules-engine.md:5`'s signature); named `AdvancementEngine`, not `Advancement`, to avoid colliding with the `WFRP.Rules.Advancement` namespace it lives in.
  [`Advancement.cs:47`](../../../../src/WFRP.Rules/Advancement/Advancement.cs#L47)

- Career entry's three branches -- exit (100xp), Basic non-exit (200xp + GM-approval flag), Advanced non-exit refused outright and never falling through to the 200xp branch.
  [`Advancement.cs:121`](../../../../src/WFRP.Rules/Advancement/Advancement.cs#L121)

**Shallya's Mercy -- the structural exclusions**

- Vampire exclusion checked first and unconditionally; Main-Profile-only enforced by typing the characteristic parameter as the eight-value `Derived.Characteristic` enum, so a Secondary Profile roll cannot be passed at all.
  [`ShallyaMercy.cs:34`](../../../../src/WFRP.Rules/Advancement/ShallyaMercy.cs#L34)

**The document-consistency invariants -- `WFRP.Api`, not purchase legality**

- The three new checks: `freeAdvance` names an `advances` key, `careerHistory[].advancesTaken` sums never exceed the running `advances` total, and `advances[k]` requires `baseCharacteristics[k]` non-null.
  [`CharacterInvariants.cs:73`](../../../../src/WFRP.Api/Characters/CharacterInvariants.cs#L73)

**Peripherals**

- Full I/O-matrix coverage, including both orders of the worked scheme-ordering example and the compile-time-impossibility rows (IP/FP, Shallya's Mercy on a Secondary Profile characteristic).
  [`AdvancementTests.cs`](../../../../tests/WFRP.Rules.Tests/AdvancementTests.cs), [`ShallyaMercyTests.cs`](../../../../tests/WFRP.Rules.Tests/ShallyaMercyTests.cs)

- The three new invariant-violation rows against the existing PUT pipeline.
  [`CharacterEndpointsTests.cs`](../../../../tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs)

---
title: 'Story 23 — Character Builder UI'
type: 'feature'
created: '2026-09-28'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/15-advancement-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/16-random-character-and-npc-generation.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/17-npc-maker-ui.md'
  - '{project-root}/AGENTS.md'
baseline_commit: '4c92a9366560252a68f7035d959ea7ed22c628f1'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-8 (Character Builder) has no UI, and `POST /api/characters/{id}/advance` does not exist — story 15 built the pure `AdvancementEngine.Advance` but explicitly deferred wiring it, naming this story by number (`15-advancement-engine.md`'s Intent section: *"deferred to story 23 (Character Builder UI, CAP-8), which `stories.yaml:780-784` describes as 'reusing the generation and advancement engines' — confirming the engine is built once, here, and consumed later"*). A player today has no path to create a PC (`kind: "pc"`) or spend earned xp against an already-saved one; both operations exist only as engine calls with no HTTP surface and no screen.

**Approach:** Two additions on top of already-shipped machinery, both reuse-only — no new rules logic. (1) A PC-only generation endpoint that runs the same `WFRP.Rules.Generation` primitives story 17's NPC Maker already wraps (`NpcGenerationEndpoints.cs`), but without `NpcAdvanceSpending`, the vampire branch, or the three NPC-only entry paths, since a PC only ever starts "from scratch" and never receives an unearned advance count. (2) `POST /api/characters/{id}/advance`, wiring the untouched `AdvancementEngine.Advance` (story 15) into the existing `/api/characters` write pipeline, applying a legal purchase directly (never an offer-then-apply step — CAP-9's success criteria describe rejection/charging outright, unlike story 22's offer-only insanity endpoints) and appending to `careerHistory[]` on a successful career change. The frontend adds `/characters/new` and `/characters/:id` (`EXPERIENCE.md:63`), reusing the `StatBlock` renderer (AD-12) and the two-pane/`StepRow` layout story 17 already built, per `EXPERIENCE.md:22`'s "one screen reused."

## Boundaries & Constraints

**Always:**
- PC creation gets its **own** endpoint, `POST /api/characters/generate` (new `CharacterGenerationEndpoints.cs`, `app.MapGroup("/api/characters")`), mirroring `NpcGenerationEndpoints.cs`'s idiom exactly: the draft is a stateless wire shape, NOT the character document (`npcDraftAdapter.ts`'s division of labour repeats as `characterDraftAdapter.ts`, emitting `kind: "pc"`). It calls the same `WFRP.Rules.Generation.*` functions story 17's Code Map names (`RandomTableRoll.Resolve`, `CharacteristicGeneration.RollMainProfile`, `ChoiceGroupResolution.Resolve`, `RaceFacts.RandomTalentCount`) plus `AdvancePurchase.FreeAdvance`/`AdvancementEngine.Advance` for the one-time Free Advance — never `NpcAdvanceSpending.Spend` (`NpcGenerationEndpoints.cs:612`), which exists only to spend a GM-supplied advance count an NPC didn't earn.
- `POST /api/characters/{id}/advance` accepts exactly one `AdvancePurchase` per call (`AdvancePurchase.cs`'s seven cases: `CharacteristicAdvance`, `SkillPurchase`, `SkillMastery`, `TalentPurchase`, `CareerEntry`, `SpecialTraining`, `FreeAdvance`), projects the caller's saved document plus the relevant `RulesDbContext` rows into an `AdvancementState`/purchase pair exactly as `rules-engine.md` and `Advancement.cs` require, calls `AdvancementEngine.Advance` unchanged, and on `Result.Success` writes the updated document straight through the existing `CharacterInvariants → CharacterSchemaValidator → CharacterReferenceValidator` pipeline (reused, not reimplemented — same precedent story 17's Code Map records for Save). On refusal, returns the `RuleRefusal`'s rule text and field verbatim (AD-3) — never a 500, never a generic message.
- A successful `CareerEntry` purchase closes out the **current** `careerHistory[]` entry with its accumulated `advancesTaken` and opens a new entry for the target career (`data-model.md:219-223`), while `advances[k]`'s running total carries forward unchanged and legality for every subsequent purchase keeps reading only that running total against the **current** career's scheme — never the history list (`rules-engine.md:80`, `data-model.md:249`). Re-entering a previously-held career appends a **new** `careerHistory[]` entry for the same `careerSlug` rather than reopening the old one; headroom does not reset, so this fresh entry starts empty and may legally buy nothing.
- `CareerSummary` (`CareerScheme.cs:48`) is projected from `RulesDbContext` the same way `NpcGenerationEndpoints.cs:570` already does for the target career of a `CareerEntry` purchase — reuse that projection shape rather than inventing a second one. `TrappingsHeld` is a plain possession check (does the caller's `equipment` already list every trapping the target career's `CareerTrappingOption` rows require) done in `WFRP.Api`, not a rules calculation (AD-13 draws that line at "is this legal", not "does the character already own X").
- Skill/talent/mastery/special-training purchases set `source: "career:<current-career-slug>"` on the affected `skills[]`/`talents[]` entry (`data-model.md:226-227`'s existing convention) — this is the provenance mechanism for those two arrays; `careerHistory[].advancesTaken` is the characteristic-only ledger and the two never merge.
- `targetCareerSlug` on a `CareerEntry` purchase is validated the same way every other slug reference is (AD-11), through `CharacterReferenceValidator.cs`.
- Frontend: `/characters/new` (`CharacterBuilderStart`, entry point, no 4-path picker and no vampire toggle — a PC has exactly one entry path) and `/characters/:id` (`CharacterBuilder`, two modes on the same route: the generation wizard pre-save, reusing `StepRow.tsx`'s number/label/value/dice-glyph row and the two-independently-scrolling-panes layout from `NpcMakerBuilder.tsx`; an advancement/spend panel post-save, offering every `AdvancePurchase` kind against the live document). Both modes render the preview through the unmodified `StatBlock` component (`features/stat-block/StatBlock.tsx`) via a new `characterDraftAdapter.ts` mirroring `npcDraftAdapter.ts`'s `toStatBlockData` pattern.
- Reuse `apiPost`/`apiPut` (`lib/api-client.ts:52,69`) and the Zod-boundary-validation precedent (`lib/schemas.ts`) for every new request/response shape.

**Never:**
- No changes to `NpcGenerationEndpoints.cs` or the `/api/npcs/generate` route — PC creation does not generalize or rename the shipped, tested NPC endpoint; it gets a parallel one, per this story's own name in `stories.yaml:780-784` ("reusing the generation and advancement **engines**", not the endpoint).
- No `NpcAdvanceSpending` call anywhere in the PC path — a PC never receives an advance count it did not earn through play.
- No export or print work (`export.md`/`export.pdf` are story 24) — the advancement panel shows a live preview only, with no forced-open-disclosure/print-CSS concerns.
- No schema changes to `character.v1.schema.json`/`character.v2.schema.json` — both are frozen (stories 14/17); this story only writes legal values into fields that already exist (`kind`, `careerHistory`, `advances`, `xp`, `freeAdvance`).
- No Common-NPC-template, from-stat-block, or creature-plus-career entry paths — those are CAP-5/NPC Maker only; CAP-8 is "from scratch" exclusively.
- No career-graph or shortest-path UI (CAP-12, story 25) — a `CareerEntry` purchase's target slug comes from the already-shipped `CareerList`/`CareerDetail` browse UI (story 12), not a new picker.
- No Fear/Terror/Insanity or permanent-injury UI (CAP-10, story 22 — already shipped as offer-only endpoints); this story does not surface them, even though a full character screen will eventually need to.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| From-scratch PC generation, randomise-all | no prior draft | Full legal PC draft: every step resolved, Free Advance available, `kind` will be `"pc"` on save | N/A |
| Save PC with an unresolved choice group | draft has an open career-skill pick | Persists through the unchanged `/api/characters` pipeline with no unresolved-group data written (same as story 17's NPC save) | N/A |
| Legal Main Profile advance | `advances.WS = 5`, scheme `WS: 10` | `advances.WS = 10`, 100 xp debited, document persisted | N/A |
| Advance exceeds scheme | `advances.WS = 10`, scheme `WS: 10` | Refused, `advance-exceeds-scheme`, xp and `advances` unchanged | AD-3 `RuleRefusal` envelope |
| Skill not offered by current career, bought normally | career does not list `SkillSlug` | Refused, `skill-not-offered` | AD-3 envelope |
| Same skill, bought as Special Training | `SpecialTraining(Skill, slug)` | Success, 200 xp debited, `IsSpecialTraining` true, `source` set on the skill entry | N/A |
| Career entry via an exit of the current career | `targetCareerSlug` in `ExitSlugs` | Success, 100 xp; current `careerHistory[]` entry closes with its `advancesTaken`, new entry opens for target | N/A |
| Career entry, Basic, not an exit | target tier `Basic`, not in `ExitSlugs` | Success, 200 xp, `RequiresGmApproval` true, persisted (not gated) | N/A |
| Career entry, Advanced, not an exit | target tier `Advanced`, not in `ExitSlugs` | Refused outright, `advanced-career-not-exit`, never falls to the 200xp branch | AD-3 envelope |
| Re-entering a previously-held career | `careerSlug` already appears once in `careerHistory[]` | New second `careerHistory[]` entry opened for the same slug; scheme headroom unchanged (already consumed) | N/A |
| Insufficient xp for an otherwise-legal purchase | `Xp.Available < cost` | Refused, `insufficient-xp`, nothing charged | AD-3 envelope |
| Unknown `targetCareerSlug` | slug not in registry | Write refused | AD-11 envelope |
| Full round trip | create → advance across two career changes → save → reload | `careerHistory` has two closed-or-open entries, each `advancesTaken` attributed to the career active when it was bought; current values (`base + advance`) compute correctly | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Advancement/Advancement.cs` — `AdvancementEngine.Advance`, `AdvancementState`, `XpState`; the engine this story wires, unchanged (story 15, already tested in `AdvancementTests.cs`)
- `src/WFRP.Rules/Advancement/AdvancePurchase.cs` — the seven-case union the API request DTO must map to
- `src/WFRP.Rules/Advancement/CareerScheme.cs:40,48` — `CareerScheme`, `CareerSummary` shapes the API projects from `RulesDbContext`
- `src/WFRP.Rules/Generation/*` — nine-step generation primitives, same set story 17's Code Map names, reused for PC "from scratch" creation
- `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:121,145,147,570,587-612` — the idiom to mirror in the new `CharacterGenerationEndpoints.cs` (stateless draft, RulesDbContext-row→Rules-input projection, `CareerSummary` construction at line 570) minus the `NpcAdvanceSpending`/vampire/entry-path branches
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:30,64,133,162,165-180` — existing `/api/characters` CRUD + write pipeline; add the new `/advance` route into this same `MapGroup`, same file, same precedent story 22 followed for its four offer endpoints
- `src/WFRP.Api/Characters/CharacterReferenceValidator.cs` — add the `targetCareerSlug` case if not already covered, same AD-11 pattern as every other slug field
- `src/WFRP.Api/Program.cs:137-141` — `app.Map*Endpoints()` registration pattern; add `app.MapCharacterGenerationEndpoints()`
- `data/schema/character.v2.schema.json` — frozen; `kind: "pc"`, `careerHistory[]`, `advances`, `xp`, `freeAdvance` are the fields this story writes into, none added
- `src/WFRP.Web/src/App.tsx:106-114` — add `/characters/new`, `/characters/:id` routes (neither exists yet)
- `src/WFRP.Web/src/features/npc-maker/{NpcMakerStart.tsx,NpcMakerBuilder.tsx,StepRow.tsx,npcDraftAdapter.ts}` — the layout/adapter idiom `features/character-builder/` mirrors
- `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`, `types.ts` — the one AD-12 component, unmodified
- `src/WFRP.Web/src/lib/api-client.ts:52,69`, `lib/schemas.ts` — `apiGet`/`apiPut`/`apiPost` and Zod-boundary precedent to extend for `generate`/`advance` shapes
- `tests/WFRP.Rules.Tests/AdvancementTests.cs` — engine already covered; no changes expected
- `tests/WFRP.Api.Tests/Characters/`, `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs` — test-file naming/structure precedent for the two new suites this story adds

## Tasks & Acceptance

**Execution:**
- [ ] `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs` — `POST /api/characters/generate`, PC-only draft flow (no advance count, no vampire), reusing `WFRP.Rules.Generation` + `AdvancePurchase.FreeAdvance`
- [ ] `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` — `POST /api/characters/{id}/advance`, all seven `AdvancePurchase` kinds, careerHistory append-on-career-change logic
- [ ] `src/WFRP.Api/Characters/CharacterReferenceValidator.cs` — `targetCareerSlug` validation (confirm coverage or add)
- [ ] `src/WFRP.Api/Program.cs` — register the new endpoint group
- [ ] `src/WFRP.Web/src/lib/schemas.ts`, `lib/api-client.ts` — new Zod schemas + calls for `generate`/`advance`
- [ ] `src/WFRP.Web/src/features/character-builder/CharacterBuilderStart.tsx` — `/characters/new`
- [ ] `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` — `/characters/:id`, dual-mode (wizard pre-save, advancement panel post-save)
- [ ] `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts` — draft → `StatBlockData`, `kind: 'pc'`
- [ ] `src/WFRP.Web/src/App.tsx` — register `/characters/new`, `/characters/:id`
- [ ] `tests/WFRP.Api.Tests/Characters/CharacterGenerationEndpointsTests.cs`, `CharacterAdvancementEndpointsTests.cs` — full I/O matrix coverage
- [ ] `src/WFRP.Web/tests/character-builder/` (Vitest + RTL) — career-change round trip, advancement panel, dual-mode routing

**Acceptance Criteria:**
- Given a from-scratch PC creation, when randomise-all completes and the draft is saved, then it persists with `kind: "pc"` through the unmodified `/api/characters` write pipeline.
- Given a saved PC with an open career-exit, when a `CareerEntry` advance is purchased, then the prior `careerHistory[]` entry closes with its accumulated `advancesTaken`, a new entry opens for the target career, and `advances[]` totals carry forward unchanged.
- Given a full create → advance-across-two-careers → save → reload round trip, then `careerHistory` has two entries, each `advancesTaken` attributed to the career active when bought, and current values (`base + advance`) compute correctly.
- Given an out-of-scheme, over-cap-mastery, or illegal-Advanced-career-entry purchase, the endpoint returns the engine's `RuleRefusal` envelope (AD-3), never a 500, and xp/`advances` are unchanged.
- Given insufficient xp, the purchase is refused and nothing is charged.

## Design Notes

**Why a new endpoint instead of generalizing `/api/npcs/generate` (assumption, open to override).** The document shape (`character.v2.schema.json`) already distinguishes PC from NPC with nothing but `kind`, so a single generalized generation endpoint is technically possible. This spec chooses a parallel `/api/characters/generate` instead, because (a) the story's own description names "the generation and advancement **engines**," not the endpoint, as what's reused; (b) `NpcGenerationEndpoints.cs` is shipped and tested (story 17/18), and a PC path would need to suppress `NpcAdvanceSpending` and the vampire branch conditionally rather than never touching them at all; (c) the two routes read clearly (`/api/npcs/*` vs `/api/characters/*`) matching the existing `/api/characters` CRUD group's naming. If reviewed and rejected, the alternative is a `kind` parameter on the existing NPC endpoint with the auto-spend/vampire branches short-circuited for `kind: "pc"`.

**`careerHistory[].completed` is left player/GM-set, never engine-computed (assumption).** Neither `rules-engine.md` nor `data-model.md` defines who sets it or when — `data-model.md:220-222`'s example shows both `true` and `false` values with no computation rule, and story 15's constraints state scheme completion is "advice only... never enforced as a precondition for changing career" (`rules-engine.md:95`). Since nothing in the engine's `AdvanceOutcome` reports scheme completion, this story treats `completed` as an informational flag the UI exposes as a plain toggle, never set by the `/advance` endpoint itself.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — expected: clean build, no new cross-`DbContext` or `WFRP.Rules` project-reference violations (`ProjectStructureTests.cs`)
- `dotnet test tests/WFRP.Rules.Tests` — expected: all pass, unchanged (this story adds no rules logic)
- `dotnet test tests/WFRP.Api.Tests` — expected: all pass, including the two new suites
- `npm test` / `npx vitest run` in `src/WFRP.Web` — expected: all pass, including new `character-builder` coverage

## Suggested Review Order

**API: generation endpoint (mirrors story 17)**
- `CharacterGenerationEndpoints.cs` against `NpcGenerationEndpoints.cs` — confirm no `NpcAdvanceSpending`/vampire/entry-path code was copied in, only the shared `WFRP.Rules.Generation` calls.

**API: advancement endpoint (new wiring over an unchanged engine)**
- The `AdvancePurchase` request-DTO mapping and `CareerSummary` projection, checked against `CareerScheme.cs:48` and the existing projection at `NpcGenerationEndpoints.cs:570`.
- The `careerHistory[]` append-on-career-change logic — the one piece of genuinely new persistence logic in this story; verify against the worked two-career round trip in the I/O matrix.
- Refusal-path plumbing: every `RuleRefusal` from `AdvancementEngine.Advance` reaches the client as AD-3's envelope, never a 500.

**Frontend**
- `characterDraftAdapter.ts` against `npcDraftAdapter.ts` — same mapping shape, `kind: 'pc'` instead of `'npc'`.
- `CharacterBuilder.tsx`'s dual-mode split (wizard vs. advancement panel) on the same route.
- `StatBlock` reuse — confirm no second stat-block implementation was introduced (AD-12).

**Tests**
- API-side: full I/O matrix, especially the re-entry-appends-a-new-entry case and the Advanced-career-refusal case.
- Frontend: the career-change round trip end to end (create → advance → career change → reload).


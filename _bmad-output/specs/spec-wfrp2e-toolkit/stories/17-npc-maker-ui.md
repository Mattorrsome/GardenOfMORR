---
title: 'Story 17 — NPC Maker UI'
type: 'feature'
created: '2026-09-22'
status: 'done'
baseline_commit: '765112e1f3b50de5182bed91455b5b6a06d4aa72'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/mockups/key-npc-maker.html'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/16-random-character-and-npc-generation.md'
  - '{project-root}/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 16 built the nine WFRPCore generation steps as pure `WFRP.Rules.Generation` functions with zero consumer — no endpoint calls them and no UI lets a GM build an NPC. `frontend.md`/`EXPERIENCE.md` already spec the screen; nothing implements it.

**Approach:** Add one stateless `POST /api/npcs/generate` endpoint wrapping the nine steps, and a new `/npcs/new` + `/npcs/:id` feature: four entry paths, an always-visible nine-step stack with per-step dice controls, a live preview reusing the story-11 `StatBlock` component, saving through the existing `/api/characters` persistence pipeline.

## Boundaries & Constraints

**Always:**
- Four entry paths on `/npcs/new`: from scratch, from Common NPC template (`StatBlock` rows with `Kind: "NPC"`), from bestiary stat block, from creature stat block + creature career — plus a vampire toggle. Switching entry path after picking one means starting over; state that on the entry card.
- All nine steps visible at once in one scrollable stack — no wizard, no gating, no step locking. Every step has a dice control; "Randomise all" rolls every step in one `generate` call.
- Overriding a step never silently re-rolls another. A genuine downstream invalidation (race change invalidates a career already rolled on the old race's table column) flags that step stale with an offered re-roll link — never auto-rerolled. The endpoint computes staleness from a fixed step-dependency table (race→characteristics/wounds/fate/talent-count/career), not general inference.
- All table lookups, die rolls and choice-group resolution happen server-side in `/api/npcs/generate`, which projects `RulesDbContext` rows (`RandomTableEntry`, `CareerSkillOption`/`TalentOption`/`TrappingOption`, `StatBlock`) into `WFRP.Rules.Generation`'s plain input types and calls its functions directly — never re-implemented client-side (AD-13, AD-16). The endpoint is stateless: request carries the full current draft + which step(s) to (re)roll + any explicit picks; response is the updated draft. Nothing persists until explicit Save.
- Unresolved career choice groups render in `--blood` with a per-step count; never block Save, preview, print or export. Unresolved is computed as a diff — a career's choice-group alternatives not present in the draft's `skills`/`talents`/`trappings` — never a persisted flag.
- Right pane is the exact story-11 `StatBlock` component (AD-12) via a new draft→`StatBlockData` adapter (mirrors `StatBlockAdapter.ts`), never a second implementation.
- `character.v1.schema.json` is frozen (§2.3/AD-6) — Shallya's Mercy's one-time-use state is added via a new `character.v2.schema.json` (v1 + `shallyaMercyUsed: boolean`) plus one `CharacterMigrations.Register(1, ...)` step; `CharacterSchemaValidator` validates newly-generated/saved documents against v2.
- Save reuses `/api/characters` POST unchanged (`CharacterInvariants` → `CharacterSchemaValidator` → `CharacterReferenceValidator`, AD-11); NPC drafts are ordinary `kind: "npc"` documents.
- NPC advance-count input drives `NpcAdvanceSpending.Spend` server-side.

**Never:**
- No Vampire/NDM generation logic (story 18) — the toggle is present and, when selected, clearly indicates the path isn't built yet rather than doing nothing.
- No encounter-runner concerns (story 27), no export/print implementation (story 24) — print/export CSS hooks only, forced-open disclosures reuse `StatBlock`'s existing behavior.
- No client-side table rolls or choice-group resolution.
- No new persisted "unresolved group" field.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Randomise all, from scratch | `generate` with no prior draft, roll-all requested | Full legal NPC draft: every step resolved, choice groups resolved by roll, Free Advance applied within scheme | N/A |
| Override race after career rolled | `generate` with existing draft, new race selection | Race applied; career step flagged stale with a re-roll offer; career value untouched until acted on | N/A |
| Explicit choice-group pick | `generate` with a `groupIndex → slug` selection | That slug recorded; unresolved count for that step decreases | Selection not among the group's alternatives → refused, same shape as `ChoiceGroupResolution`'s existing rule |
| Save with unresolved groups | Save requested, N groups unresolved | Persists via unchanged `/api/characters` pipeline; unresolved groups simply absent from `skills`/`talents` | N/A |
| Shallya's Mercy offered | Rolled Main Profile characteristic < 11, `shallyaMercyUsed: false`, non-vampire | Offer surfaced; accepting applies it and sets `shallyaMercyUsed: true` on the draft | N/A |
| Shallya's Mercy already used | Second eligible roll, `shallyaMercyUsed: true` | Not re-offered | N/A |
| Vampire toggle selected | User toggles vampire on `/npcs/new` | UI states the path isn't available yet; no `generate` call made | N/A |
| From bestiary entry path | "From bestiary stat block" + a slug | Draft seeded from `/statblocks/{slug}`; all nine steps pre-filled where mappable, still overridable | Unknown slug → existing `/statblocks` 404 surfaces in the picker |
| Old v1 document reopened | Existing saved character, `schemaVersion: 1` | Migrates to v2 on read via `CharacterMigrations`, rewritten as v2 on next save | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Generation/*`, `src/WFRP.Rules/Advancement/{AdvancePurchase,Advancement,ShallyaMercy}.cs` — the nine functions this endpoint wraps: `RandomTableRoll.Resolve` (`RandomTableRoll.cs:14`), `RaceFacts.RandomTalentCount` (`Race.cs:13`), `CharacteristicGeneration.RollMainProfile` (`CharacteristicGeneration.cs:23`), `ChoiceGroupResolution.Resolve` (`ChoiceGroup.cs:16`), `NpcAdvanceSpending.Spend` (`NpcAdvanceSpending.cs:11`), `AdvancePurchase.FreeAdvance` (`AdvancePurchase.cs:49`), `ShallyaMercy.Offer`/`Apply` (`ShallyaMercy.cs:34,67`)
- `src/WFRP.Api/Filtering/RulesEnrichment.cs`, `Filtering/CareerReferences.cs` — existing entity→plain-DTO projection idiom the new endpoint's `RulesDbContext`-row→`WFRP.Rules.Generation`-input projection should follow
- `src/WFRP.Api/Endpoints/Rules/StatBlocksEndpoints.cs:13` (`/statblocks/{slug}`) — data source for entry paths 3/4
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:30,64,133,162,165-180` — `/api/characters` CRUD + write pipeline (`CharacterInvariants` → `CharacterSchemaValidator` → `CharacterReferenceValidator`) Save reuses unchanged
- `src/WFRP.Api/Program.cs:137-141` — `app.Map*Endpoints()` registration pattern; add `app.MapNpcGenerationEndpoints()`
- `data/schema/character.v1.schema.json` (frozen, §2.3/AD-6 comment at top of file) — do not edit; base for new `character.v2.schema.json`
- `src/WFRP.Api/Characters/CharacterMigrations.cs:9,17` — `Register(1, transform)` call point, currently empty, doc comment names this exact scenario
- `src/WFRP.Api/Characters/CharacterSchemaValidator.cs:33,52` — currently hardcoded to `character.v1.schema.json`; needs to target v2 for new/saved documents while still validating migrated-up v1 reads
- `src/WFRP.Web/src/App.tsx:1-67` — React Router v7 routes; add `/npcs/new`, `/npcs/:id` (none exist yet)
- `src/WFRP.Web/src/features/stat-block/StatBlock.tsx:143-150`, `types.ts:84-95` — the one AD-12 component; `StatBlockData` shape the new adapter targets
- `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts:17` — `toStatBlockData` adapter pattern to mirror
- `src/WFRP.Web/src/features/careers/CareerList.tsx:14-17`, `features/shared/{RulesListPage,RulesQueryBoundary}.tsx` — story-12 feature-folder + TanStack Query precedent
- `src/WFRP.Web/src/lib/api-client.ts:52,69` — `apiGet`/`apiPut` exist, `apiPost` does not — add it for `generate` and `/api/characters` POST
- `src/WFRP.Web/src/lib/schemas.ts:4,169` — `rulesListSchema`, `choiceGroupSchema` (already `{groupIndex, options}}` shaped) — reuse for the new NPC-draft response schema
- `_bmad-output/planning-artifacts/ux-designs/.../mockups/key-npc-maker.html:34,48-64,97-127,152,173` — concrete DOM: two-pane grid, step-row columns (number/label/value/dice-glyph), `.val.set`/`.val.unres` color states, `.stale` banner markup, `.groups`/`.pick`/`.chosen` choice-group markup, preview `.tools` row
- `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs`, `tests/WFRP.Rules.Tests/GenerationTests.cs` — test structure/naming precedent

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/character.v2.schema.json` -- v1 + `shallyaMercyUsed: boolean` (required, additive) -- Shallya's Mercy one-time-use needs a real persisted field; v1 is frozen
- [x] `src/WFRP.Api/Characters/CharacterMigrations.cs` -- register the `1 → 2` transform (adds `shallyaMercyUsed: false` to any v1 document) -- exercises the mechanism the doc comment already names (`CharacterMigrationV1ToV2.cs`, registered in `Program.cs`)
- [x] `src/WFRP.Api/Characters/CharacterSchemaValidator.cs` -- validate against v2; migrate-then-validate for older reads -- keeps AD-6's independent versioning real
- [x] `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` -- `POST /api/npcs/generate`: project `RulesDbContext` rows, call the nine `WFRP.Rules.Generation`/`Advancement` functions per the request's roll/selection instructions, compute step staleness and unresolved-group counts, return the updated draft -- the only place generation logic runs (AD-13/AD-16). `NpcGenerationContent.cs` carries Table 2-1 + the Sex/Race tables + the racial skill/talent grant as literal constants pending their ingestion (see its own doc comment) -- a documented gap, not silently papered over.
- [x] `src/WFRP.Api/Program.cs` -- `app.MapNpcGenerationEndpoints()` -- registration
- [x] `src/WFRP.Web/src/lib/api-client.ts` -- add `apiPost<T>` -- needed by both `generate` and character-create
- [x] `src/WFRP.Web/src/lib/schemas.ts` -- add the NPC-draft response schema (reuse `choiceGroupSchema`'s shape via `npcChoiceGroupSchema`) -- Zod boundary validation
- [x] `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx` -- `/npcs/new`: four entry cards + vampire toggle (toggle states "not available yet") -- EXPERIENCE.md start screen
- [x] `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` -- `/npcs/:id`: two independently-scrolling panes, step stack + `StatBlock` preview -- EXPERIENCE.md desktop layout
- [x] `src/WFRP.Web/src/features/npc-maker/StepRow.tsx` -- number/label/value/dice-glyph row, stale banner, nested choice-group picker -- mockup DOM shape, shared by all nine steps
- [x] `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` -- draft → `StatBlockData` -- mirrors `StatBlockAdapter.ts`, AD-12 reuse
- [x] `src/WFRP.Web/src/App.tsx` -- register the two new routes (plus a `g n` shortcut, EXPERIENCE.md's own navigation-primitive table)
- [x] `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs` -- covers the I/O matrix: randomise-all legality, stale-flagging, choice-group refusal, Shallya's Mercy offer/already-used, v1→v2 migration round trip
- [x] `src/WFRP.Web/tests/npc-maker/` (Vitest + RTL) -- stale-banner rendering, unresolved-group `--blood` styling, `npcDraftAdapter` mapping, entry-path start-over confirmation

**Acceptance Criteria:**
- Given a from-scratch entry and "Randomise all", when generation completes, then every step is resolved, every choice group is resolved-or-explicitly-left-open per the draft state, and Free Advance sits within the starting career's scheme.
- Given a resolved career step, when the race step is overridden to a different race, then the career step is flagged stale with a re-roll offer and its value is untouched until the user acts.
- Given an NPC with unresolved choice groups, when Save is clicked, then the document persists successfully through the unchanged `/api/characters` pipeline with no unresolved-group data written.
- Given an existing `schemaVersion: 1` character, when it is loaded, then it renders correctly (migrated to v2 in memory) and is written back as `schemaVersion: 2` on next save.
- Given the vampire toggle is selected, when the user tries to proceed, then no generation call is made and the UI communicates the path isn't built yet.

## Design Notes

**Step-dependency table for staleness** is a small fixed map the endpoint owns (e.g. race → {characteristics, wounds/fate, random-talent-count, starting-career}), not general diffing — mirrors story 16's "no orchestrating pipeline function" stance: explicit, testable, no magic inference.

**`apiPost` mirrors `apiPut`'s** antiforgery-token-fetch-then-request shape (`api-client.ts:69`) — same pattern, different verb.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Api.Tests` -- expect all pass including new `NpcGenerationEndpointsTests.cs`
- `dotnet test tests/WFRP.Rules.Tests` -- expect no regressions (story 16 functions unchanged)
- `dotnet build` -- expect 0 warnings/errors
- `npm run test` (in `src/WFRP.Web`) -- expect all pass including new npc-maker tests, token-lint clean
- `npm run build` (in `src/WFRP.Web`) -- expect 0 errors, confirms no hardcoded hex outside `tokens.css`

**Manual checks (if no CLI):**
- Keyboard: every disclosure and dice control reachable/operable without a mouse; `g n` shortcut opens `/npcs/new`
- Axe-clean on `/npcs/new` and `/npcs/:id` in both light and dark themes

## Suggested Review Order

**The generation endpoint -- entry point**

- `POST /api/npcs/generate`, now auth-gated and the only place any table roll or choice-group resolution happens (AD-13/AD-16).
  [`NpcGenerationEndpoints.cs:125`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L125)

**Trust-boundary validation -- review-added, AD-3**

- `FreeAdvanceKey`/`Characteristic` values round-tripped from the client now refuse with `ErrorEnvelope` instead of an unhandled `Enum.Parse` crash.
  [`NpcGenerationEndpoints.cs:391`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L391)

- Same pattern for the Shallya's Mercy accept path.
  [`NpcGenerationEndpoints.cs:425`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L425)

- `CharacterEndpoints.Project`'s migrate-on-read path no longer throws unhandled on a corrupted/unregistered-version document.
  [`CharacterEndpoints.cs:227`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L227)

**Schema versioning -- v1 is frozen, v2 + migration is new**

- The registered `1 -> 2` transform adding `shallyaMercyUsed`.
  [`CharacterMigrationV1ToV2.cs:16`](../../../../src/WFRP.Api/Characters/CharacterMigrationV1ToV2.cs#L16)

- Validator now targets v2 for every write.
  [`CharacterSchemaValidator.cs:22`](../../../../src/WFRP.Api/Characters/CharacterSchemaValidator.cs#L22)

**Save correctness -- review-added, was silently duplicating on every re-save**

- `isExistingId` now branches Save between `apiPut` (update) and `apiPost` (create) -- previously always created a new character.
  [`NpcMakerBuilder.tsx:40`](../../../../src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx#L40)

**The nine-step builder UI**

- Two-pane layout, step sequencing, generate/save mutations.
  [`NpcMakerBuilder.tsx:69`](../../../../src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx#L69)

- Four entry cards + vampire toggle (inert, story 18 not built), stat-block picker with the review-added stale-response guard.
  [`NpcMakerStart.tsx`](../../../../src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx)

- `g n` shortcut, review-added chord timeout + modifier guard.
  [`App.tsx:40`](../../../../src/WFRP.Web/src/App.tsx#L40)

**Preview reuse -- AD-12, and the review-added enrichment fix**

- Draft -> `StatBlockData`/`character.v2` mapping; review-added talent dedup so a doubled random-talent roll doesn't break `uniqueItems`.
  [`npcDraftAdapter.ts:92`](../../../../src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts#L92)

- `LabelRow` now surfaces characteristic/effectiveValue meta for a description-less (draft-sourced) skill -- previously only rendered inside a full rule-text disclosure, so the live preview showed skill names with no percentage.
  [`StatBlock.tsx:93`](../../../../src/WFRP.Web/src/features/stat-block/StatBlock.tsx#L93)

**Peripherals**

- Full I/O-matrix coverage plus the review-added tests: Free-Advance/advance-spend folding, an authenticated click-driven generate round trip, `GoShortcuts`, and the update-vs-create Save distinction.
  [`NpcGenerationEndpointsTests.cs`](../../../../tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs)
  [`NpcMakerBuilder.test.tsx`](../../../../src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx)
  [`GoShortcuts.test.tsx`](../../../../src/WFRP.Web/tests/app/GoShortcuts.test.tsx)

## Spec Change Log

- **2026-09-22**: Three-layer review (blind-hunter, edge-case-hunter, verification-gap) found 20 patch-level
  issues, all outside `<frozen-after-approval>`: Save always created a new character instead of updating the
  one being edited (`apiPost` used unconditionally); `POST /api/npcs/generate` had no `.RequireAuthorization()`;
  several client-echoed `draft` fields hit unguarded `Enum.Parse`/empty-table/malformed-key paths that could
  crash to an unhandled 500 instead of an AD-3 `ErrorEnvelope`; a career change didn't reset stale `Advances`;
  Free Advance eligibility used a hardcoded `CareerTier.Basic`; a doubled random-talent roll could produce a
  document violating `character.v2.schema.json`'s `uniqueItems`; Shallya's Mercy on S/T left SB/TB stale;
  `careerName` showed a raw slug in two of three entry paths; the live preview never showed a skill's target
  number (`toStatBlockData` left `characteristic`/`effectiveValue` empty). All 20 fixed; see Suggested Review
  Order above for the load-bearing ones. Four unrelated/pre-existing findings were logged as deferred work
  (DW-45 through DW-48) rather than fixed here: schema re-validation after migrate-on-read, a career
  choice-group specialization slug collision predating this story, `apiPost`'s unconditional antiforgery-token
  fetch, and the repo's total absence of Playwright infrastructure.

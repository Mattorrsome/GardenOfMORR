---
title: 'Story 27 — Encounter Runner'
type: 'feature'
created: '2026-10-02'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/verification.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/mockups/key-encounter-runner.html'
  - '{project-root}/data/schema/encounter.v1.schema.json'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/14-character-document-persistence-and-schema-versioning.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/26-roll-endpoints.md'
  - '{project-root}/AGENTS.md'
baseline_commit: '7dcff603566e48e849a4512763ef26cf3ad5536f'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-13 has no surface at all. Nothing named "encounter" exists in `src/` or `tests/` (grep-verified): no `Encounters` table, no `/api/encounters*` route (`api-surface.md:67-72`), no `EncounterSchemaValidator`, no migration chain registration, no route in `App.tsx`. Only `data/schema/encounter.v1.schema.json` and `tools/contracts/test_encounter_document.py` exist. Four gaps sit under the obvious work. (1) **`wounds.max` is persisted but nothing may derive it client-side** (AD-13), so a combatant cannot be added by the client PUTting a document; adding must be a server operation. (2) **Wounds floor, `CriticalValue` and the critical offer are arithmetic** the client may not do, so applying damage is a server operation too (`POST /api/encounters/{id}/damage`, `api-surface.md:71`). (3) **Wound state (Lightly / Heavily Wounded) is derived** (`rules-engine.md:198`) and no function for it exists in `WFRP.Rules`. (4) **A recorded invariant is wrong**: `data-model.md:51` and the schema's root `$comment` say Lightly Wounded, Heavily Wounded, Stunned and Helpless are all derived from wounds. `Combat.md:210-213` derives only the first two; Stunned and Helpless come from critical effects (`Combat.md:267,282,284,298`) and circumstance and cannot be derived. Decided below.

**Approach:** Persist the encounter as a second jsonb document (`Encounters` table, mirroring `Characters`), written through one pipeline: JSON Schema -> reference validation (AD-11) -> five writer-owned invariants -> row. `GET` returns the document plus a **resolution per combatant**: the enriched stat block via the existing character/stat-block projections (AD-12 single renderer) or a typed unresolved reference (AD-3). Two server-only operations, add-combatant and apply-damage, own every derived number; everything else is `PUT` of the whole document. The React runner is a tracker with the roll endpoints (story 26) attached: it offers, the GM applies.

## Boundaries & Constraints

**Always:**
- **The GM runs combat; the app tracks it.** No automated turn resolution, no enforced action economy, no vetoes (`frontend.md:5`). Every roll result, critical, Insanity Point and Fortune spend is an **offer** the GM accepts, edits or ignores. Wounds are directly editable at all times with no confirmation and no recalculation fighting the GM.
- **Live reference, never a copy.** A combatant is `{ type: "character", id }` or `{ type: "statblock", slug }` (`encounter.v1.schema.json` `ref.oneOf`, `additionalProperties: false`). No stat block, damage figure or rule text is ever written into the document. Per-combatant mutable state (`wounds`, `conditions`, `criticalValue`, `notes`) lives in the encounter only (`data-model.md:44`).
- **Write pipeline, in this order, for every write that carries a document (POST-create builds one; PUT receives one):** (1) `encounter.v1.schema.json` via a new `EncounterSchemaValidator` modelled on `CharacterSchemaValidator.cs` (load from `data/schema` copied to output, `common.schema.json` registered, deepest-failing-node error pick); (2) `EncounterReferenceValidator` (AD-11); (3) `EncounterInvariants`; (4) persist. A refusal is an `ErrorEnvelope` `400` (`ErrorEnvelope.cs`), persists nothing, and is never a 500.
- **Reference validation (AD-11).** `type: character` -> the row must exist and be `OwnerId == caller`. **`CharacterDocument` has no `IsPublic` yet** (`RollEndpoints.cs:463-466`, the resolver's own comment), so "owned or public" collapses to "owned"; when `IsPublic` lands the one predicate widens. `type: statblock` -> slug must resolve in `RulesDbContext.StatBlocks` with `IgnoreQueryFilters()` (a reference keeps working when its book is toggled off, §2.6; `SavedCharacterResolver` is the seam precedent). Refuse naming the first unresolved ref and its `combatants[i].ref` field.
- **Five writer-owned invariants** (the four recorded in `data-model.md:48-51` plus one the schema leaves to the writer), each returning an `ErrorEnvelope` naming the invariant, in `EncounterInvariants` beside `CharacterInvariants.cs`: (a) `0 <= wounds.current <= wounds.max`; (b) `combatants` non-empty implies `activeIndex < combatants.length` (empty with `activeIndex: 0` is legal); (c) `combatants[].id` unique within the document; (d) **no wound-derived state in `conditions[]`: `Lightly Wounded` and `Heavily Wounded` only, compared case-insensitively after trimming and whitespace-collapsing. `Stunned` and `Helpless` are legal free-text conditions (DECIDED, Matthew, 2026-10-02)**; (e) every `log[].ts` parses as an ISO-8601 UTC instant (`schema` leaves the encoding to the writer, `encounter.v1.schema.json` `log.ts`; AGENTS.md: UTC, ISO-8601 on the wire). Append-only and ordering of `log` are NOT enforced (no authority names either; the GM must be able to fix a line).
- **Migration is pure and shaped now.** `EncounterMigrations` is a copy of `CharacterMigrations.cs` (`Register(from, fn)` / `Migrate(doc, from, to)`), `EncounterSchemaValidator.CurrentVersion = 1`, nothing registered because v1 has no predecessor. Read path: `row.SchemaVersion < CurrentVersion` -> migrate -> re-validate against the current schema, rewritten on next save (`CharacterEndpoints.MigratedDocument`, line ~980, is the pattern). `SchemaVersion` on the row is denormalised from the document. **No discard path** for an un-migratable encounter: a migration that throws surfaces as an `encounter_migration_failed` `ErrorEnvelope` naming the version (never a 500, never a silent drop). The encounter and character counters never couple.
- **Unresolved reference is a state, not a crash (`api-surface.md:91-93`, `data-model.md:59-61`).** `GET` always returns `200`. A combatant whose character row is gone (or foreign) resolves to `{ status: "unresolved", missingId }` with its encounter-owned state untouched; its wound state is still derived because `wounds` lives here. Anything needing the referent (apply-damage that must reduce, any roll for it) returns a controlled `404 reference_unresolved` naming the id. A deleted character never blocks `DELETE /api/characters/{id}` and nothing is snapshotted.
- **Add-combatant is the only path that sets `wounds.max`.** `POST /api/encounters/{id}/combatants { ref, label?, count? }`: validate the ref (AD-11), derive `wounds.max` from the referent (character: current `W` through `Characteristics.CurrentCharacteristic`, as `CharacterStatBlockProjection` already assembles it; stat block: its `W`), set `wounds.current` = **the character's `state.wounds`** or, for a stat block, `W` (DECIDED, Matthew, 2026-10-02), `conditions: []`, `criticalValue: 0`, `notes: ""`. `count` 1-20 (default 1) adds that many slots; `count > 1` labels `"<label or referent name> A"`, `B`, ... Ids are server-minted `c<n>` with n the smallest unused positive integer. New slots append to the end of the turn list. A referent with `W == null` refuses `400 absent-characteristic` (AD-14) rather than inventing a maximum.
- **Apply-damage is the only path that derives wound arithmetic.** `POST /api/encounters/{id}/damage { combatantId, amount, location?, ignoreArmour? }`. **`amount` is RAW damage before reduction (DECIDED, Matthew, 2026-10-02):** the server reduces it with `Damage.DamageTaken`-equivalent (`WFRP.Rules/Derived/Damage.cs`) by the referent's Toughness Bonus and armour points at `location` (the armour-at-location function story 26 puts in `WFRP.Rules`; reuse, never a second implementation); `ignoreArmour: true` skips AP and **keeps TB**. `location` is the hit-location name the attack roll returned (`AttackHitDto.Location`) and is required unless `ignoreArmour` is true. New wounds = `max(0, current - reduced)`; the critical trigger is `CriticalHits.EvaluateCritical(reduced, woundsBefore)` (`CriticalHits.cs`): **strictly exceeds** remaining wounds, equal offers nothing, at 0 any further damage crits with CV = full damage clamped 1-10. On a critical the combatant's `criticalValue` is **set to the new CV, replacing any prior value** (each hit that crits restates it; the GM clears it to 0 by `PUT` after resolving or ignoring). Response carries the full working (below) and the refreshed encounter. **Dangling referent -> `404 reference_unresolved` naming the id; the GM edits wounds directly instead.** The server appends exactly one `source: "rolled"` log line describing the application.
- **Insanity Point offer.** On a critical the response carries `insanityPointOffered: 1` and `breakingPointOffered` via `InsanityPoints.IsBreakingPointOffered` (`InsanityPoints.cs:58-59`) from the character's `state.insanity` or the stat block's `IP` (`null` IP -> `null`, as story 26's Terror response does). **Offered, never applied** by the server. Accepting writes `state.insanity + 1` to the **character** document through the existing `PUT /api/characters/{id}` (re-fetch the document, change the one field, PUT it through its own schema + invariants; DECIDED, Matthew, 2026-10-02). A stat-block combatant has no sheet: the offer is shown and the GM records it in `notes`/log.
- **Fortune Points (offer, never apply).** For a **character** combatant the resolution carries `characterState: { fortune, fate, insanity }` read straight from the document (no arithmetic). The runner offers the four spends (`rules-engine.md:160`): re-roll one failed test, extra parry/dodge, extra `1d10` on Initiative (via `POST /api/roll { expression: "1d10" }`), extra half action. Choosing one writes `state.fortune - 1` (never below 0) to the character through `PUT /api/characters/{id}` and appends a log line; "re-roll" re-issues the last roll request. A **Restore Fortune** control writes `state.fortune = state.fate` (the daily recalculation, `rules-engine.md:160`; nothing else resets the pool). Stat-block combatants show no Fortune control. A character the caller cannot write (none today) disables it with the reason shown.
- **Derived wound state comes from `WFRP.Rules`.** A pure `WoundState.Classify(current, max)` returns `AtZero` (`current == 0 && max > 0`), else `Unhurt` (`current >= max`), else `HeavilyWounded` (`current <= 3`, `Combat.md:211`), else `LightlyWounded` (`Combat.md:210`). Every resolution carries it, resolved or not. It is never stored in the document (invariant d).
- **Rolls use the story 26 endpoints unchanged** (`/api/roll`, `/attack`, `/hit-location`, `/critical`, `/insanity`, `/fear`). Roll refs are `{ kind: "character", id }` / `{ kind: "statBlock", slug }` (`RollRef`, `RollEndpoints.cs:28`); the encounter's are `{ type, id|slug }`. The **server hands the client a ready `rollRef` per resolution**, so the client never maps one shape to the other. The story 26 private `ResolveAsync` (`RollEndpoints.cs:463`) is promoted to one shared resolver used by both groups; its behaviour does not change (story 26 tests stay green).
- **Resolution payload reuses existing projections (AD-12/AD-13).** Character -> `CharacterStatBlockProjection.Build` (same call `GET /api/characters/{id}/statblock` makes, `CharacterExportEndpoints.cs:27`); stat block -> the `StatBlockDetailDto` the bestiary detail returns, loaded with `IgnoreQueryFilters()` (`StatBlocksEndpoints.cs:45-60` builds it behind a filter-aware resolve; extract the include-and-map into a shared method rather than copying). Rows carry their source book so a disabled-book referent renders normally with an inline flag (`EXPERIENCE.md` "Disabled-book content"), never hidden.
- **Ownership:** every encounter endpoint is `OwnerId == caller` else `404` (not `403`: `AuthEndpoints.cs:30` precedent, `CharacterEndpoints` pattern). Group is `app.MapGroup("/api/encounters").RequireAuthorization()`; every state-changing route (`POST`, `PUT`, `DELETE`, `/combatants`, `/damage`) carries `AntiforgeryEndpointFilter`. `TypedResults` everywhere; request/response DTOs are API types, never `WFRP.Rules` records on the wire.
- **Frontend uses the one stat-block component** (AD-12): a combatant's disclosure renders `<StatBlock>` through the existing adapters (`StatBlockAdapter.ts`, `characterStatBlockAdapter.ts`). No second renderer, no client-side rule arithmetic beyond AD-13's named whitelist. Every response is Zod-validated (`api-client.ts` `apiGet`/`apiPost`); a shape mismatch is a named `ResponseShapeError`, never a blank screen.
- **Accessibility is the acceptance bar, not a pass** (WCAG AA both themes, axe-clean, `AGENTS.md`): full keyboard operation; every roll result and damage application announced in full, **including the working**, to one `aria-live="polite"` region; wound and critical state **never by colour alone** (numeric `current / max` always beside the bar, plus a text label and an icon per state); every disclosure a real button with `aria-expanded`, closed by default; no hex/`rgb()`/`hsl()` outside `tokens.css`; below tablet the runner shows a single-combatant focus view, never a squeezed table; any wide table scrolls inside its own `overflow-x: auto`.

**Ask First:**
1. **Wound-derived conditions. DECIDED (Matthew, 2026-10-02):** refuse only Lightly Wounded / Heavily Wounded; Stunned and Helpless are legal free-text conditions. This **edits two frozen-adjacent texts**: `data-model.md` §2.4 invariant four ("four" -> "two", with the reason) and the root `$comment` of `encounter.v1.schema.json`. The schema's validation behaviour does not change (the reversed case was already ACCEPTED by the file), so no `v2`; only comment text moves. `tools/contracts/test_encounter_document.py` must still pass untouched.
2. **Damage amount. DECIDED (Matthew, 2026-10-02):** raw before reduction; server reduces; dangling refuses.
3. **Character writes. DECIDED (Matthew, 2026-10-02):** fortune and accepted Insanity Points go through the existing `PUT /api/characters/{id}`; no new character endpoint. Accepted risk: whole-document last-write-wins if the sheet is open elsewhere.
4. **Starting wounds. DECIDED (Matthew, 2026-10-02):** sheet's `state.wounds`; stat block starts at `W`.
5. **Drafted, confirm:** `POST /api/encounters` takes `{ name }` only and builds an empty v1 document (`round: 1`, `activeIndex: 0`, `combatants: []`, `log: []`); combatants arrive only through `/combatants`. Alternative: accept a full document on create (an import path nothing asks for).
6. **Drafted, confirm:** log `source` is `rolled` for **every line the app writes** (roll results, applied damage, "Round N begins", Fortune spends) and `manual` for lines the GM types. The vocabulary is closed at two (`encounter.v1.schema.json` `log.source` `$comment`); `rolled` here means "app-authored", matching the mockup, which marks only manual lines.
7. **Drafted, confirm:** keep both `GET /api/characters/{id}/insanity/fear-test` (story 22) and `POST /api/roll/fear` (story 26). The runner uses `/api/roll/fear` because it also serves stat-block targets; retiring story 22's route is not this story's call (story 26 deferred it here; resolved as "keep").
8. **Drafted, confirm:** no rate limiter on the encounter or roll routes (`SPEC.md:137`, `stack.md:46`; unchanged from story 26).

**Never:**
- No automated turn resolution, initiative roll, action economy, or auto-applied roll result. No field for initiative, status, ended or archived (`encounter.v1.schema.json`: turn order IS array order).
- No soft-delete, tombstone or snapshot for a deleted referent, and no flag on a combatant recording that it is unresolved: unresolved is a runtime state of the read boundary (schema root `$comment`).
- No `encounter.v2.schema.json`, no edit to a validating keyword of `encounter.v1.schema.json`. No condition vocabulary or slug conditions (`ingestion.md` §3 defers them).
- No copy of a stat block, damage value or rule text into the encounter. No derived value persisted except `wounds.max`.
- No new character endpoint; no change to `/api/roll*` behaviour beyond extracting the shared ref resolver.
- No client-side wound floor, `criticalValue`, wound-state or armour arithmetic. Turn advance (index +1 with wrap and round +1) and reorder are bookkeeping the client performs and the writer's invariants police; they are not rule derivations.
- No `localStorage`/`sessionStorage` for encounter state; the server document is the truth and every response replaces local state.
- No Playwright flow added (`verification.md` §6 names one); component + API tests carry this story.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Create | `POST /api/encounters { name: "Ambush" }` | 201; row `SchemaVersion 1`; document `round 1`, `activeIndex 0`, empty `combatants`/`log` | empty/over-200 name -> 400 schema error |
| List | `GET /api/encounters` | caller's encounters only: `{ id, name, round, combatantCount, updatedUtc }`, newest first | other user's rows never appear |
| Add stat block x4 | `{ ref:{type:"statblock",slug:"bandits"}, label:"Bandit", count:4 }` | slots `c1..c4` labelled `Bandit A`..`Bandit D`; `wounds.max = W`, `current = W`; appended | unknown slug -> 400 `unresolved_reference` naming it and `ref` |
| Add disabled-book stat block | caller disabled the block's book | still added; resolution carries `disabledBookCode` | N/A |
| Add own character | `{ ref:{type:"character",id} }` | `max` = current `W`; `current` = sheet `state.wounds` (e.g. 9 of 14) | foreign/unknown id -> 400 `unresolved_reference` (AD-11), no existence leak beyond that |
| Add, `W` null | stat block with no Wounds | refused, nothing persisted | 400 `absent-characteristic` |
| Add, count 21 or 0 | `count: 21` | refused | 400 `invalid_count` |
| Ids after a drop | slots `c1,c3` exist; add one | new id `c2` (smallest unused) | N/A |
| Hit, no crit | max 12 current 12, raw 11, TB 3, AP 0 at Left Arm | reduced 8; wounds 4; `criticalOffered:false`; one `rolled` log line | N/A |
| Hit lands exactly on 0 | current 4, reduced 4 | wounds 0; `criticalOffered:false`, `criticalValue` unchanged | N/A |
| Hit exceeds wounds | current 4, reduced 8 | wounds 0; `criticalOffered:true`; CV 4 stored; `insanityPointOffered:1` | N/A |
| Hit while at 0 | current 0, reduced 5 | wounds 0; crit offered, CV 5 | N/A |
| Huge hit | current 0, reduced 14 | CV clamped 10 | N/A |
| Fully absorbed | raw 3, TB 3, AP 2 | reduced 0; wounds unchanged; no crit; still logged | N/A |
| `ignoreArmour` | raw 11, TB 3, AP 5, `ignoreArmour:true` | reduced 8 (TB kept, AP skipped); `location` optional | N/A |
| Missing location | `ignoreArmour` false, no `location` | refused | 400 `location_required` |
| Dangling referent | character deleted, then `/damage` | no change | 404 `reference_unresolved` naming the id |
| Dangling, GM edit | `PUT` changes `wounds.current` on that slot | 200; state kept; unresolved marker stays | N/A |
| Get after delete | `DELETE /api/characters/{id}` (succeeds), then `GET` encounter | 200; that resolution `status:"unresolved"` with `missingId`; `wounds`/`conditions`/`criticalValue` byte-identical to before; other combatants resolve; `woundState` still present | never a 500 |
| Quick roll for dangling | `POST /api/roll/attack` with that `rollRef`-equivalent | n/a (resolution has no `rollRef`); direct call -> 404 `reference_unresolved` | AD-3 envelope |
| Wounds above max | `PUT` with `current 13`, `max 12` | refused | 400 invariant (a) naming `combatants[i].wounds.current` |
| Active index out of range | 3 combatants, `activeIndex: 3` | refused | 400 invariant (b) |
| Empty list, index 0 | `combatants: []`, `activeIndex: 0` | accepted | N/A |
| Duplicate slot id | two slots `id:"c1"` differing elsewhere | refused | 400 invariant (c) |
| Derived condition | `conditions: [" heavily  WOUNDED "]` | refused | 400 invariant (d) |
| Circumstance conditions | `conditions: ["Stunned"]`, `["Helpless"]` | accepted | N/A |
| Bad timestamp | `log[0].ts: "yesterday"` | refused | 400 invariant (e) |
| Foreign ref via PUT | PUT adds `ref` to another user's character | refused, nothing persisted | 400 `unresolved_reference` (AD-11) |
| Cross-user access | user B `GET/PUT/DELETE` user A's encounter | 404 | N/A |
| Unauthenticated / no antiforgery | no cookie / no token on a write | 401 / 400 `invalid_antiforgery_token` | N/A |
| Unknown schemaVersion | `schemaVersion: 2` on write | refused by schema `const: 1` | 400 schema error |
| Stored v0-style row | row `SchemaVersion` below current with a registered test step | migrated on read, rewritten on next save | missing step -> `encounter_migration_failed`, never dropped |
| Wound state | (current,max): (12,12) (11,12) (3,12) (0,12) (3,3) (2,3) (0,0) | Unhurt, Lightly, Heavily, AtZero, Unhurt, Heavily, Unhurt | N/A |
| Fortune spend | PC with `fortune 2`, `fate 3` | `PUT` character -> `fortune 1`; log line; spend at 0 not offered | invariant `fortune <= fate` unaffected |
| Restore Fortune | `fortune 0`, `fate 3` | `fortune 3` | N/A |
| Accept Insanity Point | PC `insanity 5` | character `state.insanity 6`; breaking-point offer already shown by the damage response | N/A |
| Stat-block combatant, IP offer | crit on a stat block | offer shown, no character write control | N/A |
| Next turn at the end | `activeIndex` = last | `activeIndex 0`, `round` +1, `Round N begins` line | N/A |
| Drop the active/last slot | drop index equal to `activeIndex` and last | `activeIndex` wraps to 0 | invariant (b) passes |
| Manual log line | GM types text | appended `source:"manual"` with a UTC `ts`; marked as manual in the UI | empty text refused client-side and by schema |
| Keyboard | focus on page, press `n` | next turn; `r` roll, `d` apply damage, `w` edit wounds, `/` log entry | ignored while focus is in an input/textarea |
| Below tablet | viewport narrower than tablet | single-combatant focus view with prev/next | N/A |
| Colour-only guard | wounded and at-0 combatants | each shows `current / max`, a text label and an icon | axe + explicit test |

</frozen-after-approval>

## Code Map

- `data/schema/encounter.v1.schema.json` — the contract; copy into the API output like `character.v1/v2` (`src/WFRP.Api/WFRP.Api.csproj:30-32`). Edit `$comment` text only (Ask First 1).
- `src/WFRP.Api/Data/CharacterDocument.cs`, `AppDbContext.cs` — entity and `HasColumnType("jsonb")` / owner-cascade pattern to mirror for `EncounterDocument` (`Encounters` table, `Name` denormalised, `SchemaVersion`); EF migration `AddEncounterDocument` beside `20260918123224_AddCharacterDocument.cs` (AD-15: run as a deploy step, never on startup).
- `src/WFRP.Api/Characters/CharacterSchemaValidator.cs`, `CharacterInvariants.cs`, `CharacterReferenceValidator.cs`, `CharacterMigrations.cs` — copy shape into a new `src/WFRP.Api/Encounters/` folder. Lift the deepest-failing-node picker out of `CharacterSchemaValidator` if both validators would otherwise carry the same 40 lines.
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:100-248` — `MapGroup` + `Results<...>` + `AntiforgeryEndpointFilter` + `TryGetUserId` CRUD pattern; `MigratedDocument` (~980) read-path pattern.
- `src/WFRP.Api/Endpoints/Roll/RollEndpoints.cs:446-540` — `CombatProfile` / `ResolveAsync`; promote to a shared internal resolver (Boundaries). `:106-113` group registration precedent. `Program.cs:155-162` — add `app.MapEncounterEndpoints()`.
- `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs`, `SavedCharacterResolver.cs`; `Endpoints/Characters/CharacterExportEndpoints.cs:27`; `Endpoints/Rules/StatBlocksEndpoints.cs:45-72` — resolution payloads; extract the stat-block detail load so the encounter and the bestiary share it.
- `src/WFRP.Rules/Combat/CriticalHits.cs` (`EvaluateCritical`, `InsanityPointsGained`), `Derived/Damage.cs` (`DamageTaken`), `Insanity/InsanityPoints.cs:58-59`, the armour-at-location function story 26 added — reused as-is. New: `WFRP.Rules/Combat/WoundState.cs` (`Classify`) and a small `WoundsAfterDamage` composition if it keeps the handler arithmetic-free (AD-13).
- `tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs:31` — add `"Encounters"` to the TRUNCATE list. `Infrastructure/ApiFactory.cs`, `TestAuth.cs`, `Roll/RollEndpointsTests.cs:20-60` — factory, login seam and the scripted `IDieSource` precedent.
- `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs` — ownership / 404 / schema-refusal test shape to follow.
- `tools/contracts/test_encounter_document.py` — pins the schema's accepted-reversed cases; must stay green.
- Web: `src/WFRP.Web/src/App.tsx` (routes; `GoShortcuts` pattern and its typing-target guard), `lib/api-client.ts` (`apiGet`/`apiPut`/`apiPost`; **there is no `apiDelete`**, add it in the same shape), `lib/schemas.ts` (Zod), `features/stat-block/StatBlock.tsx` + `features/bestiary/StatBlockAdapter.ts` + `features/character-builder/characterStatBlockAdapter.ts`, `features/shared/RulesQueryBoundary.tsx`, `lib/usePageHeading.ts`, `styles/tokens.css`, `scripts/lint-tokens.mjs`, `test/renderWithProviders.tsx`, `features/careers/CareerGraphPanel.tsx:166` (existing `role="status"`).
- Mockup `…/mockups/key-encounter-runner.html` is the composition reference (row, offer panel, working block, focus view, log with `manual` marker); `EXPERIENCE.md` wins on conflict; `Sources/Style.md` wins on token values.

## Tasks & Acceptance

**Execution:**
- [ ] `WFRP.Rules` — `WoundState.Classify`, plus fixture-driven tests for the seven (current,max) pairs and for floor/critical composition (equal -> none, +1 -> CV 1, at 0 -> full damage, clamp 10); extend `tests/fixtures/derived-values.fixture.json` rather than re-transcribing
- [ ] `Data/EncounterDocument.cs`, `AppDbContext` DbSet + jsonb + owner FK cascade, EF migration `AddEncounterDocument`, `PostgresFixture` TRUNCATE
- [ ] `Encounters/EncounterSchemaValidator`, `EncounterReferenceValidator`, `EncounterInvariants` (five), `EncounterMigrations` (+ a test that registers a synthetic v1->v2 step to prove the chain, and that a missing step refuses), csproj copy of `encounter.v1.schema.json`
- [ ] Shared combatant resolver (extracted from `RollEndpoints.ResolveAsync`) and shared stat-block-detail load; story 26 tests unchanged and green
- [ ] `Endpoints/Encounters/EncounterEndpoints.cs` + DTOs — `POST`, `GET` list, `GET {id}`, `PUT {id}`, `DELETE {id}`, `POST {id}/combatants`, `POST {id}/damage`; resolution per combatant (`status`, `kind`, `name`, `rollRef`, `statBlock`, `disabledBookCode`, `characterState`, `woundState`, `missingId`); `Program.cs` mapping
- [ ] `data-model.md` §2.4 invariant four and `encounter.v1.schema.json` root `$comment` corrected per Ask First 1; `verification.md` §3 gains the encounter scenarios below; `.memlog.md` entry
- [ ] Web: `apiDelete`; Zod schemas; `features/encounters/` — `EncounterList`, `EncounterRunner`, `CombatantRow`, `AddCombatantPanel` (saved characters from `GET /api/characters`, stat blocks from the bestiary list with `q`), `RollPanel` + working view, `CriticalOffer`, `FortuneControl`, `EncounterLog`, `FocusView`; routes `/encounters`, `/encounters/:id`; Home nav link; a single serialised write queue so every response replaces local state
- [ ] Web tests (Vitest + Testing Library + vitest-axe): rows render `current / max` + label + icon; offer panel appears only on `criticalOffered`; unresolved row disables roll buttons with the reason shown and keeps wounds editable; keyboard `n`/`r`/`d`/`w`/`/` and the typing-target guard; live region receives the full working; focus view below tablet; axe in both themes; `lint-tokens` clean
- [ ] `tests/WFRP.Api.Tests/Encounters/EncounterEndpointsTests.cs` — every matrix row; the delete-then-load row asserts byte-identical encounter-owned state

**Acceptance Criteria:**
- Given a character referenced by an open encounter, when its owner deletes it, then `DELETE` succeeds, `GET` of the encounter returns `200` with that combatant `unresolved` carrying the id and its `wounds`, `conditions` and `criticalValue` byte-identical to before, and a damage application that needs the stat block returns a controlled `404` naming the id.
- Given damage exactly equal to a combatant's remaining wounds, then nothing is offered and the combatant sits at 0; given one more point, then CV 1 is offered, `criticalValue` is stored as 1, wounds stay 0, and an Insanity Point is offered but not applied.
- Given a combatant at 0, then any further damage after reduction offers a critical with CV = that damage clamped to 1-10.
- Given a user who sets a foreign private character as a combatant ref via `PUT`, then the write is refused and nothing persists (AD-11).
- Given `conditions: ["Stunned"]` or `["Helpless"]`, then accepted; given `["Heavily Wounded"]` in any casing or spacing, then refused.
- Given the encounter document after any sequence of operations, then it contains no stat block, damage value or rule text, and its only derived value is `wounds.max`.
- Given the runner, then every action in the matrix is reachable without a pointer; every roll and damage result, including its working, reaches the live region; no wound or critical state is conveyed by colour alone; axe reports no violations in both themes; below tablet only one combatant shows.
- `dotnet build WFRP.sln`, `dotnet test tests/WFRP.Rules.Tests`, `dotnet test tests/WFRP.Api.Tests` (Docker running for Postgres), `npm test` and `npm run build` in `src/WFRP.Web`, and `uv run tools/contracts/validate_contracts.py` plus `pytest -q` (the encounter contract test) all pass.

## Design Notes

**Why two server operations and a dumb `PUT`.** Everything the GM types (wounds, conditions, notes, labels, order, turn, round, log) is a value the writer only has to police, so one whole-document `PUT` covers it and the five invariants are the safety net. Only two things need rules: the starting maximum (needs the referent) and the damage arithmetic (needs TB, AP, the floor, the critical trigger). Making those server-only keeps AD-13 literal and means the client has nothing to drift.

**Write ordering.** The server document is authoritative; the client sends writes one at a time (TanStack mutation scope per encounter id) and replaces its local state with each response. Concurrent tabs are last-write-wins on a single GM's own document; `UpdatedUtc` concurrency is not added. `// ponytail:` mark it in the `PUT` handler: ceiling is one writer per encounter, upgrade is an `If-Match` on `UpdatedUtc`.

**`PUT` trusts `wounds.max`.** The add path derives it; a `PUT` may set any non-negative integer because it is the owner's own document and the GM must be able to correct a buffed creature. The invariant that matters (`current <= max`) is enforced. Not a security boundary.

**`rolled` means app-authored.** The schema's two-value vocabulary can't carry a third, and the mockup marks only the GM's lines. Keeping the meaning one-sided ("the GM typed this" vs "the app wrote this") preserves the schema's purpose: the app never claims a GM's note as its own result.

**Stunned and Helpless.** Recorded as ordinary conditions the GM sets from a critical effect's text. The app does not parse effect text into conditions; offering "add Stunned" from the effect line is a future affordance, not this story.

**Roll ref shapes.** `statblock` (encounter schema, lower) vs `statBlock` (roll wire, camel) differ and neither is wrong: one is a frozen stored shape, one a transient request. The per-resolution `rollRef` removes the mapping from the client entirely.

**Fear and Terror.** The runner exposes Fear and Terror as combatant-targeted quick rolls through `/api/roll/fear`; a terror failure shows the offered Insanity Point and breaking-point flag from the response and writes it only on acceptance (character) or not at all (stat block).

**Open (record, do not resolve here):** the DuelSimulator Sudden Death 1d10 shortcut (story 26 Design Notes) is unrelated to the runner, which rolls the book's Table 6-3 through `/api/roll/critical`; Ask First 5-8 are drafted defaults.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — clean; `ProjectStructureTests` still passes (WFRP.Rules gains no reference)
- `dotnet test tests/WFRP.Rules.Tests` — new `WoundState` / damage-composition cases pass
- `dotnet test tests/WFRP.Api.Tests` — full suite incl. `Encounters/` and the unchanged story 26 `Roll/` tests
- `cd src/WFRP.Web && npm test && npm run build` — Vitest, vitest-axe, `lint-tokens`, `tsc -b`
- `uv run tools/contracts/validate_contracts.py` and `pytest -q tools/contracts/test_encounter_document.py` — schema untouched in behaviour

**Manual:** Create an encounter, add a character and four bandits, apply 11 raw damage at Left Arm to one bandit and watch the working reach the live region; reduce another to exactly 0 then hit it again; delete the character in another tab and reload; drive a full round with the keyboard only; resize below tablet.

## Suggested Review Order

**Contract and invariants (where correctness lives)**
- `EncounterInvariants` against `data-model.md` §2.4: five checks, derived-condition list is exactly two.
- `EncounterReferenceValidator`: AD-11 on every write, including `PUT` adding a foreign ref.

**Derivations stay server-side**
- `WoundState.Classify` and the damage composition in `WFRP.Rules`; the `/damage` handler contains no arithmetic.
- Add-combatant: `wounds.max` derivation and starting `wounds.current`.

**Degrade, don't crash**
- Resolver: unresolved reference as a value; `GET` never 500s; delete-then-load test.

**Frontend**
- One `<StatBlock>` through the adapters; write queue replacing local state; live region content; colour-independent wound display; keyboard map and typing-target guard; focus view.

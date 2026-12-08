# Encounter redesign, slice 1 — v2 document, initiative, setting, Edit/Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Encounters become v2 documents with Edit/Run modes, a setup phase, server-rolled initiative (Ag + 1d10) sorted with a stable tie rule, GM-typed manual entries, and a per-user "Players roll their own initiative" setting — on the existing page layout.

**Architecture:** A new frozen `encounter.v2.schema.json`; v1 rows are deleted by a one-off script, not migrated. Initiative maths and ordering live in `WFRP.Rules/Combat/Initiative.cs`; the API applies them through dedicated routes (mode, start, set initiative, Fortune d10) that re-sort the document server-side; the whole-document PUT stays for everything else and its invariants police the order. The web runner gains a mode toggle, a setup step and manual entries but keeps today's layout (slice 2 replaces it).

**Tech Stack:** .NET 10 Minimal APIs, EF Core 10 + Npgsql, JsonSchema.Net, xUnit; React 19, TanStack Query 5, Zod 4, Vitest + RTL + vitest-axe; Python pytest contracts.

**Spec:** `docs/superpowers/specs/2026-12-08-encounter-manager-redesign-design.md`

## Global Constraints

- AD-6: `data/schema/encounter.v1.schema.json` is never edited. v2 is a new file; every key required, nulls for absence, `additionalProperties: false` at every depth.
- AD-13: initiative rolls, tie roll-offs and sorting happen on the server only. The client never sorts combatants or rolls dice.
- AD-15: the `AppUser` column is an EF migration run as a deploy step; the v1 delete is a separate SQL script run only after the user confirms each environment (local, Neon).
- Roll-like routes added here are **not** rate-limited (matches `Program.cs` DW-71).
- Every state-changing route carries `AntiforgeryEndpointFilter`, `RequireAuthorization` (via the group), owner scoping, `If-Match` optimistic concurrency like the existing encounter writes.
- AXE-clean, WCAG AA; every button in a `Tooltip`; `.btn`/`.icon-button`/`.pill` scheme; no hex outside `tokens.css`; manual entries never distinguished by colour alone (italic + "manual" tag).
- Copy (exact): setting label "Players roll their own initiative"; help "When on, player characters' initiative is left blank for you to type in. NPCs and monsters are always rolled."; button "Start round 1"; dialog title "Initiative for {label}?"; log line "{label} initiative: Ag {ag} + {d10} = {total}".
- Commands: API tests `dotnet test tests/WFRP.Api.Tests --filter <Name>` (needs Postgres fixture, as today); rules `dotnet test tests/WFRP.Rules.Tests --filter <Name>`; contracts `uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q`; web from `src/WFRP.Web`: `npx vitest run <path>`, full `npx vitest run`, `npm run build`.

## Review Focus

1. Two combatants roll the same initiative with the same Agility → one roll-off, order stable afterwards when a third is added. (Task 2 test `Insert_EqualInitiativeEqualAgility_RollOffThenStable`.)
2. GM edits the active combatant's initiative so it moves → the turn stays on that combatant (activeIndex follows the id). (Task 5 test `SetInitiative_ActiveCombatantMoves_TurnFollowsIt`.)
3. Entering Run mid-combat with a newly added PC while the setting is on and no value supplied → 400 `initiative_required` naming the combatant ids; nothing saved. (Task 5 test.)
4. A PUT that reorders combatants against initiative or leaves a null initiative in `combat` is refused, so the client can't bypass the server sort. (Task 3 test.)
5. A leftover v1 row before the delete script runs → GET returns `encounter_migration_failed`, never a 500. (Task 3 test.)

---

### Task 1: `encounter.v2.schema.json` and its contract tests

**Files:**
- Create: `data/schema/encounter.v2.schema.json`
- Create: `tools/contracts/test_encounter_document_v2.py`
- Modify: `src/WFRP.Api/WFRP.Api.csproj` (add the `<None Include=...encounter.v2.schema.json ...>` line beside v1's)

**Interfaces:**
- Produces: the v2 shape every later task writes. Root keys: `schemaVersion` (const 2), `name`, `mode` (enum `edit`,`run`), `phase` (enum `setup`,`combat`), `combatants`, `round` (int ≥ 1), `activeIndex` (int ≥ 0), `log` (as v1). Combatant keys: v1's seven plus `initiative` (`integer` 0–999 or `null`). `ref` is `oneOf` of v1's two shapes plus `{ "type": "manual" }` (closed, no other key).

- [ ] **Step 1: Write failing contract tests** in `test_encounter_document_v2.py`, reusing `conftest.py` helpers the way `test_encounter_document.py` does:
  - `test_minimal_v2_document_accepted` — `{schemaVersion:2,name:"A",mode:"edit",phase:"setup",combatants:[],round:1,activeIndex:0,log:[]}` accepts.
  - `test_v1_document_rejected` — same doc with `schemaVersion:1` and no mode/phase rejects.
  - `test_mode_and_phase_closed_enums` — `mode:"view"` and `phase:"ended"` reject.
  - `test_initiative_null_and_int_accepted` / `test_initiative_absent_rejected` / `test_initiative_negative_rejected` / `test_initiative_1000_rejected`.
  - `test_manual_ref_accepted` — `ref:{type:"manual"}`; `test_manual_ref_with_id_rejected` — `{type:"manual",id:"x"}` rejects.
  - `test_v1_file_untouched` — sha256 of `encounter.v1.schema.json` equals the value recorded in the test (compute once from the current file).
- [ ] **Step 2: Run** contracts command. Expected: FAIL (file missing).
- [ ] **Step 3: Write `encounter.v2.schema.json`.** Copy v1's structure and its `description`/`$comment` texts, updating only what changed; `$id` `https://gardenofmorr.local/schema/encounter.v2.schema.json`; root `$comment` states v2 adds stored initiative, mode, phase and manual entries (spec 2026-12-08), and that "order IS initiative order, kept by the server" replaces v1's "no initiative field" note. Add the csproj link.
- [ ] **Step 4: Run** contracts command. Expected: PASS (v1 tests still pass too).
- [ ] **Step 5: Commit** `feat(encounters): encounter.v2 schema with initiative, mode, phase, manual entries`.

### Task 2: Initiative rules in `WFRP.Rules`

**Files:**
- Create: `src/WFRP.Rules/Combat/Initiative.cs`
- Test: `tests/WFRP.Rules.Tests/InitiativeTests.cs`

**Interfaces:**
- Produces:
  - `public sealed record InitiativeEntry(int? Initiative, int? Agility);` — `Agility` null for manual entries.
  - `public static (int D10, int Total) Initiative.Roll(int agility, IDieSource dice)` — `Total = agility + D10`.
  - `public static int Initiative.InsertionIndex(IReadOnlyList<InitiativeEntry> ordered, InitiativeEntry entry, IDieSource dice)` — index at which `entry` goes in `ordered` (already sorted, not containing `entry`).

- [ ] **Step 1: Failing tests** (use `PresetDieSource` with queued d10 values):
  - `Roll_AddsD10ToAgility` — Ag 31, d10 7 → `(7, 38)`.
  - `Insert_HigherInitiativeGoesFirst` — ordered `[20,10]`, entry 15 → 1.
  - `Insert_NullInitiativeGoesLast` — ordered `[20,null]`, entry null → 2; entry 5 into `[20,null]` → 1.
  - `Insert_EqualInitiative_HigherAgilityFirst` — ordered `[(12,Ag30)]`, entry `(12,Ag40)` → 0; entry `(12,Ag20)` → 1.
  - `Insert_EqualInitiativeEqualAgility_RollOffThenStable` — ordered `[(12,Ag30)]`, entry `(12,Ag30)`, dice d10 `[3,8]` (entry rolls first: 3 vs 8) → 1; then inserting a third `(5,Ag10)` into the resulting two-entry list → 2 and consumes no dice.
  - `Insert_RollOffTieRerolls` — dice `[4,4,9,2]` → entry wins on the second pair → 0.
  - `Insert_ManualEntrySortsAfterEqualCombatants` — ordered `[(12,Ag30)]`, entry `(12,null)` → 1; and a combatant `(12,Ag30)` into `[(12,null)]` → 0.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Rules.Tests --filter InitiativeTests`. Expected: FAIL (type missing).
- [ ] **Step 3: Implement.** Walk `ordered`: skip while `ordered[i]` beats `entry`. "Beats" = higher initiative (null is lowest); on equal initiative, a non-null Agility beats a null; higher Agility beats lower; equal non-null Agility → roll-off (entry rolls d10, other rolls d10, re-roll both on equal; entry wins on higher). Equal initiative with both Agility null → existing entry beats (stable). No ambient randomness.
- [ ] **Step 4: Run** same filter. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rules): initiative roll and stable insertion with Agility tie-break and roll-off`.

### Task 3: API reads and writes v2 only

**Files:**
- Modify: `src/WFRP.Api/Encounters/EncounterSchemaValidator.cs` (`CurrentVersion = 2`, load v2 schema)
- Modify: `src/WFRP.Api/Encounters/EncounterInvariants.cs` (two new checks)
- Modify: `src/WFRP.Api/Encounters/EncounterReferenceValidator.cs` (`manual` refs: no key, nothing to resolve)
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs` (create, add-combatant, projection, `RollRefOf`/`MissingIdOf`/`ToRollRef`/`ToStoredRef` for `manual`)
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterEndpointsTests.cs` (move every built document to v2), `tests/WFRP.Api.Tests/Encounters/EncounterMigrationsTests.cs` (unchanged; must still pass)

**Interfaces:**
- Consumes: Task 1 schema.
- Produces:
  - Create builds `{schemaVersion:2,name,mode:"edit",phase:"setup",combatants:[],round:1,activeIndex:0,log:[]}`.
  - Add-combatant writes `initiative: null` on new real combatants. `AddCombatantRequest` gains `int? Initiative`; a `ref {type:"manual"}` request requires non-empty `Label` and non-null `Initiative` (0–999), ignores `Count`, writes `wounds {0,0}`, `conditions []`, `criticalValue 0`, `notes ""`, and inserts at `Initiative.InsertionIndex` (Agility null) keeping `activeIndex` on the same combatant id. Errors: `manual_label_required`, `manual_initiative_required` (400, field `label`/`initiative`).
  - `CombatantResolutionDto.Status` gains `"manual"` (all other fields null, `WoundState "Unhurt"`); the resolver is not called for manual slots.
  - Invariants (codes, field): `initiative_order` (`combatants[i].initiative`) when any adjacent pair has a later non-null initiative greater than an earlier one, or a non-null after a null; `initiative_missing` (`combatants[i].initiative`) when `phase == "combat"` and any combatant's initiative is null; manual entries always need a non-null initiative (`initiative_missing`).
  - A row with `SchemaVersion == 1` reads as `encounter_migration_failed` (no step registered — existing `DocumentGuards.TryRead` behaviour; assert it).

- [ ] **Step 1: Failing tests** (rename `Create_BuildsAnEmptyV1Document` → `Create_BuildsAnEmptyV2Document`, assert `schemaVersion 2`, `mode "edit"`, `phase "setup"`, `round 1`); add:
  - `AddManual_InsertsByInitiative_KeepsActiveTurn`
  - `AddManual_NoLabel_Is400` / `AddManual_NoInitiative_Is400`
  - `Get_ManualSlot_ResolvesAsManual`
  - `Put_InitiativeOutOfOrder_Is400` (code `initiative_order`)
  - `Put_NullInitiativeInCombat_Is400` (code `initiative_missing`)
  - `Get_V1Row_IsMigrationFailed` — insert an `EncounterDocument` row directly with `SchemaVersion = 1` and a valid v1 body; GET → 400 `encounter_migration_failed`.
  - Update the file's document builders/helpers so every existing test sends v2 bodies (add `mode`, `phase`, per-combatant `initiative`).
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Encounters"`. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list. Keep `Check()` order: schema → invariants. Manual slots skip `HeldRefs`/AD-11 resolution.
- [ ] **Step 4: Run** same filter, then the whole API suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): encounters read and write v2 documents with manual entries and initiative-order invariants`.

### Task 4: "Players roll their own initiative" setting (API)

**Files:**
- Modify: `src/WFRP.Api/Data/AppUser.cs` (`public bool PlayersRollInitiative { get; set; }`)
- Modify: `src/WFRP.Api/Data/AppDbContext.cs` (`HasDefaultValue(false)`)
- Create: `src/WFRP.Api/Migrations/<timestamp>_PlayersRollInitiative.cs` (+ Designer, snapshot) via `dotnet ef migrations add PlayersRollInitiative --project src/WFRP.Api`
- Modify: `src/WFRP.Api/Endpoints/Settings/SettingsEndpoints.cs`
- Test: `tests/WFRP.Api.Tests/Settings/SettingsEndpointsTests.cs`

**Interfaces:**
- Produces: `public record InitiativeSettingDto(bool PlayersRollInitiative);` `GET /api/settings/initiative` → 200 DTO; `PUT /api/settings/initiative` body `InitiativeSettingDto` → 204, antiforgery-filtered. Default false.

- [ ] **Step 1: Failing tests:** `InitiativeSetting_DefaultsToFalse`, `InitiativeSetting_PutThenGet_RoundTrips`, `InitiativeSetting_IsPerUser` (user B still false), `InitiativeSetting_PutWithoutAntiforgery_IsRefused` (mirror the books test's pattern).
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter SettingsEndpointsTests`. Expected: FAIL.
- [ ] **Step 3: Implement** column, migration, two routes in the existing `/api/settings` group.
- [ ] **Step 4: Run** same filter. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): per-user players-roll-their-own-initiative setting`.

### Task 5: Initiative and mode routes (API)

**Files:**
- Create: `src/WFRP.Api/Encounters/EncounterInitiative.cs` (pure `JsonObject` operations over a document, using `WFRP.Rules.Combat.Initiative`)
- Create: `src/WFRP.Api/Endpoints/Encounters/EncounterInitiativeEndpoints.cs` (`MapEncounterInitiativeEndpoints(this RouteGroupBuilder group)`, called from `MapEncounterEndpoints`)
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterInitiativeTests.cs`

**Interfaces:**
- Consumes: Task 2 `Initiative`, Task 3 v2 document, Task 4 `AppUser.PlayersRollInitiative`, `CombatantResolver.ResolveAsync` (for Agility: `profile.Characteristics.Ag`), `CharacterDocument.Kind` (`"npc"` → NPC; `"pc"` or null → PC).
- Produces (all `POST`/`PUT` under `/api/encounters/{id}`, antiforgery, `If-Match`, return `EncounterResponseDto`):
  - `POST /mode` body `{ mode: "edit"|"run", initiatives?: { [combatantId]: int } }`. To `edit`: sets mode only. To `run`: applies supplied `initiatives` first, then for each real combatant with null initiative rolls `Initiative.Roll` if it is a stat block, an NPC, or a PC while the owner's setting is off; inserts each by `InsertionIndex`; logs "{label} initiative: Ag {ag} + {d10} = {total}" (`source "rolled"`). If `phase == "combat"` and any real combatant is still null → 400 `initiative_required`, `field` = comma-joined combatant ids, nothing saved. In `setup`, nulls are allowed (GM types them during setup). An unresolved referent (deleted) or a missing Ag → not rolled, stays null (in `combat` this means `initiative_required`).
  - `POST /start` — `phase` must be `setup` (else 400 `already_started`); any real combatant with null initiative → 400 `initiative_required` (field = ids); sets `phase "combat"`, `round 1`, `activeIndex 0`, logs "Round 1 begins".
  - `PUT /combatants/{combatantId}/initiative` body `{ initiative: int }` (0–999, else 400 `invalid_initiative`) — removes the slot, re-inserts by `InsertionIndex`, `activeIndex` follows the active combatant's id. Allowed in both phases. 404 `combatant_not_found`.
  - `POST /combatants/{combatantId}/initiative/fortune` — combatant must be a resolved character with initiative non-null (else 400 `fortune_not_applicable`); rolls d10, adds to initiative, re-inserts, logs "{label} spends Fortune: +{d10} initiative ({old} → {new})". Does not change the character's Fortune count (the client already writes that via `writeCharacterState`).
  - All mutate through `EncounterInitiative` then the existing `Check()` and `DocumentGuards.SaveAsync`.

- [ ] **Step 1: Failing tests** (seeded `bandit` stat block Ag value from the fixture; PCs/NPCs built by the existing helper with a chosen Ag; deterministic dice by replacing `IDieSource` in `ApiFactory` services with a `PresetDieSource` — add an `ApiFactory` overload if none exists):
  - `EnterRun_Setup_RollsStatBlocksNpcsAndPcs_WhenSettingOff`
  - `EnterRun_Setup_LeavesPcNull_WhenSettingOn`
  - `EnterRun_LogsEachRoll` (exact copy)
  - `EnterRun_Combat_NewPcWithoutValue_Is400InitiativeRequired_NothingSaved`
  - `EnterRun_Combat_NewPcWithSuppliedValue_SlotsInWithoutMovingTurn`
  - `EnterEdit_ChangesOnlyMode` (round, activeIndex, wounds, initiative unchanged)
  - `Start_WithNullInitiative_Is400` / `Start_SetsCombatRound1Active0` / `Start_Twice_Is400AlreadyStarted`
  - `SetInitiative_ReSorts` / `SetInitiative_ActiveCombatantMoves_TurnFollowsIt` / `SetInitiative_OutOfRange_Is400`
  - `FortuneInitiative_AddsD10AndReSorts` / `FortuneInitiative_StatBlock_Is400`
  - `InitiativeRoutes_OtherUsersEncounter_Is404` / `InitiativeRoutes_StaleIfMatch_Is409`
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter EncounterInitiativeTests`. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list.
- [ ] **Step 4: Run** same filter and the full API suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): encounter mode, start, initiative and Fortune-initiative routes`.

### Task 6: One-off v1 delete script (not run)

**Files:**
- Create: `tools/ops/delete-v1-encounters.sql`

- [ ] **Step 1: Write the script:** a transaction that `SELECT count(*) FROM "Encounters" WHERE "SchemaVersion" = 1;` then `DELETE FROM "Encounters" WHERE "SchemaVersion" = 1;` then `COMMIT;`, with a header comment: irreversible; run only after the user confirms the environment; run before deploying this slice (a leftover v1 row makes the encounter list return `encounter_migration_failed`).
- [ ] **Step 2: Verify** against the local test database only (never Neon) inside `BEGIN; ... ROLLBACK;` that it parses and counts. Expected: a count, no error.
- [ ] **Step 3: Commit** `chore(ops): one-off script deleting v1 encounters`.
- [ ] **Step 4: STOP and ask the user** separately for local and for production before running it for real. Do not run it as part of this plan's execution without that yes.

### Task 7: Web schemas, ops and writer for v2

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/schemas.ts`
- Modify: `src/WFRP.Web/src/features/encounters/encounterOps.ts` (delete `moveCombatant`; `nextTurn` returns the doc unchanged when `phase === "setup"`)
- Modify: `src/WFRP.Web/src/features/encounters/useEncounter.ts`
- Test: `src/WFRP.Web/src/features/encounters/encounterOps.test.ts`, `src/WFRP.Web/src/features/encounters/useEncounter.test.ts` (create if absent)

**Interfaces:**
- Consumes: Task 3 and Task 5 wire shapes.
- Produces:
  - `combatantRefSchema` adds `z.object({ type: z.literal('manual') })`; `combatantSchema` adds `initiative: z.number().int().nullable()`; `encounterDocumentSchema` has `schemaVersion: z.literal(2)`, `mode: z.enum(['edit','run'])`, `phase: z.enum(['setup','combat'])`; `resolutionSchema.status` adds `'manual'`.
  - `useEncounterWriter` adds `setMode(mode: 'edit'|'run', initiatives?: Record<string, number>)`, `start()`, `setInitiative(combatantId: string, initiative: number)`, `fortuneInitiative(combatantId: string)`, `addManual(label: string, initiative: number)` (POST `/combatants` with `ref {type:'manual'}`). Each queued through the existing serialised mutation with `ifMatch: current.version`, returning `EncounterResponse`. `setMode` rejects with an `ApiError` whose body code `initiative_required` the runner reads.

- [ ] **Step 1: Failing tests:** `nextTurn` no-op in setup; schema parses a v2 fixture with a manual slot and rejects `schemaVersion: 1`; `setMode('run', {c3: 14})` sends the body and `If-Match`.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/encounterOps.test.ts src/features/encounters/useEncounter.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Remove every `moveCombatant` use (CombatantRow's Move up/down buttons go: initiative now owns order).
- [ ] **Step 4: Run** the same, then `npx vitest run src/features/encounters`. Fix fixtures in existing encounter tests to v2. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): v2 encounter schemas and initiative/mode writer calls`.

### Task 8: Settings page checkbox

**Files:**
- Modify: `src/WFRP.Web/src/features/settings/BookSettings.tsx` (second fieldset below the books)
- Test: `src/WFRP.Web/src/features/settings/BookSettings.test.tsx`

**Interfaces:**
- Consumes: Task 4 routes.

- [ ] **Step 1: Failing tests:** checkbox labelled "Players roll their own initiative" reflects GET; ticking PUTs `{ playersRollInitiative: true }`; help text present (exact copy); axe clean.
- [ ] **Step 2: Run** `npx vitest run src/features/settings`. Expected: FAIL.
- [ ] **Step 3: Implement** with its own `useQuery(['settings','initiative'])` and mutation (invalidate only that key), disabled while pending, same pattern as books.
- [ ] **Step 4: Run** same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): players-roll-their-own-initiative setting`.

### Task 9: Runner — Edit/Run toggle, setup step, manual entries

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx`
- Modify: `src/WFRP.Web/src/features/encounters/CombatantRow.tsx` (initiative shown; editable number input in setup, and in combat too per spec; manual slot rendering)
- Create: `src/WFRP.Web/src/features/encounters/ManualEntryForm.tsx`
- Create: `src/WFRP.Web/src/features/encounters/InitiativeDialog.tsx`
- Modify: `src/WFRP.Web/src/features/encounters/RollPanel.tsx` (Fortune "Extra 1d10 on Initiative" → `fortuneInitiative`)
- Test: `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`

**Interfaces:**
- Consumes: Task 7 writer calls and schemas.
- Behaviour (spec "Edit mode" / "Initiative"):
  - Two `.btn` toggles beside the h1, "Edit" and "Run", `aria-pressed` on the current `mode`; clicking the other calls `setMode`.
  - `mode === "edit"`: shows name edit (existing PUT of `name`), `AddCombatantPanel`, drop buttons. Hides Next turn, RollPanel, damage form, keyboard shortcuts n/r/d.
  - `mode === "run"`: hides `AddCombatantPanel` and rename. In `phase "setup"`: each row shows a labelled number input "Initiative for {label}" (commit on blur/Enter via `setInitiative`), the list re-renders in server order, `ManualEntryForm` (label + initiative, "Add entry"), and **Start round 1** (calls `start`; disabled while any non-manual initiative is null, with a status line naming who). Next turn hidden. In `phase "combat"`: today's run UI, initiative number shown on each row (still editable), `ManualEntryForm` available.
  - Entering Run gets 400 `initiative_required` → `InitiativeDialog` (`<dialog>`, title "Initiative for {label}?", one number input per named combatant, "Set and run") → `setMode('run', values)`.
  - Manual rows: label, initiative, notes, drop; italic, shaded with an existing token, visible "manual" tag; no wounds/roll/stat block.
- [ ] **Step 1: Failing tests:** toggle shows correct controls per mode; setup row input calls `PUT .../initiative`; Start disabled with a null and enabled when all set; `initiative_required` opens the dialog and retries with values; manual entry add posts `{ref:{type:'manual'},label,initiative}`; manual row has the "manual" tag; Fortune extra-initiative posts the fortune route; axe clean in edit, setup and combat.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/EncounterRunner.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** full `npx vitest run` and `npm run build`; API suite once more. Expected: PASS, build clean.
- [ ] **Step 5: Commit** `feat(web): encounter Edit/Run modes, initiative setup and manual entries`.

---

## Slices 2–4 (outline; each gets its own plan after slice 1 merges)

- **Slice 2 — Run layout:** left initiative list component (red bar, active bar + `aria-current`, blue selection ring, manual styling, "+ Add entry…"), compact `StatBlock` presentation (AD-12) in the middle with ⌖ `icon-button` → hit-location `<dialog>` (server adds `hitLocationTableCode` to the resolution; table via existing tables route, AP from resolution), bottom docked log bar with collapse/expand (`aria-expanded`), red wound readouts, narrow-screen dropdown. Removes per-row stat-block disclosures.
- **Slice 3 — Click-to-roll:** `WFRP.Rules` aim/charge/called-shot modifiers and fixed location; `AttackRequest` gains `Aim`, `Charge`, `CalledShot`, `CalledLocation`; new skill-test route over `SkillTest.Test` (no rate limit); Skill test and Attack dialogs; Apply damage confirm; Fortune re-roll repeats last request; RollPanel and the damage form removed.
- **Slice 4 — Add-combatants dialog (option A):** tabs Characters/NPCs/Bestiary, search, preview pane, "Adding" basket with copy counts, one "Add N" commit; replaces `AddCombatantPanel`; server batch add stays reference-validated (AD-11).

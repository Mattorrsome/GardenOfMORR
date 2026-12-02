# UX audit batch 5 — Encounters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Encounters list mirrors the NPC/Character lists with a visible blank-name warning, and manual damage picks a hit location from the combatant's own table, checked by the server.

**Architecture:** The API adds `HitLocations` to each `CombatantResolutionDto` (from the combatant's hit-location mechanics table, same source as the roll endpoint) and rejects unknown locations on apply-damage. The runner turns the free-text location into a `<select>`; the list page becomes a SavedList-style table.

**Tech Stack:** .NET 10 Minimal API + EF Core (xUnit, Postgres fixture), React 19, Zod 4, Vitest + RTL.

**Spec:** `docs/superpowers/specs/2026-12-02-ux-audit-batch-5-encounters-design.md`

## Global Constraints

- AD-3 error envelope (`ErrorEnvelope(code, message, field)`), `TypedResults`; AD-13: no damage maths change.
- New error: 400 `unknown_location`, message `"{location} is not a hit location for {label}."`, field `location`.
- Copy: "Name the encounter first."; "Pick a location…" (first, empty option); "Pick a hit location, or tick Ignore armour."
- Warnings: ⚠ + words, `role="status"`, always mounted (shared `NoMatchStatus` from `features/shared/RulesListPage.tsx`).
- AXE-clean, WCAG AA; every button/icon in a `Tooltip`; `.btn`/`.icon-button`/`control-h`; no bare `min-h-11` in `src/features`; no hex outside `tokens.css`.
- Commands: API tests `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Encounter"` (Postgres fixture); web from `src/WFRP.Web`: `npx vitest run <path>`, full `npx vitest run` (baseline 708), `npm run build`.

## Review Focus

1. Location with different case/whitespace from the table ("body ", "left leg") — server accepts it (case-insensitive, trimmed) and records the table's spelling. (Task 1 test.)
2. `ignoreArmour: true` with a bogus location still succeeds (location ignored). (Task 1 test.)
3. Attack-roll "Apply damage" from the RollPanel (location from the roll) still works unchanged. (Task 2: existing RollPanel damage test stays green.)
4. Switching the selected combatant resets the select to "Pick a location…" (a previous creature's "Wings" must not carry to a character). (Task 2 test.)
5. Phone width: encounters table never scrolls sideways (hide Combatants below `sm`). (Task 3 class assertion.)

---

### Task 1: API — `hitLocations` + `unknown_location`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs` (`CombatantResolutionDto` ~L40, resolution build ~L470-495, apply-damage validation ~L375-410)
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterEndpointsTests.cs`

**Interfaces:**
- Produces: `CombatantResolutionDto(... , IReadOnlyList<string>? HitLocations)` (append as last parameter) → JSON `hitLocations`. Values: distinct `RandomTableEntry.Result` of `MechanicsTables.EntriesAsync(db, profile.HitLocationTableCode, null, ct)` in roll order; `null` when unresolved.
- Apply-damage: when `!IgnoreArmour`, match `request.Location.Trim()` case-insensitively against that combatant's table results; no match → 400 `unknown_location`; match → use the table's spelling for armour lookup and the stored/returned `location`.

- [ ] **Step 1: Failing tests:**
  - `Get_CharacterCombatant_HasHitLocations` — `hitLocations` equals `["Head","Right Arm","Left Arm","Body","Right Leg","Left Leg"]` (assert against what table `OWB:AP-1` holds; read the seed if the order differs and pin the seed's order).
  - `Get_StatBlockCombatant_HasItsOwnHitLocations` — a stat-block combatant whose table differs (pick a seeded winged creature, e.g. one whose `hitLocationTableCode` ≠ `OWB:AP-1`) returns that table's results.
  - `Damage_UnknownLocation_Is400` — `location = "bdy"` → 400, code `unknown_location`, field `location`.
  - `Damage_LocationIsCaseAndSpaceInsensitive` — `location = " body "` → 200, response `location == "Body"`.
  - `Damage_IgnoreArmour_IgnoresBogusLocation` — `ignoreArmour = true, location = "bdy"` → 200.
- [ ] **Step 2:** Run filter `Encounter` — new tests FAIL.
- [ ] **Step 3:** Implement per Interfaces (one lookup per combatant; reuse `MechanicsTables.EntriesAsync`).
- [ ] **Step 4:** Run the Encounter tests — PASS; then `dotnet test tests/WFRP.Api.Tests` once.
- [ ] **Step 5:** Commit `feat(api): combatant hit locations on encounters; reject unknown damage locations`.

### Task 2: Runner — hit-location select

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/schemas.ts` (`resolutionSchema` ~L51: add `hitLocations: z.array(z.string()).nullable()`)
- Modify: `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx` (apply-damage form ~L268-300)
- Test: the runner's existing test file (find it under `src/WFRP.Web/tests/encounters/` or beside the component); update fixtures to include `hitLocations`.

**Interfaces:**
- Consumes: `resolution.hitLocations: string[] | null` from Task 1.

- [ ] **Step 1: Failing tests:**
  - select labelled "Hit location" lists "Pick a location…" then the selected combatant's `hitLocations`.
  - submit with "Pick a location…" and Ignore armour unticked → no POST; status text "Pick a hit location, or tick Ignore armour."; select focused.
  - pick "Body", amount 7, submit → POST body `location: "Body"`.
  - tick Ignore armour → select disabled; submit sends `location: null, ignoreArmour: true`.
  - select another combatant → select back to "Pick a location…" and lists the new combatant's locations (Review Focus 4).
  - axe clean.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Replace the text input with the `<select>`; keep the existing `location` state (empty string = none); reset it when `selectedId` changes; warning via `NoMatchStatus` in the form, cleared on change. If `hitLocations` is null, render the select with only "Pick a location…" (Ignore armour still works).
- [ ] **Step 4:** Run runner tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `feat(web): hit location is a list of the combatant's own locations`.

### Task 3: Encounters list — table + blank-name warning

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/EncounterList.tsx`
- Test: the list's existing test file (find it; same folder convention as Task 2)

**Interfaces:**
- Reuse from `features/library/SavedList.tsx`: table/th/td classes, `EditIcon`/`DeleteIcon` (`features/shared/icons`), `.icon-button`, `ConfirmDialog` usage and copy shape.

- [ ] **Step 1: Failing tests:**
  - submit with "" or "   " → no POST; status "Name the encounter first."; input focused; typing clears the status.
  - rows render as a table: columnheaders "Name", "Round", "Combatants"; Name cell is a link to `/encounters/{id}`.
  - each row has link "Edit {name}" (href `/encounters/{id}`) and button "Delete {name}"; Delete opens dialog "Delete {name}? This can't be undone." and confirm calls DELETE with If-Match.
  - the Combatants header/cells carry `hidden sm:table-cell` (Review Focus 5).
  - every button has a tooltip (`expectEveryButtonHasTooltip` helper); axe clean.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement: label row (`flex control-h items-center gap-2`: label + `NoMatchStatus`), then `flex gap-2` row with input (`flex-1 min-w-0`, input classes as RulesListPage's search) + Tooltip-wrapped "New encounter" `.btn btn-primary` (no `ml-2`); table per SavedList.
- [ ] **Step 4:** Run list tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `feat(web): encounters list matches the NPC/Character lists; blank name warns`.

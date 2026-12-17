# Encounter run screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the encounter screen as a table-side combat tracker: header line with End combat, own round line, turn-order bar with inline Add entry, Add combatants dialog (slice 4), compact rollable profile with on-demand descriptions, icon-button dialogs for rolls and damage, and a dark compact log.

**Architecture:** Slice 4's batch-add route and dialog land first, unchanged. Two small server additions follow (`POST /api/encounters/{id}/end`; Unarmed damage + natural-weapon flag on the combatant resolution). The client then reworks the existing encounter components in place; the profile reuses `StatBlock variant="compact"` with optional interactive props, so the PNG export render is untouched.

**Tech Stack:** .NET 10 Minimal APIs, xUnit + Postgres fixture; React 19, TanStack Query 5, Zod 4, Tailwind 4, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-11-encounter-run-screen-design.md` (mockup: `docs/superpowers/specs/2026-12-11-encounter-run-screen-mockup.html`; damage icon option B in `2026-12-11-encounter-damage-icons.html`).

## Global Constraints

- AD-1, AD-10, AD-11, AD-12, AD-13 per `AGENTS.md`. One stat-block component; no client rule maths; End combat's reset and the Unarmed figure are server-side.
- `StatBlock variant="compact"` with **no** new props must render exactly as today (PNG export unchanged): existing `StatBlock.test.tsx` compact tests and `CharacterPrint`/`BestiaryPrint` tests stay green untouched.
- Tokens only (no hex/rgb outside `tokens.css`; `npm run lint-tokens`). AXE-clean, WCAG AA. Every icon button: accessible name + `Tooltip`; `.btn`/`.icon-button` scheme (`button-scheme.test.ts`). Every disclosure a real `<button>` with `aria-expanded`.
- All dialogs are `<dialog>` + `showModal()`, labelled by their heading; Escape/Cancel close and return focus to the trigger (follow `HitLocationDialog.tsx`).
- Copy (exact): End combat confirm text "End combat? Wounds, initiative and conditions reset for everyone." buttons "End combat" / "Cancel"; log line `Combat ended after round N. Combatants reset.`; hit-location dialog heading "Hit locations"; describe-all names "Describe all talents and special rules" / "Hide all descriptions"; icon names "Roll dice", "Roll damage", "Hit locations", "Edit wounds"; turn-order heading "Turn order"; add-entry button "+ Add entry"; add-combatants trigger and dialog copy exactly as the slice-4 plan.
- Shortcut tooltips: "Next turn (n)", "Roll damage (d)", "Edit wounds (w)", "Add to log (/)"; `r` focuses the first roll target in the card.
- Slice-4 plan `docs/superpowers/plans/2026-12-08-encounter-redesign-slice4.md`: its Global Constraints apply to Tasks 1–3 **except** the one limiting `EncounterRunner.tsx` changes; its preview uses `<StatBlock data={…} variant="compact" />` with no handlers.
- Runs: API `dotnet test tests/WFRP.Api.Tests --filter "<filter>"`; web from `src/WFRP.Web`: `npx vitest run <path>` (per directory; never the whole suite in one go), `npx tsc -b`, `npm run lint-tokens`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **End combat on a combatant at 0 or below wounds / with conditions and a critical.** Expected: back to full wounds, no conditions, critical 0, initiative null. Test: Task 4 `End_ResetsEveryCombatant_KeepsLabelsNotesLog`.
2. **End combat pressed twice (double click / two tabs).** Expected: second call refused `not_in_combat`, nothing changes. Test: Task 4 `End_OutsideCombat_Is400NotInCombat`.
3. **A creature with a bite and a sword.** Expected: no Unarmed row. Test: Task 5 `Resolution_NaturalWeapon_SuppressesUnarmed`.
4. **Typing a letter or 999 in Add entry's initiative.** Expected: nothing sent, inline message, focus stays. Test: Task 8 `add entry rejects non-whole or out-of-range initiative`.
5. **Shortcut keys while a dialog is open or while typing in the log box.** Expected: ignored. Test: Task 9 `shortcuts are ignored inside a dialog and while typing`.

---

### Task 1: Batch add-combatants route (API)

Execute slice-4 plan **Task 1** exactly as written (files, tests, commit).

### Task 2: `AddCombatantsDialog` component

Execute slice-4 plan **Task 2** exactly as written, with one change: the preview is `<StatBlock data={…} variant="compact" />`.

### Task 3: Writer call and dialog wired in

Execute slice-4 plan **Task 3** exactly as written (writer `addCombatants`, runner swaps `AddCombatantPanel` for `AddCombatantsDialog`, old panel deleted). Task 8 moves the trigger under the turn-order bar.

### Task 4: `POST /api/encounters/{id}/end`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterInitiativeEndpoints.cs` (route + `EndAsync` via `MutateAsync`)
- Modify: `src/WFRP.Api/Encounters/EncounterInitiative.cs` (`public static void End(JsonObject document)`)
- Modify: `src/WFRP.Web/src/features/encounters/useEncounter.ts` (`end: () => post('/end', undefined)`)
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterInitiativeTests.cs`

**Interfaces:** Produces writer `end(): Promise<…>` (same shape as `start`).

- [x] **Step 1: Failing tests**
```csharp
End_ResetsEveryCombatant_KeepsLabelsNotesLog()
// run+combat, round 3; combatant A wounds 0/12, conditions ["Prone"], criticalValue 4, initiative 41, notes "x"
// after POST /end: mode "edit", phase "setup", round 1 (schema minimum; a new encounter's value), activeIndex 0;
// A: wounds {12,12}, conditions [], criticalValue 0, initiative null, label/notes/ref unchanged;
// log keeps old lines and ends with text "Combat ended after round 3. Combatants reset."
End_OutsideCombat_Is400NotInCombat()      // edit mode, and run+setup: 400 code "not_in_combat", document unchanged
End_OtherUsersEncounter_Is404()
End_StaleIfMatch_Is409()                   // same version check as /start (InitiativeRoutes_StaleIfMatch_Is409 pattern)
```
- [x] **Step 2:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~EncounterInitiativeTests"` — FAIL.
- [x] **Step 3: Implement.** `EndAsync`: refuse unless `mode == "run" && phase == "combat"` with `ErrorEnvelope("not_in_combat", "Combat isn't running.", "phase")`; else `EncounterInitiative.End(document)` (reset per test; log through the existing private `Log(document, text, "rolled")`). Map with `AntiforgeryEndpointFilter`.
- [x] **Step 4:** same filter — PASS.
- [x] **Step 5: Commit** `feat(api): end combat resets the encounter for a rematch`

### Task 5: Unarmed on the combatant resolution

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs` (`CombatantResolutionDto` + `int? UnarmedDamage = null, bool HasNaturalWeapon = false`; fill where resolutions are built)
- Modify: `src/WFRP.Web/src/features/encounters/schemas.ts` (resolution schema: `unarmedDamage: z.number().nullable().optional()`, `hasNaturalWeapon: z.boolean().optional()`)
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterEndpointsTests.cs`

**Interfaces:** Produces `resolution.unarmedDamage` (= `AttackDamage.UnarmedDamage(SB)`, null when SB unknown) and `resolution.hasNaturalWeapon` (any profile weapon with `Natural`), for bestiary, saved NPC and PC combatants.

- [x] **Step 1: Failing tests**
```csharp
Resolution_Character_UnarmedDamageIsSbMinus4()   // PC with SB 3 -> UnarmedDamage -1, HasNaturalWeapon false
Resolution_NaturalWeapon_SuppressesUnarmed()     // bestiary entry with a Natural weapon (e.g. a bite) plus another weapon -> HasNaturalWeapon true
Resolution_UnresolvedOrManual_UnarmedNull()
```
- [x] **Step 2:** filter `EncounterEndpointsTests` — FAIL. **Step 3:** implement from the `CombatProfile` the resolver already builds (`CombatWeapon.Natural`, SB). **Step 4:** PASS.
- [x] **Step 5: Commit** `feat(api): unarmed damage and natural-weapon flag on combatant resolution`

### Task 6: Interactive compact card

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/CompactCard.tsx`, `StatBlock.tsx` (pass-through), `types.ts`
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`

**Interfaces:** Produces on `StatBlockProps` (compact only; all optional):
```ts
onSkillClick?, onWeaponClick?            // existing full-variant types, reused
unarmed?: { characteristic: number | null; damage: number } | null   // appended to Weapons as "Unarmed (WS n, Dmg d)", clickable via onWeaponClick({ weaponSlug: null, name: 'Unarmed', melee: true })
openDescriptions?: ReadonlySet<string>   // keys "talent:{slug}" / "rule:{name}"
onToggleDescription?: (key: string) => void
onToggleAll?: () => void                 // renders the scroll icon button on the identity line
headerAction?: ReactNode                 // right-aligned on the name line (Hit locations)
```
- [x] **Step 1: Failing tests** (RTL, by role):
```ts
'compact without interactive props renders exactly as before'   // snapshot of an existing fixture's text + no buttons
'skill and weapon names are buttons that call the handlers'
'Unarmed appears last in Weapons and calls onWeaponClick with weaponSlug null'
'a talent name click calls onToggleDescription("talent:rover")'
'an open talent leaves the comma list and shows "Rover: description" on its own line'
'special rules show names only until opened'
'describe-all button shows ExpandScrollIcon when none open, CollapseScrollIcon when all open, with the exact names'
'headerAction renders on the name line'
'axe-clean with interactive props'
```
- [x] **Step 2:** `npx vitest run src/features/stat-block` — FAIL. **Step 3:** implement (talent/rule name buttons carry `aria-expanded`; describe-all `aria-pressed`). **Step 4:** PASS + `src/features/bestiary` and `tests/character-builder` still green.
- [x] **Step 5: Commit** `feat(web): compact card rolls, unarmed and on-demand descriptions`

### Task 7: Icons and the two roll dialogs; hit-location heading

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/icons.tsx` (`RawDamageIcon` = mockup option B: drop `fill-blood stroke-blood-dark` with a `parchment-light` minus; `AnatomyIcon` = standing figure), `icons.test.tsx`
- Create: `src/WFRP.Web/src/features/encounters/RollDiceDialog.tsx` (wraps `OtherRolls` minus its Unarmed button), `RawDamageDialog.tsx` (wraps `RawDamageForm`; closes on a successful apply)
- Modify: `OtherRolls.tsx` (drop `onUnarmed` + button), `HitLocationDialog.tsx` (heading "Hit locations")
- Test: `RollDiceDialog.test.tsx`, `RawDamageDialog.test.tsx`, `HitLocationDialog.test.tsx`, `OtherRolls.test.tsx`

- [x] **Step 1: Failing tests:** dialogs open as modal labelled "Roll dice" / "Roll damage"; Escape returns focus to trigger; Fear/Terror/expression still post as before; raw damage apply closes the dialog and a refusal keeps it open with the message; hit-location heading text is exactly "Hit locations"; icons `aria-hidden`.
- [x] **Step 2:** `npx vitest run src/features/encounters src/features/shared` — FAIL. **Step 3:** implement. **Step 4:** PASS.
- [x] **Step 5: Commit** `feat(web): roll dice and roll damage dialogs, new icons`

### Task 8: Turn-order bar, Add entry, combatant column

**Files:**
- Modify: `InitiativeList.tsx` (bar styling: `bg-slab border-2 border-table-rule`, heading "Turn order" on `bg-table-header-bg`; whole-row selection; delete the ✎ manual toggle; Edit-only "+ Add entry" → inline row [initiative][name][✓][✕]), delete `ManualEntryForm.tsx`
- Modify: `CombatantPanel.tsx` (compact card with Task 6 props, Unarmed from `resolution.unarmedDamage` unless `hasNaturalWeapon`; `headerAction` = Hit locations icon button; `Wounds n / m` + ✎ inline number edit (Enter saves absolute value, Esc cancels); icon row: Roll dice, Roll damage; open descriptions reset on combatant change; Last roll, Fortune, conditions, notes, critical offer, Remove keep today's order below)
- Modify: `EncounterRunner.tsx` (Add combatants trigger under the turn-order bar in Edit; drop `OtherRolls`/`RawDamageForm` inline blocks in favour of the dialogs)
- Test: `InitiativeList.test.tsx`, `CombatantPanel.test.tsx`, `EncounterRunner.test.tsx`

- [x] **Step 1: Failing tests:**
```ts
'clicking anywhere on a turn row selects it'
'no manual-entry toggle in the turn order; clicking a manual entry opens no add UI'
'+ Add entry shows an inline row, focus in Initiative; Enter adds via addManual; Esc cancels'
'add entry rejects non-whole or out-of-range initiative'          // "x", "-1", "1000" -> no call, message
'+ Add entry exists only in Edit'
'Add combatants… sits after the turn-order bar in Edit'
'profile is the compact card; clicking a skill opens the Skill test dialog'
'Unarmed row opens the Attack dialog; absent when hasNaturalWeapon'
'Edit wounds ✎ swaps to an input; Enter saves 7; Esc restores'
'Roll dice and Roll damage icon buttons open their dialogs'
'Hit locations button is on the card name line and opens the dialog'
'open descriptions reset when another combatant is selected'
```
- [x] **Step 2:** `npx vitest run src/features/encounters` — FAIL. **Step 3:** implement. **Step 4:** PASS; `npx tsc -b`; `npm run lint-tokens`.
- [x] **Step 5: Commit** `feat(web): turn-order bar, inline add entry, compact rollable profile`

### Task 9: Header line, round line, End combat, shortcuts

**Files:**
- Modify: `EncounterRunner.tsx` (header row: name, Edit, Run, spacer, End combat; round line `Round N · Active turn: X` + Next turn on its own line, setup text/Start round 1 unchanged; Keys `<p>` removed; shortcuts rewired: `d` opens Roll damage, `w` opens the wounds edit, `/` opens and focuses the log box; tooltips per Global Constraints)
- Create: `EndCombatDialog.tsx` (confirm, exact copy; calls `writer.end()`)
- Test: `EncounterRunner.test.tsx`, `EndCombatDialog.test.tsx`

- [x] **Step 1: Failing tests:**
```ts
'End combat is on the header line, enabled only in run+combat'
'End combat confirms with the exact text; confirm calls end(); Cancel does nothing'
'round line reads "Round 2 · Active turn: Bandit A" with Next turn'
'no Keys line'
'n advances, d opens Roll damage, w opens the wounds edit, / opens the log box focused'
'shortcuts are ignored inside a dialog and while typing'
'button tooltips name their shortcut'
```
- [x] **Step 2:** `npx vitest run src/features/encounters` — FAIL. **Step 3:** implement. **Step 4:** PASS.
- [x] **Step 5: Commit** `feat(web): encounter header with end combat, round line, tooltip shortcuts`

### Task 10: Dark compact log; site rule in docs

**Files:**
- Modify: `EncounterLog.tsx` (no heading — keep the section's accessible name via `aria-label="Encounter log"`; `bg-band text-band-ink`, entries `--fs-micro`; top-right: "Add to log" toggle `aria-pressed` + Show history as a bare icon button with `aria-expanded`; full-width entry box hidden until toggled, Enter adds; `data-log-input` kept for `/`)
- Modify: `.claude/skills/gardenofmorr-parchment-style/SKILL.md`, `AGENTS.md` (WFRP.Web): rule "No search or picker drops a long inline list of options — open a dialog."
- Test: `EncounterLog.test.tsx`

- [x] **Step 1: Failing tests:** no heading element; region named "Encounter log"; entry box hidden until the toggle is pressed; Enter adds and clears; history toggle is an icon button with `aria-expanded`; axe-clean (band/band-ink contrast is an existing AA pair).
- [x] **Step 2:** `npx vitest run src/features/encounters/EncounterLog.test.tsx` — FAIL. **Step 3:** implement. **Step 4:** PASS, then `npx vitest run src/features/encounters`, `npx tsc -b`, `npm run lint-tokens`, `npm run build`.
- [x] **Step 5: Commit** `feat(web): dark compact encounter log; dialog-not-list rule`

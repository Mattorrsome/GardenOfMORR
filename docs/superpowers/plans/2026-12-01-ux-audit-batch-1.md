# UX Audit Batch 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compact controls (mouse) / finger-sized (touch), a d10 roll icon, tidy choice chips, and the audit's 20 quick fixes.

**Architecture:** Sizing lives once in `src/styles/tailwind.css` via Tailwind 4.1's `pointer-fine:` / `pointer-coarse:` variants plus one `@utility control-h` for fields; components drop stray `min-h-11` literals for the shared classes. A shared `ConfirmDialog` is lifted from `SavedList`'s delete dialog. Everything else is local edits in existing feature files.

**Tech Stack:** React 19, TypeScript, Tailwind 4.1, React Router 7, TanStack Query 5, Vitest + RTL + user-event + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-01-ux-audit-batch-1-design.md`

## Global Constraints

- Mouse (`pointer: fine`): buttons, icon buttons, fields ~32 px (`min-h-8`); pills ~28 px (`min-h-7`). Touch (`pointer: coarse` / no pointer media): 44 px (`min-h-11`). Targets never below 24 px.
- AXE-clean, WCAG AA, never colour alone; every `button` in a `Tooltip` (`expectEveryButtonHasTooltip`).
- No hex/`rgb()`/`hsl()` outside `src/styles/tokens.css`. Don't regenerate seed files.
- Web root `src/WFRP.Web`; tests `npx vitest run <path>`; full suite baseline 622/622; `npm run build` must pass.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Touch devices keep 44 px everywhere a mouse gets 32 px (the default, with no pointer media match, must be the 44 px one). Pinned in Task 1 (CSS source test).
2. The confirm dialog's Cancel / Escape never deletes, and focus returns to the trigger. Pinned in Task 3.
3. L1 no-match line appears only for a non-empty search with zero rows, and the empty-list text ("No saved NPCs yet.") still shows with no search. Pinned in Task 4.
4. B2: Career choices shows "N Unresolved" once groups exist and are open, and blank (not "Resolved") with no groups; with groups all chosen it still reads "Resolved". Pinned in Task 5.
5. BL1: Book column hidden on phones but still present for screen readers' table at `sm`+ (class `hidden sm:table-cell` on both `th` and `td`). Pinned in Task 4.

---

### Task 1: Compact controls + choice-chip spacing

**Files:**
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (`.btn`, `.icon-button`, `.pill`; add `@utility control-h`)
- Modify (replace control `min-h-11` literals with `control-h`, or drop them where the element already uses `.btn`/`.icon-button`/`.pill`): `features/advancement/{CareerDialogs,PickGroups,SpecialTraining,TrappingsSection,XpStrip}.tsx`, `features/careers/CareerGraphPanel.tsx:9`, `features/character-builder/CharacterBuilder.tsx:271,290`, `features/npc-maker/{NpcMakerBuilder,NpcMakerStart}.tsx`, `features/settings/BookSettings.tsx:52`, `features/shared/{InlineError,pickers,RulesListPage,SiteHeader}.tsx`, `features/library/SavedList.tsx` (search field), `features/encounters/*` fields. Containers that only reserve a row's height (`ul`, label rows) switch to `control-h` too so rows shrink with their controls.
- Modify: `src/WFRP.Web/src/features/npc-maker/StepRow.tsx:198-298` (`ChoiceOption`, `ChoiceGroupPicker`)
- Test: `src/WFRP.Web/tests/design-system/control-size.test.ts` (new), `src/WFRP.Web/src/features/npc-maker/StepRow.test.tsx` (or the existing test that covers `ChoiceGroupPicker`)

**Interfaces:**
- Produces: utility class `control-h` = `min-h-11 pointer-fine:min-h-8`. Later tasks use it for any new field.

- [ ] **Step 1: Write the failing tests**
  - `control-size.test.ts` reads `src/styles/tailwind.css` as text (same way other design-system tests read CSS) and asserts: `.btn`/`.icon-button` rules contain `min-h-11` and `pointer-fine:min-h-8`; `.icon-button` also `min-w-11` and `pointer-fine:min-w-8`; `.pill` contains `min-h-11` and `pointer-fine:min-h-7`; an `@utility control-h` exists with `min-h-11` and `pointer-fine:min-h-8`.
  - Same file: `it('no component styles a control with a bare min-h-11')` — glob `src/features/**/*.tsx` (not tests), assert no match of `/\bmin-h-11\b/`.
  - StepRow test: `it('the ▶ disclosure hugs its pill')` — the `About {label}` button has no `min-w-11` class; `it('"or" is spaced evenly')` — the "or" span has class `mx-2` (equal both sides).
- [ ] **Step 2: Run** `npx vitest run tests/design-system/control-size.test.ts src/features/npc-maker` — Expected: FAIL.
- [ ] **Step 3: Implement.** CSS per Interfaces; replace literals; in `ChoiceOption` the disclosure button becomes `inline-flex min-h-6 min-w-6 items-center justify-center ml-0.5` (≥24 px target); "or" span `mx-2`.
- [ ] **Step 4: Run** focused tests, then `npx vitest run` — Expected: PASS (update any existing test that asserted `min-h-11` on a control to the new class).
- [ ] **Step 5: Commit** `feat(web): compact controls with a mouse, finger-sized on touch; tidy choice chips`.

### Task 2: D10 roll icon

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/icons.tsx:6-12` (`DiceIcon`)
- Test: `src/WFRP.Web/src/features/shared/icons.test.tsx`

- [ ] **Step 1: Write the failing test** `it('DiceIcon is a line-art d10 in currentColor')` — renders an `svg` with `aria-hidden="true"`, `stroke="currentColor"`, `fill="none"`, at least 5 `path`/`polyline`/`line` elements (faces and edges); no text content `⚄`.
- [ ] **Step 2: Run** `npx vitest run src/features/shared/icons.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** `DiceIcon(): JSX.Element` — isometric pentagonal trapezohedron line drawing (kite-shaped outline, top apex, centre kite face, side faces), `viewBox="0 0 24 24"`, 20×20 under pointer-fine-sized slab, strokeWidth ~1.4, rounded joins; keep the name `DiceIcon` so every caller updates. Check it by eye in the built page.
- [ ] **Step 4: Run** the icons test, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): a d10 replaces the die face on roll buttons`.

### Task 3: Shared ConfirmDialog; encounters E1, ER3, ER1, ER4

**Files:**
- Create: `src/WFRP.Web/src/features/shared/ConfirmDialog.tsx`
- Modify: `features/library/SavedList.tsx:38-189` (use it), `features/encounters/EncounterList.tsx:73`, `features/encounters/CombatantRow.tsx:200`, `features/encounters/EncounterRunner.tsx:173-174,294`
- Test: `features/shared/ConfirmDialog.test.tsx` (new), `features/encounters/EncounterList.test.tsx`, `features/encounters/EncounterRunner.test.tsx` (or CombatantRow test), existing SavedList tests stay green

**Interfaces:**
- Produces: `export function ConfirmDialog({ trigger, title, confirmLabel, confirmTooltip, onConfirm }: { trigger: (open: () => void) => ReactElement; title: string; confirmLabel: string; confirmTooltip: string; onConfirm: () => void }): JSX.Element` — native `<dialog>` modal, Cancel (tooltip "Keep it and close this dialog") and a `btn btn-danger` confirm; closing returns focus to the trigger. Copy the existing SavedList dialog's markup and classes.

- [ ] **Step 1: Write the failing tests:**
  - ConfirmDialog: confirm calls `onConfirm` once and closes; Cancel and Escape close without calling it; focus returns to the trigger button; axe clean.
  - EncounterList: `it('Delete asks first')` — clicking `Delete {name}` opens dialog `Delete {name}?`; no DELETE request until the confirm button; Cancel sends none.
  - Runner/CombatantRow: removing a combatant asks `Remove {label}?` first; nothing dropped on Cancel.
  - Runner: `it('an empty encounter puts Add Combatant first')` — with zero combatants the Add Combatant panel's heading comes before the roll/damage areas in document order; with combatants it stays where it is.
  - Runner: `it('back goes through the shared Back button')` — `button {name: 'Back to Encounters'}` exists; no link named `All encounters`.
- [ ] **Step 2: Run** `npx vitest run src/features/shared src/features/encounters src/features/library` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** `ConfirmDialog`; SavedList uses it (behaviour unchanged); EncounterList and CombatantRow wrap their delete/remove in it; Runner renders `AddCombatantPanel` after the round line when `doc.combatants.length === 0`; replace the link with `<BackButton label="Back to Encounters" onBack={() => navigate('/encounters')} />`.
- [ ] **Step 4: Run** the same dirs, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): confirm before deleting encounters or removing combatants; tidy the runner`.

### Task 4: Lists — L1, L3, BL1, BL3, BL4, CG1

**Files:**
- Modify: `features/library/SavedList.tsx:80-130`, `features/shared/RulesListPage.tsx`, `features/careers/CareerList.tsx`, `features/bestiary/BestiaryList.tsx`, `features/careers/CareerGraphPanel.tsx:106`
- Test: `features/library/SavedList.test.tsx`, `features/careers/CareerList.test.tsx`, `features/bestiary/BestiaryList.test.tsx`, `features/careers/CareerGraphPanel.test.tsx`

**Interfaces:**
- Produces: `Column<T>` gains optional `wide?: boolean` (column hidden below `sm`).

- [ ] **Step 1: Write the failing tests:**
  - SavedList L1: search `zzz` → `role=status` beside the Search label reads `⚠ No NPCs match.` (`No characters match.` for pc), the glyph `aria-hidden`; with no search and no saved rows, `No saved NPCs yet.` still shows and the status is empty.
  - SavedList L3: the New link precedes the search input in document order.
  - BL1: Book `th` and each Book `td` have classes `hidden sm:table-cell` on Bestiary and Careers.
  - BL3: every `th` has `sticky`; a `{n} shown` text sits in the Search row and updates when a Type filter narrows the list (e.g. `3 shown` → `2 shown`).
  - BL4: `booksExplicitlyEmpty` → text `No books are switched on.` and link `Choose books` to `/settings`.
  - CG1: the graph panel's "Exit graph" h2 has class `sr-only`.
- [ ] **Step 2: Run** `npx vitest run src/features/library src/features/careers src/features/bestiary src/features/shared` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** L1 reuses the RulesListPage status-line markup (always-mounted `role=status`, `⚠` in `aria-hidden` span, `ml-auto italic text-blood-dark`); Book columns pass `wide: true`; sticky `th` uses `sticky top-0 z-10` (offset below any sticky bar only if one exists on these pages).
- [ ] **Step 4: Run** the same dirs, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): list no-match warnings, steadier tables and phone-friendly columns`.

### Task 5: Builders, start page, home, settings — B2, B8, NS3, H1, S1

**Files:**
- Modify: `features/character-builder/PcSteps.tsx:131`, `features/npc-maker/NpcMakerBuilder.tsx:542,581`, `features/character-builder/CharacterBuilder.tsx:252`, `features/npc-maker/NpcMakerStart.tsx:22-26` (+ lead line), `features/shared/SiteHeader.tsx:13` (home blurb source), `features/settings/BookSettings.tsx`
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`, `tests/npc-maker/NpcMakerStart.test.tsx`, home/SiteHeader test, `features/settings/BookSettings.test.tsx` (create if absent)

- [ ] **Step 1: Write the failing tests:**
  - B2 (both builders): a blank draft's Career choices row value is empty, not `Resolved`; with groups all chosen → `Resolved`; with 2 open → `2 Unresolved`.
  - B8 (both builders): with no open groups, no text `You can save with choices still open.`; with an open group it shows; the old sentence `Unresolved choices never block` is gone.
  - NS3: buttons `From Scratch (as a PC)` and `From an NPC Template` exist; `From a NPC Template` and the lead `Create a New Warhammer Fantasy Roleplay Second Edition NPC` are gone.
  - H1: Bestiary tile blurb `Creature and NPC stat blocks from the books`.
  - S1: text `Only switched-on books appear in the Bestiary, Careers and the builders. Changes save as you tick.`; after a successful toggle a polite `role=status` reads `Saved`.
- [ ] **Step 2: Run** the listed test files — Expected: FAIL.
- [ ] **Step 3: Implement** the copy and conditions exactly as tested.
- [ ] **Step 4: Run** them, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(web): clearer builder step states and start, home and settings copy`.

### Task 6: Detail pages, stat block, errors, header — BD1, CD1, CD2, SH5, SH3, SH2

**Files:**
- Modify: `features/bestiary/BestiaryDetail.tsx:36-39`, `features/careers/CareerDetail.tsx:158-173`, `features/stat-block/StatBlock.tsx:336-343`, `features/shared/icons.tsx` (drop `ExpandAllIcon`/`CollapseAllIcon` if unused after), `features/shared/ErrorPanel.tsx:37`, `features/shared/SiteHeader.tsx` (wordmark)
- Test: `features/bestiary/BestiaryDetail.test.tsx`, `features/careers/CareerDetail.test.tsx`, stat-block tests, `features/shared/Errors.test.tsx`, `features/shared/SiteHeader.test.tsx`

- [ ] **Step 1: Write the failing tests:**
  - BD1: one visible `heading {level:1, name: data.name}` (not `sr-only`), same classes as CareerDetail's h1; no separate h2 repeating the name.
  - CD1: link `See in exit graph` → `/careers?tab=graph&career={slug}`; Entries and Exits share a parent with `sm:grid-cols-2`.
  - CD2: an option with a specialisation renders `Academic Knowledge (History)` as one disclosure label (button name includes `(History)`).
  - SH5: buttons `Expand all` / `Collapse all` (text, `btn`), toggling; no ExpandAll/CollapseAll icon.
  - SH3: the not-found panel and a load-error panel render no element with `border-dashed`.
  - SH2: the wordmark has a phone size class that keeps it on one line (e.g. `whitespace-nowrap` with a smaller `text-[…]` below `sm`).
- [ ] **Step 2: Run** the listed test files — Expected: FAIL.
- [ ] **Step 3: Implement** as tested.
- [ ] **Step 4: Run** them, `npx vitest run`, `npm run build` — Expected: PASS, build OK.
- [ ] **Step 5: Commit** `feat(web): consistent detail headings, exit-graph link, text expand buttons, no placeholder box`.

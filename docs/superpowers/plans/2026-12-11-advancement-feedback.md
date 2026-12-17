# Advancement Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One-line `− 10 +` stepper, one red ✕ for every remove/undo, and Special Training / Add item / Add {Career} trappings as modal dialogs (the two big ones with a full, filterable, scrolling list).

**Architecture:** Two new button-scheme classes in `tailwind.css` (`step-button`, `remove-button`), reached through `ActionButton`'s new `glyph` prop. One shared `ListDialog` + `FilteredList` in `features/advancement/ListDialog.tsx` serves Special Training and Add item; the starting-trappings dialog reuses `ListDialog` with its existing `PickGroups` body. Native `<dialog>` + `showModal()`, as `CareerDialogs.tsx` / `ConfirmDialog.tsx` already do.

**Tech Stack:** React 19, TS, Tailwind 4, TanStack Query 5, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-11-advancement-feedback-design.md` (mockups: `docs/superpowers/specs/2026-12-11-advancement-feedback-mockup.html`, `docs/superpowers/specs/2026-12-11-advancement-dialogs-mockup.html`)

## Global Constraints

- Tokens only: no hex / `rgb()` outside `tokens.css` (`npm run lint-tokens`).
- Every `<button>` carries a scheme class literally in its own class string (`tests/design-system/button-scheme.test.ts`); every button has a `Tooltip`.
- Axe-clean, WCAG AA 4.5:1; glyph targets at least 24×24px (`min-h-6 min-w-6`); disabled = `aria-disabled` (keeps focus and tooltip), never `disabled`.
- Accessible names unchanged: `Buy WS +5%`, `Undo WS +5%`, `Remove Rope`, `Undo Gossip`, `Undo Gamble`, `Remove condition Prone from Bandit A`.
- No client-side rule values (AD-13); no auto-resolved choice (AD-16); rules queries `staleTime: Infinity`.
- Web tests run per folder: `npx vitest run src/features/advancement` (etc.), never the whole suite at once. Run from `src/WFRP.Web`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A buy refused by the server while the Special Training dialog is open: the error shows inside the dialog (the tab's `InlineError` sits behind the modal).
2. Typing into the search then switching pills: both filters apply together; count matches the rows shown.
3. Escape / Close returns focus to the trigger button, and reopening starts with an empty search and "All".
4. A grouped ("any") skill inside the dialog: Buy opens `SpecPrompt` in the row; Buy there is unusable until text is typed.
5. Quantity 0 or blank in Add item: trapping rows and text Add are unusable with "Type a quantity of 1 or more first"; weapons/armour still add.

---

### Task 1: Glyph button styles

**Files:**
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (button scheme `@layer components`, near `.icon-button`)
- Modify: `src/WFRP.Web/tests/design-system/button-scheme.test.ts` (`SCHEME` regex)
- Modify: `src/WFRP.Web/tests/design-system/base-inputs.test.ts`
- Modify: `src/WFRP.Web/src/features/advancement/ActionButton.tsx`

**Interfaces:**
- Produces: CSS classes `.step-button` (bare ink glyph) and `.remove-button` (bare blood ✕); `ActionButton` prop `glyph?: 'step' | 'remove'` — when set, the button's class is exactly `step-button` / `remove-button` (no `btn`, `variant` ignored).

- [x] **Step 1: failing tests** in `base-inputs.test.ts`, new `it('glyph buttons: bare, 24px target, red remove, faded when unusable')`:

```ts
expect(css).toMatch(/\.step-button,\s*\.remove-button\s*\{[^}]*min-h-6[^}]*min-w-6/);
expect(css).toMatch(/\.remove-button\s*\{[^}]*text-blood\b/);
expect(css).toMatch(/\.remove-button:not\(\[aria-disabled='true'\]\):hover\s*\{[^}]*text-blood-dark/);
expect(css).toMatch(/\.step-button\[aria-disabled='true'\],\s*\.remove-button\[aria-disabled='true'\]\s*\{[^}]*opacity-50[^}]*cursor-not-allowed/);
```

- [x] **Step 2:** `npx vitest run tests/design-system` → the new test FAILS.
- [x] **Step 3: implement.** In `tailwind.css`: `.step-button, .remove-button` = `inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center border-0 bg-transparent p-0 font-bold leading-none`; `.step-button` = `text-ink`, hover `text-blood-dark`; `.remove-button` = `text-blood`, hover (not aria-disabled) `text-blood-dark`; aria-disabled: `opacity-50 cursor-not-allowed` (the second cue besides colour is the tooltip reason + the disabled cursor; the glyph keeps its shape). Extend the scheme comment block above `@layer components` with one line for the two classes. `SCHEME` in `button-scheme.test.ts` becomes `/["'`\s](btn|icon-button|pill|step-button|remove-button)["'`\s]/`. In `ActionButton`: `className={glyph === 'remove' ? 'remove-button' : glyph === 'step' ? 'step-button' : `btn ${variant}`}` (literal strings so the guard sees them).
- [x] **Step 4:** `npx vitest run tests/design-system` and `npx vitest run src/features/advancement` → PASS; `npm run lint-tokens` clean.
- [x] **Step 5: commit** `feat(web): step and remove glyph button styles`.

### Task 2: One-line Taken stepper

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/ProfileTable.tsx` (`taken`, `button`, `cell`'s `stack` param)
- Test: `src/WFRP.Web/src/features/advancement/ProfileTable.test.tsx`

**Interfaces:**
- Consumes: `ActionButton` `glyph="step"` (Task 1).

- [x] **Step 1: failing tests.** Replace `'Taken stacks its buttons under the number'` and `'tables are table-fixed and Undo/Buy stack in a flex-col…'` with:
  - `it('Taken is one line: − value +, in both tables')`: for the Main table and the phone table, the `Undo WS +5%` button, the taken value and `Buy WS +5%` share one parent with class `flex-nowrap` and no `flex-col` ancestor inside the cell; DOM order is undo, value, buy.
  - `it('stepper buttons are bare glyphs')`: `Buy BS +5%` has class `step-button` and not `btn`; text `+`; `Undo WS +5%` text `−`.
  - `it('a missing − or + keeps its slot')`: in a cell with no undo, an `aria-hidden="true"` element with class `invisible` sits before the value; at the ceiling (existing fixture in `'marks a characteristic at its ceiling'`) one sits after.
  - Keep `table-fixed` assertion (move into the first new test).
- [x] **Step 2:** `npx vitest run src/features/advancement/ProfileTable.test.tsx` → FAIL.
- [x] **Step 3: implement.** `taken()` returns one `inline-flex flex-nowrap items-center gap-0.5 whitespace-nowrap` span: [undo or `<span aria-hidden="true" className="invisible min-w-6">−</span>`] [value + ✓ / sr-only "At the ceiling"] [buy or invisible `+` slot]. `button()` passes `glyph="step"`. Drop the `stack` parameter from `taken`/`cell` and their callers. When there is no `buy` (draft) or no matching characteristic, unchanged: plain value. Update the doc comment above `ProfileTable`.
- [x] **Step 4:** advancement folder PASS (unaffordable/blocked/pending tests unchanged and green).
- [x] **Step 5: commit** `feat(web): one-line taken stepper`.

### Task 3: Red ✕ for every remove and undo

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/TrappingsSection.tsx` (row Remove, line ~85)
- Modify: `src/WFRP.Web/src/features/advancement/GroupChips.tsx` (undo ×, line ~49)
- Modify: `src/WFRP.Web/src/features/advancement/SpecialTraining.tsx` (chip undo ×)
- Modify: `src/WFRP.Web/src/features/encounters/CombatantPanel.tsx` (remove condition, line ~109)
- Tests: `TrappingsSection.test.tsx`, `GroupChips.test.tsx`, `SpecialTraining.test.tsx`, `src/features/encounters/CombatantPanel.test.tsx`

**Interfaces:**
- Consumes: `ActionButton` `glyph="remove"`; class `remove-button` (Task 1).

- [x] **Step 1: failing tests**, one per file, each asserting the named button `toHaveClass('remove-button')`, `not.toHaveClass('btn')` and `toHaveTextContent('✕')`: `Remove Rope`, `Undo Gossip`, `Undo Gamble`, `Remove condition Prone from Bandit A`. Existing click/axe/tooltip tests stay.
- [x] **Step 2:** run the advancement and encounters folders → FAIL.
- [x] **Step 3: implement.** Advancement: `glyph="remove"`, child `✕` wrapped as `<span aria-hidden="true">✕</span>` (the name stays `aria-label`). CombatantPanel: the raw button's class becomes `remove-button`, child `<span aria-hidden="true">✕</span>`. Trappings row stays `justify-between` so the ✕ sits at the right.
- [x] **Step 4:** `npx vitest run src/features/advancement`, `npx vitest run src/features/encounters`, `npx vitest run tests/design-system` → PASS.
- [x] **Step 5: commit** `feat(web): one red ✕ for every remove and undo`.

### Task 4: Shared list dialog

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/ListDialog.tsx`
- Test: `src/WFRP.Web/src/features/advancement/ListDialog.test.tsx` (stub `showModal`/`close` as `CareerDialogs.test.tsx` does)

**Interfaces:**
- Produces:

```ts
export function ListDialog(props: {
  trigger: string;            // button text, e.g. "Special Training…"
  tooltip: string;
  title: string;              // dialog heading (h2), aria-labelledby
  children: (close: () => void) => ReactNode; // mounted only while open
}): ReactElement;

export type ListItem = { kind: string; key: string; name: string };
export function FilteredList<T extends ListItem>(props: {
  searchLabel: string;                       // e.g. "Search skills and talents"
  kinds: { kind: string; label: string }[];  // pill + heading order, e.g. [{kind:'skill',label:'Skills'}, …]
  items: T[];
  row: (item: T) => ReactNode;               // the <li>'s content after the name
}): ReactElement;
```

- [x] **Step 1: failing tests** in `ListDialog.test.tsx` (items: 3 skills `Gamble`, `Gossip`, `Swim`, 2 talents `Dodge Blow`, `Etiquette`):
  - `'the trigger opens a modal and nothing is mounted before'`: before click, `queryByRole('dialog')` null and `children` not called; after click, dialog named by the title, search box focused.
  - `'shows every item at once, A–Z under a heading per kind'`: headings `Skills (3)`, `Talents (2)`; list `Skills` items in order Gamble, Gossip, Swim; count text `5 matches`.
  - `'search and pills filter together'`: type `g` → `3 matches` (Gamble, Gossip, Etiquette); click pill `Talents` (`aria-checked="true"`) → `1 match`, only Etiquette; `'Nothing matches.'` when the search has no hit.
  - `'count is a polite live region'`: the count element has `aria-live="polite"`.
  - `'Close and Escape return focus to the trigger; reopening starts clean'`: Close button → dialog gone, trigger focused; reopen → search empty, `All` checked.
  - `'list scrolls inside the dialog'`: the list wrapper has `max-h-[55vh]` and `overflow-y-auto`; headings are `sticky top-0`.
  - `'axe clean and every button has a tooltip'` (use `expectButtonTooltips` from `src/test/`).
- [x] **Step 2:** run → FAIL (module missing).
- [x] **Step 3: implement.** `ListDialog`: `open` state + ref; trigger `<button className="btn" aria-haspopup="dialog">` in `Tooltip`; on click remember the opener, set open, `showModal()` in a ref callback/effect after mount; `<dialog aria-labelledby>` styled like `ConfirmDialog` but `w-[34rem]`; `onClose` → `setOpen(false)` and refocus opener; footer `Close` button (`btn`, tooltip "Close this dialog"). `FilteredList`: `type="search"` input with `autoFocus`; `role="radiogroup" aria-label="Show"` of `.pill` buttons (`role="radio"`, `aria-checked`) — `All` + `kinds`; count `<p aria-live="polite">` `"N match"/"N matches"`; wrapper `max-h-[55vh] overflow-y-auto`; per kind with hits: sticky `<h3>` `"{label} ({n})"` + `<ul aria-label={label}>`, items sorted `localeCompare`, `<li>` = name + `row(item)`. Case-insensitive `includes`.
- [x] **Step 4:** advancement folder + design-system folder PASS.
- [x] **Step 5: commit** `feat(web): shared list dialog for long pickers`.

### Task 5: Special Training dialog

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/SpecialTraining.tsx`
- Modify: `src/WFRP.Web/src/features/advancement/ActionButton.tsx` (`BuyProps`)
- Modify: `src/WFRP.Web/src/features/advancement/AdvancementTab.tsx` (pass `message`, `error`)
- Test: `src/WFRP.Web/src/features/advancement/SpecialTraining.test.tsx`

**Interfaces:**
- Consumes: `ListDialog`, `FilteredList` (Task 4); `glyph="remove"` (Task 1).
- Produces: `BuyProps` gains optional `message?: string` (the tab's last announcement, from `useAnnouncer().message`) and `error?: unknown` (`action.error`). Optional so other callers and fixtures don't change.

- [x] **Step 1: failing tests** (rewrite the file around the dialog):
  - `'bought items show on the page, each with an undo ✕'`: without opening anything, `Undo Gamble` is visible next to the `Special Training…` button.
  - `'fetches nothing until the dialog opens'` (replaces "closed by default…").
  - `'lists every skill and talent on open, minus known skills and maxed talents'`: no typing; known skill and maxed talent absent; a grouped skill present even if known.
  - `'Buy sends a specialTraining purchase and the dialog stays open'`: body as today; dialog still open.
  - `'a grouped skill asks for its specialisation in the row'`: Buy → `SpecPrompt`; its Buy unusable until text typed; then posts `spec`.
  - `'shows the result and a refusal inside the dialog'`: rerender with `buy.message = 'Bought Swim…'` after open → visible in a `role="status"` inside the dialog; with `buy.error` set → `InlineError` text inside the dialog. A `message` present before opening is not shown.
  - `'axe clean and every button has a tooltip'` with the dialog open.
- [x] **Step 2:** run → FAIL.
- [x] **Step 3: implement.** Section = chips row (moved out of the panel, ✕ from Task 3) + `ListDialog trigger="Special Training…" tooltip="Skills and talents from outside this career, 200 XP each" title="Special Training"`. Body: `FilteredList searchLabel="Search skills and talents" kinds={[{kind:'skill',label:'Skills'},{kind:'talent',label:'Talents'}]}`, today's filter minus `q`/`LIMIT` (delete both and the `ponytail:` comment); row = characteristic, `200 XP`, Buy (`btn-sm`) / `SpecPrompt` as today. Under the list: `<p role="status">` showing `buy.message` only when it differs from its value at open (`useState(buy.message)` in the body), and `<InlineError error={buy.error} action="buy" />`. Queries `enabled` only while the body is mounted (move `useQuery` calls into the body). `AdvancementTab`: `buy` gets `message` (from `useAnnouncer`) and `error: action.error`.
- [x] **Step 4:** advancement folder + `tests/advancement` + `tests/character-builder` + `tests/npc-maker` PASS.
- [x] **Step 5: commit** `feat(web): Special Training opens a dialog with the full list`.

### Task 6: Add item dialog

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/TrappingsSection.tsx` (`AddPanel` → dialog body, `SOURCES`, `LIMIT`)
- Test: `src/WFRP.Web/src/features/advancement/TrappingsSection.test.tsx`

**Interfaces:**
- Consumes: `ListDialog`, `FilteredList` (Task 4).

- [x] **Step 1: failing tests** (update the add tests to open `Add item…` first):
  - `'Add item lists every weapon, armour and trapping on open'`: headings `Weapons (n)`, `Armour (n)`, `Trappings (n)` with fixture counts; no typing needed.
  - `'adds a picked weapon and closes'`: row `Add Hand Weapon` → `onSave` edit adds `{ weaponSlug, craftsmanship: 'Common', equipped: false }`; dialog gone; focus on `Add item…`.
  - `'adds a picked trapping with the typed quantity'` and `'adds a text trapping with quantity'`: as today, plus closes.
  - `'quantity 0 makes trapping and text Add unusable; weapons still add'` (Review Focus 5).
  - `'axe clean with the dialog open'`.
- [x] **Step 2:** run → FAIL.
- [x] **Step 3: implement.** `ListDialog trigger="Add item…" tooltip="Add a weapon, armour, trapping or anything else" title="Add item"`. Body: Quantity input on top; `FilteredList searchLabel="Search items" kinds={[{kind:'weapons',label:'Weapons'},{kind:'armour',label:'Armour'},{kind:'trappings',label:'Trappings'}]}`; row = `Add` (`btn-sm`, `aria-label`/tooltip `Add {name}`), unusable rule as today; after `add()` call `close()`. Text trapping block below the list; its Add also closes. `InlineError` per source inside the body. Delete `LIMIT`, its `ponytail:` comment, and the caret toggle / `open` state.
- [x] **Step 4:** advancement folder PASS.
- [x] **Step 5: commit** `feat(web): Add item opens a dialog with the full list`.

### Task 7: Add {Career} trappings dialog, docs

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/TrappingsSection.tsx` (`StartingTrappings`, `AddStarting`)
- Modify: `src/WFRP.Web/src/features/advancement/AdvancementTab.tsx` (pass `error`)
- Modify: `AGENTS.md` (dialog rule's example list)
- Test: `src/WFRP.Web/src/features/advancement/TrappingsSection.test.tsx`

**Interfaces:**
- Consumes: `ListDialog` (Task 4).
- Produces: `AddStarting` gains `error?: unknown`.

- [x] **Step 1: failing tests:** `'Add {Career} trappings opens a dialog, posts the picks and closes on success'` (trigger `Add Outlaw trappings…`; nothing preselected; POST `/career/trappings` with `{ picks }`; closes only after the `run` success callback); `'a refused add stays open and shows the error'` (`error` set → `InlineError` inside the dialog).
- [x] **Step 2:** run → FAIL.
- [x] **Step 3: implement.** `ListDialog trigger={`Add ${careerName} trappings…`} tooltip={`Add the trappings ${careerName} starts with`} title={`Add ${careerName} trappings`}`; body = today's panel content (`InlineError` for groups, `PickGroups`, `Add trappings` primary button) with `add.run(..., message, close)`; `<InlineError error={add.error} action="add the trappings" />`. Query `enabled` while mounted. AGENTS.md: the rule's parenthesis becomes "(2026-12-10 feedback; Add combatants, Roll dice, Roll damage, Special Training and Add item follow it)".
- [x] **Step 4:** advancement folder PASS.
- [x] **Step 5: commit** `feat(web): starting trappings in a dialog`.

### Task 8: Full verification

- [x] **Step 1:** from `src/WFRP.Web`, run each folder: `src/features/advancement`, `src/features/encounters`, `src/features/shared`, `src/features/careers`, `src/features/stat-block`, `tests/advancement`, `tests/character-builder`, `tests/npc-maker`, `tests/design-system`, `tests/shared`, `tests/app` → all PASS.
- [x] **Step 2:** `npx tsc -b`, `npm run lint-tokens`, `npm run build` → clean.
- [x] **Step 3:** `grep -rn "ponytail: results capped at 20" src` → no hits.

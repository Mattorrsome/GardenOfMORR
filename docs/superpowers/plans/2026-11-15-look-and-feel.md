# Look and Feel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One consistent look across the web client: a single button scheme, saved lists as tables, a steady Export dialog, self-placing tooltips, one top bar on both create/edit pages, smaller headers, styled intro text.

**Architecture:** Client-only. The scheme is a handful of CSS classes in `tailwind.css` (`@layer components`) that every button adopts, guarded by a source-scan test. `Tooltip` gains a pure placement function and a fixed-position box. A new shared `BuilderBar` + `BackButton` is adopted by both builders, which keep their own save/export/lock logic.

**Tech Stack:** React 19, TypeScript 7, Tailwind CSS 4.1, React Router 7, TanStack Query 5, Vitest 5 + React Testing Library + vitest-axe (jsdom).

**Spec:** `docs/superpowers/specs/2026-11-15-look-and-feel-design.md` — read it and the mockups it names (`.superpowers/brainstorm/763-1794769145/content/*.html`) before starting.

## Global Constraints

- Web client only (`src/WFRP.Web`). No API, `WFRP.Rules`, database or seed change.
- No new dependency.
- No hex / `rgb()` / `hsl()` outside `src/styles/tokens.css` (`scripts/lint-tokens.mjs` runs in `npm test` and `npm run build`).
- Every new text/background pair goes in `tests/design-system/contrast.test.ts` and passes 4.5:1.
- Every button has a `Tooltip`; icon buttons use `announce={false}` plus an `aria-label`.
- 44px minimum target (`min-h-11`) on every button except `btn-sm`.
- Capitalise statements, statuses and labels touched: "New Character", "From a NPC Template", "From a Bestiary Entry", "9 Steps", "Pick a Template", "Pick a Creature", "Print View".
- Existing tests are updated, never deleted. Query by role and label.
- Axe-clean; no horizontal scroll at 375px; print views and the stat block unchanged (AD-12).
- The client never calculates a game value (AD-13).
- All commands run from `src/WFRP.Web`. One test file: `npx vitest run <path>`. Everything: `npm test`. Type check + bundle: `npm run build`.
- Work on branch `feat/look-and-feel`. First commit: the spec and this plan (`docs: look-and-feel design and plan`). Leave the untracked `Feedback.md`, `2026-11-13_Feedback.md` and `Advancement_Profile.png` alone.

## Review Focus

Conditions the spec implies that are most likely to bite, each pinned by a test in the named task:

1. A tooltip wider than the space left at 375px — it must sit 8px from the left edge, never off-screen (Task 3).
2. The page scrolls while a tooltip is open (tabbing to an off-screen button scrolls it into view) — the tooltip must follow its trigger, not stay where it opened (Task 3).
3. A saved row with no race or no career (a bestiary NPC, an unfinished character) — cells show "—", never "null" or a stray separator (Task 5).
4. Copy pressed while PDF is chosen — nothing is fetched and nothing moves (Task 4).
5. The "Discard unsaved changes?" dialog dismissed with Escape — the user stays on the page with their changes (Task 6).

---

### Task 1: Scheme classes, pill class, icons

**Files:**
- Modify: `src/styles/tailwind.css` (the `@layer components` block, ~line 364)
- Modify: `src/features/shared/icons.tsx`, `src/features/shared/icons.test.tsx`
- Modify: `src/features/shared/pickers.tsx` (`PickPills`)
- Modify: `src/features/character-builder/CharacterBuilder.tsx:373`, `src/features/npc-maker/NpcMakerBuilder.tsx:317` (drop `size=`)
- Test: `tests/design-system/contrast.test.ts`

**Interfaces:**
- Produces (CSS classes, all later tasks use these exact names):
  - `btn` — ordinary button. Modifiers: `btn-primary`, `btn-danger`, `btn-sm`.
  - `icon-button` — square icon slab (restyled in place). Takes `btn-danger`.
  - `pill` — pick-one pill; selected state from `aria-checked="true"`.
  - States come from attributes, not classes: `aria-pressed="true"` (On), `:disabled` / `aria-disabled="true"`, `:focus-visible`.
- Produces (icons, each `(): JSX.Element`, `aria-hidden`, 20×20 SVG, `stroke="currentColor"`): `EditIcon`, `ExportIcon`, `DeleteIcon`, `BackIcon`. `DiceIcon()` loses its `size` prop.

- [x] **Step 1: Add the contrast pairs**

In `PAIRS` (`tests/design-system/contrast.test.ts`) add:

```ts
  ['parchment', 'blood-dark'],      // btn-primary; pressed danger
  ['parchment', 'blood'],           // btn-primary hover
  ['parchment-light', 'blood'],     // selected pill
  ['blood-dark', 'parchment'],      // btn-danger; lead-ask line
  ['ink', 'parchment-shade'],       // btn hover
  ['ink-faint', 'slab-light'],      // disabled
```

- [x] **Step 2: Run it**

Run: `npx vitest run tests/design-system/contrast.test.ts`
Expected: PASS (the tokens already exist; this pins the pairs the scheme uses).

- [x] **Step 3: Write the failing icon test**

Add to `src/features/shared/icons.test.tsx`:

```tsx
it.each([['EditIcon', EditIcon], ['ExportIcon', ExportIcon], ['DeleteIcon', DeleteIcon], ['BackIcon', BackIcon]])(
  '%s is a decorative svg',
  (_name, Icon) => {
    const { container } = render(<Icon />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  },
);
```

Run: `npx vitest run src/features/shared/icons.test.tsx` — Expected: FAIL (icons not exported).

- [x] **Step 4: Add the icons and shrink the die**

In `icons.tsx`, four components in the style of `PickIcon` (`viewBox="0 0 16 16"`, `width="20" height="20"`, `strokeWidth="1.4"`, round caps and joins), paths from the mockups:

| Icon | `d` |
| --- | --- |
| `EditIcon` | `M3 13l1-4 7-7 3 3-7 7z M10 3l3 3` |
| `ExportIcon` | `M8 2v8 M4.5 7L8 10.5 11.5 7 M3 13h10` |
| `DeleteIcon` | `M3 4h10 M6 4V2.5h4V4 M4.5 4l.7 9.5h5.6L11.5 4 M6.8 6.5v5 M9.2 6.5v5` |
| `BackIcon` | `M13 8H3 M7 4L3 8l4 4` |

`DiceIcon` takes no props and renders at `text-[1.6rem]`; remove `size="text-[2.6rem]"` at both call sites.

- [x] **Step 5: Write the scheme classes**

Replace the `.icon-button` rules in `@layer components` (keep the `prefers-reduced-motion` block as it is) with rules that give exactly this, using `@apply` with token utilities:

| Selector | Look |
| --- | --- |
| `.btn`, `.icon-button` | `inline-flex min-h-11 items-center justify-center gap-2`, 1px `woodcut` border, `parchment-mid` fill, `ink` text, body font, no underline, square corners, `px-3` |
| `.icon-button` | adds `min-w-11`, no horizontal padding |
| `.btn-sm` | `min-h-8 px-2`, `--fs-small` |
| hover (not disabled) | `parchment-shade` fill |
| `.btn-primary` | `blood-dark` fill, `parchment` text; hover `blood` fill |
| `.btn-danger` | `parchment` fill, `blood-dark` text and border; hover `blood-dark` fill, `parchment` text |
| `[aria-pressed='true']` on `.btn` | `ink` fill, `parchment` text, 4px `blood` left border, `::before` tick (`content: '\2713'; content: '\2713' / '';`) |
| `:disabled`, `[aria-disabled='true']` | `slab-light` fill, `ink-faint` text, dashed border, `cursor: not-allowed`, no hover change |
| `:focus-visible` | `outline: 2px solid var(--blood); outline-offset: 2px` |
| `.pill` | `min-h-11 rounded-full border border-woodcut bg-parchment px-4 text-ink` |
| `.pill[aria-checked='true']` | `bg-blood font-bold text-parchment-light` |

- [x] **Step 6: Point `PickPills` at `.pill`**

`pickers.tsx`: the pill button's `className` becomes `"pill"` (the conditional string goes; `aria-checked` already carries the state).

- [x] **Step 7: Verify**

Run: `npx vitest run src/features/shared/icons.test.tsx tests/design-system` then `npm run build`
Expected: PASS; build succeeds (catches a bad `@apply` and the removed `size` prop).

- [x] **Step 8: Commit** — `feat(web): slab button scheme classes, pill class, row icons`

---

### Task 2: Every button on the scheme

**Files:**
- Create: `tests/design-system/button-scheme.test.ts`
- Modify (class strings only unless noted): `auth/CompleteProfile.tsx`, `character-builder/CharacterBuilder.tsx`, `character-builder/CharacterPrint.tsx`, `encounters/{AddCombatantPanel,CombatantRow,CriticalOffer,EncounterList,EncounterLog,EncounterRunner,FortuneControl,RollPanel}.tsx`, `library/SavedList.tsx`, `npc-maker/{NpcMakerBuilder,NpcMakerStart,StepRow}.tsx`, `shared/{ConflictBanner,ErrorPanel,ExportDialog,RulesListPage}.tsx` (all under `src/features/`)
- Test: update whichever existing tests assert a class name (run the full suite to find them)

**Interfaces:**
- Consumes: Task 1's classes.
- Produces: the guard test; later tasks must keep it green.

- [x] **Step 1: Write the guard test**

`tests/design-system/button-scheme.test.ts` (reuse the `collectFiles` shape from `gold-usage.test.ts`):

```ts
const SCHEME = /["'`\s](btn|icon-button|pill)["'`\s]/;
const CARET = /className="caret/; // a caret disclosure
/** Buttons that are deliberately not scheme buttons (spec "Calls made" 1). */
const EXEMPT: Record<string, number> = {
  'features/npc-maker/NpcMakerStart.tsx': 2, // entry card, stat-block card title
  'features/shared/SiteHeader.tsx': 2, // menu toggle, sign-out menu item
};

describe('button scheme guard', () => {
  it('every <button> is a scheme button, a pill or a caret disclosure', () => {
    for (const file of collectFiles(srcRoot, ['.tsx']).filter((f) => !f.endsWith('.test.tsx'))) {
      const rel = relative(srcRoot, file).replaceAll('\\', '/');
      // Comments mention "<button>" in prose; strip them so they don't open a match.
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      const blocks = source.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
      const strays = blocks.filter((b) => !SCHEME.test(b) && !CARET.test(b));
      expect(strays.map((b) => b.split('\n')[0]), rel).toHaveLength(EXEMPT[rel] ?? 0);
    }
  });
});
```

A class held in a constant (`className={btn}`, `className={STALE_ACTION}`) does not match on purpose: inline the class names and delete the constant.

- [x] **Step 2: Run it** — `npx vitest run tests/design-system/button-scheme.test.ts` — Expected: FAIL, listing strays in about twenty files.

- [x] **Step 3: Move every button onto the scheme**

Default: a `<button>` not named below gets `className="btn"` (keep any layout utility it has, such as `w-full`). Named cases:

| Where | Becomes |
| --- | --- |
| `CompleteProfile` submit; `EncounterList` create submit; `NpcMakerBuilder:77` characteristics submit; `CharacterBuilder:173` (the advancement panel's submit); `ErrorPanel` Retry and `SignInLinks`; `RollPanel` `data-roll-primary` | `btn btn-primary` |
| `EncounterList:73` delete; `CombatantRow` "Drop …" | `btn btn-danger` |
| `ConflictBanner` Reload; `StepRow` three `STALE_ACTION` buttons; `RulesListPage:103` "Clear …" and `:158` filter chips; `CombatantRow:132` condition "×"; both Shallya's Mercy "Accept" buttons; `NpcMakerStart:145` "Start over" (replaced in Task 8) | `btn btn-sm` |
| `RulesListPage:120` filter toggles; `CombatantRow:107` "Roll for this one" | `btn` (state from the `aria-pressed` they already set; drop the conditional colour classes) |
| `StepRow` `ChoiceOption` radio (`:219`) | `pill` (drop the conditional classes) |
| `CombatantRow:176` "Stat block for …" | `btn`, plus `data-state={open ? 'open' : 'closed'}` and a leading `<span aria-hidden="true" className="caret" />` |
| `ErrorPanel` home `Link`; `SavedList` new-item `Link` | `btn` / `btn btn-primary` |
| `SavedList` and `ExportDialog` triggers, dialog footers | `btn`, main action `btn btn-primary` (these files are rebuilt in Tasks 4 and 5; only make them pass the guard here) |

Unchanged: `icon-button` users, `Disclosure.tsx`, the `StepRow` "About …" caret button, `pickers.tsx`, the two `EXEMPT` files.

- [x] **Step 4: Add the two behaviour assertions**

In the existing `StepRow` test file, in the test that picks a career choice: the chosen option `toHaveAttribute('aria-checked', 'true')` and `toHaveClass('pill')`. In the existing `CombatantRow`/`EncounterRunner` test: the "Stat block for …" button has `data-state="closed"`, and `"open"` after a click.

- [x] **Step 5: Run everything** — `npm test` — Expected: guard PASS; fix any test that asserted an old class string.

- [x] **Step 6: Commit** — `feat(web): every button uses the slab scheme; guard test`

---

### Task 3: Tooltips place themselves

**Files:**
- Modify: `src/features/shared/Tooltip.tsx`
- Test: `src/features/shared/Tooltip.test.tsx`

**Interfaces:**
- Produces: `export function placeTooltip(trigger: { top: number; bottom: number; left: number }, box: { width: number; height: number }, viewport: { width: number; height: number }): { top: number; left: number; above: boolean }`
- `Tooltip`'s props are unchanged.

- [x] **Step 1: Write the failing placement tests**

```ts
describe('placeTooltip', () => {
  const vp = { width: 1000, height: 800 };
  it('opens flush below the trigger', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 50 }, { width: 200, height: 40 }, vp)).toEqual({ top: 144, left: 50, above: false }));
  it('flips above when there is no room below', () =>
    expect(placeTooltip({ top: 740, bottom: 784, left: 50 }, { width: 200, height: 40 }, vp)).toEqual({ top: 700, left: 50, above: true }));
  it('stays below when there is no room above either', () =>
    expect(placeTooltip({ top: 10, bottom: 790, left: 50 }, { width: 200, height: 40 }, vp).above).toBe(false));
  it('shifts left to stay 8px inside the right edge', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 900 }, { width: 200, height: 40 }, vp).left).toBe(792));
  it('a box wider than the viewport sits 8px from the left edge', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 300 }, { width: 400, height: 40 }, { width: 375, height: 667 }).left).toBe(8));
});
```

And two component tests. Mock `getBoundingClientRect` per element with `vi.spyOn(Element.prototype, 'getBoundingClientRect')`: the `[data-tooltip]` wrapper returns `{ top: 100, bottom: 144, left: 50 }`, the box `{ width: 200, height: 40 }`; set `window.innerWidth = 1000`, `innerHeight = 800`:

- `'the open box is fixed-position at the placed coordinates'` — hover; the tooltip's positioned wrapper `toHaveClass('fixed')` and has `style.top === '144px'`, `style.left === '50px'`.
- `'follows its trigger when the page scrolls'` — while open, change the mocked trigger rect, `fireEvent.scroll(window)`, expect the new `style.top`.

Replace the two tests this makes obsolete (`'sits flush under its trigger…'`, `'shifts left to stay inside its clipping pane…'`) with these. Run: `npx vitest run src/features/shared/Tooltip.test.tsx` — Expected: FAIL.

- [x] **Step 2: Implement `placeTooltip`**

```ts
const GUTTER = 8;
export function placeTooltip(trigger, box, viewport) {
  const fitsBelow = trigger.bottom + box.height <= viewport.height - GUTTER;
  const above = !fitsBelow && trigger.top - box.height >= GUTTER;
  return {
    above,
    top: above ? trigger.top - box.height : trigger.bottom,
    left: Math.max(GUTTER, Math.min(trigger.left, viewport.width - GUTTER - box.width)),
  };
}
```

- [x] **Step 3: Use it in the component**

The box wrapper becomes `fixed z-50` (no `absolute left-0 top-full`; delete the clip-ancestor walk). In the `useLayoutEffect` that runs while open: measure the outer wrapper span (trigger) and the box, call `placeTooltip` with `window.innerWidth/innerHeight`, write `top`/`left` to the box's style, and use `pb-1` instead of `pt-1` when `above`. The same function is the handler for `scroll` (capture, passive) and `resize` on `window`, added while open and removed on close. The box stays a DOM child of the wrapper, so hovering it still keeps it open. Everything else (focus rules, Escape, `aria-describedby`, `className` override) is untouched. If Task 10's live check finds a tooltip clipped or hidden under a modal dialog, show the box through the Popover API (`popover="manual"`, `showPopover()` when open) and keep the same placement; guard the call for jsdom.

- [x] **Step 4: Run** — `npx vitest run src/features/shared/Tooltip.test.tsx` — Expected: PASS, including the existing axe test.

- [x] **Step 5: Commit** — `fix(web): tooltips are fixed-position, flip and stay inside the viewport`

---

### Task 4: Export dialog with format pills

**Files:**
- Modify: `src/features/shared/ExportDialog.tsx`
- Test: `src/features/shared/ExportDialog.test.tsx`

**Interfaces:**
- Consumes: `PickPills` (`shared/pickers.tsx`), `ExportIcon`, scheme classes.
- Produces: `ExportDialog` gains `trigger?: 'button' | 'icon'` (default `'button'`). No other prop changes.

- [x] **Step 1: Write the failing tests**

- `'with PDF chosen, Copy stays in place, is disabled and fetches nothing'` (replaces the PDF half of `'lists four choices, no description options, and PDF offers Download only'`; keep that test's four-choices and no-options assertions): open with `CHARACTER_EXPORT_FORMATS`; click the `radio` named "PDF"; the "Copy" button is in the document with `aria-disabled="true"`; click it; `fetch` was not called; the three footer buttons are still Cancel, Copy, Download in that order.
- `'the PDF Copy tooltip says why'`: hover Copy with PDF chosen → "PDF can only be downloaded".
- `'trigger="icon" is an icon button named after the entry'`: `getByRole('button', { name: 'Export Blip' })` exists and has class `icon-button`; clicking it opens the dialog.
- `'the format group is labelled Format'`: `getByRole('radiogroup', { name: 'Format' })`.

Run: `npx vitest run src/features/shared/ExportDialog.test.tsx` — Expected: FAIL.

- [x] **Step 2: Implement**

- Format: a visible "Format" label line, then `<PickPills label="Format" value={ext} options={formats.map((f) => ({ value: f.ext, label: f.label }))} onPick={(v) => setFormat(v as ExportFormat['ext'])} />`. The radios and their fieldset go. The "Include descriptions for" fieldset stays below it.
- Copy is always rendered: `aria-disabled={busy || ext === 'pdf'}`, its click does nothing for PDF, tooltip text `ext === 'pdf' ? 'PDF can only be downloaded' : 'Copy the export to your clipboard'`.
- Trigger: `'button'` → `<button className="btn">Export</button>` (tooltip as now); `'icon'` → `<button className="icon-button" aria-label={`Export ${name}`}><ExportIcon /></button>` in `<Tooltip text={`Export ${name}`} announce={false}>`.
- The dialog must not scroll or resize: no fixed height, content-sized, `max-w-[calc(100vw-2rem)]` kept; the status line keeps its reserved height.

- [x] **Step 3: Run** — the file's whole suite — Expected: PASS (the existing radio-based tests still find `role="radio"`; both axe tests pass).

- [x] **Step 4: Commit** — `feat(web): export dialog picks format with pills; Copy stays put for PDF`

---

### Task 5: Saved lists as tables

**Files:**
- Modify: `src/features/library/SavedList.tsx`
- Test: `src/features/library/SavedList.test.tsx`

**Interfaces:**
- Consumes: `ExportDialog` `trigger="icon"`, `EditIcon`, `DeleteIcon`, scheme classes.

- [x] **Step 1: Write the failing tests**

- `'renders a table named after the page with the five columns'`: `getByRole('table', { name: 'NPCs' })`; column headers Name, Race, Career, Edited, Actions.
- `'each row: name links to the edit page; Edit, Export and Delete are named after it'`: `getByRole('rowheader', { name: 'JoJo' })` contains a link to `/npcs/<id>`; `getByRole('link', { name: 'Edit JoJo' })` has the same href and class `icon-button`; `getByRole('button', { name: 'Export JoJo' })`; `getByRole('button', { name: 'Delete JoJo' })`.
- `'a row with no race or career shows dashes'`: summary `{ race: null, careerName: null }` → that row's Race and Career cells have text `—`; the row's text does not contain `null` or `·`.
- `'a row that cannot be opened has no Edit or Export, shows why, and can be deleted'`: `unreadable: 'newer_version'` → no link in the row; text "Can't open — saved by a newer version"; "Delete …" button present.
- `'Race and Edited collapse on a phone'`: the Race and Edited column headers have classes `hidden` and `sm:table-cell`.

Update `'renders a row per saved NPC…'`, `'characters link to /characters/:id…'` and the tooltip/axe test to the new roles and names. Run — Expected: FAIL.

- [x] **Step 2: Implement**

- `<table>` with `<caption className="sr-only">{copy.heading}</caption>`; `<th scope="col">` headers; each row's name in `<th scope="row">` (a `Link`, or plain text when unreadable); Race = `raceLabel(r.race)` or `—`; Career = `r.careerName ?? '—'` (the reason text when unreadable); Edited = `formatDate(r.updatedUtc)`.
- Header band `table-header-bg` / `table-header-fg`; rules `table-rule`; even rows `table-cell-alt`; Race and Edited cells and headers `hidden sm:table-cell`.
- Actions cell (right-aligned, no wrap): `<Link className="icon-button" aria-label={`Edit ${r.name}`}>` with `EditIcon`; `<ExportDialog trigger="icon" …>`; `<button className="icon-button btn-danger" aria-label={`Delete ${r.name}`}>` with `DeleteIcon`. Each in a `Tooltip` with `announce={false}` (texts: "Edit {name}", "Delete {name} for good, after you confirm").
- `COPY.pc.newLabel` → `'New Character'`. Confirm dialog footer: Cancel `btn`, Delete `btn btn-primary`.

- [x] **Step 3: Run** — `npx vitest run src/features/library` and the guard test — Expected: PASS.

- [x] **Step 4: Commit** — `feat(web): saved lists are tables with icon row actions`

---

### Task 6: Top bar and Back; character pages adopt it

**Files:**
- Create: `src/features/shared/BuilderBar.tsx`, `src/features/shared/BuilderBar.test.tsx`
- Modify: `src/features/character-builder/CharacterBuilder.tsx`, `src/features/character-builder/CharacterBuilderStart.tsx`
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/character-builder/CharacterBuilderStart.test.tsx`

**Interfaces:**
- Produces:
  - `export function BackButton({ label, onBack, dirty = false }: { label: string; onBack: () => void; dirty?: boolean }): JSX.Element` — icon button (`BackIcon`, `aria-label={label}`, tooltip `label`). Not dirty: calls `onBack`. Dirty: opens a `<dialog>` reading "Discard unsaved changes?" with "Keep Editing" (`btn`) and "Discard" (`btn btn-primary`); only Discard calls `onBack`.
  - `export function BuilderBar({ back, children, actions }: { back: ReactNode; children?: ReactNode; actions?: ReactNode }): JSX.Element` — `<div role="group" aria-label="Page actions">`: `back`, `children`, a flexible gap, `actions`. Classes: `mb-3 flex flex-wrap items-center gap-3 border-b border-table-rule bg-parchment pb-3 lg:sticky lg:top-0 lg:z-20 lg:pt-2`.

- [x] **Step 1: Write the failing `BuilderBar.test.tsx`**

- `'Back leaves straight away when nothing is unsaved'`: click "Back to Characters" → `onBack` called once; no dialog.
- `'Back asks first when there are unsaved changes'`: `dirty` → dialog text "Discard unsaved changes?"; `onBack` not called; "Keep Editing" closes it, still not called.
- `'Discard leaves'`: `dirty` → Back → "Discard" → `onBack` called once.
- `'Escape on the dialog keeps the user on the page'`: `dirty` → Back → `fireEvent(dialog, new Event('cancel'))` then `dialog.close()` → `onBack` not called; the Back button has focus again.
- `'bar groups its controls and is axe-clean'`: `getByRole('group', { name: 'Page actions' })` contains the back button, the children and the actions; `axe` passes with the dialog open.

Run — Expected: FAIL (module missing).

- [x] **Step 2: Implement `BuilderBar.tsx`** to those interfaces. Dialog markup as `SavedList`'s delete confirm; focus returns to the Back button on close, as `ExportDialog` does for its trigger. Both dialog buttons get tooltips ("Stay on this page", "Leave without saving").

- [x] **Step 3: Write the failing character-page tests**

- `'the top bar holds Back, Name, Randomise All and Save on a new character'`: all four inside `getByRole('group', { name: 'Page actions' })`; no Export.
- `'a saved character adds Print View and Export to the bar'`.
- `'Back after a step change asks first; Discard goes to /characters'`.
- `'a locked character keeps Back and Export in the bar, with no Save and no Name'` (extend the existing locked test near line 608; Save must stay absent).
- `'save and roll errors show under the bar'`: a failed save's message appears before the steps column in document order.
- `CharacterBuilderStart.test.tsx`: exactly one level-1 heading, it has class `sr-only`, and there is no visible "New Character" title.

- [x] **Step 4: Adopt the bar in `CharacterBuilder.tsx`**

- Above the two-pane grid: `<BuilderBar back={<BackButton label="Back to Characters" dirty={dirty} onBack={() => navigate('/characters')} />} actions={…}>`.
- Children (only when not `locked`): the existing Name label+input and Randomise All button, moved.
- Actions, in order: saved → `<Link to={`/characters/${id}/print`}>Print View</Link>` and the existing `ExportDialog`; not `locked` → the existing Save button, now `btn btn-primary`, same `disabled` expression and tooltip.
- Directly under the bar: the existing `ConflictBanner`, save `InlineError` and roll `InlineError`, moved from the steps column.
- The lock note stays at the top of the steps column. The preview pane's `nav aria-label="Export"` goes.
- `CharacterBuilderStart.tsx` returns only `<CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />` (no wrapper, no `<h1>`, no `usePageHeading`).

- [x] **Step 5: Run** — `npx vitest run src/features/shared/BuilderBar.test.tsx tests/character-builder` and the guard test — Expected: PASS.

- [x] **Step 6: Commit** — `feat(web): shared top bar with Back; character pages use it`

---

### Task 7: NPC builder adopts the bar

**Files:**
- Modify: `src/features/npc-maker/NpcMakerBuilder.tsx`
- Test: `tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: `BuilderBar`, `BackButton` (Task 6).

- [x] **Step 1: Write the failing tests**

- `'the top bar holds Back, Name, Randomise All and Save; Export joins once saved'`.
- `'an untouched new NPC: Back goes to /npcs without asking'`.
- `'after a roll or a name change, Back asks first'`.
- `'after Save, Back leaves without asking'` (existing-id save path: PUT succeeds, then Back).
- `'a conflict Reload clears the unsaved mark'`.
- `'the Advances box stays in the steps column, outside the bar'`: the "Advances" input is not within the "Page actions" group.

Run — Expected: FAIL.

- [x] **Step 2: Implement**

- `const [dirty, setDirty] = useState(false)` and `const edit = (body: Record<string, unknown>) => { setDirty(true); generate.mutate(body); }`, mirroring `CharacterBuilder`. Every user-triggered `generate.mutate(…)` becomes `edit(…)` (step rows, pickers, Randomise All, Advances `onBlur`, Shallya's Mercy); the two calls inside the rehydrate effect stay `generate.mutate`/`mutateAsync`. Name `onChange` also sets dirty. `save.onSuccess` and the rehydrate branch call `setDirty(false)`.
- Bar above the grid: `BackButton label="Back to NPCs"` → `navigate('/npcs')`; children Name + Randomise All; actions `ExportDialog` (when `saved`) then Save (`btn btn-primary`, same `disabled` expression and tooltip).
- Under the bar: the save `ConflictBanner` / `InlineError` (moved from under the preview) and the roll `InlineError`.
- The "Advances" label becomes the first row of the steps column. The block under the preview that held Export and Save goes.

- [x] **Step 3: Run** — `npx vitest run tests/npc-maker/NpcMakerBuilder.test.tsx` and the guard test — Expected: PASS.

- [x] **Step 4: Commit** — `feat(web): NPC builder uses the top bar and tracks unsaved changes`

---

### Task 8: NPC start page — no path label, Back icons, styled intro

**Files:**
- Modify: `src/features/npc-maker/NpcMakerStart.tsx`, `src/features/npc-maker/NpcMakerBuilder.tsx` (remove `entryLabel`), `src/styles/tailwind.css` (two classes)
- Test: `tests/npc-maker/NpcMakerStart.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: `BackButton`.
- Produces: CSS classes `lead` and `lead-ask`. `NpcMakerBuilder` no longer accepts `entryLabel`.

- [x] **Step 1: Update and add tests (failing)**

- Card names: `/As PC from Scratch/`, `/From a NPC Template/`, `/From a Bestiary Entry/`, `/From Scratch as A Vampire/`; costs "9 Steps", "Pick a Template", "Pick a Creature".
- `'the builder shows no path label'`: after picking scratch, vampire, and a bestiary creature, none of "As PC from Scratch", "From Scratch as A Vampire", "bestiary entry" appears as text (replace the two `// entryLabel` assertions at lines 139 and 174).
- `'the start page has a Back to NPCs button'` → navigates to `/npcs`.
- `'a pick page has Back to Start Options instead of a label line'`: after picking the template path, `getByRole('button', { name: 'Back to Start Options' })` returns to the four cards; there is no "Start over" button and no "From a NPC Template." text.
- `'the intro lines carry the lead styles'`: "Create a New Warhammer Fantasy Roleplay Second Edition NPC" has class `lead`; "How would you like to start?" has class `lead-ask`.

- [x] **Step 2: Implement**

- `NpcMakerBuilder`: delete the `entryLabel` prop and its `<p>`.
- `NpcMakerStart`: `seed` holds only the draft; `StatBlockPicker`'s `onPick` is `(draft: NpcDraft) => void`; `ENTRY_CARDS` text per Global Constraints; cards page gets `<BackButton label="Back to NPCs" onBack={() => navigate('/npcs')} />` above the title; pick pages replace the "{title}. Start over" paragraph with `<BackButton label="Back to Start Options" onBack={startOver} />`; the two intro `<p>`s get `className="lead"` and `className="lead-ask"`.
- `tailwind.css` (`@layer components`): `.lead` — centred, italic, `1.1em`, `ink`; `.lead-ask` — centred, display font, small caps, `letter-spacing: 0.05em`, `blood-dark`, with `::before` / `::after` em-dash rules in `table-rule` (`content: '\2014'; content: '\2014' / '';`).
- Update `EXEMPT` in the guard test only if the stray count for `NpcMakerStart.tsx` changed (it should stay 2).

- [x] **Step 3: Run** — `npx vitest run tests/npc-maker` and `tests/design-system` — Expected: PASS.

- [x] **Step 4: Commit** — `feat(web): NPC start page drops the path label, gains Back and styled intro`

---

### Task 9: Headers about 25% smaller

**Files:**
- Modify: `src/styles/tokens.css`, `src/features/stat-block/StatBlock.tsx:315`, `src/features/shared/SiteHeader.tsx:59,100`
- Test: `tests/design-system/type-scale.test.ts` (create)

**Interfaces:**
- Produces: token `--fs-label: 1.3rem` (today's `--fs-h3` value, for the stat-block name and the site header, which do not follow the heading scale).

- [x] **Step 1: Write the failing test**

```ts
import { readTokensCss } from './parse-tokens';
const css = readTokensCss();
const read = (rel: string) => readFileSync(join(srcRoot, rel), 'utf8'); // srcRoot as in gold-usage.test.ts
it('heading scale is the 2026-11-15 one', () => {
  expect(css).toMatch(/--fs-display:\s*clamp\(1\.3rem,\s*4\.5vw,\s*3rem\)/);
  expect(css).toMatch(/--fs-h2:\s*clamp\(1\.2rem,\s*0\.9rem \+ 0\.9vw,\s*1\.55rem\)/);
  expect(css).toMatch(/--fs-h3:\s*1\.1rem/);
  expect(css).toMatch(/--fs-label:\s*1\.3rem/);
});
it('the stat block and the site header keep their size', () => {
  expect(read('features/stat-block/StatBlock.tsx')).not.toMatch(/--fs-h3/);
  expect(read('features/shared/SiteHeader.tsx')).not.toMatch(/--fs-h3/);
});
```

- [x] **Step 2: Implement** — set the three tokens, add `--fs-label`, and switch the three `text-[length:var(--fs-h3)]` uses in `StatBlock.tsx` and `SiteHeader.tsx` to `--fs-label`.

- [x] **Step 3: Run** — `npm test` — Expected: PASS.

- [x] **Step 4: Commit** — `feat(web): headings about a quarter smaller; stat block and site header unchanged`

---

### Task 10: Documentation, full suite, live check

**Files:**
- Modify: `.claude/skills/gardenofmorr-parchment-style/SKILL.md`, `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md` (`### entry-card`, `### button-primary · …`, Typography), `EXPERIENCE.md` (`### entry-card`, NPC Maker start, Print and Export)

- [x] **Step 1: Update the docs** to state, in their own style:
  - Buttons: the class names and looks from Task 1; main action is `blood-dark`; focus ring is 2px `blood`; one look per control (pick one = pill, on/off = button with On state, open/close = caret, else plain); exempt patterns; the guard test.
  - Saved lists are tables with icon row actions. Export dialog uses format pills with a fixed footer.
  - Tooltips are fixed-position, flip, and never affect layout.
  - Create/edit pages share one top bar; Back asks before discarding unsaved changes; the NPC builder shows no path label; entry-card text is capitalised.
  - Heading sizes and `--fs-label`.

- [x] **Step 2: Full verification** — `npm test` and `npm run build`. Expected: both pass.

- [x] **Step 3: Live check in Chrome** against the app run as the README's "Without OAuth (Testing environment)" section describes. At 1400px and at 375px wide, confirm and record:
  - `/characters`, `/npcs`: table reads correctly; at 375px no horizontal scroll and Race/Edited are gone; a tooltip on the last row flips above.
  - Export dialog (from a list row, a saved character, a saved NPC, a bestiary entry): no scrollbar; choosing each format and hovering each button moves nothing; tooltip shows above the dialog; Copy is greyed for PDF.
  - Tooltips in the steps pane near its right and bottom edges are whole and unclipped.
  - `/characters/new`, `/characters/:id`, `/npcs/new`, `/npcs/:id`: same bar in the same place; it stays in view at 1400px while the page and panes scroll; nothing shows through it; at 375px it wraps and scrolls with the page.
  - Back: no prompt when untouched; prompt after an edit; Discard returns to the list.
  - Every button on bestiary, careers, encounters and settings is a slab; filter switches and "Roll for this one" show the On look with a tick; career choices are pills.
  - Keyboard: Tab order follows the visual order; every button shows the blood focus outline.
  - Headers are visibly smaller; the title's outline does not look heavy at the new size (thin `-webkit-text-stroke` on `h1` if it does); a character's Print View and exported PDF/PNG look as they did before.

- [x] **Step 4: Commit** — `docs: button scheme, tables, tooltips, top bar and type scale`

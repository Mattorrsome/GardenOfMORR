# UI Feedback Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tooltip hover delay, small builder-page polish, no creature description in the bestiary Markdown export, ✕ clear buttons + steady no-match warning on the rules lists, and tabs on `/careers`.

**Architecture:** Front-end changes in `src/WFRP.Web` reuse existing shared parts (`Tooltip`, `BuilderTabs`, `.icon-button`, `icons.tsx`); one line removed from the API's `StatBlockMarkdownWriter`. The hover delay is CSS (a delayed `visibility` animation), so no timers and no test churn for the ~19 tests that hover to read a tooltip.

**Tech Stack:** React 19, TypeScript, Tailwind 4 (`src/styles/tailwind.css`), Vitest + RTL + user-event, vitest-axe; .NET 10 xUnit.

**Spec:** `docs/superpowers/specs/2026-12-01-ui-feedback-batch-design.md`

## Global Constraints

- AXE-clean, WCAG AA; never colour alone for state.
- Every `button` keeps a `Tooltip` (`expectEveryButtonHasTooltip` in `src/test/expectButtonTooltips.ts`).
- No hex/`rgb()`/`hsl()` literal outside `src/styles/tokens.css`.
- Hover delay ~500 ms; keyboard focus opens at once; WCAG 1.4.13 behaviour unchanged.
- Icon-button hover glyph colour: `--blood-dark`.
- Careers tab in URL: `?tab=graph`; absent = Careers.
- Web tests: `cd src/WFRP.Web && npx vitest run <path>`; API tests: `dotnet test tests/WFRP.Api.Tests --filter <name>` from repo root.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Pointer hovers, then the same control gets keyboard focus before 500 ms → tooltip shows at once (no delay class). Pinned in Task 1.
2. Careers search typed with no Type filter → the Type box ✕ still appears and clears the search. Pinned in Task 4.
3. Search that matches nothing → warning in the Search row, table area does not render the old "No careers match." paragraph, and "no books selected" still renders in the results area. Pinned in Task 4.
4. On the Exit graph tab, clicking a career link (`?career=`) keeps `tab=graph`. Pinned in Task 5.
5. Reload of `/careers?tab=graph` opens on the Exit graph tab. Pinned in Task 5.

---

### Task 1: Tooltip hover delay

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/Tooltip.tsx` (outer box `<span ref={boxRef}>`)
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (components layer)
- Test: `src/WFRP.Web/src/features/shared/Tooltip.test.tsx`

**Interfaces:**
- Produces: CSS class `tooltip-hover-delay` (hidden, revealed after 500 ms by animation).

- [ ] **Step 1: Write the failing tests** in `Tooltip.test.tsx`:
  - `it('a hover-opened box waits out the hover delay')`: `user.hover(button)` → `screen.getByRole('tooltip').parentElement` has class `tooltip-hover-delay`.
  - `it('keyboard focus shows the box at once, even while hovered')`: `user.hover(button)` then `user.tab()` onto it (or render with a preceding focusable and tab) → tooltip's parent lacks `tooltip-hover-delay`.
- [ ] **Step 2: Run** `npx vitest run src/features/shared/Tooltip.test.tsx` — Expected: the two new tests FAIL.
- [ ] **Step 3: Implement.** Box outer span gets `tooltip-hover-delay` when `hovered && !focused`. In `tailwind.css`:
  ```css
  .tooltip-hover-delay { visibility: hidden; animation: tooltip-reveal 0s 500ms forwards; }
  @keyframes tooltip-reveal { to { visibility: visible; } }
  ```
  Comment in `Tooltip`'s doc block: hover waits ~500 ms (2026-12-01 feedback), focus never does; leaving before then unmounts the box, which cancels it.
- [ ] **Step 4: Run** the Tooltip tests, then the full web suite `npx vitest run` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(web): tooltips open after a hover pause`.

### Task 2: Builder polish — New tooltip, bar padding, red icon hover, wider NPC Maker

**Files:**
- Modify: `src/WFRP.Web/src/features/library/SavedList.tsx:56` (New link)
- Modify: `src/WFRP.Web/src/features/shared/BuilderBar.tsx` (`BuilderBar` className)
- Modify: `src/WFRP.Web/src/styles/tailwind.css:449` (`.icon-button` hover)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx:589` (`<section aria-label="NPC Maker">`)
- Test: `src/WFRP.Web/src/features/library/SavedList.test.tsx`, `src/WFRP.Web/src/features/shared/BuilderBar.test.tsx`, `src/WFRP.Web/tests/design-system/contrast.test.ts`, `src/WFRP.Web/src/features/shared/icons.test.tsx`

- [ ] **Step 1: Write the failing tests:**
  - SavedList: `it('the New link names what it starts on hover')` — hover `link {name: 'New NPC'}` → tooltip text `Start a new NPC`; for `kind: 'pc'` → `Start a new character`.
  - BuilderBar: `it('pads both ends so Back and Save sit off the edge')` — group `Page actions` has classes `px-3`.
  - contrast.test.ts: add pair `['blood-dark', 'parchment-shade'] // icon-button hover glyph` to the AA (4.5:1) list.
  - icons.test.tsx: `it('every icon draws in currentColor so hover can recolour it')` — render each exported icon; every `svg` (and any `path`/`circle` with an explicit `fill`/`stroke`) uses `currentColor` or `none`.
- [ ] **Step 2: Run** those four files — Expected: SavedList and BuilderBar FAIL; contrast and icons PASS or FAIL (they pin the choice either way).
- [ ] **Step 3: Implement:**
  - SavedList: wrap the New `Link` in `<Tooltip text={kind === 'npc' ? 'Start a new NPC' : 'Start a new character'}>` (add a `newTip` field to the existing per-kind copy object).
  - BuilderBar: add `px-3` to the group div.
  - tailwind.css: `.icon-button:not(:disabled, [aria-disabled='true']):hover { @apply text-blood-dark; }` beside the existing hover rule (outside the reduced-motion block — colour is not motion).
  - NpcMakerBuilder section: `className="lg:-mx-[4%]"` (eats part of `main`'s `px-[7%]` at `lg`+ only). Builder may tune the amount by eye in Chrome.
- [ ] **Step 4: Run** the four files, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): New tooltips, padded builder bar, red icon hover, wider NPC Maker`.

### Task 3: No creature description in the bestiary Markdown export

**Files:**
- Modify: `src/WFRP.Api/Export/StatBlockMarkdownWriter.cs:19-22` (delete the `Description` block; update the class doc comment to say the description is never exported)
- Test: `tests/WFRP.Api.Tests/Rules/StatBlockExportTests.cs`

- [ ] **Step 1: Write the failing test** `ExportMd_NeverIncludesTheCreatureDescription`: GET `/api/statblocks/bandit/export.md?skills=true&talents=true` → body does not contain `"Bandits live in the wild"` and still starts with `"# Bandit"`. (Use whatever seeded slug/description the file's existing fixture uses if not `bandit`.)
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter ExportMd_NeverIncludesTheCreatureDescription` — Expected: FAIL.
- [ ] **Step 3: Delete** the `if (!string.IsNullOrEmpty(d.Description))` block.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests --filter StatBlockExport` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(api): bestiary markdown export leaves out the creature description`.

### Task 4: Rules list — ✕ clear buttons and a steady no-match warning

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/icons.tsx` (add `CloseIcon`)
- Modify: `src/WFRP.Web/src/features/shared/RulesListPage.tsx`
- Test: `src/WFRP.Web/src/features/shared/RulesListPage.test.tsx`, `src/WFRP.Web/src/features/careers/CareerList.test.tsx`, bestiary list test (`src/WFRP.Web/src/features/bestiary/BestiaryList.test.tsx` or wherever it lives)

**Interfaces:**
- Produces: `export const CloseIcon = () => <LineIcon d="M4 4l8 8 M12 4l-8 8" />;`
- `RulesListPageProps` unchanged (no new props).

**Behaviour:**
- `single = facets.length === 1`.
- Facet title row: `h2` left, ✕ `icon-button` far right, shown when `g.selected.length > 0 || (single && search !== '')`. Click: clear that facet; if `single`, also `onSearchChange('')`. `aria-label` and tooltip: single → `Clear {lower} and search`, else `Clear {lower}`.
- Search row (replaces the wrapping `<label>`): flex row with `<label htmlFor={inputId}>` title left, then the warning, then (multi-facet only) a clear-all ✕ shown when any facet selected or search non-empty; `aria-label`/tooltip `Clear all filters and search`; clears every facet and the search. Input below, `id={inputId}` (`useId`).
- Warning: `<p role="status">` always rendered in the row (empty when there are matches, so the status region exists before it speaks); when `!booksExplicitlyEmpty && filtered.length === 0` its text is `⚠ {noMatchesText}`, with the glyph in `aria-hidden` span; classes `ml-auto italic text-blood-dark text-[length:var(--fs-small)]`.
- Results area: on no matches render nothing (remove the `<p>{noMatchesText}</p>` branch); `booksExplicitlyEmpty` branch unchanged.
- Remove the "Clear all filters" text button and the per-facet "Clear {lower}" text buttons.

- [ ] **Step 1: Write the failing tests** (RTL by role/label):
  - CareerList `it('one ✕ in the Type box clears the type filter and the search')`: press `Basic`, type in Search → click button `Clear type and search` → Search value `''`, `Basic` `aria-pressed=false`; no button named `Clear all filters`.
  - CareerList `it('the Type ✕ appears for a search alone')`: type in Search → button `Clear type and search` present.
  - CareerList `it('no matches warns beside the Search title, not in the results')`: list response with `items: []` → `getByRole('status')` has text `No careers match.`; no `table`; the status element is a sibling within the Search row (assert `screen.getByText('Search').parentElement` contains it).
  - CareerList existing `'shows "no books selected"…'` keeps passing (results area still shows it, warning empty).
  - Bestiary: `it('each facet ✕ clears only its facet; the Search ✕ clears everything')` — select a Kind and a Faction, type search → `Clear kind` clears kind only; `Clear all filters and search` clears the rest and the search.
  - Keep `expectEveryButtonHasTooltip` and axe tests green.
- [ ] **Step 2: Run** `npx vitest run src/features/shared src/features/careers src/features/bestiary` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** `CloseIcon` and the behaviour above.
- [ ] **Step 4: Run** the same command, then `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Check in Chrome** (`http://localhost:5173/careers`, `/bestiary`): searching to zero results does not move the facet boxes or the heading.
- [ ] **Step 6: Commit** `feat(web): rules lists clear with ✕ and warn of no matches beside Search`.

### Task 5: Tabs on `/careers`

**Files:**
- Modify: `src/WFRP.Web/src/features/careers/CareerList.tsx`
- Modify (only if needed for the heading level inside a tab): `src/WFRP.Web/src/features/careers/CareerGraphPanel.tsx`
- Test: `src/WFRP.Web/src/features/careers/CareerList.test.tsx`

**Interfaces:**
- Consumes: `BuilderTabs({ label, tabs: {id,label,panel}[], selected, onSelect })` from `features/shared/BuilderTabs.tsx`.

**Behaviour:**
- `const [params, setParams] = useSearchParams(); const tab = params.get('tab') === 'graph' ? 'graph' : 'list';`
- `onSelect(id)`: copy `params`, set `tab=graph` or delete `tab`, `setParams(next)` (keep `career`/`to`).
- `<BuilderTabs label="Careers views" tabs={[{id:'list',label:'Careers',panel:<list boundary/>},{id:'graph',label:'Exit graph',panel: listHeld ? null : <CareerGraphPanel/>}]} …/>`; both stay mounted (BuilderTabs already does this). Keep the existing one-page-loader-at-a-time rule.
- Heading: the page `h1` "Careers" must sit above the tablist and show on both tabs. Add optional prop `ownHeading?: boolean` (default `true`) to `RulesListPage`; when `false` it renders no `h1` and skips `usePageHeading` (the table `caption` stays). `CareerList` renders `<section className="mx-auto max-w-4xl">` with its own `<h1 ref={usePageHeading('Careers')} tabIndex={-1}>Careers</h1>`, then `BuilderTabs`, passing `ownHeading={false}`. Bestiary unchanged.
- Remove `mt-8` from `CareerGraphPanel`'s section (it no longer follows the list).
- Add `src/WFRP.Web/src/features/shared/RulesListPage.tsx` to this task's modified files.

- [ ] **Step 1: Write the failing tests:**
  - `it('shows Careers and Exit graph tabs, Careers selected by default')` — `getByRole('tab', {name:'Careers'})` `aria-selected=true`; the Exit graph panel hidden.
  - `it('selecting Exit graph puts tab=graph in the URL and shows the graph')` — render under a `MemoryRouter` with a location probe; click tab → probe shows `?tab=graph`; `heading {name:'Exit graph'}` visible.
  - `it('/careers?tab=graph opens on the Exit graph tab')` — `initialEntries={['/careers?tab=graph']}` → that tab selected, and exactly one `heading {level:1, name:'Careers'}` visible.
  - `it('a career picked in the graph keeps the graph tab')` — start at `?tab=graph`, with a graph fixture of two nodes, pick a career in the graph's select → URL has both `tab=graph` and `career=`.
  - Existing loader tests (`cold load shows exactly one page loader`, `a slow exit graph never puts a page loader under the working list`) still pass.
- [ ] **Step 2: Run** `npx vitest run src/features/careers` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** the behaviour above.
- [ ] **Step 4: Run** `npx vitest run src/features/careers`, then `npx vitest run` and `npm run build` — Expected: PASS, build succeeds.
- [ ] **Step 5: Check in Chrome** `/careers`: arrow keys move between tabs; filtering the list never moves the graph; reload on the graph tab stays there.
- [ ] **Step 6: Commit** `feat(web): careers list and exit graph as tabs`.

# UX Audit Batch 3 (Builders) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One vertical page scroll and no sideways scroll in both builders; a tilted d10, scroll-with-arrows Expand/Collapse icons, a Chaos-star spinner; clearer career choices; a phone-friendly bar with Print View moved into Export; a blank-draft hint.

**Architecture:** Class-level layout fixes in `CharacterBuilder.tsx`, `NpcMakerBuilder.tsx`, `ProfileTable.tsx`, `StepRow.tsx`, `BuilderBar.tsx`; icons in `shared/icons.tsx`; the loader art replaces `shared/Hourglass.tsx` (CSS in `styles/tailwind.css`); `ExportDialog` gains an optional print-view link.

**Tech Stack:** React 19, TypeScript, Tailwind 4.1, React Router 7, Vitest + RTL + user-event + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-01-ux-audit-batch-3-builders-design.md`

## Global Constraints

- AXE-clean, WCAG AA, never colour alone; every `button` in a `Tooltip`; targets ≥24px; sizes via `.btn` / `.icon-button` / `.pill` / `control-h` — no bare `min-h-11` in `src/features` (a design-system test enforces it).
- No hex/`rgb()`/`hsl()` outside `src/styles/tokens.css`; icons draw in `currentColor`, `aria-hidden`.
- AD-12: print/export output unchanged — Expand/Collapse stays `print:hidden`.
- Preview scrolls with the page (not sticky).
- Web root `src/WFRP.Web`; `npx vitest run <path>`; full suite baseline 653/653 (~10 min, run once in the foreground after the final edit); `npm run build` must pass.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Advancement tab at `lg` with buy buttons showing: no element scrolls sideways. Pinned in Task 1 (DOM width guard over both tabs is impossible in jsdom — assert the Taken cell stacks its button under the number, and no `overflow-y-auto`/`max-h-[80vh]` remains).
2. Reduced-motion users see a still star (no animation). Pinned in Task 3 (CSS source test).
3. A career group with one option that still needs a specialisation typed ("any") is a real choice, not a fixed grant. Pinned in Task 4.
4. Print view link absent for unsaved drafts (no id) and for the bestiary export. Pinned in Task 5.
5. Phone bar keeps Back first and Save last in DOM order (keyboard order matches visual). Pinned in Task 5.

---

### Task 1: One page scroll, no sideways scroll

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx:327-358`, `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx:653-684` (drop `lg:max-h-[80vh] lg:overflow-y-auto` and the paddings that only existed for the scrollbar)
- Modify: `src/WFRP.Web/src/features/advancement/ProfileTable.tsx` (Taken cells: the number, then the buy/undo buttons on a line below, centred — `flex flex-col items-center`)
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`, `src/features/advancement/ProfileTable.test.tsx`, `tests/design-system/` (new `single-scroll.test.ts`)

- [x] **Step 1: Write the failing tests**
  - `single-scroll.test.ts`: read `CharacterBuilder.tsx` and `NpcMakerBuilder.tsx` as text; neither contains `max-h-[80vh]` nor `overflow-y-auto`.
  - ProfileTable: `it('Taken stacks its buttons under the number')` — the Taken cell for WS has a wrapper with classes `flex-col`, the number text first, the `Buy +5% WS`-style button (use the existing accessible name) after it.
  - Both builders: the steps column and the preview column are plain grid children (no element with `overflow-y-auto` inside the builder section).
- [x] **Step 2: Run** `npx vitest run tests/design-system/single-scroll.test.ts src/features/advancement tests/character-builder tests/npc-maker` — Expected: FAIL.
- [x] **Step 3: Implement** as above.
- [x] **Step 4: Run** the same paths — Expected: PASS.
- [x] **Step 5: Commit** `feat(web): builders scroll once with the page; profile table fits its column`.

### Task 2: Tilted d10 and scroll Expand/Collapse icons

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/icons.tsx` (`DiceIcon` tilt; add `ExpandScrollIcon`, `CollapseScrollIcon`)
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx` (~338, the Expand/Collapse button)
- Test: `src/WFRP.Web/src/features/shared/icons.test.tsx`, `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`

**Interfaces:**
- Produces: `export function ExpandScrollIcon(): JSX.Element`, `export function CollapseScrollIcon(): JSX.Element` — line art, `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `aria-hidden`.

- [x] **Step 1: Write the failing tests**
  - icons: `DiceIcon` svg has a `<g>` with `transform` containing `rotate(` (between 10 and 20 degrees, e.g. `rotate(-15 12 12)` or `rotate(15 12 12)`); both scroll icons render `aria-hidden` svgs in `currentColor` and differ from each other (their markup is not equal); add both to the existing currentColor/aria-hidden icon lists.
  - StatBlock: `button {name: 'Expand all'}` is an `.icon-button` (no visible text), inside a Tooltip, `print:hidden`; clicking it changes its name to `Collapse all`; existing toggle tests stay green.
- [x] **Step 2: Run** `npx vitest run src/features/shared/icons.test.tsx src/features/stat-block` — Expected: FAIL.
- [x] **Step 3: Implement.** `DiceIcon`: wrap the current paths in `<g transform="rotate(-15 12 12)">`. Scroll icon: a small rolled parchment on the left (rect with rounded rolled ends, 2-3 text lines) and on the right a vertical arrow pair — Expand: top arrow pointing up, bottom pointing down (apart); Collapse: top pointing down, bottom pointing up (together). Follow the reference image `C:/Projects/WFRP2e/expand_Icon.png` (bars + right-side arrows). Drop the button's `btn` and `min-w-[12ch]` classes for `icon-button` (square).
- [x] **Step 4: Run** them, render both icons to PNG headless for a visual check (the controller will also check), then commit.
- [x] **Step 5: Commit** `feat(web): tilted d10; scroll icons for expand and collapse all`.

### Task 3: Chaos-star loader

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/Hourglass.tsx` → rename to `ChaosStarLoader.tsx` (export `ChaosStarLoader({ size }: { size: 'page' | 'local' })`), update `PageLoader.tsx` and `LocalLoader.tsx` imports
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (replace the `.hourglass-*` rules and keyframes with `.chaos-star-spin`)
- Test: `src/WFRP.Web/src/features/shared/Loaders.test.tsx`, `tests/design-system/` (CSS check, add to an existing design-system test or new `loader-motion.test.ts`)

**Interfaces:**
- Produces: `ChaosStarLoader({ size: 'page' | 'local' }): JSX.Element` — `aria-hidden` svg; an eight-arrow Chaos star in a `<g className="chaos-star-spin">`; the skull (reuse the existing `Skull` drawing from Hourglass.tsx, token fill classes) outside that group so it doesn't rotate; `h-24` for page, `h-[22px]` for local (as Hourglass).

- [x] **Step 1: Write the failing tests**
  - Loaders: page and local loaders render an svg with a `.chaos-star-spin` group containing 8 arrow shapes and a skull group that is **not** inside `.chaos-star-spin`; no `.hourglass-turn` remains; existing loader timing/`aria-busy`/status tests stay green.
  - CSS: `tailwind.css` defines `.chaos-star-spin` with an `animation` using `rotate`, `transform-box: fill-box` / `transform-origin: center`, and a `@media (prefers-reduced-motion: reduce)` rule setting `.chaos-star-spin { animation: none }`; no `hourglass` selectors remain.
- [x] **Step 2: Run** `npx vitest run src/features/shared/Loaders.test.tsx tests/design-system` — Expected: FAIL.
- [x] **Step 3: Implement.** Star: eight arrows from the centre (rotations 0,45,…,315 — the deleted `ChaosStar`/`ROTATIONS` helper is in git history at `f4688d8:src/WFRP.Web/src/features/shared/icons.tsx` and can be adapted), `fill-blood-dark` or `stroke-gold` token classes; spin ~3s linear infinite.
- [x] **Step 4: Run** them, then `npx vitest run` and `npm run build` — Expected: PASS.
- [x] **Step 5: Commit** `feat(web): Chaos-star loader with a still skull`.

### Task 4: Career choices and phone step rows (B5, B4)

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/StepRow.tsx` (`ChoiceGroupPicker` ~256-306; `StepRow` grid ~107)
- Test: the existing StepRow / ChoiceGroupPicker tests (`src/features/npc-maker/StepRow.test.tsx` or `tests/npc-maker/*`), plus builder tests that query choice pills

**Behaviour:**
- A group is a **fixed grant** when it has exactly one option and that option doesn't need a typed specialisation (`needsSpec` / "any" text, whatever field the option schema uses); otherwise it is a **real choice**.
- Per kind heading: fixed grants render as plain inline text, comma-separated, each with its ▶ rule-text disclosure (same `ChoiceOption` disclosure, no radio pill); real choices render each group on its own line: `Pick one:` then the pills with "or" between (as now). Drop the trailing "— pick one".
- Fixed grants still count as chosen (no change to data/onPick); radiogroup semantics only on real choices.
- `StepRow` below `sm`: the value cell spans the full row under label and buttons (`col-span-full sm:col-auto` or equivalent row-2 placement); `sm`+ unchanged.

- [x] **Step 1: Write the failing tests**
  - Woodsman-like fixture: `Perception` (single option) renders as text, not `role=radio`; its `About Perception` ▶ still toggles rule text; `Follow Trail` / `Set Trap` are radios in a `radiogroup` preceded by text `Pick one:`; no text `— pick one`.
  - A single-option group needing a specialisation is still a radio/real choice (Review Focus 3).
  - StepRow: the value element has class `col-span-full` and `sm:col-auto` (or the chosen equivalent pair).
  - Axe clean on the picker.
- [x] **Step 2: Run** `npx vitest run src/features/npc-maker tests/npc-maker tests/character-builder` — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the same, then commit.
- [x] **Step 5: Commit** `feat(web): career choices show fixed grants as text and real picks as pills`.

### Task 5: Phone bar, Print View in Export, blank-draft hint (B3, B6, B7)

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/BuilderBar.tsx`, `src/WFRP.Web/src/features/shared/ExportDialog.tsx`, `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx:271-290`, `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx:600-640`
- Test: `src/features/shared/BuilderBar.test.tsx`, `src/features/shared/ExportDialog.test.tsx`, `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- `ExportDialog` gains optional prop `printHref?: string` — when set, the dialog shows a link `Open print view` (`target="_blank"`, `rel="noopener"`) to it.

**Behaviour:**
- Bar below `sm`: row 1 Back + Name field (full width) + Randomise; row 2 the actions in DOM/visual order Preview · Export · Save (Save last). `sm`+ unchanged.
- The "Print View" link leaves both builder bars; both builders pass `printHref={`/characters/${id}/print`}` to `ExportDialog` only when the character/NPC is saved.
- Blank-draft hint: when the draft is empty (character: no sex, race or career; NPC: same `draftIsEmpty` rule already used for Save), a muted line under the bar: `Roll or pick Sex and Race to begin — or roll everything with the d10.`

- [x] **Step 1: Write the failing tests**
  - ExportDialog: with `printHref` the open dialog has link `Open print view` → that href, `target=_blank`; without it no such link; bestiary detail export has none.
  - Both builders: no link `Print View` in the bar; saved → Export dialog offers `Open print view` to `/characters/{id}/print`; new/unsaved → not offered.
  - BuilderBar: the actions container has classes for a full-width second row below `sm` (e.g. `w-full sm:w-auto` + `justify-end`), and in DOM order Back precedes the name field and Save is the last button.
  - Hint: blank draft shows the exact hint text; after picking a race it is gone; saved characters never show it.
- [x] **Step 2: Run** `npx vitest run src/features/shared tests/character-builder tests/npc-maker` — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the same, then `npx vitest run` (full, foreground) and `npm run build` — Expected: PASS.
- [x] **Step 5: Commit** `feat(web): phone-friendly builder bar, print view in Export, blank-draft hint`.

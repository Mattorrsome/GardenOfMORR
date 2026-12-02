# UX audit batch 4 — NPC Maker start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search in the NPC Maker's stat-block pickers, and a "Make NPC from this" button on Creature/NPC bestiary pages that opens a seeded `/npcs/new`.

**Architecture:** `StatBlockPicker` (in `NpcMakerStart.tsx`) filters its already-loaded list by name client-side and reuses the shared `NoMatchStatus` line. `BestiaryDetail` navigates to `/npcs/new` with router state `{ fromStatBlock: { slug, kind } }`; `NpcMakerStart` reads it, opens the matching picker path and has the picker load that slug once — the same load/error path a click uses.

**Tech Stack:** React 19, React Router 7 (data router), TanStack Query 5, Vitest + RTL.

**Spec:** `docs/superpowers/specs/2026-12-02-ux-audit-batch-4-npc-start-design.md`

## Global Constraints

- Web only (`src/WFRP.Web`). No new dependency, no API change.
- Only kinds `Creature` and `NPC` start an NPC; Animal, Mount, Benchmark never do. Bestiary picker keeps `kind=Creature`.
- No-match copy: "No stat blocks match." via the shared `NoMatchStatus` (`features/shared/RulesListPage.tsx`) on the Search label row.
- Button copy "Make NPC from this"; its Tooltip "Start an NPC from {name}"; `print:hidden`.
- AXE-clean, WCAG AA; visible Search label; every button in a `Tooltip`; `.btn`/`control-h` sizing, no bare `min-h-11` in `src/features`; no hex outside `tokens.css`; AD-12: `StatBlock` renderer unchanged (button goes in its `actions` slot next to `ExportDialog`).
- Tests from `src/WFRP.Web`: `npx vitest run <path>`; full `npx vitest run` (baseline 692); `npm run build`.

## Review Focus

1. Search with leading/trailing spaces or different case ("  RAT ") still matches "Clanrat". (Task 1 test.)
2. Clearing the search restores every card and removes the warning. (Task 1 test.)
3. Opening `/npcs/new` normally (no state) still shows the four entry cards — state seeding never fires by accident. (Task 2 test.)
4. A stale slug in state (404) shows the picker with the existing InlineError, not a blank page. (Task 2 test.)
5. Back from the seeded builder asks first (batch-2 guard) — existing guard covers seeded drafts; one assertion in Task 2.

---

### Task 1: Picker search

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx` (`StatBlockPicker`)
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerStart.test.tsx`

**Interfaces:**
- Consumes: `NoMatchStatus({ text: string | null })` from `../shared/RulesListPage`.
- Produces: nothing new for Task 2 beyond unchanged `StatBlockPicker({ kind, onPick })` (Task 2 adds a prop).

- [ ] **Step 1: Failing tests** (mock the list as existing picker tests do, e.g. Clanrat, Giant Rat, Bandit):
  - typing "rat" in the field labelled "Search" → Clanrat and Giant Rat cards (buttons by name) shown, Bandit not.
  - typing "  RAT " → same result.
  - typing "zzz" → no card buttons; `getByRole('status')` has text "No stat blocks match.".
  - clearing the field → all three back; status empty.
  - template path (`kind=NPC`) also has the Search field.
  - axe clean with a query typed.
- [ ] **Step 2:** Run `npx vitest run tests/npc-maker/NpcMakerStart.test.tsx` — FAIL.
- [ ] **Step 3:** In `StatBlockPicker`: `useState('')` search; filter `data.items` by `name.toLowerCase().includes(search.trim().toLowerCase())`; above the list a row `flex control-h items-center gap-2` with `<label className="title-label text-[length:var(--fs-h3)]">Search</label>` + `<NoMatchStatus text={filtered.length === 0 && data.items.length > 0 ? 'No stat blocks match.' : null} />`, then `<input type="search">` styled like `RulesListPage`'s search input (copy its classes). Keep the existing empty-list `<p>No stat blocks match.</p>` only for an empty server list.
- [ ] **Step 4:** Run test — PASS; full suite + build.
- [ ] **Step 5:** Commit `feat(web): search the NPC Maker's template and bestiary pickers`.

### Task 2: "Make NPC from this"

**Files:**
- Modify: `src/WFRP.Web/src/features/bestiary/BestiaryDetail.tsx`
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx`
- Test: `src/WFRP.Web/src/features/bestiary/BestiaryDetail.test.tsx`, `src/WFRP.Web/tests/npc-maker/NpcMakerStart.test.tsx`

**Interfaces:**
- Produces: router state type `export type NpcStartState = { fromStatBlock: { slug: string; kind: 'Creature' | 'NPC' } }` exported from `NpcMakerStart.tsx`.
- `StatBlockPicker({ kind, onPick, initialSlug }: { kind: string; onPick: (d: NpcDraft) => void; initialSlug?: string })` — when `initialSlug` is set, calls its existing `load(initialSlug)` once on mount (errors show in the existing `InlineError`).
- `NpcMakerStart`: reads `useLocation().state as NpcStartState | null`; if present, initial `entryPath` = `'bestiary'` for Creature, `'template'` for NPC, and passes `initialSlug` to the picker.
- `BestiaryDetail`: when `data.kind` is `Creature` or `NPC`, renders in `StatBlock`'s `actions` (beside `ExportDialog`) a `<Tooltip text={`Start an NPC from ${data.name}`}>` `<button className="btn print:hidden">Make NPC from this</button>` that calls `navigate('/npcs/new', { state: { fromStatBlock: { slug: data.slug, kind: data.kind } } satisfies NpcStartState })`.

- [ ] **Step 1: Failing tests:**
  - BestiaryDetail: kind Creature → button "Make NPC from this" present; kind NPC → present; kind Animal, Mount → absent (`queryByRole('button', { name: 'Make NPC from this' })` null).
  - BestiaryDetail: click (with `extraRoutes` `/npcs/new` rendering `<NpcMakerStart />`, detail fetch mocked) → NPC Maker builder shows seeded from that creature (assert something `fromStatBlockDetail` carries, as existing picker-seed tests do).
  - NpcMakerStart with no state → the four entry cards shown (Review Focus 3).
  - NpcMakerStart with state for a slug whose detail fetch 404s → picker heading/search visible plus the InlineError for "start this NPC" (Review Focus 4).
  - Seeded via state, click "Back to NPCs" → dialog "Discard unsaved changes?" (Review Focus 5; stub `HTMLDialogElement.prototype.showModal` as the other tests in that file do).
- [ ] **Step 2:** Run both test files — FAIL.
- [ ] **Step 3:** Implement per Interfaces.
- [ ] **Step 4:** Run tests — PASS; full suite + build.
- [ ] **Step 5:** Commit `feat(web): Make NPC from this on Creature and NPC bestiary pages`.

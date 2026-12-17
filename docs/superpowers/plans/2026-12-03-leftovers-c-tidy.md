# Leftovers batch C — tidiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deterministic BookCode failure test, readable BestiaryDetail actions, and ingest that agrees with the seed's "Old World Bestiary Destriers only".

**Architecture:** Three independent edits: one web test, one web refactor, one ingest exclusion + mapping cleanup.

**Tech Stack:** React 19 + Vitest/RTL + TanStack Query 5; Python ingest + pytest.

**Spec:** `docs/superpowers/specs/2026-12-03-leftovers-c-tidy-design.md`

## Global Constraints

- Never re-run ingest over `data/seed/` (CLAUDE.md); seed and `rules.sqlite` untouched.
- Web tests from `src/WFRP.Web`: `npx vitest run <path>`; full `npx vitest run` (baseline 743); `npm run build`.
- Python tests from repo root: `uv run --with pytest --with jsonschema --with referencing pytest tools/ingest/tests -q`.

## Review Focus

1. Core Destrier exclusion matches only Common Animals' `destrier`, never Mounts' `destriers` or the equipment/trapping "Destrier" (Task 3 test).
2. A future stat block missing a mapping entry still raises `IngestError` (exclusion is not a blanket skip) (Task 3 test).
3. BookCode test still fails if the component stopped falling back on error (Task 1, verify by temporary mutation).
4. BestiaryDetail "Make NPC from this" still hidden for kinds that can't seed an NPC (existing tests).

---

### Task 1: BookCode failure test without a timer (item 11)

**Files:** Modify `src/WFRP.Web/src/features/shared/BookCode.test.tsx`.

- [x] **Step 1:** In "keeps the code when the request fails", take `queryClient` from `renderWithProviders(...)`; replace the `setTimeout` `act` with `await vi.waitFor(() => expect(queryClient.getQueryState(['books'])?.status).toBe('error'))`; keep `expect(screen.getByText('OWB')).toBeInTheDocument()`. Remove the now-unused `act` import if unused.
- [x] **Step 2:** Prove it bites: temporarily change `BookCode.tsx` to render `''` when `isError`; run `npx vitest run src/features/shared/BookCode.test.tsx` — FAIL; revert; run — PASS.
- [x] **Step 3:** Commit `test(web): BookCode failure test waits on query state, not a timer`.

### Task 2: BestiaryDetail actions as a named const (item 12)

**Files:** Modify `src/WFRP.Web/src/features/bestiary/BestiaryDetail.tsx`.

- [x] **Step 1:** Inside the render callback, before `return`, `const actions = (<>…</>)` holding the ExportDialog and the `kind &&` Tooltip/button exactly as today; pass `actions={actions}`. No line over ~120 chars in the moved block.
- [x] **Step 2:** `npx vitest run src/features/bestiary` PASS unchanged; full suite + build PASS.
- [x] **Step 3:** Commit `refactor(web): name BestiaryDetail stat-block actions`.

### Task 3: Ingest drops the core-book Destrier (item 13)

**Files:** Modify `tools/ingest/parsers/stat_block.py`, `data/mappings/hit_locations.json`; Test `tools/ingest/tests/test_stat_block.py`.

- [x] **Step 1: Failing tests** in `test_stat_block.py`:
  - `test_core_book_destrier_is_excluded_old_world_bestiary_destriers_stays`: no row with slug `destrier`; exactly one row with slug `destriers`, kind `Mount`.
  - update counts: total `105` → `104`, `Animal` `13` → `12` (docstrings say why: core Destrier dropped, batch 6).
  - `test_a_missing_hit_location_entry_still_raises`: build with a mapping lacking one non-excluded slug (e.g. `bear`) → `IngestError` mentioning `no hit_locations.json entry`.
- [x] **Step 2:** Run python tests — new/updated FAIL (exclusion missing); missing-entry test may already pass.
- [x] **Step 3:** In `stat_block.py` add `EXCLUDED = {(COMMON_ANIMALS_SOURCE_FILE, "destrier")}`-style exclusion keyed on source file + slug, applied before the hit-location lookup (no row, no special rules); document it in the module docstring next to `Were` and fix the recount text (105 → 104). Delete `"destrier"` from `data/mappings/hit_locations.json`.
- [x] **Step 4:** Python tests PASS. If the special-rule count (110) moves, update it with a comment naming the dropped rule(s).
- [x] **Step 5:** Commit `fix(ingest): skip the core-book Destrier; drop its hit-location mapping`.

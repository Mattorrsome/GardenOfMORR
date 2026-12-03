# Leftovers batch A — behaviour fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keyboard focus survives a delete, the encounter runner never applies a stale roll or fails silently, and a creature-seeded NPC can be saved.

**Architecture:** Three independent web fixes: list pages move focus after a delete; RollPanel drops late roll responses and the damage form reports invalid input and server errors on its existing warning line; NpcMakerBuilder's `draftIsEmpty` counts a stat-block seed as content.

**Tech Stack:** React 19, TanStack Query 5, Vitest + RTL (+ vitest-axe).

**Spec:** `docs/superpowers/specs/2026-12-03-leftovers-a-behaviour-design.md`

## Global Constraints

- Web only (`src/WFRP.Web`); no API change; no new dependency.
- Copy: "Enter raw damage as a whole number, 0 or more."
- Warnings: ⚠ + words, `role="status"`, always mounted (existing `NoMatchStatus` on the damage form).
- AXE-clean, WCAG AA; every button in a `Tooltip`; never remove icons; no hex outside `tokens.css`.
- Commands from `src/WFRP.Web`: `npx vitest run <path>`; full `npx vitest run` (baseline 722); `npm run build`.

## Review Focus

1. Deleting the only row leaves focus on the h1, not on `body`. (Task 1 test.)
2. A failed delete (409/404) does not move focus. (Task 1 test.)
3. Roll for A, switch to B before the response → no Apply button appears; a roll for B afterwards still works. (Task 2 test.)
4. Amount "", "-1", "2.5", "abc" all warn and send nothing; "0" is valid. (Task 2 test.)
5. A loaded saved NPC that was itself seeded from a stat block (race null) still has Save enabled when dirty. (Task 3 test.)

---

### Task 1: Focus after a confirmed delete

**Files:**
- Modify: `src/WFRP.Web/src/features/library/SavedList.tsx`, `src/WFRP.Web/src/features/encounters/EncounterList.tsx`
- Test: `src/WFRP.Web/src/features/library/SavedList.test.tsx`, `src/WFRP.Web/src/features/encounters/EncounterList.test.tsx`

- [ ] **Step 1: Failing tests** (both lists, mock DELETE 204 then the refetched list):
  - delete the middle of three rows → focus on the next row's name link.
  - delete the last row → focus on the previous row's name link.
  - delete the only row → focus on the h1 (heading "NPCs" / "Encounters").
  - DELETE returns 409 → focus stays where the dialog returned it (not moved to a row/h1).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** On delete success, remember the deleted row's index; after the refreshed list renders, focus the row link at `min(index, rows.length - 1)` or the h1 when empty (the h1 ref from `usePageHeading`). Keep it to one small piece of state per page; no shared abstraction unless both pages end up identical (then one helper in `features/shared/`).
- [ ] **Step 4:** Run tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `fix(web): keep keyboard focus in the list after a delete`.

### Task 2: Encounter runner — stale roll, invalid amount, visible errors

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/RollPanel.tsx` (~L60-135), `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx` (damage form + `applyDamage` ~L85-95)
- Test: `src/WFRP.Web/src/features/encounters/RollPanel.test.tsx`, `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`

- [ ] **Step 1: Failing tests:**
  - RollPanel: roll against A with a delayed response, change target to B, resolve the response → no "Apply damage" button; then roll against B → its Apply button shows.
  - Runner: for amounts "", "-1", "2.5", "abc" → no damage POST; status "Enter raw damage as a whole number, 0 or more."; amount input focused. Amount "0" with a location → POST sent.
  - Runner: damage POST returns 400 `{ code: 'unknown_location', message: "'X' is not a hit location for Bandit A: …" }` → the status line shows that message (and the live region still announces it).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** RollPanel: record the target id when the roll is sent (ref); on response, set the attack only if it still equals the current target. Runner: validate amount before the location check, using the same status line (one message at a time; typing in the amount or location clears it). In `applyDamage`'s catch, set the status message from the error as well as announcing.
- [ ] **Step 4:** Run tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `fix(web): runner drops stale rolls and says why damage was not applied`.

### Task 3: Creature-seeded NPC is not blank

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (`draftIsEmpty` ~L343; the unsaved-guard expression ~L320 should reuse `draftIsEmpty` instead of its own copy if they now match)
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

- [ ] **Step 1: Failing tests:**
  - new NPC seeded from a stat block with race/sex/career null (e.g. a Giant Rat fixture with `statBlockSlug: 'giant-rat'`): the hint "Roll or pick Sex and Race to begin" is absent and Save is enabled.
  - Review Focus 5: a loaded saved NPC with `statBlockSlug` set and race null, after an edit → Save enabled.
  - a truly blank new NPC → hint shown, Save disabled (unchanged).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** `draftIsEmpty = race === null && sex === null && careerSlug === null && statBlockSlug === null`; dedupe the guard's copy. `CharacterBuilder` is unchanged (characters are never stat-block seeded).
- [ ] **Step 4:** Run tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `fix(web): a stat-block seeded NPC can be saved`.

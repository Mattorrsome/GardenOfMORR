# Leftovers batch B — layout fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Full site name on laptops, whole-word phone headings, standard-size damage controls, finger-sized ▶ taps, aligned phone step rows.

**Architecture:** Class-level changes in four components; jsdom tests assert classes, headless captures prove layout.

**Tech Stack:** React 19, Tailwind 4.1, Vitest + RTL; headless Chromium capture script.

**Spec:** `docs/superpowers/specs/2026-12-03-leftovers-b-layout-design.md`

## Global Constraints

- Web only; never remove icons (the ☰ button stays at every width).
- No horizontal scroll at 320, 390, 1024, 1280, 1400 px.
- `control-h` for control sizing; no bare `min-h-11` in `src/features`; no hex outside `tokens.css`; AXE-clean.
- Capture (PowerShell, Vite for the worktree on 5174 + API on 5109):
  `$s="C:\Users\matto\AppData\Local\Temp\claude\b5fbd91865e93587\643d1b35-ba1a-4289-86ad-60748e4f3826\scratchpad"; $env:WEB_PORT='5174'; foreach ($w in 320,390,1024,1280,1400) { node "$s\shots.mjs" "$s\lb" $w <paths> }` — every `page` line `doc ≤ win`.
- Web tests from `src/WFRP.Web`: `npx vitest run <path>`; full `npx vitest run` (baseline 740); `npm run build`.

## Review Focus

1. At 1100 px the wordmark reads "THE GARDEN OF MORR" in full and the breadcrumb crumb shows; at 1280 the inline links appear. (Task 1 capture + class test.)
2. At 320 px no phone heading splits mid-word and nothing overflows. (Task 2 capture.)
3. The ▶ hit area never overlaps the neighbouring pill/name enough to steal its click under a mouse (extension applies on coarse pointers only). (Task 3 class test.)
4. Desktop (`sm:` and up) step-row layout unchanged. (Task 3 class test.)
5. Damage form row still fits at 390 px with 44px controls. (Task 2 capture.)

---

### Task 1: Header links from `xl` (item 6)

**Files:** Modify `src/WFRP.Web/src/features/shared/SiteHeader.tsx`; Test `src/WFRP.Web/src/features/shared/SiteHeader.test.tsx`.

- [ ] **Step 1: Failing tests:** the "Sections" nav wrapper has classes `hidden xl:flex` (not `lg:flex`); the breadcrumb arrow and section crumb carry `xl:hidden` (not `lg:hidden`); links have no `lg:`-only padding/gap/font classes left (they use the `xl` values plainly).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Switch the breakpoint to `xl`; drop the batch-6 `lg`/`xl` link tightening (links exist only at `xl`; keep the `xl` sizes); update the header comments.
- [ ] **Step 4:** SiteHeader tests + full suite + build PASS; capture `/bestiary` at 1024, 1280, 1400, 390 — no overflow; at 1024 the wordmark is not truncated (look at the PNG).
- [ ] **Step 5:** Commit `fix(web): header section links from 1280px; full site name on laptops`.

### Task 2: Phone headings + damage form sizing (items 7, 8)

**Files:** Modify `src/WFRP.Web/src/features/advancement/ProfileTable.tsx` (phone-only table header cells), `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx` (apply-damage form); Tests `src/WFRP.Web/src/features/advancement/ProfileTable.test.tsx` (or its existing test file), `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`.

- [ ] **Step 1: Failing tests:** phone header cells no longer carry `[overflow-wrap:anywhere]` and carry a smaller-than-current font class below `sm`; the damage amount input, hit-location select and Ignore-armour label carry `control-h`.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement (font size: pick the smallest existing token that fits "Taken" in the 30% column at 320 px — check by capture; `whitespace-nowrap` on the abbreviation if needed).
- [ ] **Step 4:** Tests + full suite + build PASS; capture `/characters/<an existing id>` with `CLICK=Advancement` at 320 and 390 (no overflow, headings whole — look at the 320 PNG) and `/encounters/<an existing id>` at 390 and 1024.
- [ ] **Step 5:** Commit `fix(web): whole-word phone profile headings; damage form controls at standard size`.

### Task 3: Grant ▶ tap area + phone step rows (items 9, 10)

**Files:** Modify `src/WFRP.Web/src/features/npc-maker/StepRow.tsx`; Test `src/WFRP.Web/tests/npc-maker/StepRow.test.tsx`.

- [ ] **Step 1: Failing tests:** the fixed-grant ▶ button has a coarse-pointer hit-area extension (e.g. classes `relative` and a `pointer-coarse:after:…` inset pseudo-element giving ≥44px width) and no added visible width/margin; the step value cell carries a phone column start aligned to the label (e.g. `col-start-2` below `sm`) and keeps its `sm:` classes unchanged.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement per spec items 9 and 10.
- [ ] **Step 4:** Tests + full suite + build PASS; capture `/npcs/<an existing id>` at 390 and 1024 (no overflow; value under label on phone; desktop unchanged — compare with a pre-change capture).
- [ ] **Step 5:** Commit `fix(web): finger-sized tap on grant rule text; phone step values align with their label`.

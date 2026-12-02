# UX audit batch 6 — navigation and data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clean the bestiary seed's faction/description slips, put the section links in the desktop header, and show book names instead of codes in list Book columns.

**Architecture:** Hand edits to `data/seed/stat_block.seed.json` + rebuild `rules.sqlite`; `SiteHeader` renders `NAV_LINKS` inline from `lg`; `BookCode` renders the book title from `/api/books`.

**Tech Stack:** JSON seed + Python build (`uv`), .NET 10 xUnit, React 19 + Tailwind 4.1, Vitest + RTL.

**Spec:** `docs/superpowers/specs/2026-12-02-ux-audit-batch-6-nav-data-design.md`

## Global Constraints

- Seed: hand edits only — never re-run ingest over `data/seed/*.seed.json`. Rebuild with `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` (writes `./rules.sqlite`; validates against `tools/contracts`).
- Never remove icons (the ☰ button and every existing icon stay).
- AXE-clean, WCAG AA (current page never colour-only); every button in a `Tooltip`; `control-h`; no bare `min-h-11` in `src/features`; no hex outside `tokens.css`.
- Commands: API `dotnet test tests/WFRP.Api.Tests` (Docker; ~20 min — run filtered while iterating, full once); web from `src/WFRP.Web`: `npx vitest run <path>`, full `npx vitest run`, `npm run build`.

## Review Focus

1. No remaining `faction` containing ", Animal" or ", NPC", no "Monsters", no "Beastman" — a test over the built DB or seed pins it. (Task 1.)
2. No description equals or ends with "Secondary Profile". (Task 1 test.)
3. `/api/statblocks/destrier` → 404; `/api/statblocks/destriers` still 200. (Task 1 test.)
4. Header at `lg`: links reachable by Tab in reading order, current page has `aria-current="page"`; at small widths the inline links are hidden (`hidden lg:flex`) and the ☰ menu still lists them. (Task 2.)
5. Book name falls back to the code while `/api/books` is loading or fails. (Task 3 test.)

---

### Task 1: Bestiary seed fixes (BL2)

**Files:**
- Modify: `data/seed/stat_block.seed.json`
- Test: a new or existing seed/data test in `tests/WFRP.Api.Tests/Rules/` (e.g. `StatBlockSeedCleanupTests.cs`) using the existing rules-DB test infrastructure; fix any existing test that asserted the old values.

**Interfaces:** none produced for later tasks.

- [ ] **Step 1: Failing tests** (against the built rules DB via the API, as other `Rules/` tests do):
  - `NoFactionRepeatsKind` — no stat block faction contains "Common, Animal" or "Common, NPC"; Bear (an Animal) and a Common NPC (e.g. `bandit` if present — pick one from the seed) have faction "Common".
  - `FactionSpellingsAreConsistent` — no faction token "Monsters" or "Beastman".
  - `NoLeakedSecondaryProfileHeading` — no description equals "Secondary Profile" or ends with "Secondary Profile"; `destriers` description ends with "military organizations.".
  - `CoreBookDestrierIsGone` — GET `/api/statblocks/destrier` → 404; `/api/statblocks/destriers` → 200, kind "Mount".
- [ ] **Step 2:** Run filtered — FAIL.
- [ ] **Step 3:** Hand-edit the seed per the spec's BL2 list (24 faction edits, 2 spelling edits, delete the `destrier` object, 12 description fixes — trailing `"\n\nSecondary Profile"` stripped; the 2 exact `"Secondary Profile"` → `null`). Rebuild `rules.sqlite`; the build must pass schema validation.
- [ ] **Step 4:** Run filtered tests — PASS; then the full API suite once; `uv run ... tools/build-rulesdb` tests if present (`tools/build-rulesdb/tests`).
- [ ] **Step 5:** Commit (seed + tests; `rules.sqlite` is gitignored) `fix(data): bestiary factions stop repeating kind; drop core-book Destrier; strip leaked "Secondary Profile"`.

### Task 2: Desktop navigation (SH4)

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/SiteHeader.tsx`
- Test: `src/WFRP.Web/src/features/shared/SiteHeader.test.tsx`

**Interfaces:** uses existing `NAV_LINKS`, `firstSegment`.

- [ ] **Step 1: Failing tests:**
  - a `navigation` landmark labelled "Sections" (outside the ☰ menu) contains six links with `NAV_LINKS` labels/hrefs; its wrapper has classes `hidden lg:flex`.
  - on `/bestiary/x`, the "Bestiary" inline link has `aria-current="page"` and an underline class; others have none.
  - the ☰ button is still present (Tooltip "Show or hide the site menu") and its menu still opens with the six links and the sign-in/out item.
  - axe clean.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Add `<nav aria-label="Sections" className="hidden lg:flex …">` between wordmark and ☰; links styled with band colours (`text-band-ink`), `control-h`, current link `underline underline-offset-4` + `aria-current="page"`. The breadcrumb section text may hide at `lg` (`lg:hidden`) since the current link shows it — builder's call, keep the wordmark.
- [ ] **Step 4:** Run SiteHeader tests + full suite + build — PASS. Headless capture at 1400 and 390 px if available (no element past the viewport).
- [ ] **Step 5:** Commit `feat(web): section links in the header on desktop`.

### Task 3: Book names (SH6)

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/BookCode.tsx`
- Test: a `BookCode` test (new `src/WFRP.Web/src/features/shared/BookCode.test.tsx`) + update any list tests asserting the code text in the Book column (`BestiaryList.test.tsx`, `CareerList.test.tsx`).

**Interfaces:** `BookCode({ code }: { code: string })` keeps its name and props (call sites unchanged).

- [ ] **Step 1: Failing tests:**
  - with `/api/books` returning `{ code: 'OWB', title: 'Old World Bestiary' }`, `<BookCode code="OWB" />` renders text "Old World Bestiary".
  - before the books response (pending) and on error, renders "OWB".
  - unknown code renders the code.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Render `title ?? code` as plain text (drop the `<abbr>`; the name is the full text now). Update the doc comment.
- [ ] **Step 4:** Run the BookCode + list tests + full suite + build — PASS.
- [ ] **Step 5:** Commit `feat(web): Book columns show the book's name`.

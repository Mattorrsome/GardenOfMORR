---
title: 'Ingest NDM vampire generation tables 7-1, 7-3, 7-4'
type: 'feature'
created: '2026-09-23'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '70d14cd4e6e92038642525397bc201fa976d89f8'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 18 (Vampire creation path) needs `NDM:7-1` (Types of Vampires), `NDM:7-3`
(Starting Wounds) and `NDM:7-4` (Blood Gifts) as `RandomTable` rows before it can implement
table-driven generation. `random_table.py` never parsed NDM content — `manifest.json` shows
`NDM.random_table` at 0 — and DW-13 named the NDM Chapter VII set as remaining scope. DW-11
already flagged that `NDM:7-2` (Vampire Characteristic Generation) has no roll dimension at all
(a formula-per-bloodline grid, not roll-indexed) and does not fit the `RandomTable` model — same
category as `WFRPCore:2-1`, which stayed a hardcoded fallback in `NpcGenerationContent.cs` rather
than an ingested table. `NDM:7-2` is explicitly OUT of this slice for the same reason; story 18
will hardcode it the same way story 16 hardcoded `2-1`.

**Approach:** Add three `table_row()` calls to `random_table.py`'s `build_rows`, sourced from
`Vampire Rules.md`. All three reuse existing builders unchanged — no new shape, no `ingest.py`
changes needed (DW-13 already fixed the per-`dieExpression` contiguity bound this slice depends
on for the `1d10` tables).

## Boundaries & Constraints

**Always:**
- `NDM:7-1` (`#### Table 7-1: Types of Vampires`) via `build_percentile` — single implicit
  column, `1d100`, six rows (`01-10`..`51-100`).
- `NDM:7-3` (`##### Table 7-3: Starting Wounds`) via `build_grid(column_key=slugify)` — `1d10`,
  shared roll column (`1-3`/`4-6`/`7-9`/`10`), six bloodline columns.
- `NDM:7-4` (`#### Table 7-4: Blood Gifts`) via `build_grid(column_key=slugify)` — `1d10`, shared
  roll column (`1`..`10`), six bloodline columns.
- Book resolves via `Vampire Rules.md`'s own file header (`**Source: (NDM) Night's Dark
  Masters — the entire file.**`, line 1) — same `_table_at` path as every other table in
  `build_rows`, no special-case resolution.
- Add one assertion (new, this slice's own): the six column headers on `NDM:7-3` and `NDM:7-4`,
  slugified, are byte-identical sets to each other AND to `{slugify(t) for t in the six NDM:7-1
  Type values}` (`blood-dragon`, `lahmian`, `necrarch`, `strigoi`, `von-carstein`,
  `independent`). This is the DW-41-flagged risk made concrete: nothing else registers a
  "vampire bloodline slug," so this cross-check is the only thing that would catch a header typo
  or a `7-1` Type reworded without updating `7-3`/`7-4`.
- Update `data/manifest/manifest.json`: `NDM.random_table.live` 0 → 3.

**Ask First:** none — three data rows through builders that already exist, no design decision.

**Never:** `NDM:7-2` (see Intent — no roll dimension, deferred to story 18's C# fallback, not
this ingest). `NDM:7-5` through `7-9` (Summoned Creatures, Vampire's Curse, Vampire Insanities,
Random Undead Attributes, Spell Roll Modifiers) — out of story 18's scope, stay in DW-13's
remaining-work list. No `ingest.py` or schema changes — every builder and the contiguity-bound
fix already exist from DW-13.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| `NDM:7-1` roll | `51-100` row | one entry, `columnKey: null`, `rollMin: 51, rollMax: 100, result: "Independent"` | N/A |
| `NDM:7-3` grid | `"10"` row, `Von Carstein` column = `31` | entry `columnKey: "von-carstein", rollMin: 10, rollMax: 10, result: "31"` | N/A |
| `NDM:7-4` grid | row `4`, `Necrarch` column = `Defy the Dawn` | entry `columnKey: "necrarch", rollMin: 4, rollMax: 4, result: "Defy the Dawn"` — verbatim, the printed "Deft the Dawn" typo at that cell is NOT reproduced (source already corrects it, see `Vampire Rules.md:148`) | N/A |
| Contiguity, `NDM:7-3` (`1d10`) | entries grouped by bloodline slug | validated against N=10 per DW-13's per-`dieExpression` bound | `IngestError` if a bloodline's ranges don't cover exactly 1-10 |
| Bloodline slug cross-check | `NDM:7-1` Type values vs `NDM:7-3`/`7-4` column headers | all three slug sets identical | `IngestError` naming the mismatched table/header on any divergence |

</frozen-after-approval>

## Code Map

- `tools/ingest/parsers/random_table.py:226` (`build_rows`) — add `VAMPIRE_FILE = "Vampire
  Rules.md"` (module constant, alongside `CHARGEN_FILE` etc.), read its lines once, and append
  three `table_row()` calls after the existing `hit_location_lines` block (before the
  `WFRPCore:11-1` stub row at line 328):
  - `NDM:7-1`, `"Types of Vampires"`, `"1d100"`, `build_percentile(...)`, anchor `"#### Table
    7-1: Types of Vampires"`.
  - `NDM:7-3`, `"Starting Wounds"`, `"1d10"`, `build_grid(..., column_key=slugify)`, anchor
    `"##### Table 7-3: Starting Wounds"`.
  - `NDM:7-4`, `"Blood Gifts"`, `"1d10"`, `build_grid(..., column_key=slugify)`, anchor `"####
    Table 7-4: Blood Gifts"`.
- `tools/ingest/parsers/random_table.py` (new small function, near the other builders) — the
  bloodline-slug cross-check assertion described above. Called from `build_rows` after all three
  NDM rows are built, before they're appended (or immediately after, whichever keeps the
  function body flat — implementer's call).
- `tools/ingest/tests/test_random_table.py` + `tools/ingest/tests/fixtures/random_table/` —
  three new golden-file tests (one per table) following the existing `test_grid_golden_file`
  (`:102`) and `test_plain_percentile_golden_file` (`:81`) pattern, plus one test for the new
  cross-check assertion (both the pass case and a deliberately mismatched fixture that must
  raise `IngestError`).
- `data/manifest/manifest.json` — `NDM.random_table.live`: 0 → 3.
- `_bmad-output/implementation-artifacts/deferred-work.md` — append a status note: DW-13's NDM
  slice partially resolved (`7-1`/`7-3`/`7-4` only); `7-2` and `7-5`..`7-9` stay open.

## Tasks & Acceptance

**Execution:**
- [x] `tools/ingest/parsers/random_table.py` — add `VAMPIRE_FILE`, three `table_row()` calls in
  `build_rows`, and the bloodline-slug cross-check assertion — sources `NDM:7-1`, `7-3`, `7-4`
- [x] `tools/ingest/tests/test_random_table.py` + fixtures — golden-file tests per table, plus
  cross-check pass/fail cases — proves correctness
- [x] `data/manifest/manifest.json` — `NDM.random_table.live` → 3
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` — record partial resolution

**Acceptance Criteria:**
- Given the full pipeline runs, when it completes, then `rules.sqlite`'s `RandomTable` holds
  `NDM:7-1` (6 entries, no columnKey), `NDM:7-3` (24 entries, 6 bloodline columns × 4 roll bands),
  and `NDM:7-4` (60 entries, 6 bloodline columns × 10 roll values).
- Given `NDM:7-3`'s and `NDM:7-4`'s column headers, when slugified, then they match each other
  and match the six `NDM:7-1` Type values slugified — enforced as a build-time assertion, not a
  test-only check.
- Given `WFRPCore:2-2` (already-ingested `1d10` grid table), when the pipeline reruns, then it is
  unaffected — regression guard, no shared code path changed.

## Design Notes

No new table shape. This slice is pure content volume through builders DW-13 already proved —
the only genuinely new logic is the bloodline-slug cross-check, which exists because nothing
else in the schema registers "vampire bloodline" as a first-class slug (unlike race, which
`race.seed.json` already owns) — DW-41 named this exact risk for the next `column_key=slugify`
consumer.

## Verification

**Commands:**
- `cd tools/ingest && py -m pytest -q` — expected: all pass, including new tests.
- `py ingest.py` — expected: exits 0, `rules.sqlite` regenerated with the three new NDM rows.
- `py ingest.py --check` — expected: exits 0.
- `py tools/contracts/validate_contracts.py` — expected: exits 0.

## Suggested Review Order

- Three `table_row()` calls in `build_rows`, reusing `build_percentile`/`build_grid` unchanged.
  [`random_table.py:226`](../../tools/ingest/parsers/random_table.py#L226)
- New bloodline-slug cross-check assertion (the only new logic in this slice).
  [`random_table.py`](../../tools/ingest/parsers/random_table.py)
- Golden-file tests per table plus the cross-check pass/fail cases.
  [`test_random_table.py`](../../tools/ingest/tests/test_random_table.py)
- Manifest count (`NDM.random_table` live 0 → 3) and deferred-work note.
  [`manifest.json`](../../data/manifest/manifest.json) ·
  [`deferred-work.md`](../../_bmad-output/implementation-artifacts/deferred-work.md)

---
title: 'Ingest WFRPCore chargen tables 2-2 through 2-5'
type: 'feature'
created: '2026-09-21'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '8954b23a70247782275822e6c54d81838962a3de'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 16 (character generation) needs Tables 2-2 (Wounds), 2-3 (Fate Points), 2-4 (Random Talents) and 2-5 (Starting Career) as `RandomTable` rows, but `random_table.py` never parsed them — DW-13 named this as proven-shape, pure content-volume work, and flagged a real bug: `ingest.py`'s contiguity check hardcodes its bound to 100, which breaks on 2-2/2-3's `1d10` tables.

**Approach:** Add two table-shape builders to `random_table.py` (reuse the existing grid shape for 2-2/2-3, a new percentile-per-race-column shape for 2-4/2-5), wire four new rows sourced from `Character Rules Summary.md`, and fix the contiguity check to derive its bound from each table's own `dieExpression`.

## Boundaries & Constraints

**Always:**
- Reuse the existing `RandomTable`/`RandomTableEntry` seed shape unchanged — DW-13 confirmed no new schema decision is needed for these four tables.
- Every entry's `columnKey` is the race **slug** (`wood-elf`, not `Wood Elf`), via `assertions.slugify` on the column header — matches `race.seed.json`'s existing slugs and the corpus's own re-keying of Wood Elf.
- A `—` cell (a career/talent not offered to that race) must not become a spurious entry — skip it entirely, never store an empty or zero-width range.
- `assert_contiguous`'s bound must come from the row's own `dieExpression` (`1d10` → 10, `1d100` → 100), not a hardcoded 100, and the nine already-ingested `1d100` tables must still validate against 100 (no regression).

**Ask First:** none — DW-13 already confirmed this is pure content volume with no open design decision.

**Never:** Table 2-1 (Characteristic Generation) — DW-11's separate dedicated-shape problem (it isn't roll-indexed at all), explicitly deferred to story 16 itself, not this spec. No `RulesDbContext`/EF/`build-rulesdb` changes — `RandomTable` already loads any table generically by `code`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Table 2-2 grid row | `"1-3"` under Dwarf/Wood Elf/Halfling/Human columns | 4 entries, `columnKey` = race slug, `rollMin`/`rollMax` = 1/3 | N/A |
| Table 2-4 dash cell | Night Vision row, Halfling column = `—` | no entry emitted for `(code, "halfling")` | N/A |
| Contiguity check, d10 table | `WFRPCore:2-2` entries grouped by race slug | validated against N=10 | `IngestError` if a race's ranges don't cover exactly 1-10 |
| Existing d100 table unaffected | `WFRPCore:9-3` (`dieExpression: "1d100"`) | still validated against N=100 | regression if it doesn't |

</frozen-after-approval>

## Code Map

- `tools/ingest/parsers/random_table.py:124-133` (`build_grid`) -- add an optional `column_key` transform (default identity, so `WFRPCore:6-3`'s literal `+1`…`+10` columns are unaffected); reuse for 2-2/2-3 with `column_key=assertions.slugify`.
- `tools/ingest/parsers/random_table.py` (new function) -- `build_percentile_grid`: like `build_grid` but each cell carries its own roll range (percentile-per-race, not one shared roll column); skips `—`/blank cells. Reuse for 2-4/2-5.
- `tools/ingest/parsers/random_table.py:200-278` (`build_rows`) -- add `CHARGEN_FILE = "Character Rules Summary.md"` and four `table_row()` calls: `WFRPCore:2-2`, `2-3` (die `1d10`), `2-4`, `2-5` (die `1d100`). Source line anchors: `### Table 2-2: Starting Wounds` (`:92`), `### Table 2-3: Starting Fate Points` (`:101`), `### Table 2-4: Random Talents` (`:109`), `### Table 2-5: Starting Career` (`:137`).
- `tools/ingest/ingest.py:91-105` (`_validate_random_table_rows`) -- derive the contiguity bound per table from its `dieExpression` (parse trailing digits after `d`) instead of the hardcoded `100`.
- `tools/ingest/tests/test_random_table.py` + `tools/ingest/tests/fixtures/random_table/` -- new golden-file tests per new shape, the dash-skip case, and the d10-vs-d100 contiguity fix, following this file's existing per-builder pattern (e.g. `test_grid_golden_file`).
- `_bmad-output/implementation-artifacts/deferred-work.md` -- append a status note marking DW-13's chargen slice (2-2/2-3/2-4/2-5) resolved; the rest of DW-13 (hit locations, NDM, Magic tables) stays open.

## Tasks & Acceptance

**Execution:**
- [x] `tools/ingest/parsers/random_table.py` -- add `column_key` param to `build_grid`, add `build_percentile_grid`, add `CHARGEN_FILE` + four `table_row()` calls in `build_rows` -- sources the four chargen tables
- [x] `tools/ingest/ingest.py` -- derive contiguity bound from `dieExpression` in `_validate_random_table_rows` -- fixes DW-13's named bug, unblocks the d10 tables
- [x] `tools/ingest/tests/test_random_table.py` + fixtures -- golden-file tests per table, dash-skip, d10 contiguity, d100 regression -- proves correctness
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` -- record DW-13's partial resolution -- keeps the ledger accurate

**Acceptance Criteria:**
- Given the full pipeline runs, when it completes, then `rules.sqlite`'s `RandomTable` holds `WFRPCore:2-2/2-3/2-4/2-5` with all four race columns present, each column's entries contiguous 1-N for that table's die.
- Given a talent/career cell prints `—` for a race, when ingested, then no `RandomTableEntry` exists for that `(code, race-slug)` pair.
- Given `WFRPCore:9-3` (already-ingested `1d100` table), when the pipeline reruns, then it still validates against N=100.

## Design Notes

`build_percentile_grid` mirrors `build_grid`'s column-header handling but calls `_parse_roll` per cell instead of once per row, since 2-4/2-5's roll ranges differ by race (e.g. Acute Hearing is `01-05` for Halfling, `01-04` for Human) rather than sharing one column-wide range the way 6-3's critical table does.

## Verification

**Commands:**
- `cd tools/ingest && py -m pytest -q` -- expected: all pass, including new tests.
- `py ingest.py` -- expected: exits 0, `rules.sqlite` regenerated with the four new table rows.
- `py ingest.py --check` -- expected: exits 0.
- `py tools/contracts/validate_contracts.py` -- expected: exits 0.

## Suggested Review Order

**New table shapes**

- Entry point: `build_grid` gains an optional `column_key` transform, reused for the race-keyed d10 tables.
  [`random_table.py:126`](../../tools/ingest/parsers/random_table.py#L126)

- New shape for 2-4/2-5: each cell carries its own roll range (percentile-per-race), dash cells skipped.
  [`random_table.py:142`](../../tools/ingest/parsers/random_table.py#L142)

- Both builders gained a ragged-row guard (review fix) so a malformed source row fails loudly instead of silently truncating.
  [`random_table.py:126`](../../tools/ingest/parsers/random_table.py#L126)

**Wiring the four tables**

- Four `table_row()` calls sourcing `Character Rules Summary.md`, race headers slugified via `column_key=slugify`.
  [`random_table.py:284`](../../tools/ingest/parsers/random_table.py#L284)

**Contiguity bound fix (the named DW-13 blocker)**

- `_die_bound` derives the roll-coverage bound from each table's own `dieExpression` instead of a hardcoded 100.
  [`ingest.py:95`](../../tools/ingest/ingest.py#L95)

- `_validate_random_table_rows` now looks up that per-code bound instead of assuming d100 for every table.
  [`ingest.py:105`](../../tools/ingest/ingest.py#L105)

**Tests and content**

- New golden-file tests per shape, the dash-skip case, and the d10-vs-d100 contiguity regression guard.
  [`test_random_table.py:107`](../../tools/ingest/tests/test_random_table.py#L107)

- Contiguity-bound unit tests: d10 accepted, d10-short-of-10 rejected, d100 unaffected.
  [`test_ingest_pipeline.py:278`](../../tools/ingest/tests/test_ingest_pipeline.py#L278)

- Manifest counts (`random_table` live 8 → 12) updated to match the four new rows.
  [`manifest.json`](../../data/manifest/manifest.json)

- DW-13 marked partially resolved (chargen slice only); DW-41/DW-42 record the two deferred findings from review.
  [`deferred-work.md`](../../_bmad-output/implementation-artifacts/deferred-work.md)

---
title: 'New blood_gift entity family, ingested from NDM Blood Gift Descriptions'
type: 'feature'
created: '2026-09-23'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '0e45aed'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `character.v2.schema.json`'s `vampire.bloodGifts` field is `array of slug`,
"Blood Gifts from NDM:7-4, by slug" — but no entity family backs that slug today (like DW-18's
undecided `magic_item` family). Blood Gifts carry real prose descriptions (`Vampire Rules.md`
`#### Blood Gift Descriptions`, lines 150-299) that AD-12's stat-block disclosure needs to
render. `NDM:7-4`'s 60 entries (just ingested) all carry `resultRef: null` — no link to a real
row, same gap `WFRPCore:9-1`→`insanity` closed for Insanities.

**Approach:** Add a new `blood_gift` family (slug/name/text/sourceBook — identical shape to
`special_rule`) parsed from the Blood Gift Descriptions block, mirroring `parsers/insanity.py`'s
`**Name** — description` splitter almost exactly. Wire its `name_to_slug` map into `NDM:7-4` so
every entry's `resultRef` resolves, exactly as `insanity`'s map already does for `WFRPCore:9-1`.

## Boundaries & Constraints

**Always:**
- Extraction anchor: `#### Blood Gift Descriptions` (line 150) through `### Vampire Careers`
  (line 301, exclusive) in `Vampire Rules.md`. Reuse `insanity.py`'s exact splitter shape:
  `_ENTRY_START = re.compile(r"^\*\*([^*]+)\*\*\s*—\s*(.*)$")`, non-matching non-blank lines
  (sub-bullets, embedded tables like Bat Form's stat block) join the entry in progress verbatim.
- This produces exactly 49 entries (verified) — 45 unique `NDM:7-4` roll results, plus three
  common-bloodline grants that never appear on the roll table (`Blood Drain`, `Natural
  Necromancer`, `Vampires' Curse`) plus one compound bloodline-specific grant (`Pass for
  Human`). `Enhanced Senses` (`*(sub-trait of Bat Form)*` annotation breaks the regex before the
  em dash) is correctly NOT extracted as its own row — it is prose inside Bat Form's own
  description, not a separately-grantable gift. Do not special-case it back in.
- `blood_gift.seed.schema.json` is `special_rule.seed.schema.json` with `family: "blood_gift"`
  substituted — same four required fields (`slug`, `name`, `text`, `sourceBook`), same
  `additionalProperties: false`. Add `"blood_gift"` to `common.schema.json`'s `family` enum.
- Slug assignment goes through `registry.assign_all` exactly as `insanity.build` does (one
  `Ask` per entry, `candidate_slug=slugify(name)`).
- Extend `random_table.build_grid` with an optional `name_to_slug: dict[str, str] | None = None`
  parameter (default `None`, so `6-3`/`2-2`/`2-3` callers are unaffected). When provided, look up
  each cell's result text and set `resultRef`; a miss raises `IngestError` naming the unresolved
  cell — stronger than the generic post-hoc check, since it names the exact table and text.
  `NDM:7-4`'s `table_row()` call passes `blood_gift`'s `name_to_slug`.
- Add `assert_result_refs_resolve(ndm_7_4_entries, blood_gift_slugs, source="NDM:7-4")` in
  `ingest.py`, mirroring the existing `WFRPCore:9-1` call — belt-and-suspenders with the
  builder-level check above.
- `blood_gift` builds before `random_table` in `ingest.py`'s orchestration (same ordering
  constraint `insanity` already has, for the same reason).
- Manifest: `NDM.blood_gift.live` = 49.

**Ask First:** none — shape and wiring both mirror `insanity`/`WFRPCore:9-1` exactly; no new
design decision.

**Never:** Do not touch `NDM:7-1`'s or `NDM:7-3`'s `resultRef` — `7-1`'s results are bloodline
Type names (not blood-gift references) and `7-3` is a wounds lookup; neither points at an
entity. Do not attempt the four common/compound grants' wiring into generation logic (`Blood
Drain`, `Natural Necromancer`, `Vampires' Curse`, `Pass for Human` are referenced by fixed slug
in story 18's C# generation code, not by any table `resultRef`) — this slice only has to make
those four rows *exist and resolve by slug*, not wire who grants them.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Plain entry | `**Blademaster** — As a free action...` | row `{slug: "blademaster", name: "Blademaster", text: "As a free action...", sourceBook: "NDM"}` | N/A |
| Embedded table entry | `**Bat Form** — ...` followed by a blockquoted stat table | table lines join the entry's `text` verbatim (mirrors `insanity`'s Host of Fiends case) | N/A |
| Sub-trait annotation | `**Enhanced Senses** *(sub-trait of Bat Form)* — ...` | NOT extracted as its own row (regex doesn't match before the em dash) | N/A |
| `NDM:7-4` resultRef | entry `result: "Defy the Dawn"` | `resultRef` = `blood_gift`'s `"defy-the-dawn"` slug | N/A |
| Unresolvable table result | a `7-4` cell whose text has no matching `blood_gift` name | `IngestError` naming the table code and the unresolved text | build fails, no seed written |

</frozen-after-approval>

## Code Map

- `data/schema/common.schema.json` — add `"blood_gift"` to the `family` enum (near
  `"special_rule"`).
- `data/schema/blood_gift.seed.schema.json` (new) — copy `special_rule.seed.schema.json`,
  change `$id`, `title`, and `family` const to `blood_gift`.
- `tools/ingest/parsers/blood_gift.py` (new) — mirror `parsers/insanity.py` structure exactly:
  `FAMILY = "blood_gift"`, `SOURCE_FILE = "Vampire Rules.md"`, `_HEADING = "#### Blood Gift
  Descriptions"`, `_ENTRY_START`/`_HEADING_LEVEL` same regexes, `extract_gifts(lines) ->
  list[tuple[str, str]]` (rename of `extract_disorders`), `build(lines, book, registry, issued)
  -> tuple[list[dict], dict[str, str]]` returning `(slug, name, text, sourceBook)` rows +
  `name_to_slug`. Row field is `"text"` (not `"description"` — matches `special_rule`'s field
  name, not `insanity`'s).
- `tools/ingest/parsers/random_table.py:126` (`build_grid`) — add optional `name_to_slug` param;
  when set, populate `resultRef` per cell, raising `IngestError` on a miss. `build_rows` (`:226`)
  gains a `blood_gift_name_to_slug` parameter threaded into the existing `NDM:7-4` `table_row()`
  call from the previous slice.
- `tools/ingest/ingest.py` — import `blood_gift`; call `blood_gift.build(...)` before
  `random_table.build_rows(...)` (ordering, like `insanity`); thread its `name_to_slug` into
  `random_table.build_rows`; add `blood_gift.FAMILY` to `docs`, its per-book counts, its
  `assert_counts` call, and one `assert_result_refs_resolve` call for `NDM:7-4` against
  `blood_gift` slugs.
- `tools/ingest/tests/test_blood_gift.py` (new) — mirror `test_insanity.py`'s three cases
  (plain entry, sub-bullet/table continuation, and confirm the sub-trait-annotation line is
  correctly skipped) on synthetic fixtures.
- `tools/ingest/tests/test_random_table.py` — extend the existing `NDM:7-4` golden test (or add
  one) to assert `resultRef` is populated; add a `build_grid` unit test for the new
  `name_to_slug` param's miss case (`IngestError`).
- `data/manifest/manifest.json`, `tools/ingest/tests/fixtures/manifest.json` —
  `NDM.blood_gift.live`: (absent) → 49.
- `_bmad-output/implementation-artifacts/deferred-work.md` — append a status note resolving
  the `blood_gift`/`magic_item`-shaped gap this slice closes (reference DW-18 as the sibling
  still-open case, since `magic_item` remains undecided).

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/common.schema.json` + `data/schema/blood_gift.seed.schema.json` — new family
- [x] `tools/ingest/parsers/blood_gift.py` — parser, mirrors `insanity.py`
- [x] `tools/ingest/parsers/random_table.py` — `build_grid` gains `name_to_slug`; `NDM:7-4` wired
- [x] `tools/ingest/ingest.py` — orchestration wiring, counts, `assert_result_refs_resolve`
- [x] `tools/ingest/tests/test_blood_gift.py` + `test_random_table.py` updates — proves
  correctness
- [x] `data/manifest/manifest.json` + test fixture manifest — `NDM.blood_gift.live` → 49
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` — record resolution

**Acceptance Criteria:**
- Given the full pipeline runs, when it completes, then `blood_gift.seed.json` holds 49 NDM
  rows and every `NDM:7-4` entry's `resultRef` is non-null and resolves to one of them.
- Given a synthetic `7-4`-shaped table with a cell whose text matches no known gift name, when
  ingested, then the build fails with `IngestError` naming the table code and the text.
- Given `WFRPCore:6-3`/`2-2`/`2-3` (existing `build_grid` callers with no `name_to_slug`), when
  the pipeline reruns, then they are unaffected — regression guard.

## Verification

**Commands:**
- `cd tools/ingest && py -m pytest -q` — expected: all pass, including new tests.
- `py ingest.py` — expected: exits 0, seed JSON includes `blood_gift.seed.json` (49 rows) and
  `NDM:7-4` entries all carry non-null `resultRef`.
- `py ingest.py --check` — expected: exits 0.
- `py tools/contracts/validate_contracts.py` — expected: exits 0.

## Suggested Review Order

- New `blood_gift.py` parser, mirrored from `insanity.py`.
  [`blood_gift.py`](../../tools/ingest/parsers/blood_gift.py)
- `build_grid`'s new `name_to_slug` param and the `NDM:7-4` wiring.
  [`random_table.py:126`](../../tools/ingest/parsers/random_table.py#L126)
- `ingest.py` orchestration: build order, counts, `assert_result_refs_resolve`.
  [`ingest.py`](../../tools/ingest/ingest.py)
- New schema file + family enum entry.
  [`blood_gift.seed.schema.json`](../../data/schema/blood_gift.seed.schema.json)
- Tests and manifest counts.
  [`test_blood_gift.py`](../../tools/ingest/tests/test_blood_gift.py)

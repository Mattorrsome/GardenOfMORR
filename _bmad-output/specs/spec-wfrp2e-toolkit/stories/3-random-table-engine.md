---
title: 'Story 3 — Generic random-table engine, proven across every table shape'
type: 'feature'
created: '2026-09-03'
status: 'done'
baseline_commit: 'b2da3cab9324963a5fb9985967050859d0176d44'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `RandomTable`/`RandomTableEntry` (story 1c) has no parser. `stories.yaml` scopes story 3 as "every table in the corpus," but the corpus prints tables in genuinely different shapes — percentile ranges, paired columns, a roll×column grid, label-keyed lookups, and an entry-less historical stub — and a design that only proves the easy shape isn't proof at all.

**Approach:** Build the generic engine — pipe-table extraction plus one builder per shape — and prove **every shape at least once** against the smallest real batch that exercises all of them: Chapter IX in full (`Table 9-1` through `9-5` plus the inline Host-of-Fiends table), the Bestiary's `Table 2-1: Expanded Chaos Mutations` with its `WFRPCore:11-1` stub, and Combat's `Table 6-3`. This one batch touches paired-column, label-lookup, plain percentile, the roll×column grid, heading-less anchor detection, the stub/`SupersededBy` mechanism, and cross-family `resultRef` resolution — every mechanism the engine needs, in the smallest real sample that needs all of them. `Table 9-1`'s `resultRef` points at real `insanity` rows (20, authored alongside it — the schema's own `$comment` calls this "precisely why the generic engine earns its keep"). The remaining tables (character generation, hit locations, the two Chapter VII collision sets, the two new race/sex tables) reuse this proven engine with no new design decisions — logged as `DW-13`, not built here.

## Boundaries & Constraints

**Always:**
- **Every table code is namespaced by book — `WFRPCore:9-1`, never bare `9-1`.** The deliberate asymmetry with entity slugs (bare, permanent, referenced forever): a table code is namespaced because the book prints the number, and a bare number is never a key (ingestion.md §2.4, §2.17).
- **A roll against a non-rollable table is a refusal, never an empty result — two shapes, two answers.** `dieExpression: null` means the table is a lookup (`9-2` by Heal difficulty, `9-5` by difficulty label): a roll against it is refused, naming the code and that it is a lookup. An entry-less stub (`WFRPCore:11-1`) instead follows `supersededBy` and rolls the successor, returning **both** codes so the substitution is visible. A stub with no `supersededBy` has neither answer and fails the ingest.
- **Ranges are asserted contiguous, non-overlapping, covering exactly `1..N`, per `columnKey` group** — a table with columns checks each column's own coverage independently; this class of bug has already caught four real defects (ingestion.md §2.5, §2.11, §2.16) and is exactly what `Table 6-3`'s ten `+1..+10` columns need, each covering `1..100` on its own.
- **No two tables share a namespaced code** (reuse `tools/ingest/assertions.assert_unique_table_codes` from story 2, unedited).
- **`Table 9-1`'s `resultRef` resolves to a real `insanity` row.** Author `data/seed/insanity.seed.json` (20 disorders, `slug`/`name`/`description`/`sourceBook`) alongside the table — the two are inseparable in the source and in the schema's own stated design intent.
- **The `WFRPCore:11-1` stub is attributed to `WFRPCore`, not `OWB`**, even though it is declared while parsing the OWB bestiary file — it names the book the *original* table belonged to, not the file the redirect explanation sits in. This is a hardcoded fact from `ingestion.md` §2.12, not something the provenance resolver derives.
- **`IsPermanent`, `IsNpcOnly`-style derived flags are out of scope here.** Nothing in this batch needs one.
- **Every parser family gets a golden-file test** (story 2's rig): a fixed input excerpt and a checked-in expected JSON, per shape.

**Ask First:**
- Any table shape encountered that isn't one of the five named above.
- Any change to `random_table.seed.schema.json` or `insanity.seed.schema.json` (both committed, story 1c).
- Widening the `1-100` roll bound (a deliberate d100 assumption the schema's own `$comment` names).

**Never:** the remaining tables logged as `DW-13` (character generation `2-2`…`2-5`, `3-1`, `4-1`, `AP-1`…`AP-6`, the NDM/Magic Chapter VII sets, the two new race/sex tables, `race` content, a fourth `SourceBook` row); `critical_effect`/`permanent_injury` (`DW-12`, story 7's); the three no-roll reference grids — `Table 2-1` Characteristic Generation, NDM `Table 7-2`, Magic's Winds-of-Magic (`DW-11`); `tools/build-rulesdb` (story 8).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Plain percentile table | `Table 9-3` (single column, d100) | 5 entries, `dieExpression: "1d100"` | N/A |
| Paired-column table | `Table 9-1` (two `%Roll\|Insanity` pairs per source row) | 20 entries from 10 source rows | N/A |
| Grid table | `Table 6-3` (10 roll-bands × 10 columns) | 100 entries, `columnKey` `"+1"`…`"+10"` | N/A |
| Label lookup | `Table 9-2` (`Heal Difficulty` column, no die) | 3 entries, `dieExpression: null`, ordinal `rollMin`/`rollMax` | N/A |
| Heading-less table | Host of Fiends (no `#`/`##`/`###` heading, found via its own intro sentence) | 4 entries under an unnumbered synthetic code | N/A |
| Entry-less stub | `WFRPCore:11-1` | `entries: []`, `supersededBy: "OWB:2-1"`, `sourceBook: "WFRPCore"` | N/A |
| Roll against a lookup | Runtime roll on `9-2` | Refused | 422, names the code and "lookup" |
| Roll against the stub | Runtime roll on `WFRPCore:11-1` | Follows `supersededBy`, rolls `OWB:2-1` | Returns both codes |
| Stub with no successor | A hypothetical entry-less table, `supersededBy: null` | Rejected | Ingest fails — neither answer available |
| Gap in one column | `Table 6-3`'s `+7` column missing `41-50` | Rejected | Names the column and the gap |
| Duplicate table code | Two tables both claim `WFRPCore:9-1` | Rejected | Names both |
| `resultRef` resolves | `Table 9-1` entry → `insanity:the-beast-within` | Accepted | N/A |
| `resultRef` dangling | A `9-1` entry naming a disorder absent from `insanity.seed.json` | Rejected | Names the entry and the missing slug |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1.7–§1.8 and `random_table.seed.schema.json`'s root `$comment` before writing anything** — the schema already anticipates every shape below; nothing here needs a schema change.

**Reuse from story 2 (`tools/ingest/`), unedited:** `assertions.assert_unique_table_codes`; `assertions.validate_seed`; `errors.IngestError`. **The `Ask`/`SlugRegistry` pattern applies to `insanity` only, not to `random_table` rows** — a table row is keyed by `code`, not by slug (`random_table.seed.schema.json`'s own `$comment` states `slug` is not even a property on this family), but each of the 20 `insanity` rows needs a real slug and goes through `registry.assign_all` exactly like `source_book`'s rows did.

**New in `tools/ingest/assertions.py`:** `assert_contiguous` (story 2) takes one `(ranges, n)` pair; this story's callers must **group entries by `columnKey` first**, then call it once per group — a `Table 6-3` column and `Table 9-1`'s single implicit column are the two real cases. Add `assert_result_refs_resolve(entries, known_slugs)`, a thin set-membership check (`resultRef` is either `null` or a slug already in `known_slugs`), mirroring `assert_table_references_resolve`'s shape.

**Confirmed table shapes, by group — exact grammar, verified directly against `Sources/*.md`:**

| Code | Shape | Anchor |
|---|---|---|
| `WFRPCore:9-1` Insanities | paired-column: `\| % Roll \| Insanity \| % Roll \| Insanity \|`, 10 source rows → 20 entries | `Fear, Terror and Insanity.md:76-89` |
| `WFRPCore:9-2` Insanity Surgery | label lookup, `Heal Difficulty` column, no die, 3 rows | `Fear, Terror and Insanity.md:153-159` |
| `WFRPCore:9-3` Botched Surgery | plain percentile, `\|Roll\|Result\|`, 5 rows | `Fear, Terror and Insanity.md:161-171` |
| `WFRPCore:9-4` Quack Medicine | plain percentile, same shape as `9-3`, 5 rows | `Fear, Terror and Insanity.md:173-183` |
| `WFRPCore:9-5` Encounter Difficulty | label lookup, `Difficulty` column, no die, 7 rows | `Fear, Terror and Insanity.md:195-205` |
| Host of Fiends (unnumbered) | plain percentile, **no heading of any level** — embedded inside the "Host of Fiends" disorder's own prose, found via the fixed intro sentence "roll percentile on the table below", 4 rows | `Fear, Terror and Insanity.md:118-127` |
| 20 insanity disorders | `**Name** — description…` one bold-led paragraph per disorder, under `#### Insanity Disorders`; some (Glorious Corruption, Wheel of Dread and Pleasure) carry nested sub-bullets that are part of that same disorder's description, not a new disorder | `Fear, Terror and Insanity.md:91-148` |
| `OWB:2-1` Expanded Chaos Mutations | plain percentile, `\|Roll\|Mutation\|Effect\|`, many rows (count from source, never hardcode) | `Bestiary Creature Descriptions.md:2549-2558+` |
| `WFRPCore:11-1` stub | the intro paragraph at `:2551` ("In the core rulebook, Table 11-1... You can use this table in place of Table 11-1") is the citation this stub exists to resolve; `entries: []`, `supersededBy: "OWB:2-1"`, `sourceBook: "WFRPCore"` | `Bestiary Creature Descriptions.md:2549-2552` |
| `WFRPCore:6-3` Critical Hits | grid: `\|D100 Roll\|+1\|+2\|…\|+10\|`, 10 roll-bands × 10 columns = 100 entries, `columnKey` = the literal `"+1"`…`"+10"` header text | `Combat.md:230-242` |

**Result values are stored verbatim, never pre-computed** — `"2d10+20"`, `"The Beast Within"`, `5` (as a string) — same convention as `DamageFormula` and `character.v1`'s `advances`.

**Golden-file rig (story 2 pattern, `tools/contracts`/`tools/ingest` precedent):** one fixture excerpt + checked-in expected JSON per shape (six: paired-column, label-lookup, plain-percentile, grid, heading-less, stub), not per table — a second plain-percentile table (`9-4`) does not need a second golden file, only its own acceptance-level assertion that it produced the right row count.

**Suggested module layout, extending `tools/ingest/`:**
- `tools/ingest/pipe_tables.py` — `extract_pipe_table(lines, start_idx) -> list[list[str]]`, a generic markdown-pipe-table reader (header row + separator + data rows), reused by every shape builder below.
- `tools/ingest/parsers/random_table.py` — one small builder function per shape: `build_percentile(rows, book, code) -> entries`, `build_paired_percentile(rows, book, code) -> entries`, `build_grid(rows, book, code) -> entries` (columnKey from the header row), `build_label_lookup(rows, book, code) -> entries` (dieExpression null, ordinal rollMin/rollMax); a `find_heading_less_table(lines, anchor_text) -> start_idx` helper for Host of Fiends; the `WFRPCore:11-1` stub as one hardcoded row, not a builder call.
- `tools/ingest/parsers/insanity.py` — `**Name** — description` paragraph splitter, 20 rows.

## Tasks & Acceptance

**Execution:**
- [x] `tools/ingest/pipe_tables.py` -- generic markdown pipe-table extraction -- shared by every shape builder, tested directly on synthetic fixtures
- [x] `tools/ingest/parsers/random_table.py` -- the four shape builders plus the heading-less anchor finder and the hardcoded `WFRPCore:11-1` stub row
- [x] `tools/ingest/parsers/insanity.py` -- the disorder-paragraph splitter, 20 rows
- [x] `tools/ingest/assertions.py` -- add `assert_result_refs_resolve`; document that `assert_contiguous` callers must group by `columnKey` first
- [x] `tools/ingest/ingest.py` -- wire `random_table` and `insanity` into the parser list, per-column contiguity and result-ref resolution run after building
- [x] `data/seed/random_table.seed.json` -- committed output: `9-1` through `9-5`, Host of Fiends, `OWB:2-1`, `WFRPCore:11-1` stub, `WFRPCore:6-3`
- [x] `data/seed/insanity.seed.json` -- 20 disorders, committed
- [x] `data/manifest/manifest.json` -- `random_table` and `insanity` live counts raised under `WFRPCore`/`OWB`
- [x] `data/slugs/registry.json` -- 20 new `insanity` slug assignments (table rows carry no slug of their own, per the schema)
- [x] `tools/ingest/tests/` -- one golden-file test per shape (six), the stub/refusal/redirect matrix rows, the per-column contiguity gap case, the dangling-`resultRef` case
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` -- log `DW-11` (no-roll reference grids), `DW-12` (critical_effect/permanent_injury, if not already logged), `DW-13` (the remaining tables — character generation, hit locations, NDM/Magic Chapter VII, the two new race/sex tables, `race` content, a fourth `SourceBook`), citing this spec and the exact file:line anchors already gathered

**Acceptance Criteria:**
- Given the committed batch, when `python tools/ingest/ingest.py` runs, then `random_table.seed.json` and `insanity.seed.json` validate, and every `9-1` entry's `resultRef` resolves to a real `insanity` row.
- Given `Table 6-3`, when its entries are grouped by `columnKey`, then each of the ten columns independently covers `1..100` with no gap or overlap.
- Given a roll against `9-2` at runtime (unit-tested against the built row, not a live endpoint — story 9 owns the endpoint), then the engine's refusal path is exercised and names the code.
- Given `WFRPCore:11-1`, when rolled, then it returns both `WFRPCore:11-1` and `OWB:2-1`.
- Given the full suite, when run, then story 2's 1110 tests stay green alongside this story's new ones.

## Design Notes

**Why this batch and not a bigger or smaller one.** Every other table in the corpus is one of these five shapes reused with different column counts or row counts — proving the shape once here means `DW-13` is pure content volume, zero new design. Chapter IX alone supplies four of the five shapes (paired-column, label-lookup ×2, plain-percentile ×3, heading-less); Combat's `Table 6-3` supplies the fifth (grid); the Bestiary's mutation table supplies the stub. Nothing smaller proves the stub *and* the resultRef *and* the grid.

**`Insanity.Description` carries live mechanics as text, not automation** (data-model.md §1.8) — several disorders (Blasphemous Rage, The Fear, Host of Fiends, Wheel of Dread and Pleasure) have real numeric effects; the engine displays them, the GM applies them. Do not attempt to extract a structured rule from the prose.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, `random_table.seed.json` and `insanity.seed.json` written
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: 1110 (existing) + this story's new tests, all pass

## Suggested Review Order

**Start here — the generic extractor and the five shape builders it feeds**

- One grammar (header, separator, data rows) shared by every shape below; validates row width against the header, so a ragged source row fails loudly rather than silently truncating a grid column.
  [`pipe_tables.py:35`](../../../../tools/ingest/pipe_tables.py#L35)

- The five builders, each named for the shape it reads: plain percentile, paired-column, the roll×column grid, and the label lookup.
  [`random_table.py:77`](../../../../tools/ingest/parsers/random_table.py#L77)

- Heading-less detection: the same "scan forward from a fixed anchor to the next pipe table" operation serves a headed table and Host of Fiends' truly heading-less one.
  [`random_table.py:30`](../../../../tools/ingest/parsers/random_table.py#L30)

- `WFRPCore:9-6` is invented, not printed — schema-safe rather than arbitrary, and the comment says why.
  [`random_table.py:221`](../../../../tools/ingest/parsers/random_table.py#L221)

- The one hardcoded row: the `WFRPCore:11-1` stub is attributed to the book the *original* table belonged to, not the file its redirect sits in.
  [`random_table.py:184`](../../../../tools/ingest/parsers/random_table.py#L184)

**The disorder parser — `Table 9-1`'s other half**

- One rule folds a plain paragraph, a nested sub-bullet block, and an embedded table-plus-trailing-text into the same shape, rather than special-casing each.
  [`insanity.py:33`](../../../../tools/ingest/parsers/insanity.py#L33)

**Where the design claims actually get enforced**

- Per-column contiguity: `Table 6-3`'s ten columns each independently prove `1..100`, and the check is now generic across every row, not hardcoded to one code.
  [`ingest.py:51`](../../../../tools/ingest/ingest.py#L51)

- `Table 9-1`'s `resultRef`s aren't just checked for dangling pointers — a null one is now a rejected defect, not a silent "no reference intended."
  [`ingest.py:70`](../../../../tools/ingest/ingest.py#L70)

**Tests — the ones that carry the most information**

- The one test that looks at the real repository tree — regenerates from the real corpus and compares to what's committed.
  [`test_ingest_pipeline.py:25`](../../../../tools/ingest/tests/test_ingest_pipeline.py#L25)

- The per-column gap case from the I/O matrix, unit-tested directly against the validator.
  [`test_ingest_pipeline.py:189`](../../../../tools/ingest/tests/test_ingest_pipeline.py#L189)

- The two resultRef cases: a dangling pointer on any table, and a missing one specifically on `9-1`.
  [`test_ingest_pipeline.py:205`](../../../../tools/ingest/tests/test_ingest_pipeline.py#L205)

- A stub with no successor has neither answer and fails seed validation.
  [`test_ingest_pipeline.py:258`](../../../../tools/ingest/tests/test_ingest_pipeline.py#L258)

- A duplicate disorder name is rejected rather than silently losing one mapping.
  [`test_insanity.py:94`](../../../../tools/ingest/tests/test_insanity.py#L94)

**Deferred, not built here**

- `DW-11` (no-roll reference grids), `DW-12` (critical_effect/permanent_injury), `DW-13` (the remaining tables — includes a blocking note on generalizing the contiguity bound past `100` before it's reused for a `1d10` table).
  [`deferred-work.md`](../../../implementation-artifacts/deferred-work.md)

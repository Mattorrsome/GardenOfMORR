---
title: 'Story 8 — build-rulesdb: seed JSON to rules.sqlite'
type: 'feature'
created: '2026-09-05'
status: 'ready'
baseline_commit: '65f20899d703efff03927fa539e1c981273eae23'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Sixteen seed families (`source_book`, `race`, `insanity`, `random_table`, `career`, `creature_career`, `skill`, `talent`, `weapon`, `weapon_quality`, `armour`, `trapping`, `lore`, `spell`, `stat_block`, `special_rule`) sit as committed JSON with no build step turning them into the read-only `rules.sqlite` artifact `stack.md` and `data-model.md` §1 describe. `stories.yaml` calls this `done_checkpoint: true` — "first point at which a real, queryable artifact exists" — and explicitly excludes slaughter-margin baking (story 21).

**Approach:** A new `tools/build-rulesdb/` Python tool (`stack.md`'s repository layout already reserves this path), zero new dependencies beyond what `tools/ingest/` already uses (`jsonschema`, `referencing`, stdlib `sqlite3`). It: (1) validates every seed file against its schema *again*, independent of ingest's own validation — a field renamed in Python between when a seed was generated and when it is loaded must fail here, loudly, not arrive as a silent null; (2) creates the SQLite schema from `data-model.md` §1, table for table; (3) loads every family in dependency order, resolving every slug reference to the target row's internal integer id *as it loads*, immediately failing on any reference that does not resolve; (4) asserts post-load row counts match the seed's own row counts exactly, per family; (5) leaves `SlaughterMarginComputed` `NULL` on every `StatBlock` row, unconditionally — baking it is story 21's job, and nothing here may compute a fallback (Spine AD-8, cited directly in `stories.yaml`'s own `invoke_dev_with`).

**This story's real deliverable is the loader and its assertions, not a clean load of the current corpus.** While scoping this story (before any loader code existed), a full manual cross-family slug-resolution sweep against the current committed seed files found roughly 150 unresolved references — natural weapons never modelled as `weapon` rows, several parenthetical/hyphenation slugging mismatches, and several `(any N)`/`"X or Y"` choice-and-wildcard references mangled into bogus single slugs, spanning stories 4, 5 and 7. **Decided with the human:** build this story's loader exactly as designed — strict, unforgiving, no allowlist — and expect it to fail on the real corpus, naming every one of these; the fix pass across the affected parsers is separate, deliberately out of this story's scope, and is already logged (`DW-22`, `DEF-4` through `DEF-7`). **A failing real-corpus run is this story succeeding, not this story broken** — it is the assertion suite catching real defects before they reach a shipped artifact, exactly the posture every prior story's structural assertions have already taken. Acceptance for this story rests on synthetic fixtures proving the loader itself is correct, not on a clean run of the real corpus.

## Boundaries & Constraints

**Always:**
- **Validate every seed file against its own `.seed.schema.json` before loading it** — reuse `tools/ingest/assertions.validate_seed` unedited (same signature, same `Draft202012Validator` + `referencing.Registry` pattern already proven in `tools/ingest/` and `tools/contracts/`). This is deliberately redundant with ingest's own validation: ingest guarantees a seed was *valid when written*; this guarantees it is *still valid when loaded*, which is the whole reason two independent checks exist (`ingestion.md`'s own stated rationale for "neither language's types are the contract").
- **Load in dependency order, building an in-memory `family -> {slug: internal_id}` map as each family completes**, so a later family's forward slug reference resolves against real, already-assigned ids: `source_book` → `race`, `skill`, `talent`, `weapon_quality`, `insanity`, `lore` (all independent of each other) → `weapon` (needs `weapon_quality`), `armour`, `trapping` → `career`, `creature_career` (need `race`/`skill`/`talent`/`trapping`, and `career`/`creature_career` need *each other* for `CareerExit`/`CreatureCareerExit` — two passes: insert rows first, resolve exit edges second) → `spell` (needs `lore`) → `random_table` (needs `insanity` for `9-1`'s `ResultRef`) → `special_rule` → `stat_block` (needs nearly everything: `race`, `career` *or* `creature_career`, `skill`, `talent`, `weapon`, `trapping`, `special_rule`).
- **Every slug reference that does not resolve fails the build immediately, naming the family, the row, the field, and the unresolved slug.** No allowlist, no documented skip, no partial load — the same absolute posture `tools/ingest/assertions.py`'s own docstring already states for its six structural assertions, applied here to the one check that can only happen once every family is loaded together (this is precisely what `DW-14` named this story as the point for).
- **Post-load, assert each family's loaded row count equals its seed file's own row count exactly** — a loader bug that silently drops or duplicates a row must fail here, per `stories.yaml`'s own instruction, independent of and in addition to the slug-resolution check above (a loader could theoretically resolve every reference correctly while still losing an unrelated, unreferenced row).
- **`SlaughterMarginComputed` is `NULL` on every row, unconditionally — no runtime or build-time fallback computation.** Only the printed `SlaughterMarginPrinted` value is loaded from the seed; the computed column exists in the schema (per `data-model.md` §1.5) but stays empty until story 21.
- **Internal integer ids are `INTEGER PRIMARY KEY` (SQLite `rowid` alias) and are never exposed, referenced, or asserted stable across runs** — the *only* stable identity is `Slug` (`ingestion.md` §2.17's registry already guarantees that at the seed level; this story must not undermine it by having anything downstream key off an id). Every table carries a `UNIQUE` index on `Slug` (bare or book-qualified, per `common.schema.json`'s `anySlug`) — both for the loader's own resolution lookups and because the future `WFRP.Api` (story 9+) will query by slug, never by id.
- **Two families have no seed file yet** (`critical_effect`, `permanent_injury` — unclaimed per `DW-12`) — create their tables per `data-model.md` §1.8 (schema-complete, matching every other family's shape) but load zero rows; this is not a failure, since no manifest or seed file claims any row count for them yet.
- **`PRAGMA foreign_keys = ON`, and every internal FK is a real SQLite foreign key** — a second, database-level line of defense behind the loader's own slug-resolution pass, catching anything the application-level check might miss (e.g. an insert-order bug that lets a row through before its referent exists).
- **The physical schema's table and column names match `data-model.md` §1's own naming exactly** (`SourceBook`, `Career`, `CareerSkillOption`, `StatBlockCharacteristics`, ...) — this is the contract a future EF Core `RulesDbContext` (story 9+) maps onto; a build step free to rename columns as it pleases would silently break that mapping the day it is written.
- **The build is idempotent and side-effect-free on failure**: write to a temp file and rename over the target only on full success (matching `tools/ingest/ingest.py`'s own `--check`-vs-write discipline, adapted for "produce an artifact" rather than "produce a diff").
- **Golden-file / fixture testing**: a small, fully self-consistent set of synthetic seed rows (every family, deliberately including at least one cross-family reference of each *kind* this story must resolve — a `career`'s `skillSlug`, a `stat_block`'s `careerSlug` resolving against `creature_career` instead of `career`, a `random_table` entry's `resultRef`) proves the loader correct independent of whether the real corpus currently resolves cleanly.

**Ask First:** none — this story's own design questions (whether to fix the ~150 discovered references now or defer) were already resolved with the human before this spec was written (Intent). Flag only a genuinely new structural question — e.g., a family whose seed shape doesn't fit the dependency-order model above once real loading is attempted.

**Never:** fixing any of the `DW-22`/`DEF-4`–`DEF-7` defects as part of this story (explicitly out of scope, a separate fix pass); computing `SlaughterMarginComputed` (story 21); building any part of `WFRP.Api`/`RulesDbContext` (story 9+) — this story's output is consumed by that later work, not integrated with it yet; adding an allowlist, skip-list, or "warn but continue" mode for unresolved references.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid, self-consistent synthetic corpus | Every family, cross-referencing correctly | `rules.sqlite` written, all counts match | N/A |
| A seed file fails its own schema on reload | A hand-corrupted fixture | Build fails, names the file and the schema violation | Exit non-zero before any table is touched |
| An unresolved career→skill reference | A career's `skillOptions` naming a skill slug absent from `skill.seed.json` | Build fails | Names the career, the field, the missing slug |
| `careerSlug` resolves against `creature_career`, not `career` | A stat block naming a real `creature_career` slug | Resolves, loads correctly | N/A |
| `careerSlug` resolves against neither | A stat block naming a slug in neither family | Build fails | Names the stat block and the slug |
| A loader bug drops a row | (synthetic, deliberately broken fixture in a test) | Post-load count assertion fails | Names the family, expected vs. actual count |
| The real corpus, today | All 16 seed families as currently committed | **Build fails** | Names the ~150 unresolved references from `DW-22`/`DEF-4`–`DEF-7` — this is the story succeeding, not a defect in this story |
| `critical_effect`/`permanent_injury`, no seed file | Families with schema but no `.seed.json` | Tables created, 0 rows, no error | N/A |
| `SlaughterMarginComputed` | Any stat block, printed or not | Always `NULL` in the loaded table | N/A |
| Rerun after a failure | Any failed build attempt | No partial/corrupt `rules.sqlite` left behind | N/A |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1 in full before writing the schema DDL** — every table and column listed there is this story's literal target; do not add, rename, or drop a column without a documented reason tied back to a schema file.

**Reuse, unedited:** `tools/ingest/assertions.validate_seed` (re-validate every seed file, independent pass); the seed files themselves as the sole input (never re-read `Sources/` — this tool has no business touching Markdown).

**New in `tools/build-rulesdb/`:**
- `build.py` — the entrypoint: load and re-validate every seed file, create the schema (`schema.sql` or inline DDL), load families in dependency order maintaining the slug→id maps, resolve every reference, run the post-load count assertions, write the artifact atomically.
- `schema.py` (or `schema.sql`) — the DDL, one `CREATE TABLE` per `data-model.md` §1 entity, `UNIQUE(Slug)` indexes, real `FOREIGN KEY` constraints, `PRAGMA foreign_keys = ON`.
- `loader.py` — the per-family load functions and the slug-resolution helpers (`resolve(family, slug) -> id`, raising a named, specific error on a miss).
- `tests/` — the synthetic fixture corpus (Boundaries) and its golden-file test; the post-load count assertion test; the two-family-resolution-order test (`careerSlug` against either family); the schema-reload-catches-corruption test; the idempotent-on-failure test.

## Tasks & Acceptance

**Execution:**
- [ ] `tools/build-rulesdb/schema.py` (or `.sql`) — full DDL per `data-model.md` §1, `UNIQUE(Slug)` indexes, real FKs, `critical_effect`/`permanent_injury` tables included (empty)
- [ ] `tools/build-rulesdb/loader.py` — per-family loaders, slug-resolution helpers, dependency-ordered orchestration including the two-pass `career`/`creature_career` exit-edge resolution
- [ ] `tools/build-rulesdb/build.py` — entrypoint: re-validate, load, assert counts, write atomically
- [ ] `tools/build-rulesdb/tests/` — synthetic fixture corpus + golden-file test; count-assertion test; either-family `careerSlug` test; corrupted-seed-fails-reload test; atomic-write-on-failure test
- [ ] Run `tools/build-rulesdb/build.py` against the real corpus once, capture the full failure output, and confirm it names every one of `DW-22`/`DEF-4`–`DEF-7`'s known cases (plus anything newly found) rather than crashing on something unrelated
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` — if the real run surfaces anything beyond `DW-22`/`DEF-4`–`DEF-7`, log it with the same rigor

**Acceptance Criteria:**
- Given the synthetic fixture corpus, when `build.py` runs, then `rules.sqlite` is produced, every table's row count matches the fixture's seed counts, and every cross-family reference resolves.
- Given a fixture with one corrupted seed file, when `build.py` runs, then it fails before writing any table, naming the file and the violation.
- Given a fixture with one unresolved slug reference, when `build.py` runs, then it fails, naming the family, row, field, and slug.
- Given the real corpus, when `build.py` runs, then it fails, and the failure output accounts for the known `DW-22`/`DEF-4`–`DEF-7` cases (this is a pass condition for this story, not a fail condition).
- Given the full test suite, when run, then `tools/ingest/`'s and `tools/contracts/`'s existing tests stay green alongside `tools/build-rulesdb/`'s new ones.

## Design Notes

**Why "the real corpus fails to load" is this story's correct, expected outcome.** Every prior story's structural assertions (story 2's six, story 3's contiguity check, story 7's special-rule resolution) existed to catch a real defect the moment enough context existed to see it — and each one, the first time it ran against real prose rather than a synthetic fixture, found something genuine (a reintroduced off-by-one, a broken regex dead since story 2). This story's slug-resolution assertion is the same mechanism at the corpus's largest possible scope: the first point every family exists together. Treating its first real failure as a story-8 defect rather than the assertion doing exactly its job would repeat the mistake this project's own `ingestion.md` explicitly warns against — weakening a check because it is inconvenient, rather than fixing what it found.

**Why the fix pass is a separate unit of work, not folded in here.** The ~150 references span three already-merged stories' parser files and at least two genuine schema-shape questions (a wildcard "(any N)" choice, a natural-weapon content type) that need their own human decisions, not a build-tool author's unilateral call under time pressure. Folding the fix into this story would make "does the loader work" and "is the corpus currently clean" the same question, when they are not — a correct loader against a currently-dirty corpus is still a correct loader, and conflating the two makes it harder to tell, later, whether a regression is in the loader or in the data.

## Verification

**Commands:**
- `uv run --with pytest --with jsonschema --with referencing pytest tools/build-rulesdb/tests/ -q` -- expected: all synthetic-fixture tests pass
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` -- expected against the real corpus **today**: non-zero exit, a full named list of unresolved references consistent with `DW-22`/`DEF-4`–`DEF-7`
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: story 2-7's existing count + this story's new tests, all pass (this run does not touch the real-corpus build path)

## Suggested Review Order

**Start here — the two independent checks that together define "loaded correctly"**
- The slug-resolution pass (every forward reference resolves or the build fails, naming exactly what and where).
- The post-load count assertion (a resolved-but-silently-dropped row is still a failure).

**The one two-pass dependency**
- `career`/`creature_career`'s insert-then-resolve-exits ordering, and why `careerSlug` elsewhere must try both families.

**Proof the loader itself is right, independent of today's corpus**
- The synthetic fixture corpus and its golden-file test.

**The expected real-corpus failure**
- The captured failure output from the one real run, cross-checked against `DW-22`/`DEF-4`–`DEF-7`.

**Deferred, not built here**
- The fix pass across `career.py`/`creature_career.py`/`stat_block.py`/`equipment.py` (`DW-22`, `DEF-4`–`DEF-7`).
- `SlaughterMarginComputed` baking (story 21).
- `WFRP.Api`/`RulesDbContext` (story 9+).

---
title: 'Story 1c — Nested per-family seed JSON Schemas'
type: 'feature'
created: '2026-09-02'
status: 'done'
baseline_commit: '652aac18c1cbb113106d5d1f80966afad470bc79'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-1b-per-family-seed-schemas.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 1b landed the 14 flat families and the envelope, deliberately leaving the four that carry child collections. Those four hold the decisions the flat ones did not: career choice groups, the six stat-block child tables, and the random-table engine that every table in the corpus flows through.

**Approach:** One schema per nested family — `career`, `creature_career`, `stat_block`, `random_table` — following 1b's envelope and `$ref`ing the same primitives. Child collections nest inside their parent row and drop the parent foreign key, which nesting already implies. Completes DW-4 and the seed contract.

## Boundaries & Constraints

**Always:**
- Everything 1b fixed still holds: 2020-12, one `$id`, `data/schema/<family>.seed.schema.json`, the `{family, rows[]}` envelope with the declared family matching the filename, `additionalProperties: false` on **every** object including every child, `anySlug` for slugs, `sourceBook` on every parent row, primitives `$ref`d and never redefined, no `enum` of book codes and none whose values all carry 2+ capitals.
- **A child collection drops its parent key.** `CareerAdvance(CareerId, Stat, Value)` becomes `advances: [{stat, value}]`. Nesting already says which career it belongs to; carrying `careerId` too would be two owners of one fact, and a seed row has no surrogate key to carry anyway.
- **Choice groups are an array of arrays, not a flat list plus a `groupIndex`.** `skillOptions: [[a, b], [c]]` — one inner array per group, alternatives inside it, a single-element inner array being a mandatory pick. `GroupIndex` is then the inner array's position, reconstructed by `build-rulesdb`. This makes the malformed states unrepresentable rather than merely invalid: no duplicate index, no gap in the sequence, no orphan row claiming a group that does not exist.
- **A null `dieExpression` means the table is a lookup and is not rollable** (`WFRPCore:9-2`, `9-5`), and is a legal, expected value — not a missing field.
- **An entry-less stub must carry `supersededBy`.** Expressed structurally: empty `entries` requires it. A stub resolving to nothing defeats the mechanism (decision 1b).
- **Every stat-block characteristic is `nullableCharacteristic`.** `null` is not `0`, end to end — a Skeleton's Int is null, a Zombie's BS is 0.

**Ask First:**
- Any field not derivable from `data-model.md` §1.2, §1.5, §1.6, §1.7 with exactly one reading.
- Adding a field the authority does not name, or editing `common.schema.json`.
- Any cross-row invariant that JSON Schema cannot express — say so rather than approximating it.

**Never:** parsers or ingest logic; seed content rows; a schema file per child table; `character.v1`/`encounter.v1` (DW-2); raising the manifest counts.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid nested file | Envelope, parent rows, child collections | Accepted | N/A |
| Unknown child field | A child object carries an unnamed field | Rejected, names the field | `additionalProperties: false` reaches every depth |
| Parent key in child | `advances: [{careerId, stat, value}]` | Rejected | Nesting already carries it |
| Choice group | `skillOptions: [[a, b], [c]]` | Accepted; `[c]` is a mandatory pick | Groups are positional, so no index to corrupt |
| Empty group | `skillOptions: [[]]` | Rejected | A group with no options is not a choice |
| Absent vs zero | Stat block with `Int: null` and `BS: 0` | Both accepted, kept distinct | `Mindless` depends on the difference |
| Lookup table | `dieExpression: null` | Accepted | 9-2 and 9-5 are lookups, not rollable |
| Entry-less stub | `entries: []` with `supersededBy` set | Accepted | `WFRPCore:11-1` → `OWB:2-1` |
| Stub, no successor | `entries: []`, no `supersededBy` | Rejected | Resolving to nothing defeats the stub |
| Roll range | Entry `rollMin`/`rollMax` outside 1–100 | Rejected | Percentile dice read 01–00 |
| Column key | `wood-elf`, `Human`, `+1`, `+10` | All accepted | Race slug for 2-1…2-5, `+n` for 6-3 |
| Computed margin | `slaughterMarginComputed: null` in seed | Accepted | Baked at build time, unknown to the parser |

</frozen-after-approval>

## Code Map

Story 1b is committed (`90d036e`, `675ed0d`): 14 flat schemas, the shared envelope, and 476 tests. **Read one flat schema first** — `data/schema/weapon.seed.schema.json` is the closest model, since it already has a nested array (`qualities`) and an `if/then`.

**The suite enforces its own coupling:** `test_no_seed_schema_is_orphaned` and the `VALID_ROWS`-versus-on-disk check mean each new schema needs a fixture in `tools/contracts/test_seed_schemas.py` in the same commit, or the suite fails. Counts derive from the `family` enum and the sweep, so nothing needs renumbering.

**Field authority — `data-model.md`:**
- **§1.2 `career`** — `Career(Slug, Name, Type[Basic|Advanced], Description, Note, RaceRestriction, RequiresInsanity, SourceBookId)`; children `advances` (stat/value), `skillOptions` (skill slug + specialisation), `talentOptions`, `trappingOptions` (text, optional trapping slug, quantity), `exits` (career slugs). `Note` is stored **verbatim and always displayed**; only `RaceRestriction` and `RequiresInsanity` are extracted from it — no requirement DSL. Flagellant is the one real mechanical gate.
- **§1.5 `stat_block`** — `StatBlock(Slug, Name, Kind[Creature|NPC|Animal|Mount|Benchmark], Description, Faction, Race, CareerSlug?, SlaughterMarginPrinted, SlaughterMarginComputed, HitLocationTableCode, SourceBookId)` plus six children: characteristics (8 primaries + `A W SB TB M Mag IP FP`, every one nullable), skills (slug, specialisation, `mastery`), talents, weapons (slug + note), armour (text + AP per location), special rules (slug). `Race` is a race slug; `HitLocationTableCode` is a `tableCode`; `SlaughterMarginComputed` is baked at build time so the seed carries null.
- **§1.6 `creature_career`** — same shape as career, but advances are **flat `+X`, no percentage scheme**, so the advancement engine can treat both through one interface.
- **§1.7 `random_table`** — `RandomTable(Code, Name, DieExpression, SourceBookId, SupersededBy?)`, `RandomTableEntry(ColumnKey, RollMin, RollMax, Result, ResultRef?)`. `Code` is a `tableCode`, never a bare number. One structure covers every table in the corpus — the spec's most important extensibility bet.

**`columnKey` is a free string, deliberately.** It is a race slug for Tables 2-1…2-5 — now **`wood-elf`**, not `elf`, after the re-keying — `"+1"`…`"+10"` for Table 6-3's critical-value columns, and absent or a single default for single-column tables. Do not enumerate it.

**Two invariants JSON Schema cannot express** — do not approximate them, record them: `rollMin <= rollMax` within an entry, and range contiguity/non-overlap over `1..N` across a table's entries. Both are existing ingest assertions (AD-7) and belong to story 2, where rows exist.

**Environment:** `uv run tools/contracts/validate_contracts.py` needs no flags; pytest runs bare via `pyproject.toml`.

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/career.seed.schema.json` -- §1.2 -- five child collections; choice groups as arrays of arrays; verbatim `note`
- [x] `data/schema/creature_career.seed.schema.json` -- §1.6 -- career's shape with flat `+X` advances
- [x] `data/schema/stat_block.seed.schema.json` -- §1.5 -- six children; every characteristic nullable; computed margin null in seed
- [x] `data/schema/random_table.seed.schema.json` -- §1.7 -- nullable `dieExpression`, `supersededBy`, nested entries, empty-entries-requires-successor
- [x] `tools/contracts/test_seed_schemas.py` -- fixtures for the four families plus every I/O matrix row -- each rejection fails for its own named reason

**Acceptance Criteria:**
- Given the four new schemas, when the validator runs unchanged, then it exits 0, having swept `data/schema/` by directory — every schema there plus the two control instances. That is 23 files as this story lands, and the count stays **derived from the sweep, never pinned**: the suite computes it, so a nineteenth family cannot break the assertion for doing what it is meant to do.
- Given `common.schema.json`'s `family` enum, when the orphan test runs, then all 18 families have exactly one schema and none is orphaned.
- Given any nested child object, when it carries an unnamed field, then validation fails naming that field.
- Given a `random_table` row with empty `entries` and no `supersededBy`, when validated, then it is rejected.

## Verification

**Commands:**
- `uv run tools/contracts/validate_contracts.py` -- expected: exit 0; the file count is derived from the directory sweep and is 23 at this commit
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: all pass, 1b's 476 still green

## Suggested Review Order

**Start here — the decision this story turned on**

- Choice groups as arrays of arrays: a duplicate or missing index is unrepresentable, not merely invalid.
  [`career.seed.schema.json:203`](../../data/schema/career.seed.schema.json#L203)

**The table engine — every table in the corpus flows through this**

- Empty `entries` requires a successor: decision 1b enforced structurally, not described.
  [`random_table.seed.schema.json:136`](../../data/schema/random_table.seed.schema.json#L136)

- A null `dieExpression` is a legal value meaning "lookup, not rollable".
  [`random_table.seed.schema.json:103`](../../data/schema/random_table.seed.schema.json#L103)

**Stat blocks — where null is not zero**

- Sixteen characteristics, each nullable; `Mindless` depends on null ≠ 0.
  [`stat_block.seed.schema.json:28`](../../data/schema/stat_block.seed.schema.json#L28)

- Pattern kept and description corrected: the corpus prints trailing whitespace, so "verbatim" needed qualifying.
  [`stat_block.seed.schema.json:301`](../../data/schema/stat_block.seed.schema.json#L301)

- Accepts a career **or** a creature career — monsters may take Chapter 3 careers.
  [`stat_block.seed.schema.json:290`](../../data/schema/stat_block.seed.schema.json#L290)

**The test that makes the rest real**

- Unconditional probes at every depth. Keyword-gated ones cannot catch a deleted keyword — measured: 24 of 36 mutations survived that design.
  [`test_seed_schemas.py:1142`](../../tools/contracts/test_seed_schemas.py#L1142)

- The sixteen keys are named, not counted: `Agi` for `Ag` used to pass every check.
  [`test_seed_schemas.py:1731`](../../tools/contracts/test_seed_schemas.py#L1731)

- The stub rule, pinned behaviourally rather than by asserting comment wording.
  [`test_seed_schemas.py:1906`](../../tools/contracts/test_seed_schemas.py#L1906)

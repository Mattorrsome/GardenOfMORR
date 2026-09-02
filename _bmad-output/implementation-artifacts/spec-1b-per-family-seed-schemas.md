---
title: 'Story 1b — Flat per-family seed JSON Schemas'
type: 'feature'
created: '2026-09-02'
status: 'in-progress'
baseline_commit: '9cffba8e58299c2c869798731a160416c442d257'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/1-identity-and-contract-foundations.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 1 landed the identity control plane, but the seed families have no shape. Story 2's parsers will emit JSON with nothing to validate against — and per AD-6 that failure is asymmetric: a field renamed on one side surfaces as a null on the other, found in the language that did not make the mistake.

**Approach:** The **14 flat families** — one schema each, `$ref`ing story 1's primitives, fields from `data-model.md`, under a uniform envelope so the validator counts rows generically. This spec also fixes the envelope the four nested families (`career`, `creature_career`, `stat_block`, `random_table`, deferred as DW-4) will follow. No parsers, no content rows.

## Boundaries & Constraints

**Always:**
- JSON Schema **2020-12**, one `$id` per file, named `data/schema/<family>.seed.schema.json` where `<family>` is exactly a value from `common.schema.json`'s `family` enum.
- **Uniform envelope:** `{ "family": "<family>", "rows": [ … ] }`. The declared family must match the filename, so the validator counts rows per family in one generic pass.
- **`additionalProperties: false` on every object.** A parser typo must fail the build, not arrive as a null on the other side.
- Every row's `slug` accepts **bare or book-qualified** — AD-4's collision loser takes `book:slug` and keeps it forever.
- **Every row carries `sourceBook`** (`bookCode`). AD-7's "every content row attributable to a book" is absolute and has no exceptions.
- Primitives come from `common.schema.json` by `$ref`; nothing is redefined locally.
- No `enum` of book codes, and no `enum` whose values **all** carry two or more capitals — that trips story 1's AD-7 guard. Mixed-capital enums (`Creature`, `NPC`, `Animal`) are safe.

**Ask First:**
- Any family whose fields are not derivable from `data-model.md` with exactly one reading.
- Adding a field `data-model.md` does not name, or editing `common.schema.json`'s existing primitives.
- A legitimate enum whose values all carry two or more capitals.

**Never:** parsers or ingest logic; seed content rows; the four nested families (DW-4); `character.v1`/`encounter.v1`; a schema file per link table; raising the manifest counts, which stay 0 until parsers land.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid seed file | Envelope + well-formed rows | Accepted | N/A |
| Unknown field | Row carries a field the schema does not name | Rejected, names the field | `additionalProperties: false`, every family |
| Family mismatch | Declared `family` ≠ filename | Exit non-zero | The envelope must not lie about itself |
| Qualified slug | `ndm:hand-weapon` as a row slug | Accepted | AD-4's loser keeps it permanently |
| Missing book | Row without `sourceBook` | Rejected | AD-7 is absolute |
| Slugless family | `critical_effect` row keyed `(location, effectNumber)` | Accepted without a slug | The one family with no slug; 1–10 bounds enforced |
| Weapon qualities | `qualities` as an array of quality slugs | Accepted | A link table becomes an array, not a file |
| Book-code enum | A seed schema enumerates book codes | Exit non-zero | Story 1's guard must keep applying |
| All 14 land | 14 new files in `data/schema/` | Validator sweeps them, exit 0 | Sweep is by directory, not a list |

</frozen-after-approval>

## Code Map

Story 1 is committed (`9cffba8`). `tools/contracts/validate_contracts.py` sweeps `data/schema/` with `rglob`, so **the validator needs no change** — these files are metaschema-checked automatically and the AD-7 guard already applies.

**Field authority is `data-model.md`**; each task names its section. Three things it needed correcting on, all now fixed there — treat it as authoritative and do not re-litigate:

- **`race` has no entity definition** in §1.1–§1.8; it is prose in §2.2. Fields: `slug`, `name`, `sourceBook` — and **no table column key**. Tables `2-1`, `2-2`, `2-3` and `2-5` were re-keyed in source to Dwarf / **Wood Elf** / Halfling / Human (`ingestion.md` §2.5), so a race's slug *is* its column key. Do not add a mapping field.
- **`permanent_injury` now carries `SourceBookId`** (§1.8 was missing it). The five injuries are `WFRPCore`, from `Combat.md` Chapter VI.
- **`critical_effect` has no slug** — keyed by `location` ∈ {Arm, Leg, Head, Body, Wing} and `effectNumber` 1–10. It is the one family whose rows are not slug-addressed.

**Also worth knowing:** `weapon`'s qualities are a slug array, not a link-table file. `DamageFormula` is stored **as written** (`SB`, `SB+1`, `SB-3`) and evaluated by the engine — never pre-computed. `skill.isGrouped`, `talent.isTrait` and `talent.hasUnextractedRules` are real fields with real consumers. `lore.isNpcOnly` is parsed from a source marker, never a hard-coded list.

**`common.schema.json` `$defs`** to `$ref` at `https://gardenofmorr.local/schema/common.schema.json#/$defs/…`: `slug`, `qualifiedSlug`, `bookCode`, `tableCode`, `nullableCharacteristic`, `mastery`, `craftsmanship`, `family`. Of these, the flat families need `slug`, `qualifiedSlug`, `bookCode` and `craftsmanship`; `nullableCharacteristic` and `mastery` belong to DW-4's stat block.

**The guard's tripwire:** `_looks_like_book_codes` fires when **every** enum value is book-code shaped **and** carries 2+ capitals. `["Basic","Advanced"]` and `["Light","Medium","Heavy"]` are safe; `["NPC","PC"]` would not be.

**Environment:** bare `python` is not on PATH — use `uv run`. The validator carries a PEP 723 block and needs no `--with` flags; pytest still does.

## Tasks & Acceptance

**Execution:**
- [ ] `data/schema/{source_book,skill,talent}.seed.schema.json` -- §1.1 -- `isGrouped`, `isTrait`, `hasUnextractedRules` are real fields
- [ ] `data/schema/{weapon,weapon_quality,armour,trapping}.seed.schema.json` -- §1.3 -- `damageFormula` as written; qualities as a slug array
- [ ] `data/schema/{lore,spell}.seed.schema.json` -- §1.4 -- `isNpcOnly` on lore
- [ ] `data/schema/special_rule.seed.schema.json` -- §1.5 -- deduplicated, carries resolved text and never a pointer
- [ ] `data/schema/{insanity,critical_effect,permanent_injury}.seed.schema.json` -- §1.8 -- no slug on critical effect; `sourceBook` on all three
- [ ] `data/schema/race.seed.schema.json` -- §2.2 prose per Code Map -- `slug`, `name`, `sourceBook`; no column-key field
- [ ] `tools/contracts/test_seed_schemas.py` -- accept + reject per family and every I/O matrix row -- each rejection fails for its own named reason

**Acceptance Criteria:**
- Given the 14 new schemas, when the validator runs unchanged, then it exits 0 having checked 19 files.
- Given `common.schema.json`'s `family` enum, when a test enumerates it, then every flat family has exactly one schema file, the four DW-4 families have none, and nothing is orphaned.
- Given any family, when a row carries an unnamed field, then validation fails naming that field.
- Given the envelope, when a file's declared `family` disagrees with its filename, then the validator exits non-zero.

## Verification

**Commands:**
- `uv run tools/contracts/validate_contracts.py` -- expected: exit 0, 19 files checked
- `uv run --with pytest --with jsonschema pytest tools/contracts/ -q` -- expected: all pass, story 1's 93 still green

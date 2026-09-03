---
title: 'Story 1d — The character document contract: character.v1'
type: 'feature'
created: '2026-09-03'
status: 'done'
baseline_commit: '1dd286eeb60518dc8b33cf35904a0b3785934d4b'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The seed contract is complete, but the document holding a player's character has no shape. AD-6 says this is the more dangerous half and says why: seed JSON regenerates on every ingest, saved characters never do. A field renamed here is unrecoverable, and it surfaces only for the character that happens to exercise it.

**Approach:** `character.v1.schema.json` per `data-model.md` §2.1–§2.3. It is a **single document, not a seed file** — no `{family, rows[]}` envelope, no `sourceBook` — so the validator also has to learn that a `*.v1.schema.json` is not a seed family. This file is the permanent, frozen shape of version 1; a v2 is a new file, never an edit to it. `encounter.v1` is DW-5.

## Boundaries & Constraints

**Always:**
- JSON Schema **2020-12**, one `$id`, `additionalProperties: false` on every object, primitives `$ref`d from `common.schema.json`.
- **`schemaVersion` is mandatory and `const: 1`.** This file *is* the v1 shape, and the migration chain's `v(n)` shapes are the schema files themselves.
- **Slugs and deltas only.** Never denormalised rule text, never a copied weapon damage value. Nothing is copied, so nothing can go stale.
- **`baseCharacteristics` and `advances` are never merged.** The current value is `base + advance`, computed, never persisted.
- **`advances.IP` and `advances.FP` are forbidden outright** — no career prints an IP or FP advance, and Chapter IX bars buying Fate with XP.
- **`state` is not a uniform max/current split.** W is max/current; IP is start/accumulator with **no maximum**; FP is history/live-total with **no maximum**; `state.fortune` is the one true max/current pair, its max being `state.fate`.
- **`race` is a race slug and the only race value there is** — `wood-elf`, and no column-key field exists.
- **Cross-field invariants JSON Schema cannot express are recorded, never approximated** — named in a `$comment`, enforcement left to the writer.

**Ask First:**
- Any field not derivable from §2.1–§2.3 with exactly one reading.
- Any shape that would need `character.v1` *edited* rather than a `v2` added.
- Adding a field the authority does not name, or editing `common.schema.json`.

**Never:** the seed `{family, rows[]}` envelope; a `sourceBook` on a user document; persisting SB, TB, encumbrance, armour points or wounds maximum on a character; copying rule text or a damage value; `encounter.v1` (DW-5).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid character | Full document per §2.1 | Accepted | N/A |
| Wrong version | `schemaVersion: 2` | Rejected | v2 is a new file, never this one |
| Forbidden advance | `advances.IP` or `advances.FP` present | Rejected, names the field | Rules forbid both |
| Unmerged profile | `baseCharacteristics` and `advances` both present | Accepted, kept separate | Current value is computed, never stored |
| Past the breaking point | `state.insanity: 12` | Accepted | 6 IP is a threshold, not a cap |
| Fortune present | `state.fortune: 2` alongside `state.fate: 2` | Accepted | Fortune's max is fate; the writer checks it |
| Race slug | `race: "wood-elf"` | Accepted | No column-key field exists |
| Copied rule text | A weapon entry carrying `damage` | Rejected | Slugs and deltas only |
| Unresolved choice | A career choice group persisted unresolved | Accepted | Unresolved is a legitimate state |
| Not a seed family | `character.v1.schema.json` in `data/schema/` | Validator exits 0; no envelope or family-enum error | A user document is not a seed family |
| Vampire block | `vampire: null`, and a populated block | Both accepted | Null for non-vampires |

</frozen-after-approval>

## Code Map

Story 1c is committed (`1dd286e`): all 18 seed families, 772 tests. **This file is deliberately unlike those 18** — read `data-model.md` §2.1 before reading any seed schema, or the envelope habit will leak in.

**Field authority — `data-model.md`:**
- **§2.1** the character document, verbatim example — `schemaVersion, name, kind, race, sex, books[], baseCharacteristics{}, advances{}, careerHistory[]{careerSlug, completed, advancesTaken}, freeAdvance, skills[]{skillSlug, spec, mastery, source}, talents[]{talentSlug, times, source}, equipment{weapons[]{weaponSlug, craftsmanship, equipped}, armour[], trappings[]{trappingSlug, quantity}, money{gc,s,p}}, spells[]{spellSlug}, vampire|null, state{wounds, insanity, fate, fortune}, xp{total, spent}, notes`. Plus `insanities[]{insanitySlug, gainedFrom}` and `injuries[]{injurySlug, location}`.
- **§2.2** the profile-vs-state table — the authority for which fields are max/current and which are not. Read all four bullets under it: **three of the four are not max/current pairs**, which is the mistake the shape invites.
- **§2.3** versioning — `schemaVersion` mandatory, the two user documents version **independently**, and a new version is a new file.

**Invariants JSON Schema cannot express — record them, do not approximate.** 1c set this precedent, and its test pins that the *reversed* case is accepted so a later half-approximation fails loudly: `0 <= state.wounds <= base.W + advances.W` (the lower bound is real — damage exceeding remaining wounds lands at 0 and converts the excess to a Critical Value), `state.fortune <= state.fate`, and `xp.spent <= xp.total`. All belong to the writer (`WFRP.Rules` / the API), not the schema.

**The validator needs a real change, not a cosmetic one.** `_check_seed_envelopes` and the family-enum orphan check would both fire on this file and fail it: it has no `family` const, no `rows`, and `character` is not in the `family` enum. Exempt by filename — a `*.v1.schema.json` is a versioned user document. Do the same in the test module's on-disk sweeps, which currently assume every `data/schema/*.schema.json` other than the three control files is a seed family.

**`state.fortune` is easy to miss** — it was absent from §2.1's original example and added later. Daily renewable pool, max is `state.fate`, and the encounter runner reads and writes it.

**`craftsmanship` finally has a consumer.** It has sat in `common.schema.json` unreferenced since story 1b, because §1.3 puts it on the character link, not the weapon row — which is exactly here.

**Environment:** `uv run tools/contracts/validate_contracts.py` needs no flags; `uv run --with pytest --with jsonschema --with referencing pytest -q` runs the suite.

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/character.v1.schema.json` -- §2.1–§2.3 -- forbid `advances.IP`/`advances.FP`; `state.fortune` present; race slug; no persisted derived values; `craftsmanship` on the equipment link
- [x] `tools/contracts/validate_contracts.py` -- the exemption was **already in force**: `_check_seed_schemas` keys on `SEED_SUFFIX` (`.seed.schema.json`), which `character.v1.schema.json` does not match, so neither the envelope check nor the family-enum orphan check ever saw it. Adding a second filter would have been dead code. What was missing is the *other* direction, so that is what landed: `_check_user_documents` asserts a `*.vN.schema.json` stays a user document -- filename version equals the declared `schemaVersion` const, `schemaVersion` required, no `family`/`rows`/`sourceBook`, `additionalProperties: false`. It covers `encounter.v1` (DW-5) the day it lands.
- [x] `tools/contracts/test_user_documents.py` -- accept + reject per matrix row, plus a test pinning `schemaVersion` to `const: 1` and one recording the unexpressible invariants behaviourally
- [x] `tools/contracts/test_seed_schemas.py` -- **no change needed.** Its `on_disk()` sweep already globs `*{SEED_SUFFIX}`, and `test_the_validator_sweeps_every_schema_and_exits_zero` derives its count from `rglob("*.schema.json")`. All 772 tests stayed green with the new file on disk, before any test edit.

**Acceptance Criteria:**
- Given the new schema, when the validator runs, then it exits 0 and the file is not treated as a seed family.
- Given a document carrying `advances.IP` or `advances.FP`, when validated, then it fails naming the field.
- Given `schemaVersion: 2`, when validated against this file, then it is rejected.
- Given a later v2, when it is added, then `character.v1.schema.json` is untouched — pinned by the `const: 1` test.

## Verification

**Commands:**
- `uv run tools/contracts/validate_contracts.py` -- expected: exit 0, count derived from the sweep
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: all pass, 1c's 772 still green

**Run 2026-09-03:** validator exit 0, 24 files checked. `872 passed` -- 1c's 772 untouched plus 100 new. Mutation-checked: flipping `$defs/advances` to `additionalProperties: true` fails 5 tests naming `IP`/`FP`; a `character.v2.schema.json` declaring `const: 1` and a `character.v1` growing a `family` const are both caught by `_check_user_documents`.

**One conflict found, resolved in favour of `common.schema.json`:** §2.1's example prints `"craftsmanship": "common"` (lower case), but `common.schema.json#/$defs/craftsmanship` -- committed in story 1b and the single owner of the primitive -- enumerates `Best | Good | Common | Poor`. The frozen intent says primitives are `$ref`d from `common.schema.json` and lists editing that file under *Ask First*, so the document `$ref`s it and the persisted value is `"Common"`. If the lower-case spelling was the intended one, this is the one thing to renegotiate **before** the file is treated as frozen -- afterwards it needs a `v2`.

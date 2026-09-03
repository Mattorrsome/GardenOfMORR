---
title: 'Story 1e — The encounter document contract: encounter.v1 (DW-5)'
type: 'feature'
created: '2026-09-03'
status: 'done'
baseline_commit: 'cbc21b3258996957634af0ebea3a7076d2a54af4'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-1d-user-document-schemas.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** DW-5, the outstanding half of the user-document contract. `character.v1` landed; the encounter has no shape. Same permanence and the same reason (AD-6): a saved encounter never regenerates, so a field renamed here is unrecoverable. It is also the one document that must stay readable after the thing it points at is **deleted**.

**Approach:** `encounter.v1.schema.json` per `data-model.md` §2.3–§2.4. Combatants hold a **reference, never a copy**, and every mutable value — wounds, conditions, criticalValue — lives here so it survives the referent's deletion untouched. This carries the system's **one exception** to never-persist-derived-values: `wounds.max`, because a deleted character must still leave a renderable wounds bar. Frozen on approval; a v2 is a new file.

## Boundaries & Constraints

**Always:**
- JSON Schema **2020-12**, one `$id` matching the filename, `additionalProperties: false` on every object at every depth, primitives `$ref`d from `common.schema.json`.
- **`schemaVersion` mandatory and `const: 1`.** The two user documents version **independently** — nothing here couples to `character.v1`'s counter.
- **A combatant's `ref` is exactly two shapes and no third:** `{type: "character", id}` or `{type: "statblock", slug}`. A creature-career build is a saved character, so it refs as `character`.
- **`wounds.max` is persisted, and it is the only derived value in the system that is.** State its reason in the file, or a later reader deletes it as a mistake.
- **Nothing marks a combatant broken.** An unresolved reference is a **runtime** state, not a document state: the deletion leaves the `ref` exactly as written.
- **Derived wound state is never stored** — Lightly/Heavily Wounded, Stunned, Helpless are computed (`rules-engine.md:198`).
- **Cross-field invariants JSON Schema cannot express are recorded, never approximated** — named in a `$comment`, the reversed case deliberately accepted, enforcement left to the writer. 1c and 1d set this precedent and pin it by test.

**Ask First:**
- Any field not derivable from §2.3–§2.4 with exactly one reading, beyond the three decisions already taken below.
- Any shape needing `encounter.v1` *edited* rather than a `v2` added; editing `common.schema.json`.
- Any `maximum` beyond `criticalValue`'s, or a `pattern` on an id no authority declares.

**Never:** the seed `{family, rows[]}` envelope; a `sourceBook`; a copied stat block, damage value or rule text; a status/ended/archived/phase field (no authority names one); an initiative field (order is array order, `SPEC.md:143`); a condition slug; `Condition` as a seed family.

**Three decisions taken, and they are now the authority:**
1. `conditions[]` — array of unique **free-text labels**, `minLength: 1`, `maxLength: 120`. No condition vocabulary exists and condition tracking is deferred out of v1 (`ingestion.md:202`); a slug would give a combatant something the write boundary must resolve, which is exactly what must survive deletion (`api-surface.md:91`). A future vocabulary needs no v2 — a slug is also a string.
2. `log[].source` — required, `enum: ["rolled", "manual"]`, lower-kebab per the casing rule (the book prints neither). The mockup renders the distinction (`key-encounter-runner.html:182`) and §2.4's `{ts, text}` has nowhere to put it; added now because adding it later costs a v2 and makes every existing line indistinguishable.
3. `criticalValue` — `integer, minimum: 0, maximum: 10`, `0` meaning none. The cap is pinned (`rules-engine.md:185`, Table 6-3's `+1..+10`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid encounter | §2.4's document verbatim | Accepted | N/A |
| Wrong version | `schemaVersion: 2` | Rejected | v2 is a new file, never this one |
| Character ref | `{type: "character", id: "..."}` | Accepted | No pattern — no authority declares the id's format |
| Stat-block ref | `{type: "statblock", slug: "bandits"}` | Accepted | Slug via `common#/$defs/anySlug` |
| Third ref type | `{type: "creature", ...}` | Rejected | Two shapes only (§2.4) |
| Mixed ref | `{type: "character", slug: ...}` | Rejected | Each branch closed; id and slug never co-occur |
| Copied stat block | A combatant carrying `weaponSkill` or `damage` | Rejected | Reference, never a copy |
| Deleted referent | Ref unchanged, wounds/conditions intact | Accepted | Unresolved is runtime, not a document state |
| Derived state stored | `conditions: ["Heavily Wounded"]` | **Accepted** — schema cannot see it | Writer's rule; recorded, not approximated |
| Wounds over max | `wounds: {current: 20, max: 12}` | **Accepted** | Invariant 1, the writer's; reversed case pinned by test |
| Wounds at zero | `wounds: {current: 0, max: 12}`, `criticalValue: 7` | Accepted | 0 is a real state, not absence |
| Crit past the cap | `criticalValue: 11` | Rejected | Cap is pinned, unlike insanity's threshold |
| Empty encounter | `combatants: []`, `activeIndex: 0` | Accepted | A legitimate state; invariant 2 is guarded on non-empty |
| Round zero | `round: 0` | Rejected | 1-based |
| Duplicate ids | Two combatants sharing `id` | **Accepted** | Invariant 3, the writer's — `uniqueItems` cannot see one field |
| Manual log line | `{ts, text, source: "manual"}` | Accepted | Both enum values legal |
| Log without source | `{ts, text}` | Rejected, names `source` | Required |
| Not a seed family | The file in `data/schema/` | Validator exits 0 | `_check_user_documents` already covers `*.vN.schema.json` |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §2.4 and §2.2's derived-values paragraph before anything else.** Then read `character.v1.schema.json` for *structure only* — its field list is a different document.

**The validator needs ZERO changes.** Every pass is directory-driven (`rglob`, `validate_contracts.py:836`) and keyed on `USER_DOC` (`:81`, `^(?P<doc>[a-z_]+)\.v(?P<version>[1-9][0-9]*)\.schema\.json$`). `encounter.v1` is named in `_check_user_documents`' own docstring (`:604`) as the intended inheritor. What it will enforce, unedited — build the file to satisfy all of it:
- `:626` `encounter` must not be a `common#/$defs/family` value (it is not — the enum holds 18 seed families, `common.schema.json:66`).
- `:638` `properties/schemaVersion.const` must equal the filename version; `:651` `schemaVersion` must be in root `required`.
- `:694` no `family`/`rows`/`sourceBook` in any `properties` or `required`, at any depth (`SEED_KEYS`, `:88`).
- `_check_user_document_objects` (`:671`) walks **every object at every depth** via `_iter_objects` (`:558`): each needs an explicit `type`, `additionalProperties: false`, and `required ⊆ properties`.
- `:659` version-gap chain, `:617` one file per (doc, version), `:714` partition exhaustiveness — all satisfied by a single correctly named v1.
- `_check_no_book_enums` (`:770`) — no book-code-shaped enum, and nothing under a key containing "book". Nothing here has one.

**Reuse from `common.schema.json`:** `anySlug` (`:22`) for the stat-block ref — the only primitive this document needs. `bookCode`, `nullableCharacteristic`, `craftsmanship`, `primaryCharacteristic`, `mastery`, `tableCode`, `family` are all character/seed concerns; do **not** pull them in.

**Structural conventions to copy from `character.v1.schema.json`:**
- `$ref`s to common are **absolute and inline**, no local `$defs` indirection: `{"$ref": "https://gardenofmorr.local/schema/common.schema.json#/$defs/anySlug"}` (`:52`).
- Internal `$defs` named for the concept, lowerCamel, used as `#/$defs/x` (`:519`).
- Nullable is a **union type** (`type: ["string","null"]`), never `anyOf` — `anyOf` only where a `$ref` cannot be unioned (`:170`).
- Enums: `"type": "string"` then `"enum"`, one value per line, plus a `$comment` saying why the vocabulary is closed. `schemaVersion` is a bare `"const": 1`.
- Every `minLength: 1` paired with a `maxLength`. `uniqueItems` present or absent with a `$comment` justifying which.
- Root `$comment` opens "THIS FILE IS FROZEN", then the invariant list verbatim with **its count spelled in words** — the test pins count against list.
- Note `character.v1` declares **no `maximum` at all**, pinned by its own `test_no_state_field_declares_a_maximum`. That test is character-scoped; `criticalValue`'s `maximum: 10` does not touch it. The equivalent test here pins that `maximum: 10` is the *only* one.

**Test module to mirror — `tools/contracts/test_user_documents.py`:**
- `schema()` (`:44`) re-parses per call so mutating tests cannot poison later ones; `_resources()` (`:55`) builds a `referencing.Registry` over every `rglob("*.schema.json")` keyed by `$id` — a new file joins automatically but **must** have a unique valid `$id`; `validator()` (`:77`); helpers `why/accepts/messages` (`:81`).
- Fixtures: module-level `VALID` transcribed from the authority, `doc(**over)` deepcopy+update (`:144`), and a `FULL` (`:153`) with every collection populated and every nullable non-null so the bound sweep reaches nested bounds.
- **Plain asserts throughout, no `pytest.raises`.** Reject case = `assert not accepts(doc(field=bad))`.
- Validator-guard cases use `broken(tmp_path, ...)` (`:661`) with `a__b__c=value` pointer syntax (`None` deletes) over a real `fixture_root`.
- Self-maintenance tests to reproduce, encounter-scoped: enum set-equality pinning, recorded-invariant count vs list, fixture/schema field synchronisation, every-object-requires-every-property with an explicit swept count, and every-declared-bound-at-every-depth with its own probe floor.

**`conftest.py` (`:36`–`:220`) already carries what is shared:** `SCHEMA_SRC`, `common_defs()`, `fixture_root(tmp_path, *, registry, manifest, schemas)` (`:81`, copytrees the real `data/schema/`), `schema_doc`, `errors_for`, and the bound-sweep utilities moved here in 1c — `bound_probes` (`:160`, three unconditional probes so a *deleted* bound still fails, plus conditional `minItems`/`pattern`/`maxLength`/`minimum`/`maximum`), `local_ref`, `object_props`, `set_at`. Use them; do not re-implement.

**One existing test WILL fail and must be fixed, not worked around:** `test_user_documents.py:808` asserts `user == {DOC_NAME}` — a hardcoded single-element set. Lift the roster to `conftest.py` as one shared tuple both modules assert against, so a third document breaks one line, not two modules. `test_seed_schemas.py` needs **no** change: `:581` derives its count from `rglob("*.schema.json")` and `:77`/`:547`/`:561` glob `*.seed.schema.json` only.

**Caution:** `fixture_root` copytrees the real schema directory, so a malformed `encounter.v1.schema.json` fails *every* module's fixture-based tests, not only its own. Get the file parsing before running the suite.

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/encounter.v1.schema.json` -- author per §2.3–§2.4 and the three decisions -- combatants with `id`/`label`/`ref`/`wounds{current,max}`/`conditions[]`/`criticalValue`/`notes`, `round`, `activeIndex`, `log[]{ts,text,source}`, `name`, `schemaVersion`; `ref` a closed two-branch `oneOf`; `wounds.max`'s reason stated in the file; the four unexpressible invariants recorded in the root `$comment` with the count in words
- [x] `tools/contracts/conftest.py` -- add the shared user-document roster tuple -- one place names which `*.vN.schema.json` files are committed, so the next document touches one line
- [x] `tools/contracts/test_user_documents.py` -- point `:808`'s partition assertion at the shared roster -- it hardcodes a one-element set and fails the moment this file lands
- [x] `tools/contracts/test_encounter_document.py` -- accept + reject per matrix row, plus the self-maintenance set: `const: 1` pinned, both enum sets pinned by set-equality, recorded-invariant count vs list, `maximum: 10` pinned as the only maximum, every-object/every-bound sweeps with explicit floors
- [x] `_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md` -- record the three decisions in §2.4 -- the spec is the authority and `log[].source` is a field its example does not show; without this the document and its authority disagree
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` -- close DW-5, citing this spec -- ids are stable, so mark it DONE rather than deleting it

**Acceptance Criteria:**
- Given the new schema, when `validate_contracts.py` runs unedited, then it exits 0 and the file is checked as a user document, not a seed family.
- Given §2.4's document verbatim, when validated, then it is accepted — proving the authority's own example is legal.
- Given a combatant whose `ref` carries a third `type`, or both an `id` and a `slug`, when validated, then it is rejected.
- Given a document violating any of the four recorded invariants, when validated, then it is **accepted**, and a test pins that acceptance so a later half-approximation fails loudly.
- Given the whole suite, when run, then 1d's tests and 1c's 772 are still green.

## Design Notes

**Why `wounds.max` is here and nowhere else.** Mutable state lives on the encounter so the dangling combatant absorbs a deletion cheaply — `wounds`, `conditions` and `criticalValue` survive it untouched, and only the derived stat block is gone. The maximum cannot be recomputed once the referent is deleted, so it is persisted; every other derived value in the system is not. Say this in the file.

**The `ref` is a closed two-branch `oneOf`, each branch `additionalProperties: false`:**

```jsonc
"ref": { "oneOf": [
  { "type": "object", "required": ["type", "id"], "additionalProperties": false,
    "properties": { "type": { "const": "character" },
                    "id":   { "type": "string", "minLength": 1, "maxLength": 200 } } },
  { "type": "object", "required": ["type", "slug"], "additionalProperties": false,
    "properties": { "type": { "const": "statblock" },
                    "slug": { "$ref": ".../common.schema.json#/$defs/anySlug" } } } ] }
```

No `pattern` on `id`: `Character(Id, ...)` (`data-model.md:189`) declares no type, and the corpus's only `Guid` mention is a *prohibition* (`ARCHITECTURE-SPINE.md:77`). A guessed UUID pattern would reject a legal save — the unrecoverable direction.

**The four invariants, verbatim, all the writer's:** `0 <= wounds.current <= wounds.max`; `combatants` non-empty implies `activeIndex < combatants.length`; `combatants[].id` unique within the document; derived wound state is never written into `conditions[]`. Only the wounds *lower* bound is expressible, as `minimum: 0`. Enforcing a fraction would leave the rest looking policed when they are not.

## Verification

**Commands:**
- `uv run tools/contracts/validate_contracts.py` -- expected: exit 0, 25 files, count derived from the sweep
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: all pass, no regression against the 921 on `cbc21b3`
- Mutation check -- flip `ref`'s `oneOf` to `anyOf` and confirm the mixed-ref test fails; drop `source` from `required` and confirm the log test fails; raise `criticalValue`'s `maximum` and confirm the cap test fails

**Run 2026-09-03:** validator exit 0, **25 files** checked, unedited. `1066 passed` -- 1d's 921 untouched plus 145 new. Mutation-checked, all three: `oneOf` -> `anyOf` fails 2 (the mixed-ref case and the branch-set pin); dropping `source` from the log entry's `required` fails 3 (the named log case, every-field-required, every-object-requires-every-property); `maximum: 10` -> `99` fails 3 (the cap case, the only-maximum pin, and the generic bound sweep). A fourth was added after review: reverting `conftest.object_props`' `oneOf` walk fails 3. Bound sweep depth is pinned EXACTLY -- 34 probes from §2.4's document, 63 from the everything-populated fixture -- so a bound added or deleted at any depth is a deliberate edit to that number rather than slack absorbed by an inequality.

**One shared helper needed a two-word change, outside the task list:** `conftest.py`'s `object_props` looked inside `anyOf` only, so the bound sweep could not descend into a `oneOf` -- and `ref`'s two branches are the first `oneOf` in any committed schema, which would have left `ref/id`'s `minLength`/`maxLength` probed by nothing. `oneOf` is now walked alongside `anyOf`. No committed schema other than this one has a `oneOf`, so no other module's sweep changed. The helper now has direct coverage of all three shapes (plain, `anyOf`, `oneOf`), and the sweep asserts the five `ref` probe paths **by name** as well as by count: reverting the walk fails three tests, where a floor-based count alone stayed green (32/58 against floors of 30/55).

**`ref.slug`'s pattern is NOT swept, either way** -- `local_ref` deliberately never follows a `common.schema.json` `$ref`, so `ref/slug` stays an unresolved `$ref` dict and collects only the unconditional empty-string probe. The pattern is covered by the named `{"type": "statblock", "slug": "Bandits"}` reject case, and `ref/id`'s two bounds are likewise pinned by named cases independent of the helper.

**Deliberately declined, both inside *Never*:** no encounter-level `notes` and no per-log-entry `id`. §2.4 prints six root fields and no seventh, and nothing addresses a log line -- a line is never edited or deleted, so it needs no identity. Both are recorded in the file's `$comment`s rather than added.

## Suggested Review Order

**Start here — the frozen contract, and every decision it had to defend**

- Why the file is frozen, what nothing marks, and the four invariants it refuses to approximate.
  [`encounter.v1.schema.json:6`](../../data/schema/encounter.v1.schema.json#L6)

- `wounds.max` — the system's one persisted derived value; its reason sits on the field so nobody deletes it as an oversight.
  [`encounter.v1.schema.json:103`](../../data/schema/encounter.v1.schema.json#L103)

- `oneOf` not `anyOf`: the two ref branches must be exclusive, so a mixed `{type, slug}` is refused rather than tolerated.
  [`encounter.v1.schema.json:59`](../../data/schema/encounter.v1.schema.json#L59)

- The only `maximum` in the file, and the only bound the book actually prints.
  [`encounter.v1.schema.json:135`](../../data/schema/encounter.v1.schema.json#L135)

**The three partial-enforcement decisions — where the file admits what it does not police**

- `uniqueItems` is a partial enforcement of invariant 3, and says so plainly rather than claiming purity.
  [`encounter.v1.schema.json:30`](../../data/schema/encounter.v1.schema.json#L30)

- Free-text conditions: `["Heavily Wounded"]` is accepted here and refused by the writer; uniqueness is byte-level.
  [`encounter.v1.schema.json:124`](../../data/schema/encounter.v1.schema.json#L124)

- No `uniqueItems` on the log — the same event legitimately happens twice.
  [`encounter.v1.schema.json:161`](../../data/schema/encounter.v1.schema.json#L161)

**The authority the writer actually reads**

- All four invariants recorded as spec bullets, in §2.2's form — the schema `$comment` alone would not reach WFRP.Rules.
  [`data-model.md:304`](../specs/spec-wfrp2e-toolkit/data-model.md#L304)

**The shared helper, and the reason it needed pinning**

- `object_props` now walks `oneOf`; without it nothing probed inside `ref` and no test noticed.
  [`conftest.py:155`](../../tools/contracts/conftest.py#L155)

- One roster names which `*.vN.schema.json` files are committed, so a third document touches one line.
  [`conftest.py:43`](../../tools/contracts/conftest.py#L43)

**Tests — the ones that carry information**

- Exact probe counts and named `ref` paths: reverting the `oneOf` walk now fails 3 tests instead of passing.
  [`test_encounter_document.py:893`](../../tools/contracts/test_encounter_document.py#L893)

- Direct coverage for the shared helper, which previously had none.
  [`test_encounter_document.py:1031`](../../tools/contracts/test_encounter_document.py#L1031)

- The reversed case of each invariant, pinned as ACCEPTED so a later half-approximation fails loudly.
  [`test_encounter_document.py:663`](../../tools/contracts/test_encounter_document.py#L663)

- `ref.id` bounds pinned independently of the sweep.
  [`test_encounter_document.py:348`](../../tools/contracts/test_encounter_document.py#L348)

- The validator reaches this file and faults it for nothing, unedited.
  [`test_encounter_document.py:733`](../../tools/contracts/test_encounter_document.py#L733)

- The partition assertion now reads the shared roster instead of a hardcoded one-element set.
  [`test_user_documents.py:807`](../../tools/contracts/test_user_documents.py#L807)

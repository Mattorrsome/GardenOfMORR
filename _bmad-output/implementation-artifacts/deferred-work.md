# Deferred Work

Work split out of a story and not yet done. Ids are stable — cite them, never renumber them. Defects found while implementing a story are **not** deferred work; they live in `## Defects found` below.

## Deferred

- id: DW-1
  status: DONE in part, superseded by DW-4 (2026-09-02)
  source_spec: `_bmad-output/specs/spec-wfrp2e-toolkit/stories/1-identity-and-contract-foundations.md`
  summary: Author the 18 per-entity-family seed JSON Schemas, from data-model.md sections 1.1 through 1.8. The 14 FLAT families landed in commit 90d036e; the 4 nested ones are DW-4.
  evidence: Split from story 1 at 2,700 tokens against a 1,600 ceiling. Each family's field list comes from a different data-model.md subsection, so authoring all 18 in one pass is the context-rot case the ceiling guards against. Delivered in two halves rather than one: story 1b took the 14 flat families and fixed the shared `{family, rows[]}` envelope, leaving career, creature_career, stat_block and random_table to DW-4 because those carry the child-collection design decisions.

- id: DW-2
  status: CLOSED 2026-09-03 - superseded, do not action. character.v1 was delivered by story 1d; encounter.v1 is tracked as DW-5 and is the only outstanding half. Kept as a retired id rather than deleted, because ids are stable and cited.
  source_spec: `_bmad-output/specs/spec-wfrp2e-toolkit/stories/1-identity-and-contract-foundations.md`
  summary: Author character.v1.schema.json and encounter.v1.schema.json, the two user-document contracts.
  evidence: Split from story 1 for the same token reason. Confirmed as story 1's to author rather than story 14's - story 14 states the document shape is owned by a JSON Schema "from story 1" and only consumes it. Deferred rather than dropped: nothing in phase 0 writes a user document, and these shapes are permanent once a character is saved, so they warrant their own review pass against data-model.md section 2.1, 2.2 and 2.4.

- id: DW-3
  source_spec: `_bmad-output/specs/spec-wfrp2e-toolkit/stories/1-identity-and-contract-foundations.md`
  summary: True append-only enforcement for `data/slugs/registry.json` - compare the working copy against the committed baseline so an in-place edit of a single existing row is caught, not only a same-file duplicate.
  evidence: Story 1's validator detects reassignment within the file (the same slug carried by two different entities). An edit that rewrites one row in place leaves one occurrence and passes. Deferred because the committed registry holds zero assignments, so there is nothing yet to protect; the check becomes load-bearing the moment story 2's parser issues the first slug. Marked in `tools/contracts/validate_contracts.py` with a `ponytail:` comment.

## Defects found

- id: DEF-1
  found_in: story 1 (`1-identity-and-contract-foundations.md`, Code Map, "Not this story")
  owner: story 2
  summary: Stale citation in `ingestion.md` section 2.11 - it cites `Insanity.md:32`, but section 2.16 deleted that file and the content now lives in `Fear, Terror and Insanity.md`.
  evidence: Story 1 touches no parsers and no prose in `ingestion.md`; the parser author in story 2 is the one who will follow the citation and needs it to point at a file that exists.

- id: DW-4
  source_spec: `_bmad-output/implementation-artifacts/spec-1b-per-family-seed-schemas.md`
  summary: Author the four NESTED seed schemas - career, creature_career, stat_block, random_table - each carrying child collections inside its parent file.
  evidence: Split from story 1b on 2026-09-02 at ~2,150 tokens against a 1,600 ceiling. Split on the nesting axis rather than by data-model section, because career sits in section 1.2 yet is one of the most nested families - a section-based split would have put the hardest family in the "flat" half. These four carry the design decisions the flat fourteen do not: choice groups keyed by GroupIndex where rows sharing an index are alternatives and a single-row group is mandatory; the six stat_block child tables plus every characteristic being nullable where null is not 0; and random_table's entries with 1-100 roll ranges, a nullable DieExpression meaning the table is a lookup, and an optional SupersededBy for an entry-less stub (decision 1b). Depends on the flat spec only for the envelope shape it establishes.

- id: DW-5
  status: DONE 2026-09-03 by `_bmad-output/implementation-artifacts/spec-1e-encounter-document.md` - `data/schema/encounter.v1.schema.json` is committed and frozen, with the validator unedited (every pass is directory-driven and keyed on the `*.vN.schema.json` name story 1d added). The four unexpressible invariants are recorded in its root `$comment` and their reversed cases are pinned as ACCEPTED by `tools/contracts/test_encounter_document.py`; nothing marks a combatant broken. Three field decisions were taken and recorded in `data-model.md` section 2.4: free-text `conditions[]`, a required `log[].source` of rolled|manual, and `criticalValue` 0-10.
  source_spec: `_bmad-output/implementation-artifacts/spec-1d-user-document-schemas.md`
  summary: Author encounter.v1.schema.json - the encounter document contract: combatants holding a reference never a copy, per-combatant wounds{current,max}, conditions, criticalValue, round, activeIndex and the log.
  evidence: Split from story 1d on 2026-09-03 at ~2,190 tokens against a 1,600 ceiling. Split on the document boundary, which is the natural seam: data-model.md section 2.3 states the two user documents version INDEPENDENTLY and nothing couples their counters, so encounter.v1 can land without character.v1 changing. Character first because it is the more dangerous of the two - seed JSON regenerates on every ingest, saved characters never do - and because story 1d already pays the cost of teaching the validator that a *.v1.schema.json file is not a seed family, which encounter.v1 then inherits for free. Carries its own unexpressible invariants for the writer: wounds.current <= wounds.max, activeIndex < combatants.length, and combatants[].id unique within the document - a FOURTH was found during implementation and is recorded with them, that derived wound state (Lightly/Heavily Wounded, Stunned, Helpless) is never written into conditions[]. Note an unresolved reference is a RUNTIME state, not a document state - a deleted character leaves the ref exactly as written and no field marks it broken.

- id: DW-6
  source_spec: `_bmad-output/implementation-artifacts/spec-1e-encounter-document.md`
  summary: Decide whether `minLength: 1` is enough for the human-facing strings on BOTH user documents - `character.v1`'s `name` and `encounter.v1`'s `name`, `combatants[].label` and `combatants[].id` all accept a whitespace-only value.
  evidence: Raised by the story 1e edge-case review. Real: a single space is neither a value nor a null, and a blank combatant label is saved permanently in a frozen file. Deferred rather than patched into `encounter.v1` alone, because `character.v1` is already committed with the same gap and a fix there needs a `v2` - tightening one document and not the other would put two readings of the same primitive in front of the writer, which is worse than one consistent gap. The two candidate fixes are a `pattern` of `\S` beside each `minLength`, or a stated rule that the writer trims before persisting. Note `minLength: 1` is load-bearing either way: it is what makes `""` illegal.

- id: DW-7
  source_spec: `_bmad-output/implementation-artifacts/spec-1e-encounter-document.md`
  summary: Lift the duplicated per-document test harness - `_text`, `schema`, `_resources`, `validator`, `why`, `accepts`, `messages`, `doc` - out of `test_user_documents.py` and `test_encounter_document.py` into `conftest.py`, parameterised by document name.
  evidence: Raised by the story 1e review. About 50 lines are byte-similar between the two modules, and the same story proved the shared-into-conftest move works by lifting the user-document roster and the bound-sweep helpers. Deferred because two instances is not yet a pattern and the refactor would touch story 1d's passing module for no behaviour change; the third user document is the trigger. The parameterisation is not free - each helper closes over that module's `DOC_NAME`, so the lift means a fixture factory rather than a straight move.

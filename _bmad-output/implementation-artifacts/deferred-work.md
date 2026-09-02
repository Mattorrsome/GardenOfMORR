# Deferred Work

Work split out of a story and not yet done. Ids are stable — cite them, never renumber them. Defects found while implementing a story are **not** deferred work; they live in `## Defects found` below.

## Deferred

- id: DW-1
  source_spec: `_bmad-output/specs/spec-wfrp2e-toolkit/stories/1-identity-and-contract-foundations.md`
  summary: Author the 18 per-entity-family seed JSON Schemas, from data-model.md sections 1.1 through 1.8.
  evidence: Split from story 1 at 2,700 tokens against a 1,600 ceiling. Each family's field list comes from a different data-model.md subsection, so authoring all 18 in one pass is the context-rot case the ceiling guards against. Independently shippable: they only add files the story-1 validator already sweeps, and land before the parsers in story 2 consume them.

- id: DW-2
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

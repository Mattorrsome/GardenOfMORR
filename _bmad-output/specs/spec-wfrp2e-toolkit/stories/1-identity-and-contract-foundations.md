---
title: 'Story 1 — Identity and contract foundations'
type: 'feature'
created: '2026-09-02'
status: 'done'
baseline_commit: 'f305339e4aa3313c5ec8a40aee1d172e47a7d3b8'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Greenfield repo — 13 corpus files, no code. Slug identity is the one mistake that cannot be repaired later: a reseed that repoints a slug corrupts every saved character, with no error when it happens. Nothing owns that ledger, the expected record counts, or the primitives every later schema will `$ref`.

**Approach:** Land the identity control plane before anything parses — shared primitives, the frozen slug registry with tombstones, the per-book manifest, schemas for both control files, and one validator with teeth. The 18 per-family seed schemas and the two user-document schemas are deferred (`deferred-work.md`); this story builds the machinery that checks them.

## Boundaries & Constraints

**Always:**
- JSON Schema **2020-12**, one `$id` per file. Primitives (`slug`, `qualifiedSlug`, `bookCode`, `tableCode`, `nullableCharacteristic`, `mastery`, `craftsmanship`) defined **once** in `common.schema.json`, `$ref`d elsewhere.
- **No schema enumerates book codes** — pattern, never `enum`. An `enum` makes adding a sourcebook a schema edit, contradicting AD-7 and CAP-17.
- Registry **outranks precedence** (AD-5), is append-only, never reassigns. Retirement is a tombstone with optional redirect, never a deletion.
- Manifest carries **`live` and `retired` per book per family**, both required — one count is ambiguous once tombstones exist.
- Slugs lower-kebab, ASCII-folded, bare; `book:slug` only where AD-4 forces it. Table codes always `BOOK:N-M`.

**Ask First:**
- Changing registry or manifest layout — both are permanent public APIs the moment a slug ships.
- Seeding a slug or manifest row for a book with no corpus content.
- Adding a `common.schema.json` primitive only one family will use.

**Never:** parsers or ingest logic; `rules.sqlite`; .NET or React projects; seed content rows; the deferred seed and user-document schemas; hard-deleting a slug; an `enum` of book codes.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid contracts | All files well-formed | Exit 0, one line per file checked | N/A |
| Invalid schema | Not valid 2020-12 | Exit non-zero, names file | Metaschema check runs before content checks |
| Duplicate slug | Two assignments share a slug | Exit non-zero, names slug + both entities | No partial pass |
| Reassignment | Slug now maps to a different entity | Exit non-zero, names old and new owner | Registry is append-only |
| Retirement | Slug in `assignments` **and** `tombstones` | Accepted — this is the retired state | Append-only: retiring keeps the assignment and adds a tombstone (AD-5) |
| Tombstone without assignment | Tombstone for a slug never issued | Exit non-zero, names the slug | Nothing was retired, so the ledger is inconsistent |
| Tombstone, no redirect | `redirect` absent | Accepted | Valid — nothing replaced it |
| Dangling redirect | `redirect` names an unknown slug | Exit non-zero | Every redirect must resolve |
| Malformed slug | `Hand_Weapon`, `hand weapon`, non-ASCII | Schema error | Pattern enforced, not advisory |
| Unranked book | Manifest row, no precedence rank | Exit non-zero, names book | Rank is needed to resolve a future collision |
| Half-counted family | `live` present, `retired` missing | Schema error, names family | Both required |
| Enumerated book codes | A `data/schema/` file `enum`s book codes | Exit non-zero, names file | Guards AD-7 — the trap this story exists to prevent |

</frozen-after-approval>

## Code Map

Greenfield, investigated 2026-09-02: no `data/`, `tools/`, `src/`, `tests/`, and **no `.gitignore`** — everything is tracked by default. 17 non-BMAD files (`README.md` + 16 `Sources/*.md`).

**Read, do not modify:**
- `.../ingestion.md` **§2.17** — slug identity, precedence, frozen registry, tombstones. The authority here. **§2.18** — the manifest.
- `.../ARCHITECTURE-SPINE.md` — **AD-4** to **AD-7**; **Structural Seed** fixes the `data/` layout; **Consistency Conventions** fixes naming.
- `.../data-model.md` §1.1–§1.8 — for the **family list only**. Field detail belongs to the deferred follow-up.

**Corpus reality:** only three books have content — `WFRPCore`, `OWB`, `NDM`. The other ~15 codes in `data-model.md` §1.1 appear solely in `Sources/Spec.md`, `Style.md`, `Brainstorming.md`. Manifest gets **three rows**, and must accept a fourth with no schema edit.

**Families needing a manifest row:** `source_book`, `skill`, `talent`, `career`, `weapon`, `weapon_quality`, `armour`, `trapping`, `lore`, `spell`, `stat_block`, `special_rule`, `creature_career`, `random_table`, `insanity`, `critical_effect`, `permanent_injury`, `race`.

**Environment:** bare `python` is **not on PATH** — Python 3.14 only via `uv run` (uv 0.9.14). .NET 10.0.400 matches the spine pin; unused here.

**Not this story:** `ingestion.md` §2.11 cites `Insanity.md:32`; the file is `Fear, Terror and Insanity.md`. Flag to story 2.

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/common.schema.json` -- the shared primitives -- one owner per pattern
- [x] `data/schema/slug-registry.schema.json` -- precedence map, assignments, tombstones -- the ledger is itself a contract
- [x] `data/schema/manifest.schema.json` -- per book, per family, `live` + `retired` required; codes as pattern -- adding a book stays a data edit
- [x] `data/slugs/registry.json` -- ranks for the three real books, empty assignments and tombstones -- parsers append, so it must exist first
- [x] `data/manifest/manifest.json` -- three book rows, every family, counts 0 -- story 2 raises them as families fill
- [x] `tools/contracts/validate_contracts.py` -- metaschema-check every `data/schema/` file, validate both control files, then the cross-file assertions above -- this is what makes the contracts real
- [x] `tools/contracts/test_validate_contracts.py` -- assert-based tests, one per I/O row, from fixtures -- each bad input fails for its own named reason
- [x] `.gitignore` -- `__pycache__/`, `.venv/`, `.pytest_cache/` -- none exists
- [x] `data/README.md` -- ~10 lines: what each subdirectory owns, which AD governs it

**Acceptance Criteria:**
- Given the committed contracts, when the validator runs, then exit 0 and every checked file is named.
- Given a fourth book with no content, when a manifest row and a rank are added, then no schema file changes.
- Given the deferred seed schemas landing later in `data/schema/`, when the validator runs unchanged, then it checks them automatically — the sweep is by directory, never a hard-coded list.
- Given the test suite, when it runs, then every I/O row is exercised and each failure is distinct.

## Spec Change Log

- **2026-09-02 — frozen matrix row replaced, on human renegotiation.** Trigger: review found `slug-registry.schema.json` titling `assignments` "still live" while the validator errored on a slug present in both lists — so the only way to retire a slug was to delete its assignment row, contradicting "append-only… never a deletion" in the same file and AD-5. Two defensible readings, and registry layout is Ask First, so it went to the human. Decision: **retirement keeps the assignment row and adds a tombstone.** Amended: matrix row "Live and retired → exit non-zero" replaced by two rows — "Retirement → accepted, this *is* the retired state" and "Tombstone without assignment → exit non-zero". Known-bad state avoided: a ledger calling itself append-only while requiring a delete to retire, with per-book `retired` counts that could never be reconciled because tombstones carried no `book`. KEEP: tombstones inherit `book` and `name` from their assignment rather than duplicating them; the validator's error text cites AD-5 explicitly. No code was reverted — the frozen intent was already correct and the implementation had deviated from it, making this a patch rather than a bad_spec loopback.

## Design Notes

**Registry and tombstones are one file** because they are one fact — the identity ledger — and a slug is either live or retired. Two files make that invariant a cross-file join nothing owns.

**The empty registry is the point:** zero assignments, because no parser has issued a slug. Its value is that it exists, is schema-owned, and carries the ranks, so the first parser appends to a contract instead of inventing one.

```jsonc
// data/slugs/registry.json
{
  "precedence": { "WFRPCore": 0, "OWB": 10, "NDM": 20 },
  "assignments": [],   // { slug, family, name, book, issued }
  "tombstones": []     // { slug, family, retired, redirect? }
}
```

Ranks spaced by 10 so a book can be inserted without renumbering — renumbering changes who wins a collision.

## Verification

**Commands:**
- `uv run --with jsonschema tools/contracts/validate_contracts.py` -- expected: exit 0, one line per file
- `uv run --with jsonschema --with pytest pytest tools/contracts/ -q` -- expected: all pass
- `git status --short` -- expected: only intended new files, nothing under `data/` or `tools/` ignored

## Suggested Review Order

**Start here — the contract everything else references**

- Seven primitives with one owner each; every later schema `$ref`s these.
  [`common.schema.json:7`](../../../../data/schema/common.schema.json#L7)

- `minimum: 0` is deliberate: 0 is a real characteristic, `null` means absent.
  [`common.schema.json:37`](../../../../data/schema/common.schema.json#L37)

**The identity ledger — the part that cannot be repaired later**

- Retirement keeps the assignment and adds a tombstone; append-only (AD-5).
  [`slug-registry.schema.json:19`](../../../../data/schema/slug-registry.schema.json#L19)

- Ranks spaced by 10 so a book inserts without renumbering the winners.
  [`registry.json:2`](../../../../data/slugs/registry.json#L2)

- Cross-file assertions no single schema can express: duplicates, redirects, dates.
  [`validate_contracts.py:147`](../../../../tools/contracts/validate_contracts.py#L147)

- Duplicate ranks rejected — otherwise AD-4's collision winner is undefined.
  [`validate_contracts.py:160`](../../../../tools/contracts/validate_contracts.py#L160)

**The AD-7 trap — why this story exists**

- Three triggers: ranked codes, book-code-shaped values, book-named keys.
  [`validate_contracts.py:404`](../../../../tools/contracts/validate_contracts.py#L404)

- Walks `const` as well as `enum`; both pin the book list equally hard.
  [`validate_contracts.py:374`](../../../../tools/contracts/validate_contracts.py#L374)

- Book codes as pattern-matched keys, so a new book is a data edit.
  [`manifest.schema.json:14`](../../../../data/schema/manifest.schema.json#L14)

**Sweep and entry point**

- `rglob`, so deferred seed schemas are checked wherever they land.
  [`validate_contracts.py:458`](../../../../tools/contracts/validate_contracts.py#L458)

- Exit code is the contract every gate reads; now under test.
  [`validate_contracts.py:556`](../../../../tools/contracts/validate_contracts.py#L556)

- PEP 723 block pins `jsonschema` and `referencing`, previously prose-only.
  [`validate_contracts.py:2`](../../../../tools/contracts/validate_contracts.py#L2)

**Tests worth reading — each closes a mutation-proven gap**

- Mutating `return 1` to `return 0` used to keep the suite green.
  [`test_validate_contracts.py:169`](../../../../tools/contracts/test_validate_contracts.py#L169)

- Retirement's happy path, pinning the append-only decision.
  [`test_validate_contracts.py:147`](../../../../tools/contracts/test_validate_contracts.py#L147)

- Unranked future codes were the likeliest bypass and passed silently.
  [`test_validate_contracts.py:736`](../../../../tools/contracts/test_validate_contracts.py#L736)

- Nested schemas: the `glob`-to-`rglob` regression guard.
  [`test_validate_contracts.py:217`](../../../../tools/contracts/test_validate_contracts.py#L217)

- Four primitives were decorative; breaking any now fails one named test.
  [`test_validate_contracts.py:820`](../../../../tools/contracts/test_validate_contracts.py#L820)

- The extensibility AC as a test, not a claim: byte-compares the schema.
  [`test_validate_contracts.py:617`](../../../../tools/contracts/test_validate_contracts.py#L617)

**Peripherals**

- What each `data/` subdirectory owns and which AD governs it.
  [`README.md:1`](../../../../data/README.md#L1)

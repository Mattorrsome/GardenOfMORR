---
title: 'Story 2 — Ingest harness, provenance resolution and the assertion suite'
type: 'feature'
created: '2026-09-03'
status: 'done'
baseline_commit: '1f994ac37820940e94523b3496e2125b28051f0a'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-1's ingest framework does not exist yet. Every parser story (3–7) needs the harness it will plug into — file walk, book-attribution resolution, the slug registry and manifest wired live, schema validation before write, golden-file test scaffolding — and the assertion suite AD-7 promises. This story also owns DEF-1, a stale citation left by story 1.

**Approach:** `tools/ingest/`, Python, PEP-723 scripts mirroring `tools/contracts/`'s convention (`uv run`, inline `dependencies`). Build the harness and the six absolute assertions as reusable, independently unit-tested primitives — most have no real content to run against yet, so each is proven now on a synthetic fixture and trusted machinery for stories 3–7 to feed. Wire exactly **one** real parser, `SourceBook`, end to end, per this story's own scope ("no content parsers beyond one trivial family"). `SourceBook` is the only family with no `sourceBook` field of its own — the schema's own `$comment` calls it "the attribution target, not something needing attribution" — so it needs no per-row resolution, which is exactly why it is the trivial choice; the resolver itself is proven by direct tests on synthetic fixtures, not by this family.

## Boundaries & Constraints

**Always:**
- **Book attribution resolves in strict order:** nearest enclosing `**Source:**` marker → file header (scan the first ~15 lines, not just line 1) → fail. Content with no resolvable book fails the ingest (`ingestion.md` §2.14) — unfilterable content defeats the book-filter feature outright.
- **Every seed row validates against its JSON Schema before writing** (AD-6). Python owns this half; the C# loader validates independently on load (story 8, not here).
- **Slug assignment goes through `data/slugs/registry.json`, never invented ad hoc:** reuse an existing `(family, book, name)` assignment; on a **new** collision, higher precedence (lower rank number) keeps the bare slug, the loser takes `book:slug`; a new collision at **equal** precedence fails the ingest outright; a corpus **missing a book the registry already holds assignments for fails outright** — a partial corpus cannot produce a shippable artifact (AD-5).
- **Record counts are asserted against `data/manifest/manifest.json`, never against literals in code.** A new sourcebook edits data, never assertions (AD-7).
- **Structural assertions stay absolute and book-agnostic — no allowlists, no documented skips, no "just this one file":** range contiguity and non-overlap over `1..N`; no two tables sharing a namespaced code; every `Table N-M` prose reference resolves; every content row attributable to a book; no unresolved special-rule cross-reference; the seed validates against its schema. Implement each as an independently unit-tested function now, proven on a synthetic fixture, even where no real content yet exercises it.
- **Seed JSON is committed** — `data/seed/<family>.seed.json`, one file per family, the `{family, rows[]}` envelope, snake_case filename. **`--check` runs the full pipeline** — walk, parse, validate, assert — **without writing** to the working tree; it exits non-zero if a write would have changed anything.
- **Every parser family gets a golden-file test:** a fixed input excerpt (checked in) and a checked-in expected JSON. Build the rig so story 3–7 reuse it without re-deriving it.
- **`SourceBook`'s `title`/`description` come from a small hand-maintained mapping**, `data/mappings/source_books.json` — the same technique `ingestion.md` §2.10 already sanctions for hit-location assignment. The corpus's own headers use inconsistent grammar across files (`Combat.md:1`: `**Source: (WFRPCore) WFRP Core book — the entire file.**`; `Careers List Core.md:2`: bare prose, no marker at all: `All these careers are from the WFRP Core book (WFRPCore)`), so guessing a canonical title out of either is worse than one small, reviewed file. **The mapping's codes must exactly equal `registry.json`'s `precedence` keys, checked both ways** — a code in one absent from the other fails the ingest. This is the one genuine structural assertion `SourceBook` exercises.
- **DEF-1:** `ingestion.md` §2.11 cites `Insanity.md:32`, a file §2.16 deleted. Fix the citation — the equivalent content is now `Fear, Terror and Insanity.md:89` (confirmed: `96-00 | Wheel of Dread and Pleasure`, already correct there) — so the section reads as history, not a dangling pointer.

**Ask First:**
- Any file-walk inclusion not already settled by `ingestion.md` §1's inventory table. `Spec.md`, `Style.md`, `Brainstorming.md` and the PDF are **not** ingest input per §1 — exclude them explicitly, by name, not by a pattern that happens to catch them today.
- Any assertion beyond the six named in AD-7/§2.18. The suite is not a place to invent a new check.
- Any change to a JSON Schema story 1 committed, including `source_book.seed.schema.json`.

**Never:** parsing career, creature_career, skill, talent, equipment, magic, stat_block, random_table, critical_effect, insanity, permanent_injury, race or special_rule content — every one of those is a later story's family; `tools/build-rulesdb` (story 8); baking slaughter margins (story 21); a runtime fallback for anything this pipeline computes.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Valid corpus | `Sources/*.md` as committed | `source_book.seed.json` emitted, validates, manifest matches | N/A |
| `--check` mode | Same corpus, `--check` | Full pipeline runs, nothing written | Exit non-zero only if a write would differ |
| Missing attribution | Content with no marker and no header in range | Rejected | Ingest fails, names the file and line |
| New collision, unequal precedence | Two books issue the same **new** slug | Accepted | Higher precedence (lower rank) keeps it bare; loser takes `book:slug` |
| New collision, equal precedence | Two books, same rank, same new slug | Rejected | Ingest fails outright — no natural winner |
| Corpus missing a registered book | Registry holds an assignment for a book; that book absent this run | Rejected | Ingest fails outright — a partial corpus cannot reassign |
| Re-run, no source change | Same corpus, second run | Identical seed JSON, zero new registry rows | Idempotent |
| Mapping/registry mismatch | A code in `source_books.json` absent from `registry.json`'s `precedence`, or vice versa | Rejected | Names the missing code |
| Manifest count mismatch | Parser produces `N` rows, manifest declares `N+1` | Rejected | Names family, book, expected vs. actual |
| Contiguity (synthetic) | Ranges `1–50`, `52–100` | Rejected | Names the gap |
| Table-code uniqueness (synthetic) | Two tables both `WFRPCore:2-1` | Rejected | Names both |
| Table reference resolution (synthetic) | Prose cites `Table 9-9`, no such code exists | Rejected | Names the file and the citation |
| Special-rule cross-reference (synthetic) | `*Rule:* See X for rules.` where `X` does not exist | Rejected | Names the pointer |
| Schema validation | A row violating `source_book.seed.schema.json` | Rejected before write | Names the field |

</frozen-after-approval>

## Code Map

**Read `ingestion.md` §1, §2.14, §2.17, §2.18 and AD-4/AD-5/AD-6/AD-7 before writing anything.** `tools/contracts/` is the sibling to mirror for tooling conventions, not for content — it validates committed control files; this story writes new ones.

**Reuse from `tools/contracts/`:**
- PEP-723 script header convention — `#!/usr/bin/env python3` + `# /// script` block with `dependencies = ["jsonschema>=4.26", "referencing>=0.36"]` (`validate_contracts.py:1-4`).
- Schema loading and `Draft202012Validator` + `referencing.Registry` construction pattern (`validate_contracts.py`, and `tools/contracts/conftest.py:41` `common_defs()`), for validating a parser's rows before write.
- `data/schema/source_book.seed.schema.json` is already committed (story 1b) — its `$comment` states the design fact this story's Approach rests on: "the one family with no `sourceBook`". Required row fields: `slug`, `code`, `title`, `description` (nullable).
- `data/slugs/registry.json` currently holds `precedence: {WFRPCore: 0, OWB: 10, NDM: 20}`, empty `assignments`/`tombstones`. `data/manifest/manifest.json` holds all 18 families at `{live: 0, retired: 0}` for all three books — this story raises `source_book.live` to `1` under each of the three books (each book publishes exactly itself).
- `data/schema/slug-registry.schema.json` and `manifest.schema.json` (story 1) are the shapes the registry/manifest modules read and write — do not redefine them, `$ref` and reuse the existing `tools/contracts` validation of the control files themselves; this story only appends rows and raises counts, it does not touch their schemas.

**Provenance header survey — the exact grammars the resolver must handle, confirmed by direct inspection (`Sources/*.md`, first 15 lines of each):**
- Bold whole-file header, code in parens: `Combat.md:1`, `Fear, Terror and Insanity.md:1`, `Monster Optional Hit Location Tables.md:1`, `Vampire Rules.md:1`, `Character Rules Summary.md:1`, `Equipment.md:1`.
- Bare prose, no bold marker at all, code in parens: `Careers List Core.md:2` (`All these careers are from the WFRP Core book (WFRPCore)`), `Creature Careers.md:10`, `Magic.md:1`.
- No header in the first 15 lines; **per-entry** `**Source:**` markers instead, bare code with no parens: `Bestiary Creature Descriptions.md`, `Common NPCs.md`, `Common Animals.md`, `Mounts.md` — confirmed by `grep -n "^\*\*Source" Sources/*.md`, e.g. `Bestiary Creature Descriptions.md:34: **Source:** OWB`.
- `Equipment.md` additionally carries two **inline** `**Source:**` markers mid-file (`:979`, `:993`) for its two non-WFRPCore sections — this is the file `ingestion.md` §2.14 calls "mixed provenance" and the reason "nearest enclosing marker" must mean nearest **above**, not merely present anywhere in the file.
- Design consequence: the resolver needs two extraction shapes — `(CODE)` in parens (whole-file or per-entry) and bare `CODE` directly after `**Source:**` (per-entry, `Bestiary`/`Common NPCs`/`Common Animals`/`Mounts`) — tried in that order at whichever marker or header line is found nearest.

**Files not ingest input, per `ingestion.md` §1:** `Spec.md`, `Style.md`, `Brainstorming.md`, the PDF extract. Confirmed absent from every table in §1's inventory.

**DEF-1 fix location:** `ingestion.md:104` (§2.11's paragraph citing `Insanity.md:32`); the corrected content lives at `Fear, Terror and Insanity.md:89`, confirmed by direct read (`96-00 | Wheel of Dread and Pleasure`, already the fixed value — §2.16's later fix landed correctly, only the §2.11 citation is stale).

**Suggested module layout** (lazy — one module per concern, no framework, no plugin registry for a single parser):
- `tools/ingest/provenance.py` — `resolve_book(lines, line_no, known_codes) -> str | ResolutionFailure`, implementing the strict order above. Unit-tested directly against synthetic fixtures reproducing all three real grammars plus the unresolvable case — do not wait for a real parser to exercise it.
- `tools/ingest/registry.py` — load `data/slugs/registry.json`, `assign(family, book, name) -> slug` (reuse-or-issue-or-fail per the Always block), `append` (in-memory until commit), write-back gated on non-`--check`.
- `tools/ingest/manifest.py` — load `data/manifest/manifest.json`, `assert_counts(family, book, live, retired)`, write-back gated on non-`--check`.
- `tools/ingest/assertions.py` — the six AD-7 checks as standalone functions, each with its own direct unit test on a synthetic fixture: `assert_contiguous(ranges, n)`, `assert_unique_table_codes(codes)`, `assert_table_references_resolve(text, known_codes)`, `assert_special_rule_references_resolve(text, known_slugs)`, schema-validate-before-write (thin wrapper over the reused `jsonschema` pattern), row-attributable-to-book (this **is** `resolve_book` succeeding — not a second function).
- `tools/ingest/mappings/source_books.py` (or a plain loader over `data/mappings/source_books.json`) — the one hand-maintained file this story adds, three rows, cross-checked against `registry.json`'s `precedence` keys both ways.
- `tools/ingest/parsers/source_book.py` — the one real parser: reads the mapping, resolves each row's `slug` through `registry.py` (family `source_book`), builds `{family: "source_book", rows: [...]}`, validates, and is the thing the golden-file test and `--check` both exercise end to end.
- `tools/ingest/ingest.py` — the entrypoint: `--check` flag, walks the (currently one-item) parser list, calls each, runs the assertions, writes seed JSON. No registry abstraction for one parser — story 3 extends this same short list when it lands.
- `tools/ingest/tests/` — picked up automatically by the existing `testpaths = ["tools"]` in `pyproject.toml`; no config change needed. Golden-file rig: a fixed input fixture (the three-line `source_books.json` plus a tiny synthetic `registry.json`/`manifest.json` pair, mirroring `tools/contracts/conftest.py`'s `fixture_root` pattern) and a checked-in expected `source_book.seed.json`.

## Tasks & Acceptance

**Execution:**
- [ ] `tools/ingest/provenance.py` -- `resolve_book` per the strict-order rule -- unit-tested against all three real header grammars plus the unresolvable case, independent of any parser
- [ ] `tools/ingest/registry.py` -- load/assign/append/write-back against `data/slugs/registry.json`'s existing schema -- precedence and equal-precedence-fails-outright and missing-book-fails-outright all covered
- [ ] `tools/ingest/manifest.py` -- load/assert/write-back against `data/manifest/manifest.json`'s existing schema -- counts asserted, never literals
- [ ] `tools/ingest/assertions.py` -- the six AD-7 checks, each independently unit-tested on a synthetic fixture
- [ ] `data/mappings/source_books.json` -- three hand-authored rows (WFRPCore/NDM/OWB), codes cross-checked against `registry.json`'s `precedence`
- [ ] `tools/ingest/parsers/source_book.py` -- the one real parser, wired through registry + assertions + schema validation
- [ ] `tools/ingest/ingest.py` -- entrypoint, `--check` flag, runs the one-item parser list
- [ ] `data/seed/source_book.seed.json` -- committed output of a real run, three rows, validates against `source_book.seed.schema.json`
- [ ] `data/manifest/manifest.json` -- `source_book.live` raised to `1` under each of the three books
- [ ] `data/slugs/registry.json` -- three new assignments (`family: "source_book"`) appended by a real run, never hand-edited
- [ ] `tools/ingest/tests/` -- golden-file test for `source_book`, direct unit tests for `provenance.py` and `assertions.py`, an idempotent-rerun test, and the manifest/mapping mismatch cases from the I/O matrix
- [ ] `_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md` -- fix DEF-1's stale citation at §2.11
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` -- close DEF-1, citing this story

**Acceptance Criteria:**
- Given the committed corpus, when `python tools/ingest/ingest.py` runs, then `data/seed/source_book.seed.json` is written, validates against its schema, and the manifest/registry both reflect three new rows.
- Given `--check`, when run against the same corpus a second time, then nothing is written and the run reports no diff.
- Given content with no resolvable book, when the resolver runs against it, then it fails naming the file and the line — proven on a synthetic fixture, since no such content exists in the real corpus today.
- Given `tools/contracts`' existing suite, when the full test suite runs, then all 1066 tests are still green — this story adds a sibling test tree, it does not touch `tools/contracts/`.
- Given `ingestion.md` §2.11, when read after this story, then it cites a location that exists.

## Design Notes

**Why `SourceBook` and no other family.** Six seed families are unclaimed by stories 3–7: `source_book`, `special_rule`, `critical_effect`, `insanity`, `permanent_injury`, `race`. The last five are each entangled with a later parser's own source region (special rules and critical effects with stat blocks/story 7; insanity with `Table 9-1`, a `RandomTable`/story 3; permanent injuries with Combat's critical-effect tables/story 7; race with the new race/sex tables/story 3) — parsing any of them now would either duplicate work story 3 or 7 does properly, or produce rows those stories then have to reconcile against. `SourceBook` is entangled with nothing: its own schema's `$comment` records that it is "the attribution target, not something needing attribution," so it is the one family this story can finish for good.

**`source_books.json`'s three rows, concretely** (illustrative — the implementer authors the committed file):

```jsonc
[
  { "code": "WFRPCore", "slug": "wfrp-core",           "title": "WFRP Core book",        "description": null },
  { "code": "NDM",       "slug": "nights-dark-masters", "title": "Night's Dark Masters",  "description": null },
  { "code": "OWB",       "slug": "old-world-bestiary",  "title": "Old World Bestiary",    "description": null }
]
```

`title` is quoted verbatim from the corpus's own most-repeated phrasing (`WFRP Core book` appears identically in six files; `Night's Dark Masters` and `Old World Bestiary` are each the header's own title). No book carries printed back-cover prose, so `description: null` is honest rather than invented — the schema already allows it for exactly this reason.

**The resolver's two extraction shapes are not a design choice — they are what the corpus actually contains.** Do not normalise the corpus to fit a single grammar; the corpus is frozen input, and story 1's whole premise is that the schema and the tooling adapt to what the book prints, not the reverse.

## Verification

**Commands:**
- `python tools/ingest/ingest.py` -- expected: `data/seed/source_book.seed.json` written, three rows, exit 0
- `python tools/ingest/ingest.py --check` -- expected: exit 0, no working-tree changes (`git status --short` empty for `data/`)
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: 1066 (existing) + this story's new tests, all pass
- `uv run tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0 -- this story does not touch `data/schema/`

## Suggested Review Order

**Start here — the design decision the whole story rests on**

- `SourceBook` is the one family needing no attribution of its own; the mapping's codes cross-checked against the registry's precedence both ways is the only structural assertion it exercises.
  [`source_book.py:48`](../../../../tools/ingest/parsers/source_book.py#L48)

- The strict resolution order — nearest enclosing marker, then header, then fail — proven against all three real corpus grammars, on synthetic fixtures, independent of any parser.
  [`provenance.py:67`](../../../../tools/ingest/provenance.py#L67)

- A marker that names an unknown code now fails hard rather than silently falling back to the file's default book — the fix for the exact defect class `ingestion.md` records as having happened once (the "(OWD)" typo).
  [`provenance.py:82`](../../../../tools/ingest/provenance.py#L82)

**The registry — where AD-4 and AD-5 actually get enforced**

- `assign_all` resolves a whole batch at once on purpose: a per-row API would let an early low-precedence winner lock in a bare slug before a later, higher-precedence contender for the same slug is even seen.
  [`registry.py:83`](../../../../tools/ingest/registry.py#L83)

- The registry outranks precedence: a slug already committed to a lower-precedence book stays put even against a higher-precedence newcomer.
  [`registry.py:38`](../../../../tools/ingest/registry.py#L38)

- A corpus missing a book the registry already holds assignments for fails outright — a partial corpus cannot reassign a slug the registry already owns.
  [`registry.py:70`](../../../../tools/ingest/registry.py#L70)

**Six AD-7 assertions, each proven standalone before any real content needs them**

- The five functions and the schema-validate-before-write wrapper; the sixth (attribution) is `resolve_book` succeeding, not a separate function.
  [`assertions.py:27`](../../../../tools/ingest/assertions.py#L27)

**The entrypoint — what a real run and `--check` actually do**

- Walks the mapping, resolves slugs, asserts manifest counts, validates, writes — or reports the diff and touches nothing.
  [`ingest.py:45`](../../../../tools/ingest/ingest.py#L45)

**Tests — the ones that carry the most information**

- The one test that looks at the real repository tree: without it, nothing in the suite ever re-checks the committed seed JSON or mapping against reality.
  [`test_ingest_pipeline.py:25`](../../../../tools/ingest/tests/test_ingest_pipeline.py#L25)

- A garbled marker fails hard even when a valid header exists just above it — the case the original fallback behaviour left untested.
  [`test_provenance.py:114`](../../../../tools/ingest/tests/test_provenance.py#L114)

- Bold text that merely starts with "Source" is no longer mistaken for a provenance marker.
  [`test_provenance.py:134`](../../../../tools/ingest/tests/test_provenance.py#L134)

- New collision at equal precedence fails outright; an exact duplicate ask is now a distinct diagnostic rather than a misleading self-collision.
  [`test_registry.py:52`](../../../../tools/ingest/tests/test_registry.py#L52)

**Data and the DEF-1 fix**

- The three hand-authored rows the mapping's cross-check protects.
  [`source_books.json`](../../../../data/mappings/source_books.json)

- The stale citation now points at content that exists.
  [`ingestion.md:104`](../ingestion.md#L104)

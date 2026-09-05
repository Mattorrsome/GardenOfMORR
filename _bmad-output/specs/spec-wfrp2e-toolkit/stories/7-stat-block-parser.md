---
title: 'Story 7 — Stat block parser'
type: 'feature'
created: '2026-09-05'
status: 'ready'
baseline_commit: 'ad9a8ec52bc979b7a4f380219177d492c352cd29'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/6-magic-parser.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `StatBlock` and its six link tables (story 1c's schema, already carrying extensive `$comment` guidance on the NULL-vs-zero rule, the armour-`None` encoding, and the slaughter-margin whitespace trap) have no parser. `stories.yaml` flags this as **"the most defect-prone parser in the corpus"** and marks it `spec_checkpoint: true` — extra scrutiny warranted, not a story to rush.

**Approach:** Four source files, one parser module (`parsers/stat_block.py`) — `Bestiary Creature Descriptions.md` (73 blocks), `Common NPCs.md` (11), `Common Animals.md` (12), `Mounts.md` (8), all OWB except `Common NPCs.md`/`Common Animals.md` (WFRPCore, verified via each file's own per-entry `**Source:**` marker — see Boundaries). Every file shares one grammar skeleton (a heading, then a name-derived `**— X Statistics —**` block, two characteristic grids, then a variable-order set of `**Label:**` lines) with real per-file variation in which labels appear and how blank lines separate them.

**Decided with the human — a genuine schema change, the first this project has made rather than deferring:** every one of `Common NPCs.md`'s 11 profiles prints a `**Trappings:**` line (ammunition and gear beyond `weapons`/`armour`) that no existing `StatBlock` field could hold — unlike the isolated one-off gaps stories 5-6 deferred, this is 100% of one entire source family. `stat_block.seed.schema.json` now carries a `trappings` array, shaped identically to `career.seed.schema.json`'s existing `trappingOption` (`text`/`trappingSlug`/`quantity` — same fields, same semantics, reused rather than redesigned). **This edit is already made and verified** (`validate_contracts.py` passes, the four pre-existing story-1c fixture rows in `tools/contracts/test_seed_schemas.py` updated with `"trappings": []`, full suite green). Do not re-open this decision; do not add a second field for the same concept.

**Two real-corpus findings, not design choices:**
- **A stat block's true name and count come from its `**— X Statistics —**` line, never from its enclosing heading.** `Bestiary Creature Descriptions.md` has 85 `##`/`###` headings but exactly 73 real stat blocks (`Common Animals.md`: 14 headings, 12 blocks) — some headings are pure category wrappers (`## Beastmen` has no stats line of its own; its four `###` children — Bestigors, Centigors, Gors, Ungors and Brays — each do) and some are single-block sections where the heading and the statistics name coincide (`## Banshees` wraps one block, `Banshee Statistics`, name singularised from the plural heading). The generic, correct rule: a stat block exists wherever a `**— NAME Statistics —**` (or, `Mounts.md`, a bare `**Main Profile**`) line is found; `NAME` from that line is the entity's real name, and the nearest enclosing heading is display/grouping context only.
- **`Mounts.md` uses `**Main Profile**`/`**Secondary Profile**` instead of `**— X Statistics —**`, and separates its `**Label:**` lines with a trailing double-space line break instead of a blank line** (`**Skills:** Perception +10%, Swim  ` — two trailing spaces, no blank line before `**Talents:**`). A field-scanning extractor that matches `**Label:**` on every line independent of surrounding blank lines handles both conventions with the same code; an extractor that assumes "one paragraph per field" does not.

## Boundaries & Constraints

**Always:**
- **Every characteristic is `nullableCharacteristic` end to end — a printed `–` is `null`, never `0`, never omitted.** This is Spine AD-14 and the schema's own `$comment` already states the mechanical consequence (a Skeleton's `null` Int can never be tested; a Zombie's `0` BS can be tested and always fails) — implement the parser so a dash literally cannot produce anything but JSON `null`, and a printed `0` cannot become anything but JSON `0`.
- **Per-file provenance, verified, not assumed:** `Bestiary Creature Descriptions.md` and `Mounts.md` are OWB (each entry's own `**Source:** OWB`/`**Source:** OWB` line, no file-level gap — verify this the same way stories 4 and 6 verified their files, but expect no fix is needed here); `Common NPCs.md` and `Common Animals.md` are WFRPCore (same per-entry marker). A file has no single dominant book the way `Careers List Core.md` did — read each entry's own `**Source:**` line, never assume from the filename.
- **The mastery suffix (`Gossip +10%`, `Perception +10%`) parses into `mastery: 10`, never into the skill name** — reuse the same top-level-choice-group-adjacent parsing discipline already established for skills (a per-skill-entry suffix strip, not a `choice_groups` concern since a stat block's `Skills:` line is a flat comma list, not `GroupIndex` choice groups — no `or` splitting here at all, career/creature-career's choice-group grammar does not apply to stat blocks).
- **`Special Rules:` entries are `- *Name:* text` bullets, deduplicated by name across all four files into one `special_rule` row per distinct rule** — a cross-reference (`*Rule:* See Bestigors for rules.`) resolves against the first real (non-pointer) occurrence of that name; an unresolved reference **fails the build** (`special_rule.seed.schema.json`'s own pattern already rejects a row whose `text` is nothing but a signpost sentence — the parser must never let one through by resolving it to itself). This wires up `assertions.assert_special_rule_references_resolve`, built in story 2 and unused since (`DW-8`'s named trigger).
- **`Armour: None` (or any of the schema's rejected spellings) is the empty `armour` array — never a stored `armourText` of `"None"`.** The schema's own `not` pattern already enforces this at validation time; the parser must produce `[]` directly rather than relying on the schema to catch a mistake.
- **`Trappings:` only exists in `Common NPCs.md`** (verified: zero occurrences in the other three files) — use the new `trapping` child collection (Intent) there; every other file's stat blocks get `trappings: []`.
- **`hitLocationTableCode` is a forward reference, exactly like a `career`'s skill/talent slugs (`DW-14`) — a schema-legal `tableCode` string, not validated against a real `random_table` row at this ingest stage.** `Monster Optional Hit Location Tables.md` defines six body-type tables (`OWB:AP-1` Biped, `AP-2` Winged Biped, `AP-3` Quadruped, `AP-4` Winged Quadruped, `AP-5` Humanoid Quadruped, `AP-6` Avian) — none of `AP-2` through `AP-6` are ingested yet (`DW-13`), only `AP-1` (as the standard biped default, already implicitly assumed by `data-model.md` for anything not overridden). Author `data/mappings/hit_locations.json` (~50 hand-classified entries, `ingestion.md` §2.10's own prescribed technique) mapping a stat block's `slug` to one of the six codes by body type — the source file itself names worked examples for four of the six (`AP-2`: Harpies, Chaos Furies; `AP-3`: Dire Wolves, Giant Rats, Unicorns; `AP-4`: Dragons, Griffons, Pegasi; `AP-5`: Bull Centaurs, Centigors, Dragon Ogres; `AP-6`: Great Eagles, Warhawks) — classify every other creature by reading its own description, not by guessing from the name alone. A stat block whose body type is genuinely ambiguous defaults to `AP-1` (the standard table) with the ambiguity noted in the mapping file's own comments, not silently guessed into a wrong specific table.
- **`Kind: "Benchmark"` is Johann Schmidt alone** (`Bestiary Creature Descriptions.md`, "Well-Trained Imperial Soldier") — the slaughter-margin simulator's fixed opponent. Every other `Bestiary`/`Common Animals`/`Mounts` row is `Kind: "Creature"` or `"Animal"`/`"Mount"` as the file implies; every `Common NPCs` row (Johann Schmidt included, conceptually, but he lives in the Bestiary file) is `Kind: "NPC"`.
- **`race` is a `race` row's slug, populated only where the profile prints a `**Race:**` line** (`Common NPCs.md` only, values seen: `Dwarf`, `Human` — both already real `race` slugs from story 4) — `null` everywhere else, including every Bestiary/Animal/Mount row.
- **`careerSlug` resolves against either `career` or `creature_career`** (schema's own stated design, data-model.md §1.5) — try both families' slug sets; a name resolving in neither is a real defect, not a silent null.
- **`slaughterMarginPrinted` is whitespace-normalised, not reformatted** — the schema's own `$comment` already documents the exact trap (`Common Animals.md:226` and `Mounts.md:30` print trailing double-spaces on `Very Easy`/`Average`) and the exact fix (strip surrounding whitespace, collapse internal runs to one space, leave the parenthetical caveat untouched).
- **`slaughterMarginComputed` is always `null` in this story's output** — baked at build time, story 21's job, not this one's (schema enforces `type: "null"` outright).
- **Every parser family gets a golden-file test** (story 2-6's rig), covering all four source files' grammar variants (at minimum: a Bestiary multi-variant wrapper like Beastmen, a Common NPC with `Trappings`, a Common Animal, and a Mount using the double-space-linebreak convention).

**Ask First:** none outstanding — the one schema question this story raised (`Common NPCs.md`'s `Trappings:` line) is resolved above with the human, and the schema edit is already made. Flag only a genuinely new stat-block grammar shape not already named here, or a body-type classification for `data/mappings/hit_locations.json` you cannot confidently make from the creature's own description.

**Never:** `critical_effect`/`permanent_injury` (`DW-12`, unclaimed by any story's current text — a real candidate for this story's own natural fit given the shared source files, but not decided here without asking first, since taking it silently would be scope creep on top of an already-large story); resolving `careerSlug`less/`race`less profiles' skill/talent/weapon/armour/trapping slugs against real rows beyond what stories 4-6 already assigned (no new cross-family validation beyond what `DW-14` already scopes); `SlaughterMarginComputed` (story 21).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Null vs zero characteristic | Skeleton's Int (`–`), Zombie's BS (`0%`) | `Int: null`, `BS: 0` | N/A |
| Wrapper heading, no own stats block | `## Beastmen` | No `stat_block` row for "Beastmen" itself; its 4 `###` children each get one | N/A |
| Heading/name mismatch | `## Banshees` → `**— Banshee Statistics —**` | `name: "Banshee"` (from the Statistics line, not the plural heading) | N/A |
| Mounts' alternate grammar | `**Main Profile**`/`**Secondary Profile**`, double-space line breaks | Same fields extracted as the `**— X Statistics —**` convention | N/A |
| Mastery suffix | `Gossip +10%` | `{skillSlug: "gossip", mastery: 10}` | N/A |
| Special rule, first occurrence | Banshee's `*Ghostly Howl:* <full text>` | One `special_rule` row, real text | N/A |
| Special rule, cross-reference | `*Silent as the Beasts of the Woods:* See Bestigors for rules.` (appears on Centigors, Gors, Ungors and Brays too) | All four stat blocks reference the same `special_rule` slug; only one row, real text from wherever it's first defined | Unresolved pointer fails the build |
| Armour: None | Banshee | `armour: []` | N/A |
| Trappings, Common NPCs only | Bandit's `20 Arrows` | `trappings: [{text: "20 Arrows", trappingSlug: null, quantity: 20}]` | N/A |
| Trappings, everywhere else | Any Bestiary/Animal/Mount row | `trappings: []` | N/A |
| Slaughter margin whitespace trap | `Very Easy  ` (trailing double space) | `slaughterMarginPrinted: "Very Easy"` | N/A |
| Slaughter margin with caveat | Banshee | `"Challenging (Impossible without a magic weapon or spells)"`, untouched internally | N/A |
| Benchmark kind | Johann Schmidt | `kind: "Benchmark"` | N/A |
| Race present | Bandit (Common NPCs) | `race: "human"` | N/A |
| Race absent | Any Bestiary/Animal/Mount row | `race: null` | N/A |
| Career resolves against either family | A Common NPC naming a `creature_career` | Resolves against `creature_career.seed.json` when not found in `career.seed.json` | Resolving in neither fails, naming the profile |
| Body-type hit-location mapping | Bull Centaurs | `hitLocationTableCode: "OWB:AP-5"` | N/A |
| Default hit-location mapping | An ordinary humanoid creature | `hitLocationTableCode: "OWB:AP-1"` | N/A |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1.5 and `stat_block.seed.schema.json`'s `$defs` (including the new `trapping`) before writing anything** — the schema's own `$comment`s already carry most of this story's hard-won detail; treat them as load-bearing spec text, not incidental documentation.

**Reuse, unedited:** `pipe_tables.extract_pipe_table`; `provenance.resolve_book` (verify-only, per Boundaries); `registry.Ask`/`SlugRegistry.assign_all`; `assertions.slugify`, `assert_special_rule_references_resolve` (finally exercised — `DW-8`); `parsers.equipment.build_trapping_option` (the new `stat_block.trapping` shape is identical to `career.trappingOption`, reuse the builder rather than reimplementing leading-digit quantity extraction).

**New in `tools/ingest/`:**
- `parsers/stat_block.py` — `read_lines` per file; a generic block-finder (`**— X Statistics —**` or `**Main Profile**` as the anchor, name from the anchor line, `##`/`###` heading only for grouping/display); the two-grid characteristic reader (`nullableCharacteristic`, `–` → `null`); a field-line scanner tolerant of both blank-line and trailing-double-space separation; the mastery-suffix skill parser; the special-rule bullet extractor plus corpus-wide dedup-and-resolve pass; the armour-`None`-to-`[]` rule; `build(...)` per file, merged.
- `data/mappings/hit_locations.json` — the ~50-entry hand-classified body-type mapping (Boundaries).

**`ingest.py` changes:** wire `stat_block` into the parser list and validation/manifest-count loop; wire `special_rule` alongside it (the two are inseparable — a stat block's `specialRules` array needs the deduplicated rows to resolve against).

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/stat_block.seed.schema.json` — add the `trapping` child collection and `trappings` field — done, verified (`validate_contracts.py` passes, full suite green)
- [x] `tools/contracts/test_seed_schemas.py` — update the four pre-existing story-1c `stat_block` fixture rows with `"trappings": []`, add `"trappings"` to `CHILD_COLLECTIONS` — done
- [ ] `tools/ingest/parsers/stat_block.py` — the generic block-finder, characteristic grid reader, field scanner, mastery parser, special-rule dedup/resolve, armour handling, `build`
- [ ] `data/mappings/hit_locations.json` — ~50 hand-classified entries
- [ ] `tools/ingest/ingest.py` — wire `stat_block`, `special_rule`
- [ ] `data/seed/stat_block.seed.json`, `special_rule.seed.json` — committed
- [ ] `data/manifest/manifest.json` — `stat_block`/`special_rule` live counts per book
- [ ] `data/slugs/registry.json` — new slug assignments
- [ ] `tools/ingest/tests/` — golden-file test per source-file grammar variant; the null-vs-zero characteristic case; the wrapper-heading-vs-real-block case; the mastery-suffix case; the special-rule dedup+cross-reference-resolution case (including an unresolved-reference failure case); the `Armour: None` case; the `Trappings` case (present and absent); the slaughter-margin whitespace-normalisation case; the Johann-Schmidt-Benchmark case; the careerSlug-resolves-against-either-family case
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` — log `critical_effect`/`permanent_injury` still being unclaimed (update `DW-12`'s status if this story's own read of `Combat.md`/`Monster Optional Hit Location Tables.md` sharpens the picture), and anything else found real and out of scope

**Acceptance Criteria:**
- Given the committed batch, when `python tools/ingest/ingest.py` runs, then `stat_block.seed.json` and `special_rule.seed.json` validate, with 73 + 11 + 12 + 8 = 104 stat blocks total.
- Given a Skeleton and a Zombie, when parsed, then their characteristic nulls and zeros are exactly as the schema's own worked example states.
- Given the full corpus, when special rules are resolved, then every cross-reference pointer resolves to a real row, and no `special_rule` row's `text` is itself a bare pointer sentence.
- Given `Common NPCs.md`, when parsed, then every one of its 11 rows has a non-empty `trappings` array reflecting its printed `Trappings:` line; every other file's rows have `trappings: []`.
- Given the full suite, when run, then story 2-6's existing tests stay green alongside this story's new ones.

## Design Notes

**Why this story earned `spec_checkpoint: true` and the project's own "most defect-prone" label.** Every other parser so far reads one dominant grammar with a handful of named exceptions; this one reads four files whose shared skeleton (heading, stats block, field lines) hides three independent axes of real variation — the anchor line's exact wording (`Statistics` vs. `Main Profile`), the field-separator convention (blank line vs. trailing double-space), and which fields a given file even prints (`Trappings` only in one of four, `Career`/`Race` only in one of four). A parser that generalizes from the first file it reads will quietly mis-handle the other three.

**Why the schema changed here instead of deferring, unlike every prior gap.** Stories 5-6's deferred rows were each a handful of exceptions inside an otherwise-uniform family (7 equipment rows, a few magic items) — dropping them lost a little real content at the edges. `Common NPCs.md`'s `Trappings:` line is the opposite shape: complete, uniform coverage across 100% of one entire family, printed the same way every time. Deferring it would not trim an edge case, it would silently drop a whole field from a whole family forever. The human's call to add the field rather than defer reflects that distinction, not a reversal of the deferral pattern generally.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, `stat_block.seed.json` and `special_rule.seed.json` written
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run --with jsonschema --with referencing tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: story 2-6's existing count + this story's new tests, all pass

## Suggested Review Order

**Start here — the two structural decisions every other line of this parser depends on**
- The block-finder: name from the Statistics/Main-Profile anchor, never from the enclosing heading.
- The field scanner handling both the blank-line and trailing-double-space conventions with one code path.

**Where a real defect class was designed against, not discovered late**
- The null-vs-zero characteristic handling, checked directly against a Skeleton and a Zombie.
- The special-rule dedup-and-resolve pass, checked against a rule with a real cross-reference chain (Bestigors' text, three other entries pointing at it).

**The new schema surface**
- `stat_block.trapping`'s reuse of `career.trappingOption`'s exact shape, and `Common NPCs.md`'s 11-for-11 coverage.

**The mapping file**
- `data/mappings/hit_locations.json` — spot-check a few of the six body-type categories against the source's own worked examples.

**Deferred, not built here**
- `critical_effect`/`permanent_injury` (`DW-12`) — still unclaimed after this story reads the same two source files DW-12 named; worth a human decision on whether the next story to touch `Combat.md` takes it.

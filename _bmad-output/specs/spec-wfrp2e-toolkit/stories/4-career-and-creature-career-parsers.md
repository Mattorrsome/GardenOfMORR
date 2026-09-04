---
title: 'Story 4 — Career and creature-career parsers'
type: 'feature'
created: '2026-09-04'
status: 'done'
baseline_commit: '5b7dd5f7bd8c420f44d026508c1a9c1a02058788'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/3-random-table-engine.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `Career`/`CreatureCareer` and their five/four nested choice-group collections (story 1c's `career.seed.schema.json`, `creature_career.seed.schema.json`) have no parser. `stories.yaml` scopes story 4 as "113 careers (60 basic, 53 advanced) and 9 creature careers," with `GroupIndex` choice groups declared "load-bearing and non-negotiable" — flattening a career's skill/talent/trapping list to strings makes the NPC maker unable to resolve, validate or randomise a career, "the single most-used operation in the app."

**Approach:** One parser per file (`career.py` for `Careers List Core.md`, `creature_career.py` for `Creature Careers.md`), sharing one choice-group splitter. Both careers and creature careers reference `skill`, `talent`, `trapping` and (careers only) `race` slugs — **none of those four families are ingested yet; story 5 builds skill/talent/equipment, and no story yet owns `race`.** This story therefore emits **candidate slugs only** (`slugify(name)`, the same function `insanity.py` already uses), never validated against a real row in those families. That resolution is explicitly out of scope here — see Boundaries. The one exception is `race`: Table 2-5 (`RaceRestriction`'s source) names exactly four values already fixed to their final form in the corpus (`ingestion.md` §2.5), so this story authors the tiny four-row `race.seed.json` alongside the parser that is the first to need it — the same "author the referenced family alongside the table that needs it" move story 3 made for `insanity.seed.json`.

**Real-corpus finding, not a design choice:** `Creature Careers.md` mixes three books inline — WFRPCore (`Brute`, `Sneak`, `Chief`), OWB (`Apprentice Shaman`, `Shaman`, `Shaman Lord`), NDM (`Thrall`, `Vampire Count`, `Vampire Lord`) — via plain prose sentences ("These Careers are from the old world bestiary (OWB):"), not the `**Source:**` bold marker `provenance.resolve_book` requires. `ingestion.md` §2.14's table calls this file single-book WFRPCore, attributed "In-body, line 10" — true when that table was written, stale now that the file carries three books. This is the same class of drift §2.16 already documented and fixed once (a source file grows after the doc describing it was written). **Fix in source, not in the parser**: insert a `**Source:** OWB` / `**Source:** NDM` marker line immediately before each of those two section-intro sentences (leaving the sentences themselves untouched), so `provenance.resolve_book`'s existing nearest-enclosing-marker scan resolves all nine rows correctly with zero changes to `provenance.py`. `ingestion.md` §2.14's table gets a one-line correction to match. **(Done, verified: all nine headings resolve to their correct book with zero `provenance.py` changes.)**

**Second real-corpus finding: the three NDM entries are sourced from two files, not one.** `Creature Careers.md`'s original `Thrall`/`Vampire Count`/`Vampire Lord` entries were an incomplete early extraction — no full skill/talent/trapping/entries/exits data, and `Vampire Lord` cut off entirely mid-entry. `Vampire Rules.md` (whose own header already claimed, before this was true, "every... career... in this document comes from Night's Dark Masters") has since been given the complete `### Vampire Careers` section for exactly these three, and its numbers actively *supersede* the old ones where they overlap (Thrall's `WS` is `+10%` there, not the old file's `+15%`; `S`/`Ag` are `+20%`, not `+15%`; `A` is absent, not `+1`; `W` is `+5`, not `+4` — a real correction, not a duplicate). **`Sources/Creature Careers.md` has accordingly been trimmed**: its three NDM entries now keep only their heading and flavour quote, each replaced by a one-line pointer to `Vampire Rules.md`, so no stale numbers remain anywhere in the corpus. This story's `creature_career.py` therefore reads **`Creature Careers.md` for these three careers' `description` only** (the flavour quote, same extraction as every other creature career) **and `Vampire Rules.md`'s `### Vampire Careers` section for every mechanical field** (advances, skills, talents, trappings, entries, exits, the Special Requirement). See the dedicated boundary rules below — this file uses a different line grammar than `Creature Careers.md` in several respects, each verified against the real text, not assumed.

## Boundaries & Constraints

**Always:**
- **`GroupIndex` choice groups, not flat lists.** Split a `**Skills:**`/`**Talents:**`/`**Trappings:**` list on top-level `", "` (comma *then space*) first, then on top-level ` or ` (or, in `Vampire Rules.md`, ` *or* `) within each item — "top-level" meaning outside any `(...)`. `Academic Knowledge (History) or Gossip, Concealment` is `[[academic-knowledge/History, gossip], [concealment]]`: one two-option group, one mandatory single. Reuse this one splitter for careers, creature careers, skills and talents alike.
- **A skill's parenthetical stays whole; a talent's parenthetical `or` expands.** `Speak Language (Breton or Tilean)` is **one** skill option — `skillSlug: speak-language`, `specialisation: "Breton or Tilean"` verbatim — because `skillOption` has a dedicated specialisation field to hold it. `Specialist Weapon Group (Flail or Two-handed Weapon)` (confirmed at `Careers List Core.md:774`, and five more places: `:479, :653×2, :703, :744, :1109`) is **two** talent options, `specialist-weapon-group-flail` and `specialist-weapon-group-two-handed-weapon`, because `talentOptions` items are bare slugs with no specialisation field — every distinct printed talent name is its own future `Talent` row (no `IsGrouped` on `Talent`, unlike `Skill`). Getting this backwards either loses the weapon-group choice entirely or invents a skill specialisation field to hold a talent variant.
- **Trapping quantity is extracted only from a leading literal digit.** `text` is always the printed string verbatim; `quantity` is the leading integer when the text begins with one (`"3 Torches"` → `quantity: 3`), and **null** for a spelled-out count (`"One set of Good Craftsmanship Clothes"`), a dice expression (`"2d10 leaflets"`), or no count at all. Never default an absent or non-integer count to 1 — data-model.md §1.3 already draws this exact line for a printed dice-notation `DamageFormula`, and the trapping schema's own comment draws it for quantity: null is not 1.
- **`trappingSlug` is null on every row this story emits.** The `trapping` family does not exist until story 5; nothing here may guess a slug for text the corpus has no row for yet. Same reasoning for `skillSlug`/talent slugs: bare `slugify(name)` candidates, never checked for existence — the schema's `anySlug` accepts a bare slug regardless of whether a matching row exists elsewhere, and cross-family existence is not a story-4 assertion. Log this as deferred work rather than building a partial or placeholder resolution.
- **`Note` is stored verbatim; only `RaceRestriction` and `RequiresInsanity` are derived, and both come from named-cell data, never from the note's prose.** `RaceRestriction` comes from Table 2-5 (a `—` in a race's column means unavailable for that race); `RequiresInsanity` is `true` for exactly one career, Flagellant (`Careers List Core.md:778`). No requirement DSL for the other 16 notes.
- **The `## Advanced Careers` heading is the 60/53 split point** and both counts are asserted against the manifest (never a literal), so a heading regression fails the ingest rather than silently emitting zero advanced careers.
- **`Career Entries` validates `Career Exits`, and is never stored.** For every career A whose text lists `Career Entries: B, C`, assert B's and C's `Career Exits` include A (checked in this story on the WFRPCore corpus; if the printed corpus turns up a genuine asymmetry, fix it in source — this is the same "the assertion already caught a real defect" posture as the table-range checks, not a reason to weaken the check).
- **A section a creature career prints as `None` and a section it omits entirely both mean an empty array — but they are not the same source shape.** `Creature Careers.md` prints `**Career Exits:** None` for `Chief` and `Apprentice Shaman`, and simply has **no** `Career Entries`/`Career Exits`/`Trappings`/`Talents` line at all for others (`Brute`, `Sneak` past its advance-scheme grid, `Vampire Count`, `Vampire Lord`) — the file ends mid-entry at `Vampire Lord`. The extractor must treat "section absent before the next `###`/EOF" the same as an explicit `None`: `[]`, never a missing-field error.
- **A creature career's description is its `**Description:**` line when printed (`Chief`), else its italic quoted flavour paragraph** (`Brute`, `Sneak`), stripped of the leading `>` and surrounding quote marks. Every one of the nine has at least one of the two.
- **`Thrall`'s Special Requirement line ("You must be a Vampire to enter this career.") has no schema field to carry it** — `creature_career`'s row shape deliberately has no `note` (§1.6: "no `**Note:**` line"). Append it to `description` as a trailing sentence (verbatim, own paragraph break) rather than dropping it or inventing a field — same "one string, not a DSL" posture as career `Note`.
- **`Vampire Rules.md`'s `### Vampire Careers` section uses a third line grammar, distinct from both `Careers List Core.md` and `Creature Careers.md` — verified directly, not assumed:**
  - Each career is a `#### Name (Tag[, Tag])` heading (e.g. `#### Thrall (Advanced, Special Requirement)`) one level deeper than `Creature Careers.md`'s `###`, nested under `### Vampire Careers`. The tags are display noise already discarded elsewhere (`(Basic)`/`(Advanced)` on the OWB headings) — `creature_career` has no `type` field — except that a `Special Requirement` tag co-occurs with (and only with) a `**Special Requirement: text**` line (colon *inside* the bold, unlike `Creature Careers.md`'s original `**Special Requirement:**` colon-outside style — handle both spellings since the older style still occurs elsewhere in the corpus).
  - Skills/Talents/Trappings/Career Entries/Career Exits are **bullet list items** (`- **Skills:** …`), not bare paragraph lines — strip the leading `- ` before matching the bold label.
  - **A choice-group alternator can be written `*or*` (italic-wrapped) here, in addition to the plain ` or ` `Careers List Core.md` uses** (confirmed 11 occurrences, e.g. `Follow Trail *or* Shadowing`, `Fast Hands *or* Lightning Parry`). `choice_groups.split_choice_groups` must treat ` or ` and ` *or* ` as the same top-level alternator.
  - **A list splits on top-level `", "` (comma *then space*), never on a bare `,`.** Vampire Count's trappings print `1,000 gc worth of Jewellery` and `1,000 gc` — a thousands-separator comma with no following space. Splitting on bare `,` would shatter `"1,000"` into `"1"` and `"000 gc…"`. This refinement is strictly safer than the original bare-`,` rule and changes nothing for `Careers List Core.md`, which has no comma-bearing numbers anywhere in its lists (verified).
  - **A trailing footnote `*` on a Career Entries/Exits value is not part of the name.** `Career Exits: Vampire Count*` and `Career Exits: Vampire Lord*` each carry a `*` pointing at the shared footnote "Vampires retain the career exits of their last non-Vampire career." — strip one trailing `*` before treating the value as a career name.
  - **`Career Entries: Any` (Thrall) and `Career Exits: *Infamy Across The Ages*` (Vampire Lord, wholly italicised flavour text) are not career lists — both store as `[]`.** No real career name in this corpus is ever printed in italics or as the bare word `Any`; either shape is a terminal/wildcard marker, not a name to slugify. **`Any` is additionally exempt from the Career Entries/Exits symmetry assertion** (a documented, one-off exemption — not a general wildcard mechanism to generalise elsewhere).
  - **Thrall's skills/talents are bloodline-conditional and out of scope for this story.** After the base list, the source reads "…, Torture — **plus by bloodline:**" followed by six sub-bullets (Blood Dragon, Lahmian, Necrarch, Strigoi, Von Carstein, Independent), each a *different* skill or talent list. Neither `career` nor `creature_career`'s schema has any field for a choice conditioned on an external axis like bloodline — representing this correctly needs a schema extension (an "Ask First" item, not a story-4 decision). Store only Thrall's **base** list (the text before the em-dash) as its `skillOptions`/`talentOptions` (talents: "By bloodline. Independent Vampires gain no talents from the Thrall career." → `talentOptions: []`, since the base list is empty prose, not an omitted section), and log the bloodline-conditional breakdown as new deferred work citing the exact source lines.
- **Author `data/seed/race.seed.json`: four rows, `dwarf`/`wood-elf`/`halfling`/`human`, all `WFRPCore`** — Table 2-5's own four column headers, already in their final corpus-consistent form (`ingestion.md` §2.5). This is the first story that needs a `race` slug for anything real (`RaceRestriction`); nothing later re-derives these four names from anywhere else.
- **Fix `Creature Careers.md`'s provenance markers in source**, per Intent above: a `**Source:** OWB` line before "These Careers are from the old world bestiary (OWB):" and a `**Source:** NDM` line before "These Careers are from Night's Dark Masters (NDM):", plus a one-line correction to `ingestion.md` §2.14's table entry for this file (now "mixed — WFRPCore / OWB / NDM inline", matching the `Equipment.md` row's phrasing).
- **`Career.Advance.Value` strips the `%` sign; `CreatureCareer.Advance.Value` strips it identically.** Every creature-career primary (`WS`…`Fel`) prints with a trailing `%` (`+20%`), every secondary (`A`, `W`, and the always-`—` `SB`/`TB`/`M`/`Mag`/`IP`/`FP`) prints as a bare signed integer or `—`. Store the same bare integer either way — the schema's own comment says a creature-career advance is "never read as a percentage" at the *engine* level, which is a statement about how the value is used, not about what the parser strips from the page.
- **Every parser family gets a golden-file test** (story 2/3's rig): a fixed input excerpt plus checked-in expected JSON, for both `career` and `creature_career`.

**Ask First:**
- Any `Career Entries`/`Career Exits` asymmetry the corpus actually turns up that isn't resolvable by a one-line source fix (i.e., a real design ambiguity, not a typo).
- Any change to `career.seed.schema.json`, `creature_career.seed.schema.json`, or `race.seed.schema.json` (all three committed, story 1c).

**Never:** resolving `skillSlug`/talent slugs/`trappingSlug` against real rows (story 5's job); a requirement DSL beyond the two extracted booleans; the random-race/sex tables (`DW-13`, story 3); building `Skill`/`Talent`/`Trapping` rows themselves (story 5).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Basic career, no note | Agitator | `type: "Basic"`, `note: null`, `raceRestriction: null`, `requiresInsanity: false` | N/A |
| Advanced career with note + race gate | Flagellant | `note` verbatim, `requiresInsanity: true` | N/A |
| Race-restricted career | e.g. a Dwarf-only career (`Note` says so, Table 2-5 confirms) | `raceRestriction: ["dwarf"]` | N/A |
| Choice group, skill with preserved parenthetical `or` | `Speak Language (Breton or Tilean)` | one `skillOption`, `specialisation: "Breton or Tilean"` | N/A |
| Choice group, talent with expanded parenthetical `or` | `Specialist Weapon Group (Flail or Two-handed Weapon)` | two talent slugs in one group: `specialist-weapon-group-flail`, `specialist-weapon-group-two-handed-weapon` | N/A |
| Trapping with literal digit count | `3 Torches` | `text: "3 Torches"`, `quantity: 3` | N/A |
| Trapping with spelled-out count | `One set of Good Craftsmanship Clothes` | `quantity: null` | N/A |
| Trapping with dice-notation count | `2d10 leaflets` | `quantity: null` | N/A |
| 60/53 heading split | `## Advanced Careers` at `:616` | 60 rows before, 53 after; both asserted against manifest | Regression on the heading fails the ingest |
| Career Entries/Exits symmetry | Career A lists `Career Entries: B`; B's `Career Exits` | Must include A | Ingest fails, names both careers |
| Creature career, explicit Description | `Chief` | `description` from the `**Description:**` line | N/A |
| Creature career, quote-only | `Brute`, `Sneak` | `description` from the stripped italic quote | N/A |
| Creature career, section omitted entirely | `Sneak` (no Skills/Talents/Trappings/Entries/Exits lines at all) | All four collections `[]` | N/A |
| Creature career, explicit `None` | `Chief`, `Apprentice Shaman` Career Exits/Entries | `[]` | N/A |
| Creature career, Special Requirement | `Thrall` | Text appended to `description` | N/A |
| Creature career advance, percent primary | Chief `WS +30%` | `{stat: "WS", value: 30}` | N/A |
| Creature career advance, flat secondary | Chief `A +2` | `{stat: "A", value: 2}` | N/A |
| Creature career advance, absent (`—`) | Chief `SB —` | No row for `SB` in `advances` | N/A |
| Mixed-book creature career file | `Creature Careers.md`'s three inline book sections | `Brute`/`Sneak`/`Chief` → WFRPCore; `Apprentice Shaman`/`Shaman`/`Shaman Lord` → OWB; `Thrall`/`Vampire Count`/`Vampire Lord` → NDM | A resolution failure before the source fix names the OWB/NDM rows as unattributed |
| Race seed | Table 2-5 headers | 4 rows: dwarf, wood-elf, halfling, human, all WFRPCore | N/A |
| NDM career, two-file sourcing | Thrall/Vampire Count/Vampire Lord | `description` from `Creature Careers.md`'s quote; every other field from `Vampire Rules.md`'s `### Vampire Careers` | N/A |
| Bullet-prefixed field line | `Vampire Rules.md`'s `- **Skills:** …` | Same extraction as a bare `**Skills:** …` line, leading `- ` stripped | N/A |
| Italic choice-group alternator | `Follow Trail *or* Shadowing` | Same as `Follow Trail or Shadowing` — two-option group | N/A |
| Comma inside a number, not a list separator | `1,000 gc worth of Jewellery` | One trapping option, not split at the `1`/`000` comma | N/A |
| Footnote asterisk on a career name | `Career Exits: Vampire Count*` | Exit slug `vampire-count`, footnote `*` stripped | N/A |
| Wildcard Career Entries | `Career Entries: Any` (Thrall) | Stored as `[]`; exempt from the symmetry assertion | N/A |
| Italicised non-career Career Exits | `Career Exits: *Infamy Across The Ages*` (Vampire Lord) | Stored as `[]` | N/A |
| Bloodline-conditional talent/skill list | Thrall's "plus by bloodline:" sub-bullets | Out of scope — base list only stored, bloodline breakdown logged as deferred work | N/A |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1.2, §1.6 and both `career.seed.schema.json`/`creature_career.seed.schema.json`'s `$defs` before writing anything** — every nested shape (`advance`, `skillOption`, `trappingOption`, choice-group-of-arrays) is already fully specified there; nothing here needs a schema change.

**Reuse, unedited:** `pipe_tables.extract_pipe_table` (Table 2-5's grid and the creature-career advance-scheme grids are both plain pipe tables); `provenance.resolve_book` (once `Creature Careers.md`'s markers are fixed in source, per Boundaries); `registry.Ask`/`SlugRegistry.assign_all` (career/creature-career slugs themselves, and the 4 new `race` slugs, go through the registry exactly like `insanity`'s did — but a career's *referenced* skill/talent/trapping/race slugs do not, per Boundaries); `assertions.slugify`; `manifest.assert_counts`.

**New in `tools/ingest/`:**
- `choice_groups.py` — `split_choice_groups(text: str) -> list[list[str]]`: top-level `", "` (comma *then space* — never a bare `,`, which would shatter a thousands-separator like `"1,000"`) then top-level ` or `/` *or* ` (outside `(...)`), returning raw option strings (before slug resolution). Shared by career skills/talents/trappings and creature-career skills/talents/trappings (both files) — one splitter, every caller.
- `parsers/career.py` — `read_lines`, `extract_careers(lines) -> list of raw per-career field dicts` (splits on `## Advanced Careers`, asserts the 60/53 count itself before the manifest does), a skill-option builder (`Name (Spec)` → `{skillSlug, specialisation}`, preserving the parenthetical), a talent-option builder (expanding a parenthetical top-level `or` into multiple bare slugs, per Boundaries), a trapping-option builder (leading-digit quantity extraction), `build_race_table(lines) -> list[race rows]` and `build_race_restrictions(lines) -> dict[career_name, list[race_slug] | None]` from Table 2-5, and `build(...)` wiring it all together plus the `Career Entries`/`Career Exits` symmetry assertion.
- `parsers/creature_career.py` — `read_lines`, `extract_creature_careers(lines) -> list of raw per-entry field dicts` handling the three book sections in `Creature Careers.md` (description-only for the three NDM entries), the `**Description:**`-or-quote fallback, the advance-scheme grid via `pipe_tables`, and the same choice-group/trapping builders as `career.py` (import, don't duplicate); plus `extract_vampire_careers(lines) -> list of raw per-entry field dicts` reading `Vampire Rules.md`'s `### Vampire Careers` section (the bullet-line grammar, the `*or*` alternator, the footnote-asterisk strip, the `Any`/italicised-terminal handling, and Thrall's base-list-only skill/talent cutoff), and `build(...)` merging the two sources by career name (description from the first, everything else from the second).

**`ingest.py` changes:** wire `race`, `career`, `creature_career` into the parser list (order: `race` before `career`, since `career` needs its race slugs), validate all three against schema, add the `Career Entries`/`Career Exits` symmetry check and the 60/53 count assertion to the post-parse assertion block, extend the manifest-count loop for the three new families.

## Tasks & Acceptance

**Execution:**
- [x] `tools/ingest/choice_groups.py` — the shared top-level-comma-then-top-level-or splitter, unit-tested directly on the six named edge cases (plain list, `A or B, C`, parenthetical-preserved skill, parenthetical-expanded talent, single mandatory item, empty)
- [x] `tools/ingest/parsers/career.py` — extraction, the four choice-group builders, Table 2-5 race table + restriction map, `build`
- [x] `tools/ingest/parsers/creature_career.py` — extraction across the three inline book sections in `Creature Careers.md`, description fallback, advance-grid parsing; plus `extract_vampire_careers` for `Vampire Rules.md`'s `### Vampire Careers` section (bullet-line grammar, `*or*` alternator, footnote-asterisk strip, `Any`/italicised-terminal handling, Thrall's Special-Requirement fold-in and base-list-only skill/talent cutoff); `build` merges the two sources by name
- [x] Fix `Sources/Creature Careers.md` — insert the two `**Source:**` marker lines (OWB, NDM) — done, verified all nine headings resolve correctly
- [x] Fix `ingestion.md` §2.14's table row for `Creature Careers.md` to reflect the mixed-provenance reality — done
- [x] Trim `Sources/Creature Careers.md`'s `Thrall`/`Vampire Count`/`Vampire Lord` entries to heading + quote + a pointer to `Vampire Rules.md` (their stale stat blocks removed, superseded by `Vampire Rules.md`'s complete, corrected `### Vampire Careers` section) — done
- [x] `tools/ingest/ingest.py` — wire `race`, `career`, `creature_career`; the symmetry assertion; the 60/53 assertion; manifest-count wiring
- [x] `data/seed/race.seed.json` — 4 rows, committed
- [x] `data/seed/career.seed.json` — 113 rows, committed
- [x] `data/seed/creature_career.seed.json` — 9 rows, committed
- [x] `data/manifest/manifest.json` — `race` (4/0 WFRPCore), `career` (60+53/0 WFRPCore), `creature_career` (3/0 WFRPCore, 3/0 OWB, 3/0 NDM) live counts
- [x] `data/slugs/registry.json` — new `race`/`career`/`creature_career` slug assignments
- [x] `tools/ingest/tests/` — golden-file test per family (career, creature_career), the choice-group edge cases, the trapping-quantity edge cases, the Career Entries/Exits symmetry case (positive and a synthetic negative), the 60/53 heading-regression case, the creature-career description-fallback and Special-Requirement cases
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` — log the skill/talent/trapping cross-family resolution deferral (story 5 dependency) and Thrall's bloodline-conditional skill/talent breakdown (needs a schema extension for a bloodline-branched choice, an "Ask First" item, not built here), both citing this spec

**Acceptance Criteria:**
- Given the committed batch, when `python tools/ingest/ingest.py` runs, then `race.seed.json`, `career.seed.json` and `creature_career.seed.json` validate against their schemas.
- Given the full career corpus, when parsed, then exactly 60 `Basic` and 53 `Advanced` rows exist, and every career's `Career Entries` cross-check passes.
- Given `Flagellant`, when parsed, then `requiresInsanity: true` and `note` is the verbatim printed line.
- Given `Creature Careers.md`'s nine entries, when parsed, then `Brute`/`Sneak`/`Chief` are `WFRPCore`, `Apprentice Shaman`/`Shaman`/`Shaman Lord` are `OWB`, `Thrall`/`Vampire Count`/`Vampire Lord` are `NDM`.
- Given the full suite, when run, then story 2/3's existing tests stay green alongside this story's new ones.

**Resolved:** `Vampire Count`/`Vampire Lord`'s missing mechanical data was a confirmed source truncation (`ingestion.md`'s "Known content gaps" §3 briefly carried this as a gap) — since resolved by `Vampire Rules.md` gaining the complete `### Vampire Careers` section for all three NDM entries. `ingestion.md` §3's row for this has been removed; see Intent and the new grammar rules above for how the two-file sourcing now works.

## Design Notes

**Why career/creature-career slug references to skill/talent/trapping stay unresolved here, and why that's not a gap.** `stories.yaml`'s own execution order runs story 4 before story 5 — "story 12 lands before 14 and 15... ordered by dependency" is the same principle applied here, except careers genuinely depend on content (skills, talents, trappings) that has no ingest yet. The schema's `anySlug` accepts a bare slug independent of whether anything currently claims it, exactly as `Talent.Slug`/`Skill.Slug` will be candidate-matched (or not) once story 5 runs. True cross-family referential integrity belongs at `build-rulesdb` (story 7), the one point where every family is loaded together — the same place `SlaughterMarginComputed` and the calibration gate already live, per `ingestion.md`'s "margins are baked here, not at runtime" precedent.

**Why the talent-parenthetical-expansion rule is the load-bearing subtlety of this story.** `Skill.IsGrouped` gives skills a dedicated specialisation slot; `Talent` has no equivalent field (data-model.md §1.1 lists no `IsGrouped` for `Talent`), so a printed choice *inside* a talent's parentheses cannot be represented as one slug plus a specialisation — it can only be represented as multiple full-name talent slugs. Getting `§2.2`'s "preserve parenthesised specialisations" rule right for skills and then applying it unchanged to talents silently drops the `Specialist Weapon Group` choice in six real career entries.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, `race.seed.json`, `career.seed.json`, `creature_career.seed.json` written
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: story 2/3's existing count + this story's new tests, all pass

## Suggested Review Order

**Start here — the one splitter every choice-group caller shares**
- `choice_groups.split_choice_groups`, and why a talent's `(A or B)` and a skill's `(A or B)` cannot go through the same downstream step even though they share the same splitter.

**The two extractors**
- `parsers/career.py`'s 60/53 split and Table 2-5 race-restriction derivation.
- `parsers/creature_career.py`'s three-book section handling and the description/Special-Requirement fallback logic.

**The one source fix**
- `Sources/Creature Careers.md`'s two new `**Source:**` markers — confirm `provenance.resolve_book` needed zero code changes to pick them up.

**Where the design claims get enforced**
- The `Career Entries`/`Career Exits` symmetry assertion.
- The trapping leading-digit quantity extraction, and its refusal to treat "One" or "2d10" as a count.

**Deferred, not built here**
- Cross-family resolution of skill/talent/trapping slugs against real rows (story 5 dependency) — logged in `deferred-work.md`.

---
title: 'Story 8b — Cross-reference fix pass (DW-22, DEF-4 through DEF-7)'
type: 'fix'
created: '2026-09-06'
status: 'ready'
baseline_commit: '7f2945916394a03772874bd0310399fb6f7bd714'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/8-build-rulesdb.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 8's loader, run exactly as designed, named ~297 unresolved cross-family references and count mismatches — logged as `DW-22` (natural weapons never modelled) and `DEF-4` through `DEF-7` (slugging bugs, unhandled choice/wildcard patterns spanning stories 4, 5 and 7). This story is the deliberately-separated fix pass those entries' own `trigger` notes point to. **Goal: `build-rulesdb` converges to a clean load** (every reference resolves, every count matches) against the real corpus.

**Three real schema changes, decided with the human, already made and verified as valid JSON before this spec was written** (`career.seed.schema.json`, `creature_career.seed.schema.json`, `stat_block.seed.schema.json`):

1. **A structured wildcard talent choice** (`career`/`creature_career`'s `talentOptions`): `{wildcardFamily, count}`, where `wildcardFamily` is one of the six multi-variant talent bases story 5 established (`arcane-lore`, `dark-lore`, `divine-lore`, `lesser-magic`, `petty-magic`, `specialist-weapon-group`). `Lesser Magic (any two)` → `[{wildcardFamily: "lesser-magic", count: 2}]`, its own single-element mandatory group.
2. **Choice groups on `stat_block`'s `weapons` and `talents`** (previously flat arrays) — the same `GroupIndex`-shaped nesting `career.talentOptions` already uses. `Hand Weapon or Shield` → `[[{weaponSlug:"hand-weapon",note:null},{weaponSlug:"shield",note:null}]]`.
3. **A `parameter` field on `stat_block`'s talent link** (`{talentSlug, parameter}`, replacing the bare slug string) — `Scales (3)` → `{talentSlug:"scales", parameter:3}`. `null` on every other talent.

**One human insight, verified against real data, that eliminates what looked like the largest schema question:** natural weapons (claws, teeth, horns, ...) are not a missing content type. The `Natural Weapons` talent's own printed description says outright: *"When attacking without a weapon, you count as being armed with a hand weapon."* Every flavour-name candidate in `DW-22`'s list resolves to the real `Hand Weapon` slug, with the flavour text (plus any printed damage override, e.g. `Bestigor`'s `Horns` carrying `"SB Damage"`) folded into `note` — exactly the shape `StatBlockWeapon.note` already exists for. **Verified exception, handled separately: `wight-blade` is a distinct named weapon (Wight's own unique blade), not a body-part flavour name — do not fold it into Hand Weapon.** Verified non-exception: the `Natural Weapons` talent's presence on a given stat block is *not* a reliable gate (Dragon, Hydra, Bestigor, Gor and Minotaur all print natural-weapon-shaped entries with no such talent listed) — apply the Hand Weapon resolution to the flavour-name set unconditionally, never gated on the talent being present.

**A fourth thing, not in any DW/DEF entry, needed to actually reach a clean load:** `hitLocationTableCode` on 64+ stat blocks defaults to `OWB:AP-1`, and none of `Monster Optional Hit Location Tables.md`'s six tables (`AP-1` Biped … `AP-6` Avian) are ingested yet (`DW-13`, story 3). Author them here — small, simple percentile-lookup tables, the same shape story 3's engine already proves, source fully read and quoted below. This does not resolve the rest of `DW-13` (character generation, NDM/Magic Chapter VII, the race/sex tables) — only the six `AP-x` tables `hitLocationTableCode` actually references.

## Boundaries & Constraints

**Always:**
- **`data/seed/random_table.seed.json` gains six rows**, `OWB:AP-1` through `OWB:AP-6`, each a plain percentile table (`Roll | Location`), built with the existing plain-percentile shape builder — no new parser logic. Exact content, `Monster Optional Hit Location Tables.md`:
  | Code | Name | Rows |
  |---|---|---|
  | `OWB:AP-1` | Biped Hit Locations | `01-15` Head, `16-35` Right Arm, `36-55` Left Arm, `56-80` Body, `81-90` Right Leg, `91-00` Left Leg |
  | `OWB:AP-2` | Winged Biped Hit Locations | `01-15` Head, `16-25` Right Arm, `26-35` Left Arm, `36-45` Right Wing, `46-55` Left Wing, `56-80` Body, `81-90` Right Leg, `91-00` Left Leg |
  | `OWB:AP-3` | Quadruped Hit Locations | `01-15` Head, `16-60` Body, `61-70` Right Front Leg, `71-80` Left Front Leg, `81-90` Right Rear Leg, `91-00` Left Rear Leg |
  | `OWB:AP-4` | Winged Quadruped Hit Locations | `01-10` Head, `11-20` Right Wing, `21-30` Left Wing, `31-60` Body, `61-70` Right Front Leg, `71-80` Left Front Leg, `81-90` Right Rear Leg, `91-00` Left Rear Leg |
  | `OWB:AP-5` | Humanoid Quadruped Hit Locations | `01-10` Head, `11-20` Right Arm, `21-30` Left Arm, `31-60` Body, `61-70` Right Front Leg, `71-80` Left Front Leg, `81-90` Right Rear Leg, `91-00` Left Rear Leg |
  | `OWB:AP-6` | Avian Hit Locations | `01-15` Head, `16-35` Right Wing, `36-55` Left Wing, `56-80` Body, `81-90` Right Leg, `91-00` Left Leg |

  `dieExpression: "1d100"`, `supersededBy: null`, `sourceBook: "OWB"` on all six. Run the existing per-column contiguity assertion against them like every other table.
- **`parsers/equipment.py`'s weapon slugging strips a clarifying parenthetical before slugging, keeps it in `name` verbatim** (`DEF-4`) — `Hand Weapon (sword etc.)` slugs to `hand-weapon`, `name` stays `"Hand Weapon (sword etc.)"`. Before applying corpus-wide, check no two weapon rows would collide once their parentheticals are stripped (none are expected to, but verify rather than assume).
- **`parsers/stat_block.py`'s natural-weapon-flavour resolution** (`DW-22`, Intent): for the fixed set of flavour names (`claws`, `teeth`, `fangs`, `horns`, `hooves`, `beak`, `tusks`, `mandibles`, `wings`, `tail`, `fists`, `mighty-fists`, `decaying-limbs`, `various-natural-weapons`, `unarmed`, `huge-horns`, `pincer-hand`), resolve `weaponSlug` to the real `hand-weapon` slug (post-`DEF-4`) and fold the flavour name — plus any already-parsed printed modifier (`"SB Damage"`, `"SB-1 Damage"`) — into `note`. **`wight-blade` is excluded from this set entirely** — leave it as its own candidate slug; if `Wight`'s own entry names no separate weapon description to author a real row from, log it as a new, narrowly-scoped deferred item rather than folding it into Hand Weapon.
- **`stat_block.weapons`/`talents` split on a top-level `or`** exactly like `choice_groups.split_choice_groups` already does for careers — reuse that splitter, don't reimplement it. `Hand Weapon or Shield` → two options in one group; `Specialist Weapon Group (Cavalry or Throwing)` → the existing talent-parenthetical-expansion rule from story 4 (`career.py`'s `_expand_talent_option`) applies unchanged, reused, not reimplemented, producing two full-name options in one group.
- **A bare, unqualified `Scales` reference gains its printed parameter** (`Scales (3)` → `{talentSlug: "scales", parameter: 3}`) rather than a fabricated `scales-3` slug (`DEF-7`).
- **`career.py`/`creature_career.py` recognise the six wildcard phrasings** (`Arcane Lore (any N)`, `Dark Lore (any N)`, `Divine Lore (any N)`, `Lesser Magic (any N)`, `Petty Magic (any N)`, `Specialist Weapon Group (any N)`) and emit `{wildcardFamily, count}` instead of attempting to slugify `"any N"` as a variant name (`DEF-5a`). `count` defaults to `1` where the source prints no number (`Vampire Count`'s `Dark Lore (any)`).
- **Point fixes** (`DEF-6`): `follow-trails` → the real skill slug `follow-trail`; the stat block printing bare `dodge` → the real skill slug `dodge-blow` (verify the source text directly — this may be a stat_block.py extraction bug reading only part of the printed name, not a genuine `Dodge`/`Dodge Blow` distinction); `night-vision` moves from a `stat_block`'s `skills` list to its `talents` list (it is a `Talent`, not a `Skill` — data-model.md §1.1); `stouthearted` → `stout-hearted`; `career.seed.json`'s Minstrel entry's `pubic-speaking` → `public-speaking` (trace to source: `Careers List Core.md` itself, or a `career.py` parsing slip — fix at the root, not by patching the output); `career.seed.json`'s Rat Catcher entry's `animal-trainer` → the real skill slug `animal-training`.
- **`tools/build-rulesdb/schema.py` and `loader.py` updated to match all three schema changes**: `StatBlockWeapon`/`StatBlockTalent` gain a `GroupIndex` column (reconstructed from array position, same convention `CareerSkillOption` already uses); `StatBlockTalent` gains a nullable `Parameter` column; `CareerTalentOption`/`CreatureCareerTalentOption`'s `TalentId` becomes nullable, gaining sibling nullable `WildcardFamily`/`WildcardCount` columns — exactly one of `TalentId` or `(WildcardFamily, WildcardCount)` is non-null on any row (a `CHECK` constraint, not just convention).
- **Re-run `tools/ingest/ingest.py` for every touched parser, then `tools/build-rulesdb/build.py` against the real corpus, and confirm it converges** — zero unresolved references, zero count mismatches, `rules.sqlite` written. Any reference that still fails to resolve after this pass is a new, narrowly-scoped finding, logged with the same rigor as `DW-22`/`DEF-4`–`7`, not silently worked around.
- **Every touched parser and `build-rulesdb` module keeps its existing tests green, and gains new tests for every fix named above.**

**Ask First:** none outstanding — the three schema changes and the natural-weapons resolution were already decided/verified with the human before this spec was written. Flag only a genuinely new pattern this fix pass's own scope didn't anticipate (e.g., a `Wight`-Blade-shaped one-off beyond what's named here).

**Never:** resolving `DW-13`'s remaining tables (character generation, NDM/Magic Chapter VII sets, the race/sex tables) — only the six `AP-x` hit-location tables are in scope, because only those are what `hitLocationTableCode` references; `DW-12` (`critical_effect`/`permanent_injury`); inventing a schema-shape guess for `wight-blade` without checking whether the source text actually supports authoring it as a real weapon row first.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Weapon parenthetical stripped | `Hand Weapon (sword etc.)` | `slug: "hand-weapon"`, `name` unchanged | N/A |
| Natural weapon, no override | `Claws` (any flavour-name creature) | `weaponSlug: "hand-weapon"`, `note: "Claws"` | N/A |
| Natural weapon, printed override | Bestigor's `Horns (SB Damage)` | `weaponSlug: "hand-weapon"`, `note: "Horns (SB Damage)"` or equivalent verbatim-preserving text | N/A |
| Excluded from natural-weapon folding | Wight's `wight-blade` | Handled separately, not folded into Hand Weapon | N/A |
| Stat block weapon choice | `Hand Weapon or Shield` | One two-option group | N/A |
| Stat block talent choice | `Specialist Weapon Group (Cavalry or Throwing)` | One two-option group, both full names | N/A |
| Talent parameter | `Scales (3)` | `{talentSlug: "scales", parameter: 3}` | N/A |
| Bare talent | `Keen Senses` | `{talentSlug: "keen-senses", parameter: null}`, its own single-element group | N/A |
| Wildcard talent, numbered | `Lesser Magic (any two)` | `[{wildcardFamily: "lesser-magic", count: 2}]` | N/A |
| Wildcard talent, unnumbered | `Dark Lore (any)` | `[{wildcardFamily: "dark-lore", count: 1}]` | N/A |
| Hit location, biped default | Most creatures | `hitLocationTableCode: "OWB:AP-1"`, resolves against the newly-authored table | N/A |
| Hit location, other body types | Centigor (`AP-5`), Chaos Fury (`AP-2`), etc. | Resolves against the matching newly-authored table | N/A |
| Point fix | `night-vision` | Moved from `skills` to `talents` | N/A |
| Full pipeline | `ingest.py` then `build-rulesdb/build.py`, real corpus | `build-rulesdb` exits 0, `rules.sqlite` written | Any remaining unresolved reference is a new, logged finding |

</frozen-after-approval>

## Code Map

**Reuse, unedited:** `choice_groups.split_choice_groups` and `career.py`'s `_expand_talent_option`/`build_talent_group` (the talent-parenthetical-expansion logic already correctly splits `Specialist Weapon Group (X or Y)` for careers — `stat_block.py` needs to call the same functions, not reimplement them); `random_table.py`'s existing plain-percentile builder (the six `AP-x` tables are the simplest shape story 3 already proved).

**Changed:**
- `tools/ingest/parsers/equipment.py` — strip parentheticals when slugging a weapon name.
- `tools/ingest/parsers/random_table.py` (or `ingest.py`'s orchestration) — the six `AP-x` rows, `Monster Optional Hit Location Tables.md` as a new source file for this family.
- `tools/ingest/parsers/career.py`, `parsers/creature_career.py` — wildcard-phrase recognition in the talent-option builder; the `pubic-speaking`/`animal-trainer` point fixes (trace to root cause first).
- `tools/ingest/parsers/stat_block.py` — natural-weapon-flavour resolution; choice-group-shaped `weapons`/`talents` construction (reusing the shared splitters); the `Scales`/parameter extraction; the `follow-trails`/`dodge`/`night-vision`/`stouthearted` point fixes.
- `tools/build-rulesdb/schema.py` — `StatBlockWeapon`/`StatBlockTalent` `GroupIndex`; `StatBlockTalent.Parameter`; `CareerTalentOption`/`CreatureCareerTalentOption`'s nullable `TalentId` + `WildcardFamily`/`WildcardCount`, with the exactly-one-non-null `CHECK` constraint.
- `tools/build-rulesdb/loader.py` — load the new shapes; resolve a wildcard option by validating `wildcardFamily`/`count` alone (nothing to slug-resolve — no specific `TalentId` exists for a wildcard by definition).

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/career.seed.schema.json`, `creature_career.seed.schema.json`, `stat_block.seed.schema.json` — the three schema changes, done, verified valid JSON
- [x] `data/seed/random_table.seed.json` — six new `OWB:AP-x` rows
- [x] `parsers/equipment.py` — weapon parenthetical stripping
- [x] `parsers/career.py`, `parsers/creature_career.py` — wildcard recognition; `pubic-speaking`/`animal-trainer` fixes
- [x] `parsers/stat_block.py` — natural-weapon resolution, choice groups, `Scales` parameter, point fixes
- [x] `tools/build-rulesdb/schema.py`, `loader.py` — matching DDL and load logic for all three schema changes
- [x] Full re-run: `ingest.py` (regenerate every touched seed file), `build-rulesdb/build.py` against the real corpus — converges from ~140 down to 30 remaining, all newly logged (see deferred-work.md), not zero (see report)
- [x] `tools/ingest/tests/`, `tools/build-rulesdb/tests/` — new tests for every fix; existing tests stay green
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` — `DW-22`, `DEF-4`, `DEF-5`, `DEF-6`, `DEF-7` marked resolved; ten new findings logged (`DW-23`–`DW-28`, `DEF-8`–`DEF-10`)

**Acceptance Criteria:**
- Given the real corpus after this fix pass, when `tools/build-rulesdb/build.py` runs, then it exits 0 and writes `rules.sqlite`, OR any remaining failure is a newly-logged, narrowly-scoped finding distinct from everything `DW-22`/`DEF-4`–`7` already named.
- Given `Hand Weapon (sword etc.)`, when parsed, then its slug is `hand-weapon` and every stat block printing bare `Hand Weapon` resolves against it.
- Given a natural-weapon-flavour stat block entry, when parsed, then it resolves against `hand-weapon` with the flavour (and any override) in `note`, and `wight-blade` is unaffected.
- Given `Lesser Magic (any two)`, when parsed, then it is a structured wildcard, not a garbled slug.
- Given `Scales (3)`, when parsed, then it is `{talentSlug: "scales", parameter: 3}`, and `talent.seed.json` has no `scales-3` row.
- Given the full suite, when run, then every prior story's tests stay green alongside this pass's new ones.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, every touched seed file rewritten
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run --with jsonschema --with referencing tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` -- expected: **exit 0**, `rules.sqlite` written (this is the fix pass's whole point — contrast with story 8's expected-failure run)
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: every prior story's tests + this pass's new ones, all pass

## Suggested Review Order

**Start here — the schema changes and why each was necessary**
- The wildcard talent shape, and why `Petty Magic (Arcane)`-style naming already handled by story 5-6 is a different problem from `Lesser Magic (any two)`'s open-ended count.
- The natural-weapons resolution and its one real exception (`wight-blade`).

**The reused, not reimplemented, splitting logic**
- `stat_block.py` calling `career.py`'s existing talent-parenthetical-expansion rather than duplicating it.

**The convergence proof**
- The real `build-rulesdb` run, before (297 failures) and after (0, or a newly-logged remainder).

**Deferred, not built here**
- The rest of `DW-13` (character generation, NDM/Magic Chapter VII, race/sex tables).
- `DW-12` (`critical_effect`/`permanent_injury`).

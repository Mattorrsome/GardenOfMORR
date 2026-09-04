---
title: 'Story 6 — Magic parser: lores and spells'
type: 'feature'
created: '2026-09-04'
status: 'ready'
baseline_commit: 'dd6833f9c3bf7bbd1b4fdd1b610d5693f087235d'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/5-skill-talent-and-equipment-parsers.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `Lore` and `Spell` (story 1c's schemas) have no parser. `stories.yaml` scopes story 6 as 196 spells across Petty (Arcane/Divine/Hedge), Lesser, 8 Arcane Lores, Dark Lores, 9 Divine Lores and the Lore of Spirits, plus Ritual Magic and Magic Items — "lore membership is inferable from heading nesting."

**Approach:** One parser module, `parsers/magic.py`, reading `Magic.md` — every lore and spell in the corpus lives in this one file (`Vampire Rules.md`'s NDM Chapter VII material is character-creation and combat content, already fully consumed by stories 3/4; its two paragraphs of *text* overlapping `Magic.md` are a dedup concern, not a second parse target).

**Real-corpus finding, not a design choice:** `Magic.md` has the same mixed-provenance gap `Creature Careers.md` had in story 4. Its two inline regions — `## The Lore of Spirits` (OWB) and the entire NDM tail (Lore of Nagash, Shadowblood, the five NDM rituals, NDM magic items) — were introduced with plain prose ("From Old World Bestiary (OWB):", "The Following is from Night's Dark Masters (NDM)"), not the corpus-standard `**Source:**` bold marker, so `provenance.resolve_book` would silently default both regions to WFRPCore via the file-header fallback. **Fixed in source** (two `**Source:**` lines inserted, verified: both regions now resolve correctly with zero `provenance.py` changes) and `ingestion.md` §2.14's table corrected to match.

**Resolved with the human — `Lore.type` is a closed enum for the magic system's six framework tiers, never for a sub-variant's own label:**
- **`The Lore of Spirits` is a tenth `Divine`-type lore, sourced OWB** — not a type the enum needs a seventh value for. `data-model.md`'s prose lists it separately from "9 Divine Lores" only because it counts the corpus's *named* god-lores; it is mechanically identical in shape (talent-gated, NPC-only, no `Lore Skill` line) to the other nine.
- **`Petty Magic`'s three variants — `Petty Magic (Arcane)`, `Petty Magic (Divine)`, `Petty Magic (Hedge)` — are all `type: "Petty"`, full stop.** The parenthetical is part of `name` only. This is a real naming trap: `Petty Magic (Arcane)`'s own label contains the word "Arcane," which is *also* the enum value for the eight wholly unrelated Arcane Lores (Beasts, Death, Fire, ...). Typing a Petty variant by its parenthetical would silently misfile it as an Arcane Lore, and `Petty Magic (Hedge)` has no enum value to be misfiled into at all — it would simply fail. A future sourcebook adding a fourth Petty variant (or an eleventh Divine lore) is a data edit, never a schema edit, exactly like a new career or a new table row elsewhere in this project.

**A real gap in story 5's talent enumeration, fixed here rather than merely logged:** `Character Rules Summary.md`'s `Lesser Magic` catalog entry named 8 variants (Aethyric Armour, Blessed Weapon, Dispel, Magic Alarm, Magic Lock, Move, Silence, Skywalk) — story 5 deliberately did not reach into `Magic.md` for a fuller list, per its own spec. `Magic.md`'s NDM tail proves that list *was* incomplete: `### New Lesser Spell: Shadowblood` is a real ninth Lesser Magic variant. Since this story's own `spell.py` work makes the gap directly visible (Shadowblood needs a `spell` row pointing at a `lesser-magic-shadowblood` talent slug that does not yet exist), this story also adds that one `Talent` row to `talent.py`'s existing Lesser Magic expansion — a small, evidenced correction, the same posture story 5's own `DEF-2` took for a discovered pre-existing bug, not a new deferred-work item for a problem already in hand.

## Boundaries & Constraints

**Always:**
- **Lore membership follows heading nesting, exactly as `ingestion.md` §2.6 designed it** — a `## <Tier>` heading (`Petty Magic`, `Lesser Magic`, `Arcane Lores`, `Dark Lores`, `Divine Lores`) either contains `### <Lore Name>` sub-headings (Petty ×3, Arcane ×8, Dark ×2, Divine ×9) or, for `Lesser Magic` alone, has no sub-heading at all — its spell table sits directly under the `##`, because `Lesser Magic` is one lore, not a tier of several. `## The Lore of Spirits` is a standalone `##`, no tier wrapper, `type: "Divine"` per Intent.
- **`IsNpcOnly` comes from the nearest enclosing `> **NPC / Monster only.**` blockquote, scanning upward and stopping at the previous `##`/`###` heading** — the same "nearest enclosing, not merely present" rule `provenance.resolve_book` already uses. `Dark Lores`' marker sits once at the tier level (before either sub-lore heading) and covers both `Lore of Chaos` and `Lore of Necromancy`; `Lore of Spirits` and `Lore of Nagash` each carry their own marker directly. Assert at least these four rows resolve `true` (`Lore of Chaos`, `Lore of Necromancy`, `Lore of Spirits`, `Lore of Nagash`) — losing any marker fails the ingest, per `stories.yaml`'s own instruction.
- **`loreSkill` is non-null only for the 8 Arcane Lores, the 2 Dark Lores, and the Lore of Nagash** — each has an explicit `**Lore Skill: X**` line. Every Petty, Lesser, Divine, and Ritual lore prints no such line (verified directly, not assumed) — `loreSkill: null` for all of them, including all 9 core Divine Lores and the Lore of Spirits.
- **Only the Lore of Nagash's spell table carries `Range`/`Duration` columns** (`Spell | CN | Casting Time | Duration | Range | Ingredient`, the NDM spell-entry format `ingestion.md` and `data-model.md` §1.4 already describe) — every other spell table in this batch is the plain 4-column `Spell | CN | Casting Time | Ingredient` shape, `range`/`duration: null`.
- **Ritual spells use a bullet-list grammar with fields the schema has no column for** (`Type`, `Arcane Language`, `Magic` requirement, `XP` cost, `Conditions`, `Consequences`) — fold all of these into `description` as labelled prose, verbatim, same "one string, not a DSL" posture as career `Note` and creature-career Special Requirement. `ingredient`/`ingredientBonus` stay `null` for every ritual: a ritual's `Ingredients` line lists several required items with no per-item `(+N)` bonus notation, so it does not fit the normal one-ingredient-plus-bonus shape at all. `castingNumber`/`castingTime` map directly — both are printed plainly. 7 rituals total: `The Beastly Transmogrification of the Omnipotent Tchar`, `The Awakening of the Slumbering Earth Dragon` (WFRPCore), `Father W'soran's Architect`, `Legion of the Dead`, `Rain of Blood`, `Rebirth in Blood`, `Summoning the Ship of the Damned` (NDM) — all `loreSlug: "ritual-magic"` (one `Lore` row, `type: "Ritual"`, `sourceBook: "WFRPCore"`; a spell's own `sourceBook` is independent of its lore's, exactly like a random-table stub's supersession or an insanity row's cross-book reference elsewhere in this corpus).
- **`Shadowblood` is a normal spell in an abnormal (bullet, not table-row) location** — its fields (`Casting Number`, `Casting Time`, `Duration`, `Ingredient`) map directly onto the standard spell shape (unlike the 7 rituals above); only `Range`/`Target` stay null (not printed). `loreSlug: "lesser-magic"`, `sourceBook: "NDM"`.
- **Add `lesser-magic-shadowblood` to `talent.py`'s existing Lesser Magic multi-variant expansion** (`sourceBook: "NDM"`, `isTrait: false`) — see Intent. This is the one change to a story-5 file this story makes; do not touch any other story-5 output.
- **`Magic Items` (`Algrund's Orrery`, `Asp Bow`, ..., WFRPCore §, plus NDM's own list) has no schema family at all** — `common.schema.json`'s `family` enum has no `magic_item` entry, and none of `Weapon`/`Trapping`/`SpecialRule` fits (a magic item's `Powers` text is closer to a talent's free-text rules block than to any equipment row, but it is not a talent either). Not ingested. This is a new-content-type gap, not a story-6 decision to make alone (`ingestion.md` §4's own closing line: "a book introducing... a new kind of... record does require schema work... that is the boundary of the claim") — log it, do not invent a schema for it here.
- **`Controlling Summoned Undead` (a Magic-characteristic-tiered rules table) and `Magic Sidebars`' two Horror-of-Tzeentch-only spells** (`Tzeentch's Fire`, `Uncontrollable Mutation`, in a third, one-off inline grammar with no owning `Lore` heading at all) **are out of scope** — the former is a mechanic with no schema home (same posture as story 5's `Silvered and Blessed Weapons`); the latter names no lore to attach a `loreSlug` to, and inventing a "Lore of Horrors" row to hold two creature-exclusive spells would be building schema-shaped scaffolding for a corner the corpus itself never structures as a lore.
- **`### Skipped Content (Flavor/Lore)` under Chapter VIII is already self-excluded by the source** — it names its own contents as carrying no mechanical effect. Nothing to parse, nothing to assert.
- **Deduplicate `Magic.md`/`Vampire Rules.md`'s 17 shared lines** (the Duration-and-Range block, the Speak Arcane Language (High Nehekharan) paragraph) **on normalised text, matched by heading text, not assumed heading depth** — `Magic.md`'s own copies sit at `###` (promoted by `ingestion.md` §2.6); `Vampire Rules.md`'s copies sit one level deeper, at `####`, nested under its still-present `### The Black Art` wrapper (§2.6's promotion was applied only to `Magic.md`). Report the collapsed-duplicate count so it is watched, per `stories.yaml`'s own instruction. Never collapse Fate Point material (`Combat.md` vs. `Fear, Terror and Insanity.md`) — different subject, not this story's concern, restated here only as a boundary.
- **Every parser family gets a golden-file test** (story 2-5's rig), covering both `lore` and `spell`.

**Ask First:** none outstanding — the two open questions this story raised (`Lore of Spirits`'s type, the closed-enum Petty-variant trap) are resolved above with the human. Flag only a genuinely new lore/spell grammar shape not already named here.

**Never:** inventing a `magic_item` schema; resolving a `Lore`/`Spell` slug against anything outside this story's own two families; `StatBlock` (story 7); `critical_effect`/`permanent_injury` (`DW-12`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Tier with sub-lores | `## Arcane Lores` → `### The Lore of Beasts` | `type: "Arcane"`, `name: "The Lore of Beasts"` | N/A |
| Tier with no sub-heading | `## Lesser Magic` | One lore row, `type: "Lesser"`, spells read directly under the `##` | N/A |
| Petty variant naming trap | `### Petty Magic (Arcane)` | `type: "Petty"` (never `"Arcane"`), `name: "Petty Magic (Arcane)"` | N/A |
| Standalone Divine lore, different book | `## The Lore of Spirits` | `type: "Divine"`, `sourceBook: "OWB"`, `isNpcOnly: true` | N/A |
| Tier-level NPC-only marker | `## Dark Lores`' single blockquote | Both `Lore of Chaos` and `Lore of Necromancy` get `isNpcOnly: true` | N/A |
| Lore-level NPC-only marker | `## The Lore of Nagash`'s own blockquote | `isNpcOnly: true` | N/A |
| Missing NPC-only marker | (hypothetical: marker deleted from source) | N/A | Ingest fails: fewer than the 4 known-`true` rows resolved |
| `loreSkill` present | `The Lore of Chaos` | `loreSkill: {skillSlug: "speak-arcane-language", specialisation: "Daemonic"}` | N/A |
| `loreSkill` absent | Any Divine Lore, any Petty/Lesser lore | `loreSkill: null` | N/A |
| NDM spell table with Range/Duration | `The Lore of Nagash`'s 10 spells | `range`/`duration` populated per row | N/A |
| WFRPCore spell table, no Range/Duration | Any other lore's spells | `range: null`, `duration: null` | N/A |
| Ritual's non-schema fields | `Father W'soran's Architect` | `Type`/`Arcane Language`/`Magic`/`XP`/`Conditions`/`Consequences` folded into `description`; `ingredient`/`ingredientBonus: null` | N/A |
| Bullet-format spell (not a table row) | `Shadowblood` | Normal spell shape; `range`/`target: null` | N/A |
| Shadowblood's talent gap | `Lesser Magic` talent's 8-variant story-5 list | `lesser-magic-shadowblood` added, `sourceBook: "NDM"` | N/A |
| No schema family | Magic Items (`Algrund's Orrery`, etc.) | Not ingested | Logged as deferred work |
| No lore to attach to | `Magic Sidebars`' two Horror spells | Not ingested | Logged as deferred work |
| Mixed-provenance file, gap found and fixed | `Magic.md`'s two inline regions | Resolves via `provenance.resolve_book` after the source fix, zero code change | A resolution failure here would be a real regression |
| Cross-file text dedup | The 17-line Duration/Range + Speak Arcane Language overlap | Collapsed once, count reported | N/A |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1.4 and `lore.seed.schema.json`/`spell.seed.schema.json`'s `$defs` before writing anything** — every field is already fully specified there; nothing here needs a schema change.

**Reuse, unedited:** `pipe_tables.extract_pipe_table` (every spell table, 4- or 6-column, is a plain pipe table); `provenance.resolve_book` (verify-only, per Intent); `registry.Ask`/`SlugRegistry.assign_all`; `assertions.slugify`; `manifest.assert_counts`; `parsers.career.build_skill_option` (a `loreSkill`'s `skillLink` shape is identical to a `skillOption`'s — reuse the same builder, don't reimplement the `Name (Spec)` parenthetical split).

**New in `tools/ingest/`:**
- `parsers/magic.py` — `read_lines`; a tier/lore heading walker that yields `(name, type, is_npc_only, lore_skill_raw, spell_rows_raw)` per lore, handling the "no sub-heading" `Lesser Magic` case and the tier-level-marker `Dark Lores` case uniformly; a plain-spell-table builder (4- or 6-column, `range`/`duration` populated only when the columns exist); a ritual-block builder (the bullet grammar, folding non-schema fields into `description`); the one-off `Shadowblood` bullet-block builder; the Magic.md/Vampire Rules.md dedup pass (normalise-and-collapse on text, matched by heading name, reporting the collapse count); `build(...)`.
- `talent.py` change — add `lesser-magic-shadowblood` to the existing Lesser Magic expansion list (one line).

**`ingest.py` changes:** wire `lore`, `spell` into the parser list and validation/manifest-count loop.

## Tasks & Acceptance

**Execution:**
- [ ] Fix `Sources/Magic.md` — insert the two `**Source:**` marker lines (OWB, NDM) — done, verified all key headings resolve correctly
- [ ] Fix `ingestion.md` §2.14's table row for `Magic.md` — done
- [ ] `tools/ingest/parsers/magic.py` — tier/lore walker, `IsNpcOnly` nearest-marker scan, `loreSkill` extraction, plain and NDM (6-column) spell tables, the ritual bullet-block builder, the `Shadowblood` bullet-block builder, the cross-file dedup pass, `build`
- [ ] `tools/ingest/parsers/talent.py` — add the `lesser-magic-shadowblood` variant
- [ ] `tools/ingest/ingest.py` — wire `lore`, `spell`
- [ ] `data/seed/lore.seed.json`, `spell.seed.json` — committed
- [ ] `data/manifest/manifest.json` — `lore`/`spell` live counts (WFRPCore, OWB for Lore of Spirits, NDM for the Lore of Nagash + its spells + Shadowblood + 5 rituals)
- [ ] `data/slugs/registry.json` — new slug assignments
- [ ] `tools/ingest/tests/` — golden-file test per family; the Petty-variant-type-not-parenthetical case; the Dark-Lores-tier-marker-covers-both-sub-lores case; the `loreSkill` present/absent cases; the NDM 6-column spell table case; the ritual non-schema-field-folding case; the `Shadowblood` case (spell shape and its new talent row); the dedup-count case
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` — log the `Magic Items` schema gap and the `Controlling Summoned Undead`/Horror-spells exclusions, citing this spec

**Acceptance Criteria:**
- Given the committed batch, when `python tools/ingest/ingest.py` runs, then `lore.seed.json` and `spell.seed.json` validate against their schemas, and `talent.seed.json` gains the one new `lesser-magic-shadowblood` row.
- Given the real corpus, when `lore` is built, then `Petty Magic (Arcane)`/`(Divine)`/`(Hedge)` are all `type: "Petty"`, and `The Lore of Spirits` is `type: "Divine"`, `sourceBook: "OWB"`.
- Given the real corpus, when `IsNpcOnly` is asserted, then `Lore of Chaos`, `Lore of Necromancy`, `Lore of Spirits`, and `Lore of Nagash` all resolve `true`.
- Given `Shadowblood`, when parsed, then it validates as a normal `spell` row against `lesser-magic`, and `lesser-magic-shadowblood` exists in `talent.seed.json`.
- Given the full suite, when run, then story 2-5's existing tests stay green alongside this story's new ones.

## Design Notes

**Why `Lore.type` needed a decision rather than an obvious answer.** A closed enum reads as a place nothing new can go, but this project's actual rule (`common.schema.json`: "a new sourcebook adds data, not a schema edit") only holds if every *variant within* a type is free to grow while the six type *names themselves* stay fixed. `The Lore of Spirits` proves the pattern works exactly as designed — a new book (OWB) added a tenth `Divine` lore with zero schema change — while `Petty Magic`'s naming trap proves the opposite failure mode is real and nearby: a sub-variant's own label can coincide with an unrelated type name closely enough to tempt exactly the wrong parse.

**Why Shadowblood's talent gap gets fixed here instead of only logged.** Story 5's own spec already named the risk explicitly ("a future book adding a lore is a data edit to this list") and decided not to reach into `Magic.md` to pre-empt it — a deliberate, correct call at the time, since `Magic.md` was story 6's territory. Now that story 6 is reading `Magic.md` anyway and the gap sits directly in its path, leaving it as a dangling cross-story TODO would cost a second full read of the same file later for one line of fix; fixing it here costs nothing extra and closes the loop story 5 explicitly left open.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, `lore.seed.json` and `spell.seed.json` written, `talent.seed.json` updated
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run --with jsonschema --with referencing tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: story 2-5's existing count + this story's new tests, all pass

## Suggested Review Order

**Start here — the two resolved design questions**
- `Lore.type`'s Petty-variant naming trap and how the parser avoids it.
- `The Lore of Spirits` typed `Divine`, sourced `OWB`.

**The one source fix**
- `Sources/Magic.md`'s two new `**Source:**` markers — confirm `provenance.resolve_book` needed zero code changes, the same way story 4 verified it for `Creature Careers.md`.

**The two grammar outliers**
- The ritual bullet-block builder and its non-schema-field folding into `description`.
- `Shadowblood`'s bullet-format-but-otherwise-normal spell shape, and the one-line fix to story 5's `talent.py`.

**Where the design claims get enforced**
- The `IsNpcOnly` nearest-marker scan covering both the tier-level (`Dark Lores`) and lore-level (`Lore of Spirits`, `Lore of Nagash`) marker placements uniformly.
- The dedup pass's reported collapse count.

**Deferred, not built here**
- `Magic Items` (no schema family — a new-content-type gap, not a story-6 decision).
- `Controlling Summoned Undead`, the two unowned Horror spells.

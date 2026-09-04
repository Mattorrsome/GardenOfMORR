---
title: 'Story 5 — Skill, talent and equipment parsers'
type: 'feature'
created: '2026-09-04'
status: 'ready'
baseline_commit: '15aa41d16b279452d4eddeb6d3fb3664045ad707'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/4-career-and-creature-career-parsers.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `Skill`, `Talent`, `Weapon`/`WeaponQuality`, `Armour`, `Trapping` (story 1c's five schemas) have no parser. `stories.yaml` scopes story 5 as skills, talents, weapons, weapon qualities, armour and trappings, "including the flags downstream depends on" — `IsGrouped`, `IsTrait`, `HasUnextractedRules`, `DamageFormula`-as-written.

**Approach:** Two source files, two parser modules. `parsers/skill.py` and `parsers/talent.py` read `Character Rules Summary.md`'s `## Skills & Talents` section (single-book, WFRPCore, plus two small NDM/OWB talent additions later in the same file). `parsers/equipment.py` reads `Equipment.md` — majority WFRPCore with two inline OWB/NDM sections already using the corpus's standard `**Source:**` marker grammar (verified directly: no provenance fix needed here, unlike `Creature Careers.md`'s story 4 gap) — and builds all four equipment families from it, since they share one file, one provenance scheme, and overlapping helpers (cost-as-string, availability-as-string).

**Two real-corpus findings carried over from story 4's precedent, confirmed again here:** first, `Talent` has no `IsGrouped` equivalent (data-model.md §1.1 never gave it one), and the corpus proves why it can't: six catalog entries — `Arcane Lore`, `Dark Lore`, `Divine Lore`, `Lesser Magic`, `Petty Magic`, `Specialist Weapon Group` — each say outright "it is not one talent, but many," naming a "most common ... are: ..." list. Each is **one printed entry, many actual `Talent` rows**, one per named variant, all sharing the entry's single description verbatim. Second, `Skill.IsGrouped` has no explicit source-book marker (unlike `Lore.IsNpcOnly`'s `**NPC / Monster only.**` notice) — it is derived from **story 4's own committed output**: any `skillSlug` already linked from a real `career`/`creature_career` `skillOption` with a non-null `specialisation` proves that skill takes one. Real usage, not prose-pattern guessing.

**Decided with the human:** a handful of printed values don't fit a frozen schema's non-nullable field — `weapon.damageFormula` (Lasso, Net print `n/a`, no schema shape for "deals no damage"), `armour.availability` (Chaos Armour is prose-granted, never sold, no rung printed), and `*.encumbrance` (`Delicacy` prints `varies`; four Transportation vehicles print `—`). **These ~7 rows are deferred, not ingested, and not a reason to touch the frozen schemas.** See Boundaries and DW logging in Tasks.

## Boundaries & Constraints

**Always:**
- **`Trade`'s `characteristic` is a documented placeholder, not an authoritative value — the real per-specialization characteristic lives in a new hand-maintained mapping, `data/mappings/trade_characteristics.json`.** Unlike `Academic Knowledge`/`Common Knowledge`/`Speak Language` (one fixed characteristic, varying specialisation only), `Trade` varies on *both* axes at once — Gunsmith is Ag, Smith is S, Apothecary is Int — and `Skill.characteristic` has no way to hold a per-specialisation value. Picking one "typical" characteristic for the `Trade` row would be wrong for most specialisations, not merely approximate, so the row's `characteristic` is a schema-legal placeholder (`Int`, the plurality value among the seven printed trades) documented as such, and `data/mappings/trade_characteristics.json` — `{ "Apothecary": "Int", "Armourer": "S", "Artist": "Ag", "Cook": "Int", "Gunsmith": "Ag", "Smith": "S", "Weaponsmith": "S" }`, the same "small hand-maintained mapping, checked in, reviewed once" technique `ingestion.md` §2.10 already sanctions for hit-location assignment — is the real, extensible source a later story's rules engine must consult for a specific `Trade (X)` test. A future sourcebook's new trade is a one-line addition to this file, never a reason to touch `Skill`'s or `skillOption`'s frozen schema. Log the mapping's existence and its consumer obligation as deferred work (Tasks) so the rules-engine story does not silently read `Skill.characteristic` for a `Trade` row and get it wrong.
- **`IsGrouped` is computed from story 4's committed seed data, never from prose.** Load `data/seed/career.seed.json` and `data/seed/creature_career.seed.json`; collect every `skillSlug` that appears in any `skillOptions` entry with `specialisation != null`; a skill's `isGrouped` is `true` iff its own slug is in that set. This is real usage across 122 careers, not a hand-maintained list — and it is why `career`/`creature_career` must already exist (story 4 before story 5, `stories.yaml`'s own execution order).
- **A multi-variant talent expands to one row per named variant, sharing the catalog entry's description verbatim.** `Arcane Lore` → 8 rows (Beasts, Death, Fire, the Heavens, Life, Light, Metal, Shadow); `Dark Lore` → 2 (Chaos, Necromancy); `Divine Lore` → 9 (Manann, Morr, Myrmidia, Ranald, Sigmar, Shallya, Taal/Rhya, Ulric, Verena); `Lesser Magic` → 8 (Aethyric Armour, Blessed Weapon, Dispel, Magic Alarm, Magic Lock, Move, Silence, Skywalk); `Petty Magic` → 3 (Arcane, Divine, Hedge); `Specialist Weapon Group` → 12 (Cavalry, Crossbow, Engineer, Entangling, Fencing, Flail, Gunpowder, Longbow, Parrying, Sling, Throwing, Two-handed). Every name is verbatim from the catalog entry's own "most common ... are" sentence (`Character Rules Summary.md`, verified per-entry) — never reached into `Magic.md` (story 6's territory) for a fuller list, even though `Dark Lore`'s own text admits "future supplements will detail additional Dark Lores." A future book adding a lore is a data edit to this list, exactly like a career's exit set.
- **`HasUnextractedRules` is set by the exact phrase `as detailed in Chapter 9`**, matched against two talents only — `Frightening` and `Terrifying` — and **must resolve to the empty set**: `Fear, Terror and Insanity.md` (story 3) closed the Chapter IX gap, so the flag clears itself with no hardcoded exception list. Assert the empty set explicitly; a non-empty result is a real regression, not a thing to allowlist. (`Fearless`'s Chapter 9 mention does not match — it lacks "as detailed in.")
- **`IsTrait` is `true` for exactly the five talents under `### WFRP: Old World Bestiary (OWB) New Talents`** (Daemonic Aura, Ethereal, Scales, Unstoppable Blows, Will of Iron) — "all new talents introduced in Old World Bestiary are traits" (`Vampire Rules.md`, data-model.md §1.1) — and `false` for every other talent in this batch, including NDM's one addition (`Focussed Strike`, under `### Night's Dark Masters (NDM) New Talent`), which carries no such blanket rule.
- **`MaxTimes` is `null` for every talent in this batch** — verified: no talent description in the corpus states a printed limit ("may be taken N times" or equivalent). Do not invent a cap; this is the schema's own stated default, confirmed empty here rather than assumed.
- **`DamageFormula` is stored exactly as printed**, in whichever of the two schema-legal shapes the row uses (SB-relative or flat integer) — never pre-computed, never defaulted.
- **`Spear` and `Improvised` each print two table rows — one melee (Table 5-4), one missile (Table 5-5) — with genuinely different stats** (different `Enc`; `Improvised`'s melee/missile rows differ 35 vs. 10). Two `weapon` rows, slugs disambiguated by class (`spear-melee`/`spear-missile`, `improvised-melee`/`improvised-missile`), `name` stays the printed `"Spear"`/`"Improvised"` verbatim on both — two distinct entities that happen to share a display name, not a slug collision to resolve through AD-4 precedence (that mechanism is for two *books* naming the same thing, not one book printing a dual-purpose item twice).
- **`twoHanded` comes from a trailing `\*` (or bare `*`) on the table's `Name` cell**, stripped before the name is stored or slugified — the two tables' footnotes ("Requires two hands to wield") share the same marker convention Table 6-3's `+1..+10` grid and Vampire Rules' footnote asterisks already established.
- **`groupName` is the table's own `Group` column, verbatim** — `Ordinary` for weapons needing no talent, or one of the twelve named Specialist Weapon Group values. These twelve independently cross-validate against the `Specialist Weapon Group` catalog entry's own twelve-name list (Boundaries above) — the same set, two printings, no drift found.
- **A weapon's `qualities` column is a comma-separated list of `weapon_quality` names against the fourteen-entry catalog** (`#### Weapon Qualities`: Armour Piercing, Balanced, Defensive, Experimental, Fast, Impact, Precise, Pummelling, Shrapnel, Slow, Snare, **Special**, Tiring, Unreliable) — `None` (the literal cell text) means `[]`; `Special` is a real quality ("See the weapon description for additional rules"), never a null-marker.
- **Only `Table 5-6: Advanced Armour` becomes `armour` rows.** The four-row `#### Basic Armour` table (`No Armour`/`Light`/`Medium`/`Heavy`, no cost/encumbrance/availability) is an abstract GM-facing tier summary, not itemized equipment — it has no columns the schema needs and is not ingested. `armour.type` is derived from which of Table 5-6's three category-divider rows (`**Leather**`, `**Chain**`, `**Plate**`) a piece falls under, mapped via `#### Basic Armour`'s own stated correspondence (Light=leather, Medium=mail/chain, Heavy=plate) — never re-derived from the piece's own AP value. `locationsCovered: "All"` expands to all four schema locations.
- **`trapping.category` is the section's own heading** (`Clothing`, `Food & Drink`, `Carrying Equipment`, `Lighting`, …, one per `#### Table 5-N: <Heading>`) — verbatim, not enumerated (schema comment: "a sourcebook adding a category stays a data edit").
- **`Services` (`Table 5-16`/`5-17`/`5-18`) is out of scope for `trapping`.** No `Enc` column on any of the three tables — a service is not a carried item, and forcing one through the schema would invent an encumbrance the book never prints.
- **`cost` is the table cell's own text, verbatim, whatever shape it takes** — `"1 gc"`, `"18 p / 3 s"`, `"1-3 p"`, `"10+ s"`, `"1,000 gc"` are all legal as-is (the schema's `cost` field is a free string); `null` only where the cell is literally `—`.
- **`Equipment.md`'s two inline sections already use the corpus-standard `**Source:**` marker** (`**Source:** (OWB) Old World Bestiary`, `**Source:** (NDM) Night's Dark Masters`) — `provenance.resolve_book` needs zero changes here, unlike `Creature Careers.md`'s story 4 gap. Verify this at implementation time the same way story 4 did (a direct resolution smoke test against the real file), but no source edit is expected.
- **Deferred, not ingested (decided with the human — see Intent):** `Lasso` and `Net` (`weapon`, `n/a` damage), `Chaos Armour` (`armour`, no printed availability), `Delicacy` (`trapping`, `varies` encumbrance), and the four Transportation vehicles printing a dash `Enc` (`Boat, River`; `Cart`; `Coach`; `Wagon`). Every other row in each table ingests normally. Log each with its exact anchor as deferred work (Tasks).
- **NDM's "Silvered and Blessed Weapons" section is a rule, not a row** — a crafting mechanic applied to *existing* weapons (silver-plating, blessing), matching no field on `Weapon`, `WeaponQuality`, or any other family. Not ingested; logged as deferred work, same posture as DW-11's no-roll reference grids.
- **Every parser family gets a golden-file test** (story 2-4's rig).

**Ask First:**
- Any additional multi-variant talent pattern beyond the six named above, or any additional weapon/armour/trapping name collision beyond `Spear`/`Improvised`, found only once real parsing is underway.
- Any change to `skill.seed.schema.json`, `talent.seed.schema.json`, `weapon.seed.schema.json`, `weapon_quality.seed.schema.json`, `armour.seed.schema.json`, or `trapping.seed.schema.json` (all six committed, story 1c) — the deferred-rows decision above exists specifically so this does not come up for the seven known cases.

**Never:** resolving a `career`/`creature_career` row's `skillSlug`/talent-slug/`trappingSlug` candidates against these newly-real rows (that belongs to whichever story next re-runs `career`/`creature_career`'s cross-family check, or `build-rulesdb`, per DW-14); `Lore`/`Spell` (story 6); `StatBlock` (story 7); the `Services` tables; `Silvered and Blessed Weapons`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Ungrouped basic skill | `Perception (Intelligence)` | `characteristic: "Int"`, `type: "Basic"`, `isGrouped: false` | N/A |
| Grouped advanced skill | `Academic Knowledge (Intelligence)` | `isGrouped: true` (proven by real `career.seed.json` usage, e.g. `academic-knowledge` with a specialisation) | N/A |
| A skill never printed with a specialisation anywhere in story 4's output | (none found; hypothetical) | `isGrouped: false` | N/A |
| Trade's characteristic varies per specialisation | `Trade (Varies)` | `characteristic: "Int"` (documented placeholder) on the `Skill` row; real values in `data/mappings/trade_characteristics.json` | N/A |
| Multi-variant talent | `Petty Magic` catalog entry | 3 `talent` rows: `petty-magic-arcane`, `petty-magic-divine`, `petty-magic-hedge`, same description | N/A |
| `HasUnextractedRules` phrase match | `Frightening`, `Terrifying` | Flag set at extraction time | Post-parse assertion fails the ingest if the resolved set is non-empty |
| A talent that mentions Chapter 9 without the exact phrase | `Fearless` | `hasUnextractedRules: false` | N/A |
| OWB new talent | `Daemonic Aura` | `isTrait: true`, `sourceBook: "OWB"` | N/A |
| NDM new talent | `Focussed Strike` | `isTrait: false`, `sourceBook: "NDM"` | N/A |
| Dual-class weapon name | `Spear` (Table 5-4 and 5-5) | Two rows: `spear-melee` (Melee, no range), `spear-missile` (Missile, range `8/—`) | N/A |
| Two-handed marker | `Great Weapon\*` | `twoHanded: true`, name stored as `"Great Weapon"` | N/A |
| Weapon quality `None` | Dagger's `Qualities` cell | `qualities: []` | N/A |
| Weapon quality `Special` | Shield's `Qualities` cell | `qualities: ["special"]` | N/A |
| Armour type from divider row | `Mail Shirt` under `**Chain**` | `type: "Medium"` | N/A |
| Armour `All` locations | `Full Plate Armour` | `locationsCovered: ["Head","Arms","Body","Legs"]` | N/A |
| Trapping category | `Robes` under `#### Table 5-7: Clothing` | `category: "Clothing"` | N/A |
| Cost with embedded comma | `Ship`, `12,000 gc` | `cost: "12,000 gc"` (verbatim, not parsed) | N/A |
| Cost dash | `Improvised` weapon | `cost: null` | N/A |
| Deferred: no-damage weapon | `Lasso`, `Net` | Not ingested this story | Logged as deferred work, named anchors |
| Deferred: no availability | `Chaos Armour` | Not ingested this story | Logged as deferred work |
| Deferred: varying/absent encumbrance | `Delicacy`; `Boat, River`/`Cart`/`Coach`/`Wagon` | Not ingested this story | Logged as deferred work |
| Out of scope | `Services` tables (5-16/5-17/5-18) | No rows | N/A |
| Out of scope | `Silvered and Blessed Weapons` (NDM) | No rows | Logged as deferred work |
| Mixed-provenance file, already-correct markers | `Equipment.md`'s inline `**Source:** (OWB)`/`(NDM)` | Resolves via existing `provenance.resolve_book`, zero code change | A resolution failure here is a real regression, not expected |

</frozen-after-approval>

## Code Map

**Read `data-model.md` §1.1 and §1.3, plus `skill.seed.schema.json`/`talent.seed.schema.json`/`weapon.seed.schema.json`/`weapon_quality.seed.schema.json`/`armour.seed.schema.json`/`trapping.seed.schema.json` before writing anything** — every field is already fully specified there; nothing here needs a schema change (the deferred-rows decision exists specifically to keep it that way).

**Reuse, unedited:** `pipe_tables.extract_pipe_table` (every table in this story is a plain pipe table — Table 4-2/4-3 aren't even needed, since Basic/Advanced skill *type* comes from the `#### Basic Skills`/`#### Advanced Skills` heading the catalog entries sit under, not from the separate name-only tables); `provenance.resolve_book` (verify-only, per Boundaries); `registry.Ask`/`SlugRegistry.assign_all`; `assertions.slugify`; `manifest.assert_counts`.

**New in `tools/ingest/`:**
- `parsers/skill.py` — `read_lines`, an extractor for `**Name (Characteristic):** description` paragraphs under `#### Basic Skills`/`#### Advanced Skills` (characteristic full-word → abbreviation map: Weapon Skill→WS, Ballistic Skill→BS, Strength→S, Toughness→T, Agility→Ag, Intelligence→Int, Will Power→WP, Fellowship→Fel; `Trade (Varies)` is the one skill with no single characteristic — confirm its handling before writing the extractor, since `characteristic` is required and non-null), `compute_grouped_slugs(career_rows, creature_career_rows) -> set[str]` reading story 4's committed seed JSON, `build(...)`.
- `parsers/talent.py` — `read_lines`, a `**Name**\ndescription` paragraph splitter (blank-line-terminated, not the insanity/em-dash grammar), the six-entry multi-variant expansion table (name → catalog entry → variant list, each hand-verified against the real text per Boundaries), the `HasUnextractedRules` phrase match plus its empty-set assertion, the five-name OWB-trait set, `build(...)`.
- `parsers/equipment.py` — `read_lines`; `build_weapons` (Table 5-4/5-5, the two-handed-marker strip, the Spear/Improvised dual-row handling, quality-list resolution against the qualities catalog); `build_weapon_qualities` (the fourteen-entry `**Name** — description` catalog); `build_armour` (Table 5-6 only, the Leather/Chain/Plate divider-row → type map, `All`-location expansion); `build_trappings` (every remaining `#### Table 5-N: <Heading>` except Services, category = heading); a shared `_cost(cell) -> str | None` (`—` → `null`, else verbatim) and `_availability(cell) -> str` helper.

**`ingest.py` changes:** wire `skill`, `talent`, `weapon`, `weapon_quality`, `armour`, `trapping` into the parser list and validation/manifest-count loop; add the `HasUnextractedRules`-empty-set assertion to the post-parse block.

## Tasks & Acceptance

**Execution:**
- [ ] `tools/ingest/parsers/skill.py` — extraction, characteristic mapping, `isGrouped` from story 4 data, `build`
- [ ] `data/mappings/trade_characteristics.json` — the seven printed trades' real per-specialisation characteristics, hand-authored
- [ ] `tools/ingest/parsers/talent.py` — extraction, the six multi-variant expansions, `HasUnextractedRules`, `IsTrait`, `build`
- [ ] `tools/ingest/parsers/equipment.py` — the four builders plus shared cost/availability helpers
- [ ] `tools/ingest/ingest.py` — wire all six families; the `HasUnextractedRules` empty-set assertion
- [ ] `data/seed/skill.seed.json`, `talent.seed.json`, `weapon.seed.json`, `weapon_quality.seed.json`, `armour.seed.json`, `trapping.seed.json` — committed
- [ ] `data/manifest/manifest.json` — six new family rows, WFRPCore/OWB/NDM live counts
- [ ] `data/slugs/registry.json` — new slug assignments across all six families
- [ ] `tools/ingest/tests/` — golden-file test per family; the multi-variant expansion cases (at least `Petty Magic` and `Specialist Weapon Group`); the `HasUnextractedRules` empty-set case; the OWB-trait/NDM-non-trait case; the Spear/Improvised dual-row case; the quality `None`/`Special` cases; the armour type-from-divider-row case; the deferred-row exclusions (assert they do NOT appear in the seed output)
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` — log the seven deferred rows (exact anchors), the `Silvered and Blessed Weapons` gap, and the `Trade` characteristic placeholder + `trade_characteristics.json` consumer obligation, citing this spec

**Acceptance Criteria:**
- Given the committed batch, when `python tools/ingest/ingest.py` runs, then all six new seed files validate against their schemas.
- Given the real corpus, when `talent` is built, then `HasUnextractedRules` is `true` for exactly `Frightening` and `Terrifying`, and the post-parse assertion confirms the set is otherwise empty.
- Given the real corpus, when `skill` is built, then every `skillSlug` story 4 ever linked with a non-null specialisation has `isGrouped: true`.
- Given `Lasso`, `Net`, `Chaos Armour`, `Delicacy`, and the four dash-`Enc` vehicles, when the ingest runs, then none of them appear in any seed file.
- Given the full suite, when run, then story 2-4's existing tests stay green alongside this story's new ones.

## Design Notes

**Why the multi-variant talent list is hand-verified per entry rather than derived from a shared regex.** Six catalog entries share the sentence shape "it is not one talent, but many... the most common ... are: ..." closely enough to tempt one generic extractor, but each entry's list has different internal punctuation (an Oxford comma before "and," a trailing "the" on "the Heavens") and a different accurate count (2 through 12) — a shared regex tuned against one entry silently mis-splits another. Verified per name against the real text is the same posture story 3 took for its five table shapes: proven once per shape, not guessed generically.

**Why `IsGrouped` reads story 4's output instead of a phrase match.** `Lore.IsNpcOnly` has an explicit `**NPC / Monster only.**` marker to match; no comparable marker exists for a grouped skill — the catalog just lists examples in its own description prose, which is not a reliable machine signal (many ungrouped skills' descriptions also mention example uses). Story 4 already parsed every real specialisation the corpus assigns to every skill across 113 careers and 9 creature careers; that is strictly better ground truth than re-deriving the same fact from prose a second, less reliable way.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- expected: exit 0, all six new seed files written
- `uv run tools/ingest/ingest.py --check` -- expected: `no diff`
- `uv run --with jsonschema --with referencing tools/contracts/validate_contracts.py` -- expected: unchanged, exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- expected: story 2-4's existing count + this story's new tests, all pass

## Suggested Review Order

**Start here — the two derivations that reuse rather than guess**
- `skill.py`'s `IsGrouped` computed from story 4's real seed data.
- `talent.py`'s six multi-variant expansions, each cited against the real catalog sentence.

**The two-file split and its one cross-check**
- `equipment.py`'s provenance smoke test against `Equipment.md`'s two inline `**Source:**` markers — confirm zero `provenance.py` changes were needed, the way story 4 verified for `Creature Careers.md` after its fix.
- `Specialist Weapon Group`'s twelve names cross-checked against `groupName`'s own twelve values in Table 5-4/5-5.

**Where a real printed value doesn't fit the frozen schema**
- The seven deferred rows and their exact anchors, and the assertion that none of them silently made it into a seed file.

**Deferred, not built here**
- `DW-14` (skill/talent/trapping cross-family resolution, from story 4) becomes checkable once this story lands — note whether it was.
- The seven deferred rows and `Silvered and Blessed Weapons`, newly logged here.

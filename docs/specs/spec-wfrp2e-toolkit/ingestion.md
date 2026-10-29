# Ingestion — Corpus, Pipeline, and Gaps

```
markdown (source of truth) → python parsers → /data/seed/*.json (committed) → rules.sqlite (artifact)
```

`/tools/ingest`, Python. One parser module per file family; all emit JSON into `/data/seed`, which is **committed** — a data change becomes a reviewable diff. A parser regression shows up in `git diff` as 400 changed careers, not as a mystery at runtime. A separate build step loads the seed into `rules.sqlite`.

Each parser has **golden-file tests**: a fixed input excerpt and a checked-in expected JSON output.

**A JSON Schema owns the wire format.** `/data/schema/` holds one schema per seed file type. Python validates its output *before writing*; the C# loader validates its input *before loading*. Neither language's types are the contract — otherwise a field renamed in Python surfaces as a null in C# at load time, which is a break discovered in the language that did not make the mistake. The same directory holds one schema per version of the character and encounter documents; a migration's `v(n)` shape *is* its schema file, and a new version is a new file rather than an edit to an existing one.

**Margins are baked here, not at runtime.** The build computes every corpus stat block's slaughter margin and writes it into the artifact, and the 80%-within-one-step calibration runs as a **build gate** — if it regresses, the build fails and no artifact ships. See `rules-engine.md` §5.

---

## 1. Source data inventory

The repository already contains the extracted rulebook Markdown. It is the input to the pipeline and the source of truth for content. All counts are reproducible with `grep -c`.

| File | Records | Structure |
|---|---|---|
| `Careers List Core.md` | **113 careers** (60 basic, 53 advanced) | `### NAME`, `**Description:**`, `Main: … \| Secondary: …`, `**Skills:**`, `**Talents:**`, `**Trappings:**`, `**Career Entries:**`, `**Career Exits:**`. All 113 carry the advance-scheme line. |
| `Bestiary Creature Descriptions.md` | **50 creature sections / 73 stat blocks** | Prose, two pipe stat tables, then `**Skills / Talents / Special Rules / Armour / Armour Points / Weapons / Slaughter Margin / Source / Faction:**`. Also carries `Table 2-1: Expanded Chaos Mutations` (line 61 ff.) and the Slaughter Margin definition + Johann Schmidt benchmark (line 2604 ff.). |
| `Common NPCs.md` | **11 NPCs** | Same stat-block grammar; tagged `Source: WFRPCore`, `Faction: Common, NPC`. |
| `Common Animals.md` | **12 entries** (4 with margins) | Same grammar; `Faction: Common, Animal`. |
| `Mounts.md` | **8 entries** (8 with margins) | Same grammar. |
| `Creature Careers.md` | **9 creature careers** | Advance scheme as `+X` delta pipe tables plus skills/talents/trappings/exits. |
| `Character Rules Summary.md` | Characteristics, racial features, **Tables 2-1…2-5**, **Table 3-1 (XP costs)**, Table 4-1 difficulty, basic + advanced skill descriptions, **full talent descriptions**, NDM/OWB talent additions | Pipe tables + `**Name (Characteristic):** text` blocks |
| `Equipment.md` | Encumbrance, coinage, availability, craftsmanship, weapon qualities, **Tables 5-4 / 5-5** (melee/missile), armour, clothing, food, general equipment, transport, services, special equipment; plus **Chaos Armour (OWB)** and **Silvered and Blessed Weapons (NDM)** | Pipe tables + `**Term** — text` blocks. **The only mixed-provenance file.** |
| `Magic.md` | Winds table, casting rules, **196 spell rows** across Petty (Arcane/Divine/Hedge), Lesser, 8 Arcane Lores, Dark Lores, 9 Divine Lores, the Lore of Spirits; plus Ritual Magic, Magic Items, Chapter VIII Religion, the NDM necromancy material and the Lore of Nagash | Per-lore pipe table (`Spell \| CN \| Casting Time \| Ingredient`) followed by `**Spell** — description` blocks |
| `Vampire Rules.md` | **Entirely NDM** — Ch. VII: **Tables 7-1…7-9**, randomisation + customisation methods, Blood Gifts, vampire careers, weaknesses, insanity, the Black Art, Greater Necromancy | Pipe tables + description blocks |
| `Combat.md` | WFRP Ch. VI — combat sequence, initiative, surprise, actions, movement (**Table 6-1**), attack resolution, dodge/parry, two-weapon fighting, ranged, difficulty (**Table 6-2**), Ulric's Fury, unarmed, grappling, damage & healing, **Critical Hits (Table 6-3)** and **Critical Effects by location (6-4 Arm, 6-5 Leg, 6-6 Head, 6-7 Body)**, permanent effects, Sudden Death, Fate & Fortune | Prose rules + roll-range pipe tables + worked examples |
| `Fear, Terror and Insanity.md` | WFRP Ch. IX mechanical subsystems — retesting, **Fear and Terror Tests**, Fate Point procedures, Insanity Point acquisition and the 6-IP breaking point, **Table 9-1: Insanities** (20 disorders) with full descriptions, the Host of Fiends daemon-aspect table, insanity cures with **Tables 9-2 / 9-3 / 9-4**, and XP award guidance with **Table 9-5** | Prose rules + two-column paired roll table + roll-range pipe tables + `**Name** — text` blocks |
| `Monster Optional Hit Location Tables.md` | **Tables AP-1…AP-7** — six hit-location tables + wing critical effects. `AP-1` is explicitly the standard biped table `Combat.md` refers to | Roll-range pipe tables |

**85 stat blocks carry a printed Slaughter Margin.** This is the calibration and regression set.

**One non-content source.** `WFRP 2nd Edition - Core Rulebook extract.pdf` (3 pages: TOC p.2, Ch. I p.9, Ch. XI p.231) is **not** ingest input — it carries no records the Markdown does not already have. It is the visual reference behind `Style.md`. The PDF has zero embedded fonts; every page is a flattened raster (51 DCTDecode JPEG layers), so colours are pixel-measured and typefaces identified visually, not read from font metadata. **Neither the PDF nor any image extracted from it ships** — the border art and creature woodcuts are Games Workshop IP.

---

## 2. Fixes the pipeline must apply

**2.1 — Career section heading typo. ✅ Fixed in source.** `Careers List Core.md:616` read `## Advance Careers`; corrected to `## Advanced Careers`. The parser splits on that heading — 60 basic before it, 53 advanced after — and asserts both counts, so a regression fails the ingest rather than silently producing zero advanced careers.

**2.2 — Choice groups.** Split career skill/talent/trapping lists on `,` at the top level, then on ` or ` within each item, preserving parenthesised specialisations. `Academic Knowledge (History) or Gossip` is one group of two options, not two groups.

**2.3 — `Equipment.md` duplicate chapter. ✅ Fixed in source.** The file contained Chapter V twice (lines 1–966 and 967–1981) and the copies were not identical: the second included `Chaos Armour` and `Silvered and Blessed Weapons` the first lacked. A line-set comparison confirmed the first copy was a strict subset of the second (zero unique lines), so lines 1–966 were deleted. The file is now 1015 lines with exactly one `## Chapter V: Equipment` heading. The parser nonetheless asserts a single occurrence of each chapter heading, because a re-import from PDF could reintroduce the duplication.

**2.4 — Table code collision.** `Table 11-1: Chaos Mutations` was renamed `Table 2-1: Expanded Chaos Mutations` in `Bestiary Creature Descriptions.md` (line 61 and ~twenty other references). But `Table 2-1` already means *Characteristic Generation* in `Character Rules Summary.md`. And **two whole chapters collide**, because Night's Dark Masters and the core rulebook both have a Chapter VII:

| Code | In `Magic.md` (WFRPCore Ch. VII) | In `Vampire Rules.md` (NDM Ch. VII) |
|---|---|---|
| `7-1` | The Winds of Magic | Types of Vampires |
| `7-2` | Minor Chaos Manifestation | Vampire Characteristic Generation |
| `7-3` | Major Chaos Manifestation | Starting Wounds |
| `7-4` | Catastrophic Chaos Manifestation | Blood Gifts |
| `7-5` | The Wrath of the Gods | Summoned Creatures |
| `7-6` | Side Effect | Vampire's Curse |

Six numbers, twelve tables. Every prose reference is file-local and unambiguous to a reader, but a database keyed on `7-4` alone silently returns the wrong table half the time.

**Fix:** namespace every table code by source book — `OWB:2-1` vs `WFRPCore:2-1`, `NDM:7-4` vs `WFRPCore:7-4` — and keep the human-facing display name separate from the lookup key. **Never key a table by its bare number.** The parser derives the book prefix from the file's provenance header (§2.14), not from guesswork.

**The same collision exists for entity slugs, and is solved differently.** Table codes are namespaced because the book prints the number; entity slugs stay **bare and globally unique** because a character document references them and every extra qualifier is permanent noise. See §2.17.

**2.5 — Off-by-one in the two new tables.** As originally written:

- Race: `81–95: Dwarf` and `95-100: Wood Elf` **both claim 95**, and percentile dice read `01`–`00`, so there is no `100`. Corrected: `01-70` Human, `71-80` Halfling, `81-95` Dwarf, `96-00` Wood Elf.
- Sex: `0-50 male` — **there is no 0** on a d100. Corrected: `01-50` male, `51-00` female.
- `Wood Elf` **is** the elf of this game, and the character-generation tables are keyed to it. ✅ **Fixed in source:** the `Elf` column in Tables `2-1`, `2-2`, `2-3` and `2-5` is now `Wood Elf`, as is the four-playable-races prose above them (`Character Rules Summary.md` lines 53, 73, 94, 103, 139). `Speak Arcane Language`'s *Arcane Elf* is a language, not a race, and is deliberately untouched.

  Consequence: **there is no label-to-column-key mapping.** Every race's slug is its own table column key, so `Race` carries no `tableColumnKey` field and nothing derives one. Storing the general value alongside the specific one would be two owners of one fact — the drift the slug rule exists to prevent — and re-keying the tables removes the need for either.

  Known ceiling: this asserts the only elf in the game is a Wood Elf. A sourcebook adding a second elf race with no column of its own in Table 2-1 would reintroduce the mapping; nothing in the corpus does, so it is not built now.

The ingest validator asserts every random table's ranges are **contiguous, non-overlapping, and cover exactly `1..N`**. This class of bug is then caught for all future tables.

**2.6 — `Magic.md` tail structure. ✅ Fixed in source.** The NDM and OWB material appended after Chapter VIII had inconsistent heading levels. Three changes applied:

- The `### The Black Art` wrapper heading was removed and its five children promoted from `####` to `###`: `Duration and Range (NDM spell entry format)`, `Speak Arcane Language (High Nehekharan)`, `The Lore of Nagash`, `New Lesser Spell: Shadowblood`, `Controlling Summoned Undead`. No body content removed — only the wrapper heading.
- `The Lore of Spirits` was lifted out of `Magic Items`, promoted to top-level `## The Lore of Spirits`, and moved to sit with the other lores immediately before `## Ritual Magic`. Its attribution typo (`Old World Bestiary (OWD)`) corrected to `(OWB)`.
- NPC-only notices added (§2.8).

A sorted line-set comparison against the pre-edit file confirms the only differences are the eight changed heading lines and the three added notices — zero body content lost. Lore membership is now inferable from heading nesting, so the parser needs no special-case mapping here.

**2.7 — Special-rule cross-references.** Resolve `*Rule:* See X for rules.` against the canonical `SpecialRule` table. **An unresolved reference fails the ingest build.** Shipping a dangling pointer into the API violates the requirement that the JSON supply the rule, not the reference.

**2.8 — NPC-only lores. ✅ Marked in source.** `Magic.md` now carries an explicit notice under each of the three restricted lores:

```
> **NPC / Monster only.** The Dark Lores are not available to Player Characters.        (line 641)
> **NPC / Monster only.** The Lore of Spirits is not available to Player Characters.    (line 997)
> **NPC / Monster only.** The Lore of Nagash is not available to Player Characters.     (line 1260)
```

The parser detects the `**NPC / Monster only.**` marker and sets `Lore.IsNpcOnly = true`, rather than carrying a hard-coded list of lore names. A future sourcebook restricting a new lore needs only the same marker line. The parser additionally asserts at least these three lores are flagged, so losing a marker fails the ingest.

**2.9 — Mastery notation.** `Gossip +10%` in a stat block means the skill was taken twice. Parse the suffix into `Mastery ∈ {0, 10, 20}`; do not store it in the skill name.

**2.10 — Hit-location table assignment.** Assign each creature a `HitLocationTableCode` from `OWB:AP-1…AP-6` based on its form (biped / winged biped / quadruped / winged quadruped / …). Not present in the source data per creature; requires a small **hand-maintained mapping file** — ~50 entries, checked in, reviewed once.

**2.11 — `Table 9-1: Insanities` off-by-one. ✅ Fixed, regressed, fixed again — see §2.16.** The original `Insanity.md:32` (now `Fear, Terror and Insanity.md:89`, since §2.16 deleted `Insanity.md` and ported its content across) read `91-95 | Venomous Thoughts` and `95-100 | Wheel of Dread and Pleasure` — **both claimed 95**, and there is no `100`. Corrected to `96-00`. The contiguity assertion from §2.5 would have caught this automatically, which is the point of having written it — and is exactly what happened when a later source file reintroduced the identical defect.

The table is laid out in **paired columns** — `% Roll | Insanity | % Roll | Insanity` — so the parser reads two entries per row, not one. 20 disorders total.

**2.12 — Cross-book table references normalised. ✅ Fixed in source.**

**The rule: a table is cited by the number it carries in the file where it is defined.** A reference written from another book's numbering is stale and gets rewritten to the canonical one.

| Was | Now | Where |
|---|---|---|
| `Table 6-2: Critical Hits` | `Table 6-3: Critical Hits` | `Bestiary Creature Descriptions.md:2396` (Wight Blade) — `Combat.md` defines `6-2` as *Combat Difficulty* |
| `Table 11-1: Chaos Mutations` | `Table 2-1: Expanded Chaos Mutations` | `Magic.md:677, 713, 715` — the mutation table lives in `Bestiary Creature Descriptions.md:2550` |

`Magic.md:715` additionally carried the reference bare, as `(roll on Table 11-1)`. A bare `Table 2-1` would have been *worse* than the stale one. It was expanded to the full title. **Corollary rule: never cite a table by bare number across files — always number plus title.**

A sweep confirms every surviving bare citation (`Table 2-2`, `6-1`, `7-5`, `8-1`, …) points at a table defined in the *same file*, where the number alone is unambiguous. The parser resolves a bare reference within the file's own book first, and treats an unqualified cross-file bare reference as an **ingest failure**.

**One deliberate exception**: `Bestiary Creature Descriptions.md:2552` is the paragraph that *explains* the expanded table — "*In the core rulebook, Table 11-1: Chaos Mutations provides eleven different mutations… You can use this table in place of Table 11-1*". Rewriting that would destroy the sentence's meaning. The pipeline handles it with one row rather than an allowlist: register `WFRPCore:11-1` as a `RandomTable` **stub** with `SupersededBy = OWB:2-1` and no entries. The reference resolves, the supersession is queryable, and the assertion stays absolute — **every `Table N-M` reference in prose must resolve to a known table, or the build fails.**

This does not remove the need for §2.4 namespacing: the lookup key must still be book-namespaced or the two sets collide in the database.

**2.13 — Career `**Note:**` lines.** 17 careers carry one. Capture verbatim into `Career.Note`; do not attempt to parse the prose. Set `RequiresInsanity` for Flagellant (`Careers List Core.md:778`) and derive `RaceRestriction` from Table 2-5 rather than from the note text.

**2.14 — File-level provenance headers. ✅ Complete.** Book attribution drives both the source-book filter and the table namespacing, so the parser must never infer it. **Every file declares its book**, and every header covering tables states the namespace prefix those tables take.

| File | Book | Marker |
|---|---|---|
| `Careers List Core.md` | WFRPCore | Header |
| `Character Rules Summary.md` | WFRPCore, with NDM/OWB talent additions marked inline | Header |
| `Combat.md` | WFRPCore (Ch. VI) → `WFRPCore:6-x` | Header |
| `Fear, Terror and Insanity.md` | WFRPCore (Ch. IX) → `WFRPCore:9-x` | Header (added — §2.16) |
| `Magic.md` | WFRPCore (Ch. VII–VIII), with NDM and OWB regions marked inline | Header + two inline `**Source:**` markers (story 6 — the OWB/NDM regions originally carried only plain prose, "From Old World Bestiary (OWB):" and "The Following is from Night's Dark Masters (NDM)", the same gap `Creature Careers.md` had in story 4) |
| `Creature Careers.md` | **Mixed** — WFRPCore, *then* OWB, *then* NDM, each an inline section | In-body, line 10 default + two inline `**Source:**` markers (story 4) |
| `Equipment.md` | **Mixed** — WFRPCore (Ch. V), *except* `Chaos Armour` = OWB and `Silvered and Blessed Weapons` = NDM | Header + two inline `**Source:**` markers |
| `Vampire Rules.md` | **NDM, entire file** → `NDM:7-x` | Header |
| `Monster Optional Hit Location Tables.md` | **OWB** (Appendix III) → `OWB:AP-x` | Header |
| `Bestiary Creature Descriptions.md` | OWB — all 73 stat blocks tagged, uniformly | Per-entry |
| `Common NPCs.md`, `Common Animals.md`, `Mounts.md` | Per-entry `**Source:**` | Per-entry |

Two parser consequences:

- **A file header is a default, not an absolute.** Resolution order: nearest enclosing `**Source:**` marker → file header → fail.
- **Scan the first ~15 lines for the header, not just line 1.** `Creature Careers.md` carries its attribution at line 10.

**The ingest fails on any content with no resolvable book.** Content that cannot be attributed cannot be filtered, and unfilterable content defeats the feature.

**2.15 — `Vampire Rules.md` / `Magic.md` overlap.** NDM's "The Black Art" was split across both files and its preamble appears in each: the **Duration and Range** spell-entry-format block (7 duration terms, 4 range terms) and the **Speak Arcane Language (High Nehekharan)** paragraph — 17 identical content lines. The two files are otherwise complementary: `Magic.md` carries the Lore of Nagash, Shadowblood and Controlling Summoned Undead; `Vampire Rules.md` carries Table 7-8, Greater Necromancy and Table 7-9.

The duplication is harmless to a reader and fatal to an ingest that inserts both copies. The parser **deduplicates on normalised text**: identical rule text from the same book collapses to one row, and the ingest **reports how many duplicates it collapsed** so the number is watched rather than silently growing. No source edit — the preamble is legitimately useful in both places.

The Fate Point material is the opposite case and **must not collapse**: `Combat.md`'s "Fate and Fortune Points" defines Fortune Points and the daily renewable pool, while `Fear, Terror and Insanity.md`'s "Fate Points" gives the GM's spend and award procedure. They overlap in subject, not in text.

**2.16 — Chapter IX merge and its four range defects. ✅ Fixed in source.** `Fear, Terror and Insanity.md` was added, carrying the Chapter IX mechanical subsystems (see §1) and superseding `Insanity.md`, which proved to be a **strict subset** — the same 20 disorders with byte-identical descriptions, and nothing the new file lacks. Same situation as the `Equipment.md` duplicate chapter in §2.3, handled the same way: `Insanity.md` was deleted after porting its two unique contributions across.

Four percentile-range defects were corrected in the new file before the merge, all the same class as §2.5 and §2.11 — a range ending at `100`, which percentile dice cannot roll:

| Table | Was | Now |
|---|---|---|
| `WFRPCore:9-1` Insanities | `95-100` Wheel of Dread and Pleasure | `96-00` |
| Host of Fiends daemon aspect | `76-100` Aspect of Tzeentch | `76-00` |
| `WFRPCore:9-3` Botched Surgery | `81-100` We've Got a Bleeder! | `81-00` |
| `WFRPCore:9-4` Quack Medicine | `81-100` Medicinal Purge | `81-00` |

The first of these was a **regression**: `Insanity.md` had already been corrected to `96-00` under §2.11, and the newly extracted file reintroduced the identical `95-100` defect. The file also arrived with **no provenance header at all**, which §2.14 makes an outright ingest failure. Both were caught by assertions written before the file existed, on their first encounter with genuinely new source. **This is the argument for keeping the assertions absolute** — no allowlists, no documented skips.

The added header follows the `Combat.md` form and declares the namespace the chapter's tables take:

```
**Source: (WFRPCore) WFRP Core book — the entire file.** Chapter IX. All `Table 9-x` references here are `WFRPCore:9-x`.
```

Parser consequences: assert exactly **one** definition of `WFRPCore:9-1` across the corpus, still **20** disorders, and the five Chapter IX tables `WFRPCore:9-1` through `9-5` plus the unnumbered Host of Fiends daemon-aspect table.

**2.17 — Slug identity, precedence, and the frozen registry.** Entity slugs are **globally unique and bare** (`hand-weapon`, `agitator`), because a saved character references them forever and every qualifier is permanent noise.

`SourceBook` carries a **declared integer precedence**; `WFRPCore` is rank 0 — the core book is always correct. On a slug collision the higher-precedence book keeps the bare slug and the loser takes a book-qualified one (`ndm:hand-weapon`). A collision between two books of **equal** precedence **fails the ingest**: there is no natural winner, and file-walk order is not an answer.

**`/data/slugs/` holds a committed registry of every slug ever issued, and it outranks precedence.** The parser reads it, reuses existing assignments, appends new ones, and **never reassigns**. Precedence applies *only* when issuing a slug the registry has never seen. Two consequences:

- An ingest run whose corpus is **missing a book the registry holds assignments for fails outright**. Precedence computed over a subset would reassign a slug the registry already owns — a partial corpus cannot produce a shippable artifact.
- Content removed or renamed in a later ingest leaves a **tombstone** row carrying the retired slug and, where one exists, a redirect to its replacement. Nothing is hard-deleted from the artifact, so no reseed can break a saved character.

**2.18 — Record counts move to a per-book manifest.** The absolute per-corpus counts (113 careers, 196 spells) cannot coexist with "adding a book needs no code change": the next book breaks them. `/data/manifest/` holds expected counts per book per entity family, and a new book adds a row.

The manifest carries **two numbers — live and retired — and both are asserted.** A single count is ambiguous once §2.17's tombstones exist: counting live rows fails the build on a correct retirement, while counting all rows passes a build in which four rows quietly changed identity. A retirement is therefore a deliberate two-number manifest edit, visible in the diff.

**Structural assertions stay absolute** and are book-agnostic: range contiguity and non-overlap over `1..N`; no two tables sharing a namespaced code; every `Table N-M` prose reference resolves; every content row attributable to a book; no unresolved special-rule cross-reference; seed validates against its schema. No allowlists, no documented skips. Adding a sourcebook edits **data**, never assertions.

---

## 3. Known content gaps

**The Chapter IX gap is closed.** `Fear, Terror and Insanity.md` supplies retesting, Fear and Terror Tests, Fate Point procedures, Insanity Point acquisition and the 6-IP breaking point, the 20 insanities with their live mechanics, the cure paths, and XP award guidance. `Combat.md` supplies the combat sequence, attack resolution, Ulric's Fury, damage and healing, Table 6-3 Critical Hits, the four location effect tables 6-4…6-7, permanent injuries, Sudden Death, and Fortune Points. Hit location is `AP-1`, which the file states is the standard biped table.

What remains:

| Still missing | Status | Consequence |
|---|---|---|
| Diseases and poisons | Deferred | Nothing in v1. Only needed if condition tracking is ever wanted. |
| Non-mechanical Chapter IX material (running sessions, building adventures, pacing, roleplaying magic's flavour) | Not extracted, by design | Carries no dice mechanics, so nothing downstream needs it. |
| XP-awarding as a *feature* | Out of scope for v1 | Tables `9-2`…`9-5` and the award methods **are** ingested and queryable; nothing is built on them. |

**`HasUnextractedRules` should now resolve to the empty set.** `Frightening` (`Character Rules Summary.md:554`) and `Terrifying` (`:704`) defer to "as detailed in Chapter 9: The Game Master", and that chapter is now in the corpus — so the flag clears itself with no code change, exactly as designed. The mechanism stays in place for the next book that defers to something unextracted; the outstanding-work query is expected to return nothing.

Consequence: all four app sections are unblocked, Fear and Terror are real mechanics rather than a display gap, and the slaughter-margin simulation runs at full fidelity — criticals, Ulric's Fury and Sudden Death included.

---

## 4. Adding a sourcebook

1. Add the extracted Markdown to `Sources/`.
2. Add a row to `SourceBook` with the book's code **and its precedence rank** (§2.17).
3. Add the book's expected live and retired counts to `/data/manifest/` (§2.18).
4. Run the ingest. Existing parsers handle careers, stat blocks, spells, equipment and tables, because the source formats are consistent across books. New slugs are appended to the registry; a bare-slug collision against an existing book resolves by precedence.
5. Review the JSON diff — including the registry additions. Commit.

No schema change. No code change. No frontend change — the book appears in the filter automatically, its careers appear in the graph, its spells in the lore lists, its creatures in the bestiary.

The design choices that make this true: `SourceBookId` on every content row, the generic `RandomTable` engine, slug-based references, and counts held as data rather than as assertions.

New content **types** — a book introducing, say, a new kind of mutation record — do require schema work. That is expected, and it is the boundary of the claim.

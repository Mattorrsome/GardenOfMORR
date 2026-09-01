# WFRP 2e Character & Bestiary Toolkit — Project Specification

Version 0.1 · 2026-08-28 · Derived from `Brainstorming.md`

---

## 1. Overview & Goals

A web application for running **Warhammer Fantasy Roleplay 2nd Edition** (out of print). It builds and
manages Player Characters, NPCs and monsters, and helps a GM run encounters with them.

Four sections, delivered in order of value:

1. **NPC Maker** — build NPCs and monsters from scratch (same rules as PCs), from the Common NPC
   templates, or from bestiary stat blocks. Creature careers can be layered on. Vampire creation is a
   separate toggled path with its own tables.
2. **Character Builder** — full PC creation and advancement, exportable to Markdown and PDF.
3. **Career Viewer** — browse all basic and advanced careers and visualise the entry/exit graph.
4. **Encounter Runner** — group display of loaded NPCs/monsters; roll skills, attacks, damage, hit
   location, criticals and spells; track wounds. **The GM runs combat manually; the app tracks state and
   rolls dice on request** (§8.3).

Two cross-cutting requirements shape everything:

- **Everything is filterable by source book.** Content is tagged with a book code (`WFRPCore`, `NDM`,
  `OWB`, …) and the user chooses which books are active.
- **Stat blocks are enriched.** The rulebook prints bare names — `Skills: Concealment +20%, Perception
  +20%`. This tool shows the associated characteristic, the test description, weapon damage and
  qualities, talent effects, and spell descriptions inline. This is the main reason the tool exists.

### 1.1 Non-goals

- Not a virtual tabletop. No maps, no grid, no tokens, no initiative automation beyond a turn list.
- Not a combat automation engine. The app never enforces the action economy, resolves a turn on its own,
  or overrules the GM. It suggests; the GM decides.
- Not a rules reference reader. Rule text is served in service of stat blocks, not as a book replacement.
- Not a campaign manager. No sessions, notes, journals, or party bookkeeping.

### 1.2 Two flags, stated once

**Authentication.** The original sketch proposed unique-username-only login. That is a name tag, not
authentication: on a public site anyone can type any username and become that user. Resolved — the
project uses OAuth (§9).

**Content licensing.** WFRP 2e is out of print but still owned (Games Workshop / Cubicle 7). A public
site serving full career, spell and bestiary text is the exposed form of that. This spec does not
resolve the question; it notes that the source-book filter (§5.6) is the natural seam for gating or
withholding content, and that the mechanical layer and the prose layer are separable in the schema if
that ever becomes necessary.

---

## 2. Decisions

| Area | Decision | Rationale |
|---|---|---|
| Deployment | Public web, multi-user | User requirement |
| Auth | OAuth 2.0 / OIDC — Google + Discord | No password storage, no reset flow, no credential-breach surface. Discord matters: the TTRPG audience already has an account. |
| Rules data store | **SQLite**, read-only build artifact | Immutable, read-heavy, tiny. Ships with the app; no content migration story needed. |
| User data store | **PostgreSQL** | Concurrent writes, real `jsonb`, managed hosting everywhere. |
| Frontend | React 19 + Vite + TypeScript | — |
| Styling | **Tailwind v4 + shadcn/ui** | Components you own and can restyle; strong fit for dense tabular UI. No runtime CSS-in-JS. |
| Ingestion | **Python parser → committed JSON seed** | Re-runnable per new sourcebook; a data change is a reviewable git diff. |
| Backend | .NET 10, ASP.NET Core Minimal APIs, EF Core 10 | User requirement (latest ASP.NET Core Web API) |

### 2.1 Consequence of the split store

Two `DbContext`s, no cross-store joins. A character record in Postgres references rules rows by
**stable slug** (`career:agitator`, `weapon:hand-weapon`), not by integer surrogate key — because the
rules DB is regenerated from source on every ingest and integer IDs are not stable across
regenerations. This is a hard rule; violating it silently corrupts every saved character on the next
reseed.

---

## 3. Source Data Inventory

The repository already contains the extracted rulebook Markdown. It is the input to the ingest pipeline
and the source of truth for content. All counts below are reproducible with `grep -c`.

| File | Records | Structure |
|---|---|---|
| `Careers List Core.md` | **113 careers** (60 basic, 53 advanced) | `### NAME`, `**Description:**`, `Main: … \| Secondary: …`, `**Skills:**`, `**Talents:**`, `**Trappings:**`, `**Career Entries:**`, `**Career Exits:**`. All 113 carry the advance-scheme line. |
| `Bestiary Creature Descriptions.md` | **50 creature sections / 73 stat blocks** | Prose, two pipe stat tables, then `**Skills / Talents / Special Rules / Armour / Armour Points / Weapons / Slaughter Margin / Source / Faction:**`. Also carries `Table 2-1: Expanded Chaos Mutations` (line 61 ff.) and the Slaughter Margin definition + Johann Schmidt benchmark (line 2604 ff.). |
| `Common NPCs.md` | **11 NPCs** | Same stat-block grammar; already tagged `Source: WFRPCore`, `Faction: Common, NPC`. |
| `Common Animals.md` | **12 entries** (4 with margins) | Same grammar; `Faction: Common, Animal`. |
| `Mounts.md` | **8 entries** (8 with margins) | Same grammar. |
| `Creature Careers.md` | **9 creature careers** | Advance scheme as `+X` delta pipe tables plus skills/talents/trappings/exits. |
| `Character Rules Summary.md` | Characteristics, racial features, **Tables 2-1…2-5**, **Table 3-1 (XP costs)**, Table 4-1 difficulty, basic + advanced skill descriptions, **full talent descriptions**, NDM/OWB talent additions | Pipe tables + `**Name (Characteristic):** text` blocks |
| `Equipment.md` | Encumbrance, coinage, availability, craftsmanship, weapon qualities, **Tables 5-4 / 5-5** (melee/missile), armour, clothing, food, general equipment, transport, services, special equipment; plus **Chaos Armour (OWB)** and **Silvered and Blessed Weapons (NDM)** | Pipe tables + `**Term** — text` blocks. Duplicate chapter removed — §10.3. **The only mixed-provenance file** — §10.14. |
| `Magic.md` | Winds table, casting rules, **196 spell rows** across Petty (Arcane/Divine/Hedge), Lesser, 8 Arcane Lores, Dark Lores, 9 Divine Lores, the Lore of Spirits; plus Ritual Magic, Magic Items, Chapter VIII Religion, the NDM necromancy material and the Lore of Nagash | Per-lore pipe table (`Spell \| CN \| Casting Time \| Ingredient`) followed by `**Spell** — description` blocks. Heading levels normalised — §10.6. |
| `Vampire Rules.md` | **Entirely NDM** — Ch. VII: **Tables 7-1…7-9**, randomisation + customisation methods, Blood Gifts, vampire careers, weaknesses, insanity, the Black Art, Greater Necromancy | Pipe tables + description blocks. File-level provenance header states every table here is `NDM:7-x` — §10.14. |
| `Combat.md` | WFRP Ch. VI — combat sequence, initiative, surprise, actions, movement (**Table 6-1**), attack resolution, dodge/parry, two-weapon fighting, ranged, difficulty (**Table 6-2**), Ulric's Fury, unarmed, grappling, damage & healing, **Critical Hits (Table 6-3)** and **Critical Effects by location (Tables 6-4 Arm, 6-5 Leg, 6-6 Head, 6-7 Body)**, permanent effects, Sudden Death, Fate & Fortune | Prose rules + roll-range pipe tables + worked examples |
| `Insanity.md` | Insanity Point acquisition and the 6-IP breaking point, **Table 9-1: Insanities** (20 disorders), full disorder descriptions | Two-column paired roll table + `**Name** — text` blocks |
| `Monster Optional Hit Location Tables.md` | **Tables AP-1…AP-7** — six hit-location tables + wing critical effects. `AP-1` is explicitly the standard biped table `Combat.md` refers to | Roll-range pipe tables |

**85 stat blocks carry a printed Slaughter Margin.** This is the calibration and regression set for §6.6.

**One non-content source.** `WFRP 2nd Edition - Core Rulebook extract.pdf` (3 pages: TOC p.2, Ch. I
p.9, Ch. XI p.231) is **not** ingest input — it carries no records the Markdown does not already have.
It is the **visual reference** for §8.5, and the measured palette and typography derived from it live in
`Style.md`. The PDF has zero embedded fonts; every page is a flattened raster (51 DCTDecode JPEG
layers), so colours there are pixel-measured and typefaces are identified visually, not read from font
metadata. Neither the PDF nor any image extracted from it ships in the application — the border art and
creature woodcuts are Games Workshop IP.

---

## 4. Data Model — Rules (SQLite, read-only)

Every content entity carries `SourceBookId` and a stable `Slug`.

### 4.1 Core

```
SourceBook(Id, Code, Title, Description)
    Code ∈ { WFRPCore, NDM, OWB, AoM, RoS, BotD, RC, CotHR, SoE, SH, FoN,
             SoA, KotG, TiT, ToC, ToS, RotIQ, WC, … }

Skill(Id, Slug, Name, Characteristic, Type[Basic|Advanced],
      Description, IsGrouped, SourceBookId)
Talent(Id, Slug, Name, Description, MaxTimes, IsTrait,
       HasUnextractedRules, SourceBookId)
```

`IsGrouped` marks skills that take a specialisation — `Academic Knowledge (History)`,
`Speak Language (Reikspiel)`, `Trade (Gunsmith)`. One `Skill` row; the specialisation is a string on
whatever links to it.

`IsTrait` marks talents that cannot be bought through careers and instead express a creature type
(Flier, Frightening, Undead, Natural Weapons, …). Per `Vampire Rules.md`, **all new talents introduced
in Old World Bestiary are traits.**

`HasUnextractedRules` flags a talent whose description defers to a chapter not yet in the corpus — set
by matching "as detailed in Chapter 9: The Game Master" and similar (§11). It drives a "rules not yet
imported" marker in the UI and a single query listing what is still outstanding.

### 4.2 Careers

```
Career(Id, Slug, Name, Type[Basic|Advanced], Description, Note,
       RaceRestriction, RequiresInsanity, SourceBookId)
CareerAdvance(CareerId, Stat, Value)             -- WS +5%, W +2, Mag +1
CareerSkillOption(CareerId, GroupIndex, SkillId, Specialisation)
CareerTalentOption(CareerId, GroupIndex, TalentId)
CareerTrappingOption(CareerId, GroupIndex, Text, TrappingId?, Quantity)
CareerExit(FromCareerId, ToCareerId)
```

**`GroupIndex` is load-bearing.** Career entries are choice groups, not flat lists:

> `Skills: Academic Knowledge (History) or Gossip, Academic Knowledge (Law) or Common Knowledge (the Empire), Concealment, …`
> `Talents: Coolheaded or Street Fighting, Flee!, Public Speaking`

Rows sharing a `GroupIndex` are alternatives — pick one. A single-row group is mandatory. Storing these
as strings makes the NPC maker unable to resolve, validate or randomise a career's skill list, which is
the single most-used operation in the app.

`CareerExit` is a self-referencing edge table. It **is** the career graph for §8.4 — no separate
structure is needed. `Career Entries` in the source is the reverse edge and is used to validate the
exit set rather than stored twice.

**Career notes and entry requirements.** 17 careers carry a `**Note:**` line. Most are race
restrictions (`Only Dwarfs can enter this career`), some are flavour (`If this is your Starting Career,
you are from Norsca`), one is a real mechanical gate: **Flagellant** —
`You must have at least one insanity to enter this career` (`Careers List Core.md:778`).

`Note` is stored verbatim and always displayed. Only two machine-checkable facts are extracted, and
neither requires parsing the prose:

- `RaceRestriction` comes from **Table 2-5**, where a `—` in a race's column already means the career is
  unavailable to that race. Free, and authoritative.
- `RequiresInsanity` is a single boolean, set for Flagellant.

No general requirement DSL is built for 17 strings. If a later sourcebook adds a third kind of gate,
it gets a column then.

### 4.3 Equipment

```
Weapon(Id, Slug, Name, Class[Melee|Missile], Cost, Encumbrance, GroupName,
       DamageFormula, Range, Reload, Availability, TwoHanded, SourceBookId)
WeaponQualityLink(WeaponId, QualityId)
WeaponQuality(Id, Slug, Name, Description)
Armour(Id, Slug, Name, Type[Light|Medium|Heavy], Cost, Encumbrance,
       LocationsCovered, ArmourPoints, Availability, SourceBookId)
Trapping(Id, Slug, Name, Category, Cost, Encumbrance, Availability, SourceBookId)
```

`DamageFormula` is stored as written (`SB`, `SB+1`, `SB-3`, `SB-4`) and evaluated by the rules engine.
Craftsmanship (Best / Good / Common / Poor) is a modifier applied at the character link, not a
duplicated row.

### 4.4 Magic

```
Lore(Id, Slug, Name, Type[Petty|Lesser|Arcane|Dark|Divine|Ritual],
     LoreSkill, IsNpcOnly, SourceBookId)
Spell(Id, Slug, LoreId, Name, CastingNumber, CastingTime,
      Ingredient, IngredientBonus, Description, SourceBookId)
```

**`IsNpcOnly = true` for all Dark Lores, the Lore of Nagash, and the Lore of Spirits.** The character
builder never offers them, and `GET /api/lores` excludes them unless `includeNpcOnly=true`; the NPC
maker sets that flag. The source Markdown now carries an explicit marker for each (§10.8), so the flag
is parsed rather than hard-coded.

### 4.5 Stat blocks

```
StatBlock(Id, Slug, Name, Kind[Creature|NPC|Animal|Mount|Benchmark],
          Description, Faction, Race, CareerSlug?,
          SlaughterMarginPrinted, SlaughterMarginComputed,
          HitLocationTableCode, SourceBookId)
StatBlockCharacteristics(StatBlockId, WS,BS,S,T,Ag,Int,WP,Fel, A,W,SB,TB,M,Mag,IP,FP)
StatBlockSkill(StatBlockId, SkillId, Specialisation, Mastery[0|10|20])
StatBlockTalent(StatBlockId, TalentId)
StatBlockWeapon(StatBlockId, WeaponId, Note)
StatBlockArmour(StatBlockId, ArmourText, APHead, APArms, APBody, APLegs)
StatBlockSpecialRule(StatBlockId, SpecialRuleId)
SpecialRule(Id, Slug, Name, Text, SourceBookId)
```

`Kind = Benchmark` holds Johann Schmidt, so the slaughter-margin simulator loads its opponent from the
same table as everything else rather than from a hard-coded literal.

**Every column on `StatBlockCharacteristics` is nullable, and `NULL` is not `0`.** The books print `–`
for a characteristic the creature does not possess and `0` for one it possesses at zero, and the
difference is mechanical: a Skeleton (`–` Int/WP/Fel) can never take or fail a test on those, while a
Zombie (`0%` BS, `–` Int) *can* be asked to shoot and simply always fails. `Mindless` depends on
exactly this. The parser must not default `–` to zero, the API must serialise it as `null`, and the
renderer must print `–` (§8.5). §15 asserts the distinction survives the whole round trip.

**`SpecialRule` is deduplicated.** Bestiary entries cross-reference each other:
`*Blood Drain:* See Blood Dragon Vampire for rules.` The API must return the rule text, never the
pointer. The parser resolves these at ingest; an unresolved reference **fails the build** (§10.7).

### 4.6 Creature careers

```
CreatureCareer(Id, Slug, Name, Description, SourceBookId)
CreatureCareerAdvance(CreatureCareerId, Stat, Value)   -- flat +X, no % scheme
CreatureCareerSkillOption / TalentOption / TrappingOption / Exit
```

Same shape as `Career`, so the advancement engine treats both through one interface.

### 4.7 The generic random-table engine

```
RandomTable(Id, Code, Name, DieExpression, SourceBookId)
RandomTableEntry(Id, TableId, ColumnKey, RollMin, RollMax, Result, ResultRef?)
```

One structure covers **every** table in the corpus: Tables 2-1…2-5 (characteristics, wounds, fate,
random talents, starting career — `ColumnKey` is the race), Table 3-1 (XP costs), Tables 7-1…7-9
(vampire types, characteristics, blood gifts, undead attributes, necromancy modifiers), Tables
AP-1…AP-7 (hit locations, wing criticals), the expanded mutation table, and the two new tables from the
brainstorm (random race, random sex).

This is the most important extensibility decision in the spec: **adding a sourcebook adds rows, not
schema and not code.**

`Code` is namespaced by book — see §10.4.

### 4.8 Insanities and critical effects

```
Insanity(Id, Slug, Name, Description, SourceBookId)
CriticalEffect(Id, Location[Arm|Leg|Head|Body|Wing], EffectNumber[1..10],
               Text, IsPermanent, SourceBookId)
PermanentInjury(Id, Slug, Name, Description)   -- Lost Hand/Arm/Eye/Foot/Leg
```

The 20 disorders from `Table 9-1: Insanities` are content rows, and the table itself is an ordinary
`RandomTable` (§4.7) whose `ResultRef` points at the `Insanity` row — which is exactly why the generic
table engine earns its keep. Insanities matter beyond flavour: **Flagellant requires at least one to
enter the career** (§4.2), so the character builder needs them as real records, not free text.

`CriticalEffect` covers Tables 6-4 through 6-7 plus AP-7 (wing), keyed by location and effect number
1–10. Table 6-3 maps `(d100, CriticalValue 1..10) → EffectNumber` and is a `RandomTable` with
`ColumnKey = "+1".."+10"`.

A character document tracks insanities as `insanities: [{ insanitySlug, gainedFrom }]` alongside the
`IP` counter, and permanent injuries as `injuries: [{ injurySlug, location }]` — both are IDs, same
rule as everywhere else (§5.1).

---

## 5. Data Model — User Data (PostgreSQL)

```
AppUser(Id, Provider, ProviderSubjectId, DisplayName, CreatedUtc)
    UNIQUE (Provider, ProviderSubjectId)
    UNIQUE (DisplayName)

Character(Id, OwnerId, Name, Kind[PC|NPC|Creature], IsPublic,
          Data jsonb, CreatedUtc, UpdatedUtc)
    INDEX GIN (Data)
    INDEX (OwnerId, Kind)

Encounter(Id, OwnerId, Name, Data jsonb, CreatedUtc, UpdatedUtc)

UserBookPreference(UserId, SourceBookCode, Enabled)
```

### 5.1 Character document

Stores **slugs and deltas only** — never denormalised rule text, never a copied weapon damage value.
This is what makes the brainstorm's requirement true by construction: *"so if weapon swapped, data is
updated correctly."* Nothing is copied, so nothing can go stale.

```jsonc
{
  "schemaVersion": 1,
  "name": "Grethe Vogel",
  "kind": "npc",
  "race": "human",              // Wood Elf displays as such, resolves to "elf" for rules
  "sex": "female",
  "books": ["WFRPCore", "OWB"], // books active when created; informational

  "baseCharacteristics": { "WS": 31, "BS": 28, "S": 30, "T": 34,
                           "Ag": 33, "Int": 29, "WP": 31, "Fel": 27,
                           "A": 1, "W": 12, "M": 4, "Mag": 0, "IP": 0, "FP": 2 },

  "advances":            { "WS": 10, "Ag": 5, "W": 2 },

  "careerHistory": [
    { "careerSlug": "outlaw",       "completed": true,
      "advancesTaken": { "WS": 10, "Ag": 5, "W": 2 } },
    { "careerSlug": "outlaw-chief", "completed": false, "advancesTaken": {} }
  ],
  "freeAdvance": "WS",

  "skills":  [ { "skillSlug": "concealment", "spec": null, "mastery": 10, "source": "career:outlaw" } ],
  "talents": [ { "talentSlug": "rover", "times": 1, "source": "career:outlaw" } ],

  "equipment": {
    "weapons":   [ { "weaponSlug": "hand-weapon", "craftsmanship": "common", "equipped": true } ],
    "armour":    [ { "armourSlug": "leather-jack", "craftsmanship": "common" } ],
    "trappings": [ { "trappingSlug": "rope", "quantity": 1 } ],
    "money":     { "gc": 3, "s": 12, "p": 4 }
  },

  "spells": [ { "spellSlug": "magic-dart" } ],
  "vampire": null,               // or { "type": "von-carstein", "bloodGifts": [...] }

  "state": { "wounds": 12, "insanity": 0, "fate": 2 },
  "xp": { "total": 400, "spent": 300 },
  "notes": ""
}
```

### 5.2 Base vs. advances — an explicit requirement

`baseCharacteristics` and `advances` are stored separately and never merged on write. This directly
satisfies the brainstorm's requirement for *"a record of how much characteristics from Main Profile and
Secondary Profile have been improved from the base, as per spending exp."* The current value is always
`base + advance`, computed, never persisted. `careerHistory[].advancesTaken` records **which career**
each advance was bought under, which is what the rules actually constrain — you may only buy advances
your current career's scheme allows.

Derived values — SB, TB, encumbrance, armour points per location, wounds maximum — are **never** stored.
They are computed by the rules engine from the document plus the rules DB.

### 5.3 Schema versioning

`schemaVersion` is mandatory. Migration is a pure function `v(n) → v(n+1)` applied on read; the document
is rewritten on next save. No in-place database migration of `jsonb`.

### 5.4 Encounter document

```jsonc
{
  "schemaVersion": 1,
  "name": "Ambush on the Bögenhafen road",
  "combatants": [
    { "id": "c1", "label": "Bandit A",
      "ref": { "type": "statblock", "slug": "bandits" },   // or { "type":"character", "id": "..." }
      "wounds": { "current": 12, "max": 12 },
      "conditions": [], "criticalValue": 0, "notes": "" }
  ],
  "round": 1, "activeIndex": 0,
  "log": [ { "ts": "...", "text": "Bandit A hits Left Arm for 5, 2 after TB+AP" } ]
}
```

A combatant referencing a `statblock` is a **live reference**, not a copy — the same swap-safety rule as
§5.1. Per-combatant mutable state (wounds, conditions) lives in the encounter, not in the stat block.

### 5.5 Ownership

A `Character` belongs to exactly one `AppUser`. `IsPublic` allows read-only sharing by link. There is no
sharing model beyond that in v1 — no groups, no co-editing.

### 5.6 Book filtering

Every rules table carries `SourceBookId`. A request-scoped `IBookFilter` (populated from
`?books=WFRPCore,OWB`, falling back to `UserBookPreference`, falling back to all) drives an **EF Core
global query filter** on `RulesDbContext`. Filtering is therefore implemented once and cannot be
forgotten in a new endpoint.

Saved characters are exempt: a character created with OWB active still resolves its OWB content even if
the user later disables OWB. Disabling a book hides content from *pickers*; it does not corrupt existing
records. The UI flags such content as "from a disabled book".

---

## 6. Rules Engine

A standalone C# library, `WFRP.Rules`, with no ASP.NET dependency. **All rules logic lives here, once.**

### 6.1 Why not in the frontend

A duplicated TypeScript engine drifts from the C# one, and the drift is silent. A GM clicking "roll" can
afford a network round-trip. The frontend therefore mirrors only the handful of pure derivation formulas
needed for live form feedback — SB/TB as the first digit of S/T, encumbrance sums, armour-point totals —
each under ten lines, with C# remaining authoritative and validating on save.

### 6.2 Dice

| Notation | Meaning |
|---|---|
| `d100` / percentile | 1–100, read as `01`–`00` |
| `1d10` | 1–10 |
| `2d10+30` | characteristic generation |
| `+X%` / `-X%` | add/subtract the literal value to a characteristic |
| `+1d10%` | roll 1d10, add the result |

Every roll returns a structured result — dice shown, target, degrees of success/failure — never a bare
number. Degrees: every full 10% below the target is one degree of success; every full 10% above is one
degree of failure.

Unskilled use of a Basic skill tests **half the characteristic, rounded up**. Advanced skills cannot be
attempted untrained.

### 6.3 Derived values

| Value | Formula |
|---|---|
| Strength Bonus | first digit of S |
| Toughness Bonus | first digit of T |
| Current characteristic | base + advances |
| Melee damage | evaluate `DamageFormula` (`SB`, `SB+1`, `SB-3`) with attacker's SB |
| Damage taken | `Damage − TB − AP(location)`, minimum 0 |
| Encumbrance limit | `S × 10`; Dwarfs `S × 20`; dray animals `S × 30` |
| Own encumbrance value | `(S + T) × 10` |
| Movement penalty | −1 per full 50 points over the limit |

### 6.4 Advancement

XP costs (Table 3-1, `Character Rules Summary.md:266`):

| Improvement | Cost |
|---|---|
| +5% to a Main Profile characteristic | 100 xp |
| +1 to a Secondary Profile characteristic | 100 xp |
| Buy a talent | 100 xp |
| Buy a skill | 100 xp |
| +10% skill mastery | 100 xp |
| Enter a new career | 100 xp |
| Switch to a non-exit basic career | 200 xp |

Validation the engine enforces:

- An advance may only be bought if the **current career's advance scheme** allows it and the scheme's
  cap for that stat is not exceeded.
- Skill mastery caps at +20% (taken three times).
- Career entry is legal if the target is in the current career's `CareerExit` set (100 xp), or is any
  basic career (200 xp).
- The **Free Advance** at creation is one +5% Main or +1 Secondary, and must be in the starting career's
  scheme.
- Shallya's Mercy: a poor Main Profile roll may be replaced with the racial average (`base + 11`).
  **Vampires do not get Shallya's Mercy.**

### 6.5 Combat resolution

**Combat is played manually by the GM.** The application does not run combat: it tracks state and rolls
dice on request. The full resolution sequence is nonetheless implemented in `WFRP.Rules`, because the
slaughter-margin simulator (§6.6) needs to fight ten thousand duels without a human in the loop, and
because the roll endpoints must produce book-correct results.

From `Combat.md`:

1. **To hit** — d100 vs. WS (melee) or BS (ranged), modified by Table 6-2 difficulty.
2. **Hit location** — **reverse the digits of the attack roll** (37 → 73) and read Table AP-1, or the
   creature's assigned table (§10.10). This is not a separate roll, and getting it wrong changes the
   damage distribution — the simulator and the `/api/roll` endpoint must both do it.
3. **Damage** — `1d10 + weapon Damage rating`.
4. **Ulric's Fury** — a damage die of 10 triggers a second to-hit roll at the same modifiers; on success
   add another 1d10, and repeat while the die reads 10. Unbounded, and it is what makes low-level
   characters lethal; the simulator must model it.
5. **Reduction** — subtract Toughness Bonus + Armour Points at the hit location, minimum 0.
6. **Critical Hit** — when damage exceeds remaining Wounds. Wounds floor at 0, never negative.
   `CriticalValue` = leftover damage, capped 1–10. Roll d100 on Table 6-3 under that column for an
   effect number 1–10, then read the location table (6-4 Arm, 6-5 Leg, 6-6 Head, 6-7 Body, AP-7 Wing).
7. **Sudden Death** (optional, and the simulator's default) — ignore the effect: 1–5 nothing, 6–10 dead;
   any Critical Value ≥ +5 is death regardless of the roll.

Other rules the engine knows because they change outcomes: unarmed is `SB-4` and **armour counts
double** against it; parry and dodge are each once per round and cannot both apply to one attack, and
neither applies to ranged attacks; a helpless target is hit automatically and takes an extra 1d10.

Wound state — Lightly Wounded, Heavily Wounded, Stunned, Helpless — is derived, not stored.

### 6.6 Slaughter Margin — computed

The brainstorm asks whether this can be calculated. **It can**, and there is a validation set.

`Bestiary Creature Descriptions.md:2604` defines it exactly: a straight one-on-one fight between the
creature and **Johann Schmidt**, an average Imperial soldier with good equipment at half the Soldier
career's advances. Nothing else counts — no ambush, luck, magic, or Fate. Johann's full stat block
(characteristics, skills, talents, armour points, weapons) is printed at line ~2640 and is ingested as a
`Kind = Benchmark` stat block.

**Algorithm.** Monte Carlo the duel using the combat engine — 10,000 iterations, alternating rounds, WS
tests, parry/dodge, hit location, damage vs. TB + AP, criticals, death. Record soldier win rate and
median rounds to resolution. Map onto the eight labels using the book's own prose as the target:

| Label | Target signature |
|---|---|
| Very Easy | soldier wins almost always, 1–2 rounds, near-zero wounds lost |
| Easy | soldier wins almost always in a few rounds, trivial damage |
| Routine | soldier clearly favoured, loses some wounds, longer fight |
| Average | win rate near 50% |
| Challenging | creature favoured; soldier can still win, painfully |
| Hard | creature wins most of the time within a few rounds |
| Very Hard | soldier win rate around 0.1% |
| Impossible | soldier cannot damage the creature at all (e.g. Ethereal without a magic weapon) |

`Impossible` is detected structurally, not statistically: if the soldier's best available attack cannot
reduce the creature's wounds under any roll, the result is `Impossible` regardless of simulation.

**Acceptance criterion.** 85 stat blocks in the corpus already carry a printed margin. The mapping is
accepted only if it reproduces the printed label **within one difficulty step for at least 80% of
them**. If it does not, the thresholds are wrong and must be retuned — this is a unit test, not a
judgement call.

`SlaughterMarginPrinted` is never overwritten. The UI shows the printed value where one exists and the
computed value always, side by side, with the computed one clearly labelled an estimate. Computed
margins are the only option for user-built NPCs, which is the actual use case.

### 6.7 Randomisation (character/NPC generation)

Full random generation per `WFRPCore`, each step individually overridable:

1. **Sex** — new table (§10.5): `01-50` male, `51-00` female.
2. **Race** — new table (§10.5): `01-70` Human, `71-80` Halfling, `81-95` Dwarf, `96-00` Wood Elf.
3. **Characteristics** — Table 2-1 by race (`2d10 + racial base`); Shallya's Mercy available.
4. **Wounds** — Table 2-2, 1d10 by race. **Fate Points** — Table 2-3, 1d10 by race.
5. **Random talents** — Table 2-4 (Humans two, Halflings one; Dwarfs and Elves none).
6. **Racial skills and talents** — fixed per race.
7. **Starting career** — Table 2-5, d100 by race; optionally roll twice and choose.
8. **Career skills/talents/trappings** — resolve each choice group, randomly or by prompt.
9. **Free Advance.**

For NPCs the generator additionally accepts a target number of career advances and spends them against
the career scheme automatically.

**Vampires** (`NDM`, toggled) follow their own path: Table 7-1 for type, Table 7-2 for characteristics
(no Shallya's Mercy), Table 7-4 for Blood Gifts, plus weaknesses, and the customisation method that
overlays the vampire template onto an already-generated living NPC.

---

## 7. API

ASP.NET Core Minimal APIs. OpenAPI document generated by the built-in `Microsoft.AspNetCore.OpenApi`.

### 7.1 Rules endpoints — anonymous, cacheable, book-filtered

```
GET /api/books
GET /api/careers            ?type=basic|advanced&books=…&q=
GET /api/careers/{slug}                       -- fully expanded: skills, talents, trappings, exits
GET /api/careers/graph      ?books=…          -- { nodes[], edges[] } for the career viewer
GET /api/skills             ?type=&books=
GET /api/talents            ?books=
GET /api/weapons | /armour | /trappings       ?books=
GET /api/lores              ?includeNpcOnly=false
GET /api/spells             ?lore=&books=
GET /api/statblocks         ?kind=&faction=&books=&q=
GET /api/statblocks/{slug}                    -- special rules resolved to full text
GET /api/tables/{code}                        -- e.g. WFRPCore:2-5, OWB:2-1, OWB:AP-3
```

All rules responses carry a strong `ETag` and long `Cache-Control`, and use output caching keyed on the
book filter. The rules DB never changes at runtime, so a cache entry is valid until deployment.

Every response embeds enrichment rather than requiring the client to join: a stat block's `skills[]`
returns `{ slug, name, specialisation, characteristic, mastery, effectiveValue, description }`, its
`weapons[]` return damage, qualities (with quality descriptions) and reload, and its `spells[]` return
CN, casting time and description. **This is the "more useful information" requirement from the
brainstorm, and it is met at the API layer, not by the UI making twelve extra calls.**

### 7.2 Character endpoints — authenticated

```
GET    /api/characters                 -- caller's own, plus ?public=true for shared
POST   /api/characters
GET    /api/characters/{id}            -- document + resolved rules projection
PUT    /api/characters/{id}
DELETE /api/characters/{id}
POST   /api/characters/{id}/advance    -- { stat | skill | talent | career }, validated, XP debited
GET    /api/characters/{id}/export.md
GET    /api/characters/{id}/export.pdf
```

### 7.3 Generation and rolling

```
POST /api/generate/character   { race?, sex?, career?, books[], advances? }  -- returns an unsaved document
POST /api/generate/vampire     { type?, method: random|custom, baseCharacterId? }
POST /api/roll                 { expression | testType, target, modifier }   -- structured result
POST /api/roll/attack          { attackerRef, weaponSlug, modifier }         -- to-hit + location + damage + Ulric's Fury
POST /api/roll/hit-location    { tableCode, attackRoll? }                    -- reversed digits if attackRoll given
POST /api/roll/critical        { location, criticalValue, suddenDeath? }     -- Table 6-3 → 6-4…6-7 / AP-7
POST /api/roll/insanity                                                      -- Table 9-1 → an Insanity row
POST /api/slaughter-margin     { statBlockSlug | characterId }               -- runs the simulation
```

`POST /api/roll*` are the encounter runner's workhorses. They are stateless and cheap; the encounter
document is saved separately. Each returns the full working — dice, target, degrees, location, damage
before and after TB + AP — because the GM is adjudicating and needs to see it, and will frequently
overrule it.

### 7.4 Encounters — authenticated

```
GET/POST/PUT/DELETE /api/encounters[/{id}]
POST /api/encounters/{id}/damage   { combatantId, amount, location, ignoreArmour? }
```

---

## 8. Frontend

React 19 + Vite + TypeScript. TanStack Query for server state; rules queries use `staleTime: Infinity`
because rules data is immutable within a deployment. Zod schemas validate every API response at the
boundary, so a seed regression surfaces as a clear validation error rather than a blank screen.

### 8.1 Routes

```
/                       dashboard — recent characters, quick actions
/npcs/new               NPC maker
/npcs/:id
/characters/new         character builder
/characters/:id
/careers                career viewer (list + graph)
/careers/:slug
/bestiary               stat block browser
/bestiary/:slug
/encounters/:id         encounter runner
/settings               active source books, account
```

### 8.2 NPC Maker (phase 1)

Four entry paths on one screen: **from scratch** (same flow as a PC), **from a Common NPC template**,
**from a bestiary stat block**, **from a creature stat block plus a creature career**. A **vampire
toggle** switches the whole flow to the NDM path (§6.7).

Left pane: the build steps. Right pane: a live, fully enriched stat block preview that is also exactly
what prints and exports. A "randomise" control at every step, and "randomise all" at the top.

### 8.3 Encounter Runner (phase 4)

**The GM runs combat; the app tracks it.** This is a scope decision, not a limitation: no automated turn
resolution, no enforced action economy, no rules engine vetoing what the GM decides. The app is a
tracker with a very well-informed dice roller attached.

A row per combatant: name, wounds bar, conditions, and quick-roll buttons for each weapon and each
trained skill. Clicking an attack rolls WS/BS, reverses the digits for hit location on that creature's
table, rolls damage including Ulric's Fury, and shows the result before and after TB + AP — as a
**suggestion**. The GM applies it, edits it, or ignores it. Wounds are directly editable at all times;
nothing is computed behind the GM's back.

When a combatant drops to 0 Wounds the app offers a critical roll (full effect, or Sudden Death) and, on
a critical, offers the resulting Insanity Point. Offers, not applies.

A running log of everything rolled, with manual entries allowed. Keyboard-first: next turn, roll, apply
damage without touching the mouse.

### 8.4 Career Viewer (phase 3)

A filterable list and a directed graph built from `CareerExit` edges — `/api/careers/graph` returns
nodes and edges directly, so the client only lays out. Selecting a career highlights its entries and
exits and offers "path from X to Y" (shortest path over the exit edges), which is the question a player
actually asks.

### 8.5 Design system

The full derivation — measured hex values, sampled regions, letterform evidence, component specs and
the reproduction method — lives in **`Style.md`**. That document is the authority; this section records
only what binds implementation. `Style.md` is preliminary and expected to change once real screens
exist; when the two disagree, `Style.md` wins and this section gets updated.

**Default theme is light parchment, not dark.** This supersedes the earlier "dark parchment-and-ink"
note. The source book has no dark ground anywhere, and naive inversion of parchment produces a muddy
olive. A separate "candlelit" dark palette exists (`Style.md` §4) that preserves the same token *roles*
rather than inverting values. Both themes ship; light is the default.

#### Tokens

All colour, type and spacing values are CSS custom properties defined once in
`src/WFRP.Web/src/styles/tokens.css` and consumed through the Tailwind theme. **No component may
hard-code a hex value.** Tailwind's default palette is disabled for colour so this is enforced by the
build rather than by review. The token names and values are `Style.md` §1.2 and §2.2–2.3 verbatim.

Light palette is defined on bare `:root`. The dark palette is redefined under
`@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`, and again under
`:root[data-theme="dark"]` so an explicit toggle wins in both directions. No colour gets its only
definition inside a media query.

#### Bindings that are not negotiable

- **Stat blocks copy the book verbatim.** Black header bar (`--table-header-bg`) with reversed bold
  text, neutral grey cells (`--table-cell-bg` `#E6E7E8`) — *not* parchment. The book deliberately
  breaks its own ground for data, and that break is the strongest "this is data, not prose" signal in
  the source. `tabular-nums` on every numeric cell.
- **`–` versus `0` is load-bearing, not cosmetic.** An absent characteristic renders as an en dash,
  never `0` and never blank. Skeleton has `–` for Int/WP/Fel while Zombie has `0%` BS but `–` Int:
  "cannot ever test" versus "tests at zero". §4.5 must carry this as a nullable value, not a zero
  default, and the renderer must not coalesce it.
- **Small caps carry the heading hierarchy.** Every heading level in the book is caps-and-small-caps
  rather than a weight or family change (`font-variant-caps: all-small-caps`). H2 is `--blood` and
  centred between em-dash ornaments; H3 is `--ink`.
- **Red is structural.** `--blood` `#C6232A` appears only as section headings, horizontal rules, and
  destructive actions. It is not a general accent.
- **Gold is display-only.** `--gold` `#F4E253` is ~1.4:1 on parchment. It is legal only as a wordmark
  with `-webkit-text-stroke` plus `paint-order: stroke fill`. Never as text, never as a fill behind
  text.
- **Single column, left-aligned, capped at `--measure` (68ch).** The book's two-column justified
  setting is an A4 artefact; on a scrolling screen it forces scroll-jumping, and justification without
  a hyphenation engine produces rivers.
- **Bold-label hanging indent** for the `**Skills:** / **Talents:** / **Special Rules:** / **Armour:**
  / **Armour Points:** / **Weapons:**` list under every stat block, with italic run-in names inside
  Special Rules (`*Mindless:*`, `*Shambling:*`). This is the book's grammar and §10 already parses it.

#### Fonts

Body, headings and stat blocks: **Libre Caslon Text** (SIL OFL) — a Caslon revival standing in for the
book's Adobe Caslon Pro, which is licensed and cannot ship. Display wordmarks: **Cinzel Decorative**
(SIL OFL). Both self-hosted as subset WOFF2, no third-party font CDN. Two families maximum. If Caslon
proves too fragile in small UI chrome, `--font-ui` may swap to a neutral sans; `--font-body` may not.

#### Callouts

Three variants of the book's "stone slab" (`--slab` `#DAD6C8`), which the source uses for two different
purposes under one look — the app separates them: **rules aside** (mechanics interrupting prose),
**flavour fiction** (in-world quotes, read-aloud text), and **warning** (`--blood` border — corruption,
insanity, permanent effects). Deckled edge via `clip-path`, not a raster texture.

#### Density, print, responsive

- **Density:** tables over cards. A GM comparing six goblins wants rows, not a card grid.
- **Print stylesheet is a first-class deliverable.** GMs print stat blocks. `@media print` gives clean
  black-on-white — parchment and slab fills drop out, the stat-block black bar becomes a 1px rule with
  black-on-white text — no chrome, one stat block per page break.
- **Responsive** down to tablet — this gets used at the table, not only at a desk. Below tablet, the
  encounter runner degrades to a single-combatant focus view rather than a squeezed table. Any table
  wider than its container scrolls inside its own `overflow-x: auto`; the page body never scrolls
  sideways.
- **Texture** is a subtle CSS gradient or one self-authored tileable noise layer at no more than ~4%
  luminance variance. The book's parchment mottle is low-amplitude; heavy texture reads as a skin.
  The ornamental woodcut borders are **not** reproduced (GW IP) — the frame is evoked structurally with
  `--woodcut` double rules and `--terracotta` corner marks.

#### Accessibility floor

- Wound and critical state must never be conveyed by colour alone — always a number or an icon too.
- Every roll result is announced to screen readers via a live region.
- Full keyboard operation of the encounter runner.
- Every foreground/background token pair meets WCAG AA (4.5:1). Measured against `--parchment`:
  `--ink` 12.9:1, `--ink-muted` 6.7:1, `--blood` 6.3:1, `--terracotta` 4.8:1, table header pair 20:1.
  `--gold` fails at 1.4:1 and is therefore display-only, above.
- Focus ring: 2px `--terracotta-light` at 2px offset — the one value that contrasts adequately on
  parchment *and* slab *and* the grey stat-block cell.

---

## 9. Authentication & Ownership

OAuth 2.0 / OIDC. `Microsoft.AspNetCore.Authentication.Google` for Google; the generic OAuth2 handler
for Discord. Cookie session (`HttpOnly`, `Secure`, `SameSite=Lax`), sliding expiry.

- No passwords are ever stored, hashed or otherwise. There is no reset flow to get wrong.
- `AppUser` stores only `Provider`, `ProviderSubjectId`, and a `DisplayName` the user picks on first
  login (unique, and the only user-visible identifier).
- Provider email is **not** stored. It is not needed, and storing it creates a data-protection
  obligation the app has no use for.
- Redirect URIs are configured per environment. Client secrets live in .NET user-secrets locally and in
  environment variables in production — never in `appsettings.json`, never in the repo.
- Authorization is ownership-based: every character/encounter endpoint checks `OwnerId == caller` before
  acting. `IsPublic` grants read only, never write.
- Anti-forgery on all state-changing requests. Rate-limit the generation and simulation endpoints —
  `POST /api/slaughter-margin` runs 10,000 combat iterations and is the obvious way to burn a server.

---

## 10. Ingestion Pipeline

`/tools/ingest`, Python. One parser module per file family; all emit JSON into `/data/seed`, which is
**committed**. A separate build step loads the seed into `rules.sqlite`.

```
markdown (source of truth) → python parsers → /data/seed/*.json (committed) → rules.sqlite (artifact)
```

Committing the JSON is deliberate: a data change becomes a reviewable diff. A parser regression shows up
in `git diff` as 400 changed careers, not as a mystery at runtime.

Each parser has **golden-file tests**: a fixed input excerpt and a checked-in expected JSON output.

### The data fixes the pipeline must apply

**10.1 — Career section heading typo. ✅ Fixed in source.** `Careers List Core.md:616` read
`## Advance Careers`; corrected to `## Advanced Careers`. The parser splits on that heading — 60 basic
before it, 53 advanced after — and asserts both counts, so a regression fails the ingest rather than
silently producing zero advanced careers.

**10.2 — Choice groups.** Split career skill/talent/trapping lists on `,` at the top level, then on
` or ` within each item, preserving parenthesised specialisations. `Academic Knowledge (History) or
Gossip` is one group of two options, not two groups.

**10.3 — `Equipment.md` duplicate chapter. ✅ Fixed in source.** The file contained Chapter V twice —
lines 1–966 and 967–1981 — and the copies were not identical: the second was longer and included a
`Chaos Armour` section (plus `Silvered and Blessed Weapons`) the first lacked. A line-set comparison
confirmed the first copy was a **strict subset** of the second (zero unique lines), so lines 1–966 were
deleted. `Equipment.md` is now 1015 lines with exactly one `## Chapter V: Equipment` heading.

The parser nonetheless asserts a single occurrence of each chapter heading, because a re-import from
PDF could reintroduce the duplication.

**10.4 — Table code collision.** The brainstorm asks that `Table 11-1: Chaos Mutations` be renamed
`Table 2-1: Expanded Chaos Mutations`. That rename **is already applied** in
`Bestiary Creature Descriptions.md` (line 61 and roughly twenty other references). But `Table 2-1`
already means *Characteristic Generation* in `Character Rules Summary.md`. Two different tables now
share a number.

This is not an isolated case. **Two whole chapters collide**, because `Night's Dark Masters` and the
core rulebook both have a Chapter VII:

| Code | In `Magic.md` (WFRPCore Ch. VII) | In `Vampire Rules.md` (NDM Ch. VII) |
|---|---|---|
| `7-1` | The Winds of Magic | Types of Vampires |
| `7-2` | Minor Chaos Manifestation | Vampire Characteristic Generation |
| `7-3` | Major Chaos Manifestation | Starting Wounds |
| `7-4` | Catastrophic Chaos Manifestation | Blood Gifts |
| `7-5` | The Wrath of the Gods | Summoned Creatures |
| `7-6` | Side Effect | Vampire's Curse |

Six numbers, twelve tables. Every prose reference to them is file-local and therefore unambiguous to a
reader, but a database keyed on `7-4` alone silently returns the wrong table half the time.

Fix: namespace every table code by source book — `OWB:2-1` (Expanded Chaos Mutations) versus
`WFRPCore:2-1` (Characteristic Generation), `NDM:7-4` (Blood Gifts) versus `WFRPCore:7-4`
(Catastrophic Chaos Manifestation) — and keep the human-facing display name separate from the lookup
key. **Never key a table by its bare number.** The parser derives the book prefix from the file's
provenance header (§10.14), not from guesswork.

**10.5 — Off-by-one in the two new tables.** As written in the brainstorm:

- Race: `81–95: Dwarf` and `95-100: Wood Elf` **both claim 95**, and percentile dice read `01`–`00`
  (1–100), so there is no `100`. Corrected: `01-70` Human, `71-80` Halfling, `81-95` Dwarf, `96-00`
  Wood Elf.
- Sex: `0-50 male` — **there is no 0** on a d100. Corrected: `01-50` male, `51-00` female.
- `Wood Elf` is not a distinct race in Table 2-1 or Table 2-5, which only know `Elf`. Store Wood Elf as
  a display label that resolves to `elf` for characteristic generation and starting-career rolls.

The ingest validator asserts that every random table's ranges are contiguous, non-overlapping, and cover
exactly `1..N`. This class of bug is then caught for all future tables, not just these two.

**10.6 — `Magic.md` tail structure. ✅ Fixed in source.** The NDM and OWB material appended after
Chapter VIII had inconsistent heading levels. Three changes were applied:

- The `### The Black Art` wrapper heading was removed and its five children promoted from `####` to
  `###`: `Duration and Range (NDM spell entry format)`, `Speak Arcane Language (High Nehekharan)`,
  `The Lore of Nagash`, `New Lesser Spell: Shadowblood`, `Controlling Summoned Undead`. No body content
  was removed — only the wrapper heading.
- `The Lore of Spirits` was lifted out of the `Magic Items` section, promoted to a top-level
  `## The Lore of Spirits`, and moved to sit with the other lores, immediately before `## Ritual Magic`.
  Its attribution line's typo (`Old World Bestiary (OWD)`) was corrected to `(OWB)`.
- NPC-only notices were added (see 10.8).

A sorted line-set comparison against the pre-edit file confirms the only differences are the eight
changed heading lines and the three added notices — zero body content lost. Lore membership is now
inferable from heading nesting, so the parser needs no special-case mapping for this region.

**10.7 — Special-rule cross-references.** Resolve `*Rule:* See X for rules.` against the canonical
`SpecialRule` table. An unresolved reference **fails the ingest build**. Shipping a dangling pointer into
the API violates the brainstorm's explicit requirement that the JSON supply the rule, not the reference.

**10.8 — NPC-only lores. ✅ Marked in source.** `Magic.md` now carries an explicit notice under each of
the three restricted lores:

```
> **NPC / Monster only.** The Dark Lores are not available to Player Characters.        (line 641)
> **NPC / Monster only.** The Lore of Spirits is not available to Player Characters.    (line 997)
> **NPC / Monster only.** The Lore of Nagash is not available to Player Characters.     (line 1260)
```

The parser detects the `**NPC / Monster only.**` marker and sets `Lore.IsNpcOnly = true`, rather than
carrying a hard-coded list of lore names. A future sourcebook restricting a new lore only needs the same
marker line. The parser additionally asserts that at least these three lores are flagged, so losing the
marker fails the ingest.

**10.9 — Mastery notation.** `Gossip +10%` in a stat block means the skill was taken twice. Parse the
suffix into `Mastery ∈ {0, 10, 20}`; do not store it in the skill name.

**10.10 — Hit-location table assignment.** Assign each creature a `HitLocationTableCode` from
`OWB:AP-1…AP-6` based on its form (biped / winged biped / quadruped / winged quadruped / …). This is not
in the source data per creature and requires a small hand-maintained mapping file — 50 entries, checked
in, reviewed once.

**10.11 — `Table 9-1: Insanities` off-by-one. ✅ Fixed in source.** `Insanity.md:32` read
`91-95 | Venomous Thoughts` and `95-100 | Wheel of Dread and Pleasure` — **both claimed 95**, and there
is no `100` on a d100. Corrected to `96-00`. The contiguity assertion from §10.5 would have caught this
automatically, which is the point of having written it.

The table is laid out in **paired columns** — `% Roll | Insanity | % Roll | Insanity` — so the parser
reads two entries per row, not one. 20 disorders total.

**10.12 — Cross-book table references normalised. ✅ Fixed in source.**

**The rule: a table is cited by the number it carries in the file where it is defined.** A reference
written from another book's numbering is stale and gets rewritten to the canonical one.

Two classes of stale reference existed and both are now corrected:

| Was | Now | Where |
|---|---|---|
| `Table 6-2: Critical Hits` | `Table 6-3: Critical Hits` | `Bestiary Creature Descriptions.md:2396` (Wight Blade) — `Combat.md` defines `6-2` as *Combat Difficulty* and `6-3` as *Critical Hits* |
| `Table 11-1: Chaos Mutations` | `Table 2-1: Expanded Chaos Mutations` | `Magic.md:677, 713, 715` — the mutation table lives in `Bestiary Creature Descriptions.md:2550` |

`Magic.md:715` additionally carried the reference bare, as `(roll on Table 11-1)`. A bare `Table 2-1`
would have been *worse* than the stale one, since `2-1` means *Characteristic Generation* in
`Character Rules Summary.md` and *Expanded Chaos Mutations* in the bestiary. It was expanded to the
full title. **Corollary rule: never cite a table by bare number across files — always number plus
title.**

A sweep confirms every surviving bare citation (`Table 2-2`, `Table 6-1`, `Table 7-5`, `Table 8-1`, …)
points at a table defined in the *same file*, where the number alone is unambiguous. The parser
therefore resolves a bare reference within the file's own book first, and treats an unqualified
cross-file bare reference as an ingest failure.

A sweep confirms every remaining `Table N-M` in prose resolves to a table defined in the corpus, with
**one deliberate exception**: `Bestiary Creature Descriptions.md:2552` is the paragraph that *explains*
the expanded table — "*In the core rulebook, Table 11-1: Chaos Mutations provides eleven different
mutations… You can use this table in place of Table 11-1*". Rewriting that would destroy the sentence's
meaning. It is a historical citation, not a live pointer.

The pipeline handles it with one row rather than an allowlist: register `WFRPCore:11-1` as a
`RandomTable` stub with `SupersededBy = OWB:2-1` and no entries. The reference then resolves, the
supersession is queryable, and the ingest assertion stays absolute — **every `Table N-M` reference in
prose must resolve to a known table, or the build fails.**

Note this does not remove the need for §10.4 namespacing. `Magic.md` defines `Table 7-1…7-6` (WFRPCore
Ch. VII) and `Vampire Rules.md` defines a completely different `Table 7-1…7-9` (NDM Ch. VII); `Table
2-1` likewise means two different things in two books. Every prose reference to those is file-local and
therefore unambiguous in the text, but the **lookup key must still be book-namespaced** or the two sets
collide in the database.

**10.13 — Career `**Note:**` lines.** 17 careers carry one. Capture verbatim into `Career.Note`; do not
attempt to parse the prose. Set `RequiresInsanity` for Flagellant (`Careers List Core.md:778`) and
derive `RaceRestriction` from Table 2-5 rather than from the note text (§4.2).

**10.14 — File-level provenance headers. ✅ Complete.** Book attribution drives both the source-book
filter (§5.6) and the table namespacing (§10.4), so the parser must never have to infer it. **Every
file in the corpus now declares its book**, and every header that covers tables also states the
namespace prefix those tables take.

| File | Book | Marker |
|---|---|---|
| `Careers List Core.md` | WFRPCore | Header |
| `Character Rules Summary.md` | WFRPCore, with NDM/OWB talent additions marked inline | Header |
| `Combat.md` | WFRPCore (Ch. VI) → `WFRPCore:6-x` | Header |
| `Insanity.md` | WFRPCore (Ch. IX) → `WFRPCore:9-1` | Header |
| `Magic.md` | WFRPCore (Ch. VII–VIII), with NDM and OWB regions marked inline | Header |
| `Creature Careers.md` | WFRPCore | In-body, line 10 |
| `Equipment.md` | **Mixed** — WFRPCore (Ch. V), *except* `Chaos Armour` = OWB and `Silvered and Blessed Weapons` = NDM | Header + two inline `**Source:**` markers |
| `Vampire Rules.md` | **NDM, entire file** → `NDM:7-x` | Header |
| `Monster Optional Hit Location Tables.md` | **OWB** (Appendix III) → `OWB:AP-x` | Header |
| `Bestiary Creature Descriptions.md` | OWB — all 73 stat blocks tagged, uniformly | Per-entry |
| `Common NPCs.md`, `Common Animals.md`, `Mounts.md` | Per-entry `**Source:**` | Per-entry |

Two parser consequences:

- **A file header is a default, not an absolute.** `Equipment.md` and `Character Rules Summary.md` are
  both majority-WFRPCore with sections from other books. Resolution order is: nearest enclosing
  `**Source:**` marker → file header → fail.
- **Scan the first ~15 lines for the header, not just line 1.** `Creature Careers.md` carries its
  attribution at line 10, after the introductory prose.

**The ingest fails on any content with no resolvable book.** Content that cannot be attributed cannot
be filtered, and unfilterable content defeats the feature.

**10.15 — `Vampire Rules.md` and `Magic.md` overlap.** NDM's "The Black Art" was split across both
files, and its preamble appears in each: the **Duration and Range** spell-entry-format block (7 duration
terms, 4 range terms) and the **Speak Arcane Language (High Nehekharan)** paragraph — 17 identical
content lines.

The two files are otherwise complementary: `Magic.md` carries the Lore of Nagash, Shadowblood, and
Controlling Summoned Undead; `Vampire Rules.md` carries Table 7-8, Greater Necromancy, and Table 7-9.

The duplication is harmless to a reader and fatal to an ingest that inserts both copies. The parser
deduplicates on normalised text: identical rule text from the same book collapses to one
`SpecialRule` / rules-text row, and the ingest reports how many duplicates it collapsed so the number
is watched rather than silently growing. No source edit — the preamble is legitimately useful in both
places.

---

## 11. Known Content Gaps

**The gaps that blocked phase 4 are now closed.** `Combat.md` and `Insanity.md` supply the combat
sequence, attack resolution, Ulric's Fury, damage and healing, Table 6-3 Critical Hits, the four
location effect tables 6-4…6-7, permanent injuries, Sudden Death, Fate and Fortune, and the 20
insanities of Table 9-1. Hit location is `AP-1`, which the file states is the standard biped table.

What is left is small, **deferred by decision**, and blocks no phase:

| Still missing | Status | Consequence |
|---|---|---|
| **Fear & Terror rules** (core Ch. 9, GM section) | **Deferred — revisit later** | The `Frightening` and `Terrifying` talents render as "causes Fear / Terror" with no test procedure attached. Combat is GM-run, so this is a display gap, not a mechanical one. Terror is a source of Insanity Points, so the IP tracker offers the +1 without automating the test. |
| Diseases and poisons | Deferred | Nothing in v1. Only needed if condition tracking is ever wanted. |
| Chapter 9 GM material generally (encounter design, awarding XP) | Out of scope | Excluded by §1.1. |

**How the deferral is marked.** Talent descriptions that end in "as detailed in Chapter 9: The Game
Master" (`Frightening` at `Character Rules Summary.md:554`, `Terrifying` at `:704`) are tagged
`HasUnextractedRules = true` at ingest by matching that phrase. The UI renders them with a small
"rules not yet imported" marker instead of a broken link, and one query lists everything still
awaiting extraction. When Chapter 9 is extracted the flag clears itself — no code change, no list to
maintain by hand.

**Consequence for phasing:** all four sections are unblocked, and the slaughter-margin simulation can
run at full fidelity — criticals, Ulric's Fury and Sudden Death included — rather than the degraded
approximation previously planned.

---

## 12. Phasing

| Phase | Deliverable | Blocked by |
|---|---|---|
| **0** | Ingest pipeline, `rules.sqlite`, read-only rules API, book filter, bestiary/career browse UI, auth | — |
| **1** | **NPC Maker** — all four entry paths, vampire toggle, full randomisation, XP-advance tracking, enriched display | 0 |
| **1b** | Slaughter-margin calculator, full fidelity + calibration test | combat engine |
| **2** | Character Builder + Markdown/PDF export, insanity and injury tracking | 1 |
| **3** | Career Viewer + graph | 0 |
| **4** | Encounter Runner — tracker + dice roller, GM adjudicates (§8.3) | 1 |

Phase 0 is larger than it looks and is where the project succeeds or fails. Everything downstream is a
view over its data model.

---

## 13. Extensibility — adding a sourcebook

The concrete answer to *"must be dynamic enough to account for additional material from more
sourcebooks."*

1. Add the extracted Markdown to `/data/source/`.
2. Add a row to `SourceBook` with the book's code.
3. Run the ingest. Existing parsers handle careers, stat blocks, spells, equipment and tables, because
   the source formats are consistent across books.
4. Review the JSON diff. Commit.

No schema change. No code change. No frontend change — the book appears in the filter automatically, and
its careers appear in the graph, its spells in the lore lists, its creatures in the bestiary.

The three design choices that make this true: `SourceBookId` on every content row, the generic
`RandomTable` engine (§4.7), and slug-based references (§2.1).

New content *types* — a book introducing, say, a new kind of mutation record — do require schema work.
That is expected, and it is the boundary of the claim.

---

## 14. Repository Layout

```
/data/source/            extracted rulebook markdown — source of truth
/data/seed/              generated JSON, committed
/data/mappings/          hand-maintained: hit-location assignment, lore section map
/docs/Style.md           measured palette, typography, component specs — authority for §8.5
/docs/reference/         visual reference only: core rulebook page extract. Not ingested, not shipped
/tools/ingest/           python parsers + golden-file tests
/tools/build-rulesdb/    seed JSON → rules.sqlite
/src/WFRP.Rules/         C# rules engine — dice, derivation, advancement, combat, slaughter margin
/src/WFRP.Api/           minimal API, RulesDbContext (SQLite) + AppDbContext (Postgres)
/src/WFRP.Web/           React + Vite + Tailwind + shadcn/ui
  src/styles/tokens.css  the only place a hex value appears — §8.5
  public/fonts/          self-hosted subset WOFF2: Libre Caslon Text, Cinzel Decorative
/tests/WFRP.Rules.Tests/ xUnit
/tests/api/              integration tests against a throwaway Postgres
```

---

## 15. Verification

How each layer is proven to work, end to end.

**Ingest.** `python -m tools.ingest --check` re-parses every source file and asserts: 113 careers
(60 + 53), 73 bestiary stat blocks, 11 common NPCs, 12 animals, 8 mounts, 9 creature careers, 196
spells, 20 insanities, 40 critical effects (4 locations × 10) plus 10 wing effects, 17 career notes,
3 NPC-only lores, zero unresolved special-rule references, zero unresolved `Table N-M` prose
references, a resolvable source book for every file, no two tables sharing a namespaced code, and every
random table contiguous and non-overlapping over `1..N`. The duplicate-collapse count is reported and
asserted against its expected value. Golden files must match. The seed diff is reviewed in the PR.

**Rules engine.** xUnit. Dice distributions over 100k samples within tolerance. Derived-stat formulas
against worked examples from the books. Advance validation rejects out-of-scheme purchases and over-cap
mastery.

Combat resolution is tested against the four worked examples printed in `Combat.md` — Ariel's longbow
shot (25 → Left Arm, 11 damage, 9 after TB), Arnalf's Ulric's Fury chain (4+10+10+8 = 32),
Jean-Pierre's head critical (85% at +7 → effect 7 → knocked out 1d10 minutes), and the Sudden Death
example (78% at +4 → 6 → dead). These are free, exact, book-authored fixtures; if the engine
disagrees with any of them it is wrong.

**The slaughter-margin mapping is a test**: reproduce the 85 printed margins within one difficulty step
for at least 80% of stat blocks, or fail.

**API.** Integration tests with a throwaway Postgres and the real `rules.sqlite`. Assert: book filtering
actually excludes content on every list endpoint (parameterised over all of them, so a new endpoint that
forgets the filter fails); a stat block response contains resolved special-rule text and no
`See X for rules` strings; ETags are stable across requests and change across deployments; ownership
checks reject cross-user access.

**Frontend.** Vitest for the mirrored derivation formulas — the same worked examples as the C# tests, so
drift between the two engines is caught immediately. Component tests for the NPC maker's randomise-all
producing a legal character.

**Design system.** Three checks, all cheap and all automatable, because §8.5's bindings are the kind
that rot silently:

- A lint rule fails the build on any hex literal, `rgb(` or `hsl(` outside `tokens.css`. Tailwind's
  default colour palette is disabled, so an unnamed colour has nowhere to come from.
- A contrast test computes WCAG ratios for every foreground/background token pair in both themes and
  asserts ≥ 4.5:1, with `--gold` explicitly exempted **and** asserted to be absent from every non-`h1`
  rule — that exemption is the one place the floor is deliberately broken, so it needs a guard rather
  than a comment.
- A stat-block snapshot test renders a creature with an absent characteristic (Skeleton: `–` Int/WP/Fel)
  alongside one with a genuine zero (Zombie: `0%` BS, `–` Int) and asserts both the DOM text and the
  serialised API value keep them distinct. This is the one styling detail that is also a rules detail;
  a renderer that coalesces `–` to `0` silently changes what the game says.

**End to end.** Generate a random Human NPC with three Outlaw advances, save it, reload it, swap its
hand weapon for a halberd, and confirm the displayed damage changes while the character document stores
no damage value at all. That single flow exercises the slug-only storage rule, the enrichment layer, the
advancement engine and the round-trip.

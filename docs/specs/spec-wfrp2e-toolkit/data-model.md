# Data Model

Two stores, two `DbContext`s, no cross-store joins. The rules store is a read-only build artifact; the user store holds documents that reference it **by stable slug only**.

---

## 1. Rules store — SQLite, read-only

Every content entity carries `SourceBookId` and a stable `Slug`.

**Slugs are globally unique, bare, and permanent.** `SourceBook` carries a declared precedence (`WFRPCore` = 0, the core book is always correct); on a *new* collision the higher-precedence book keeps the bare slug and the loser takes `book:slug`. A committed slug registry outranks precedence — it records every slug ever issued, is never reassigned, and retired content leaves a **tombstone** row with an optional redirect rather than being deleted. Full rules in `ingestion.md` §2.17.

### 1.1 Core

```
SourceBook(Id, Code, Title, Description)
    Code ∈ { WFRPCore, NDM, OWB, AoM, RoS, BotD, RC, CotHR, SoE, SH, FoN,
             SoA, KotG, TiT, ToC, ToS, RotIQ, WC, … }

Skill(Id, Slug, Name, Characteristic, Type[Basic|Advanced],
      Description, IsGrouped, SourceBookId)
Talent(Id, Slug, Name, Description, MaxTimes, IsTrait,
       HasUnextractedRules, SourceBookId)
TalentProfileBonus(TalentId, Characteristic, Bonus)   -- Very Strong S +5, Hardy W +1
```

- **`TalentProfileBonus`** (2026-11-17) is what a talent adds to the **Starting Profile** ("Modify your starting profile to reflect this bonus"): ten talents — Coolheaded, Fleet Footed, Hardy, Lightning Reflexes, Marksman, Savvy, Suave, Very Resilient, Very Strong, Warrior Born. Hand-authored in `tools/ingest/parsers/career_data_tables.py` (`PROFILE_BONUSES`), seeded as `startingProfileBonus`. Applied at read time — see `rules-engine.md` §2.

- **`IsGrouped`** marks skills taking a specialisation — `Academic Knowledge (History)`, `Speak Language (Reikspiel)`, `Trade (Gunsmith)`. One `Skill` row; the specialisation is a string on whatever links to it.
- **`IsTrait`** marks talents that cannot be bought through careers and instead express a creature type (Flier, Frightening, Undead, Natural Weapons, …). Per `Vampire Rules.md`, **all new talents introduced in Old World Bestiary are traits.**
- **`HasUnextractedRules`** flags a talent whose description defers to a chapter not yet in the corpus. Set by phrase match at ingest. Drives a "rules not yet imported" marker in the UI and a single query listing what is outstanding. See `ingestion.md` §Gaps.

### 1.2 Careers

```
Career(Id, Slug, Name, Type[Basic|Advanced], Description, Note,
       RaceRestriction, RequiresInsanity, SourceBookId)
CareerAdvance(CareerId, Stat, Value)             -- WS +5%, W +2, Mag +1
CareerSkillOption(CareerId, GroupIndex, SkillId, Specialisation)
CareerTalentOption(CareerId, GroupIndex, TalentId)
CareerTrappingOption(CareerId, GroupIndex, Text, Quantity, Remainder?)
CareerTrappingOptionItem(CareerTrappingOptionId, Kind[trapping|weapon|armour],
       TrappingId?, WeaponId?, ArmourId?, Quantity, Craftsmanship?)
CareerExit(FromCareerId, ToCareerId)
```

**Trapping options link items (2026-11-17).** An option keeps its printed `Text` (what is displayed) and links zero or more trapping, weapon or armour rows (what a character gains). `Remainder` is the printed text the links leave over — `Crossbow with 10 Bolts` links the crossbow and leaves `10 Bolts` — gained as a text trapping; an option with no links is gained as its whole text. The links are hand-approved (`docs/superpowers/plans/2026-11-17-career-data-review.md`) and kept in `tools/ingest/parsers/career_data_tables.py` (`TRAPPING_LINKS`). Creature careers share the shape.

**`GroupIndex` is load-bearing.** Career entries are choice groups, not flat lists:

> `Skills: Academic Knowledge (History) or Gossip, Academic Knowledge (Law) or Common Knowledge (the Empire), Concealment, …`
> `Talents: Coolheaded or Street Fighting, Flee!, Public Speaking`

Rows sharing a `GroupIndex` are alternatives — pick one. A single-row group is mandatory. Storing these as strings makes the NPC maker unable to resolve, validate or randomise a career's skill list, which is the single most-used operation in the app.

**`CareerExit` is the career graph.** A self-referencing edge table; no separate structure is needed for the Career Viewer. `Career Entries` in the source is the reverse edge and is used to *validate* the exit set rather than stored twice.

**Career notes.** 17 careers carry a `**Note:**` line. Most are race restrictions (`Only Dwarfs can enter this career`), some are flavour (`If this is your Starting Career, you are from Norsca`), one is a real mechanical gate: **Flagellant** — `You must have at least one insanity to enter this career` (`Careers List Core.md:778`).

`Note` is stored verbatim and always displayed. Only two machine-checkable facts are extracted, neither requiring prose parsing:

- `RaceRestriction` — the races that may **enter** the career, from its own note (2026-11-17): nine careers (Envoy, Fieldwarden, Hedge Wizard, Kithband Warrior, Runebearer, Troll Slayer, Daemon Slayer, Ghost Strider, Giant Slayer), kept in `career_data_tables.py` (`ENTRY_RACE_LIMITS`). It was Table 2-5's dashes until then, but those are starting-career odds only, and the starting-career lists read Table 2-5 directly.
- `RequiresInsanity`, a single boolean, set for Flagellant.

No general requirement DSL is built for 17 strings. If a later sourcebook adds a third kind of gate, it gets a column then.

### 1.3 Equipment

```
Weapon(Id, Slug, Name, Class[Melee|Missile], Cost, Encumbrance, GroupName,
       DamageFormula, Range, Reload, Availability, TwoHanded, SourceBookId)
WeaponQualityLink(WeaponId, QualityId)
WeaponQuality(Id, Slug, Name, Description, SourceBookId)
Armour(Id, Slug, Name, Type[Light|Medium|Heavy], Cost, Encumbrance,
       LocationsCovered, ArmourPoints, Availability, SourceBookId)
Trapping(Id, Slug, Name, Category, Cost, Encumbrance, Availability, SourceBookId)
```

`DamageFormula` is stored **as written** and evaluated by the rules engine. It takes **two shapes, and both are printed in the book**:

- **SB-relative**, for melee and thrown weapons — `SB`, `SB+1`, `SB-3`, `SB-4`, and `SB-1` for the Javelin.
- **A flat integer**, for most missile weapons — Bow `3`, Crossbow `4`, Crossbow Pistol `2`, Longbow `3`, Sling `3`, Pistol `4`, Blunderbuss `3`. `Equipment.md:165` states the rule: "Damage — Base damage. On a hit the weapon deals this amount **plus 1d10**. Melee damage is based on the wielder's **Strength Bonus (SB)**."

A schema or parser accepting only the `SB…` shape rejects the entire missile weapons table. A flat integer is **not** a pre-computed value to be refused — it is what the book prints.

Craftsmanship (`Best` / `Good` / `Common` / `Poor`) is a modifier applied at the character link, not a duplicated row. **The stored value is Title case**, as printed: `common.schema.json` owns the enum, and every enum whose values the **book prints** takes the book's casing (`Light|Medium|Heavy`, `Basic|Advanced`, `Creature|NPC|Animal`). Enums naming something the book does *not* print — a document `kind`, a `sex` — are lower-kebab, like a slug. The rule is the source of the value, not a house style. §2.1's example said `"common"` until 2026-09-03; that was the example being informal, not a second spelling.

**`WeaponQuality` deliberately records no polarity and no applicability. Closed, do not re-raise.** It is true that Fast and Impact are advantages while Slow, Tiring and Undamaging are penalties, and that some qualities read as melee-only and others as missile-only — but that is a limit of the game's own rules, not a gap in this model. The toolkit never authors a new weapon: every weapon it serves is printed in a book with its qualities already listed, so nothing ever needs to reason about a quality in isolation. Melee-versus-missile applies to **the weapon as a whole** and is already carried by `Weapon.Class`. A `IsFlaw` boolean or an `AppliesTo` column would be two owners of a fact the printed row already settles, and the first sourcebook to print a quality that is a boon on one weapon and a bane on another would break it.

### 1.4 Magic

```
Lore(Id, Slug, Name, Type[Petty|Lesser|Arcane|Dark|Divine|Ritual],
     LoreSkill, IsNpcOnly, SourceBookId)
Spell(Id, Slug, LoreId, Name, CastingNumber, CastingTime,
      Range, Target, Duration,
      Ingredient, IngredientBonus, Description, SourceBookId)
```

**`Range`, `Target` and `Duration` are real columns, stored as written, and every one of them is nullable.** They are parsed from the spell entry, never inferred, and `null` means *the book prints no such line* — not "none", not zero.

- **`Range` and `Duration` are an NDM addition.** `Magic.md:1234` states it outright: "Night's Dark Masters adds two lines to spell entries." NDM's spell table carries them as columns and prints values like `Instant`, `1 minute/Magic`, `1 round/Magic`, `24 hours`, `See text` for duration, and `You`, `Touch`, `Touch (you)`, `12 yards (6 squares)` for range. Core spells print neither, so both are null for every `WFRPCore` row. Stored verbatim — `1 minute/Magic` is not expanded, because the multiplier is the caster's Magic characteristic and the engine evaluates it the same way it evaluates `DamageFormula`.
- **`Target` is not printed as a field anywhere in the current corpus.** It appears only inside description prose ("Target any one Banshee, Wraith, or Spirit within 24 yards"). The column exists so that a sourcebook which *does* print it needs data and not a schema change (CAP-17); until then it is null on every row. Do not attempt to mine it out of the description — a parser guessing at a target line is worse than a null.

**`IsNpcOnly = true` for all Dark Lores, the Lore of Nagash, and the Lore of Spirits.** The character builder never offers them; `GET /api/lores` excludes them unless `includeNpcOnly=true`, which the NPC maker sets. The flag is parsed from an explicit source marker, not hard-coded — see `ingestion.md`.

### 1.5 Stat blocks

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
StatBlockLore(StatBlockId, LoreId)
StatBlockSpell(StatBlockId, SpellId)
SpecialRule(Id, Slug, Name, Text, SourceBookId)
```

- **`Kind = Benchmark`** holds Johann Schmidt, so the slaughter-margin simulator loads its opponent from the same table as everything else rather than from a hard-coded literal.
- **`SlaughterMarginComputed` is populated at build time**, not at runtime — the artifact is read-only, so a value that lives in it must be baked before it is sealed. The runtime endpoint serves user-built characters, which have no row here.
- **Every column on `StatBlockCharacteristics` is nullable, and `NULL` is not `0`.** The books print `–` for a characteristic the creature does not possess and `0` for one it possesses at zero, and the difference is mechanical: a Skeleton (`–` Int/WP/Fel) can never take or fail a test on those, while a Zombie (`0%` BS, `–` Int) *can* be asked to shoot and simply always fails. `Mindless` depends on exactly this. The parser must not default `–` to zero, the API must serialise it as `null`, and the renderer must print `–`.
- **`SpecialRule` is deduplicated.** Bestiary entries cross-reference each other: `*Blood Drain:* See Blood Dragon Vampire for rules.` The API must return the rule text, never the pointer. The parser resolves these at ingest; an unresolved reference **fails the build**.

### 1.6 Creature careers

```
CreatureCareer(Id, Slug, Name, Description, SourceBookId)
CreatureCareerAdvance(CreatureCareerId, Stat, Value)   -- flat +X, no % scheme
CreatureCareerSkillOption / TalentOption / TrappingOption / Exit
```

Same shape as `Career`, so the advancement engine treats both through one interface.

### 1.7 The generic random-table engine

```
RandomTable(Id, Code, Name, DieExpression, SourceBookId, SupersededBy?)
RandomTableEntry(Id, TableId, ColumnKey, RollMin, RollMax, Result, ResultRef?)
```

One structure covers **every** table in the corpus: Tables 2-1…2-5 (characteristics, wounds, fate, random talents, starting career — `ColumnKey` is the race), Table 3-1 (XP costs), Tables 7-1…7-9 (vampire types, characteristics, blood gifts, undead attributes, necromancy modifiers), Tables AP-1…AP-7 (hit locations, wing criticals), the expanded mutation table, and the two new tables (random race, random sex).

This is the most important extensibility decision in the spec: **adding a sourcebook adds rows, not schema and not code.**

`Code` is namespaced by book (`OWB:2-1` vs `WFRPCore:2-1`) — see `ingestion.md`. `SupersededBy` carries the one stub case (`WFRPCore:11-1` → `OWB:2-1`).

### 1.8 Insanities and critical effects

```
Insanity(Id, Slug, Name, Description, SourceBookId)
CriticalEffect(Id, Location[Arm|Leg|Head|Body|Wing], EffectNumber[1..10],
               Text, IsPermanent, SourceBookId)
PermanentInjury(Id, Slug, Name, Description, SourceBookId)  -- Lost Hand/Arm/Eye/Foot/Leg
```

The 20 disorders from `Table 9-1: Insanities` are content rows; the table itself is an ordinary `RandomTable` whose `ResultRef` points at the `Insanity` row — which is exactly why the generic table engine earns its keep. Insanities matter beyond flavour: **Flagellant requires at least one to enter the career**, so the builder needs them as real records, not free text.

**`PermanentInjury` carries `SourceBookId` like every other content row.** The five injuries come from `Combat.md` Chapter VI — `WFRPCore` — alongside the critical-effect tables that inflict them (`ingestion.md` §3). It was the one content entity written without a book, which would have been a silent exception to AD-7's absolute "every content row attributable to a book"; there is no such exception.

`CriticalEffect` covers Tables 6-4 through 6-7 plus AP-7 (wing), keyed by location and effect number 1–10. Table 6-3 maps `(d100, CriticalValue 1..10) → EffectNumber` and is a `RandomTable` with `ColumnKey = "+1".."+10"`.

**`IsPermanent` means an UNCONDITIONAL permanent loss** (decided 2026-10-02). An effect that reads "if he survives this combat, a successful Toughness Test is required or he loses X permanently" is `false`: the loss follows a failed test, which is the GM's call. In the current corpus only AP-7 Wing #8 is `true`.

The rest of Chapter IX needs **no new schema** — every table is an ordinary `RandomTable`:

| Code | Table | Notes |
|---|---|---|
| `WFRPCore:9-1` | Insanities | `ResultRef` → `Insanity` row; paired-column source layout |
| `WFRPCore:9-2` | Insanity Surgery | keyed by Heal difficulty, not a roll — a lookup, `DieExpression` null |
| `WFRPCore:9-3` | Botched Surgery | d100 |
| `WFRPCore:9-4` | Quack Medicine | d100 |
| `WFRPCore:9-5` | Encounter Difficulty | keyed by difficulty label → xp; ingested, no v1 feature reads it |
| *(unnumbered)* | Host of Fiends daemon aspect | d100, defined inline inside the disorder's description |


**A table that cannot be rolled refuses the roll; it never returns an empty result.** Two shapes carry that meaning and each has its own answer.

- **`DieExpression` is null** — the table is a lookup, not a roll table, and the null is the schema saying so. `WFRPCore:9-2` is keyed by Heal difficulty and `WFRPCore:9-5` by difficulty label. A roll against either is a category error and is refused, naming the code and the fact that it is a lookup. Returning an arbitrary or empty row would invent a result the book does not have. Only `9-2` is reachable in v1; nothing reads `9-5` yet.
- **The table is an entry-less stub** — it exists so a historical citation resolves, and it carries `SupersededBy`. A roll **follows the redirect and rolls the successor**, returning both codes so the substitution is visible rather than silent. `WFRPCore:11-1` therefore rolls `OWB:2-1`. The redirect is already in the schema; declining to use it would throw away information the row is holding.

A stub with no `SupersededBy` has neither answer available and fails the ingest, alongside the other structural assertions — the stub mechanism exists to keep every reference resolving, so a stub that resolves to nothing defeats it.

Several disorders carry live mechanics rather than flavour (Blasphemous Rage, The Fear, Mandrake Man, Terrible Thirstings, The Glorious Corruption, Host of Fiends, Wheel of Dread and Pleasure). Those effects live in `Insanity.Description` as text; the engine reads them for display, not for automated application — the GM applies them.

---

## 2. User store — PostgreSQL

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

### 2.1 Character document

Stores **slugs and deltas only** — never denormalised rule text, never a copied weapon damage value. Nothing is copied, so nothing can go stale.

```jsonc
{
  "schemaVersion": 1,
  "name": "Grethe Vogel",
  "kind": "npc",
  "race": "human",              // a Race SLUG, and the table column key is the same
                                // value. "wood-elf" is a race in its own right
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
    "weapons":   [ { "weaponSlug": "hand-weapon", "craftsmanship": "Common", "equipped": true } ],
    "armour":    [ { "armourSlug": "leather-jack", "craftsmanship": "Common" } ],
    "trappings": [ { "trappingSlug": "rope", "quantity": 1 } ],
    "money":     { "gc": 3, "s": 12, "p": 4 }
  },

  "spells": [ { "spellSlug": "magic-dart" } ],
  "vampire": null,               // or { "type": "von-carstein", "bloodGifts": [...] }

  "state": { "wounds": 12, "insanity": 0, "fate": 2, "fortune": 2 },
  "xp": { "total": 400, "spent": 300 },
  "notes": ""
}
```

Insanities are tracked as `insanities: [{ insanitySlug, gainedFrom }]` alongside the `IP` counter; permanent injuries as `injuries: [{ injurySlug, location }]`. Both are IDs, same rule as everywhere else.

### 2.2 Base vs. advances

`baseCharacteristics` and `advances` are stored separately and **never merged on write**. The current value is always `base + advance`, computed, never persisted. `careerHistory[].advancesTaken` records **which career** each advance was bought under. This is **provenance and history, not a validation input**: advances are measured against the Starting Profile and career schemes do not stack, so legality depends only on the total `advance` already stored and the **current** career's scheme value for that characteristic. See `rules-engine.md` §3.

Derived values — SB, TB, encumbrance, armour points per location, wounds maximum — are **never** stored **on the character document**. They are computed by the rules engine from the document plus the rules DB. The one exception in the system is on the *other* document: an encounter combatant persists `wounds.max` (§2.4), because a deleted character must still leave a renderable wounds bar and that maximum cannot be recomputed once the character is gone.

**`baseCharacteristics` + `advances` is the profile — what the character *is*. `state` is what is currently true in play.** It is *not* a uniform max/current split; that holds only for Wounds. Reading it as one pair for all three is the mistake the shape invites:

| | `baseCharacteristics` (+ `advances`) | `state` | Relationship |
|---|---|---|---|
| **W** | together the **wounds maximum**, derived, never stored as such | current wounds | max / current |
| **IP** | **starting** IP — 0 for a PC, non-zero for some stat blocks | current accumulated IP | start / accumulator — **no maximum exists** |
| **FP** | the **Table 2-3 starting roll**, history only | the **current owned total** | history / live total — **no maximum exists** |
| **Fortune** | — | today's unspent pool | max is `state.fate` |

- **Wounds.** `0 ≤ state.wounds ≤ base.W + advances.W`, asserted on save. The lower bound is real: damage exceeding remaining wounds lands the combatant at 0 and converts the excess to a Critical Value, so wounds never go negative.
- **Insanity has no cap.** The 6-IP breaking point is a **threshold constant, not a maximum** — a character can sit at 12 IP. See `rules-engine.md` §3b.
- **Fate is not a current-out-of-max.** Spent Fate Points are *lost permanently*, so spending decrements the real total; `state.fate` moves down when spent and up when awarded for heroic action. `baseCharacteristics.FP` is only the starting roll.
- **`state.fortune` is the one true max/current pair** — a daily renewable pool equal to the character's Fate Points, recalculated at the start of each day (`Combat.md`, Fate and Fortune Points). Three of its four spend modes are in-combat, so the encounter runner reads and writes it.
- **`advances.IP` and `advances.FP` are forbidden by the schema.** No core career advances either — `Careers List Core.md` has no `Secondary: … IP +n` or `FP +n` — and Chapter IX states outright that Fate Points may never be bought with Experience Points.

**`race` is a Race slug, and it is the only race value there is.** A Wood Elf character stores `"race": "wood-elf"`, and `wood-elf` is *also* the column key every character-generation table is looked up by: Tables `2-1`, `2-2`, `2-3` and `2-5` are keyed Dwarf / **Wood Elf** / Halfling / Human, re-keyed in source (`ingestion.md` §2.5). The `Race` entity therefore carries a display label and **no table column key** — one value, one owner, nothing to derive and nothing to drift. `RaceRestriction` (a career's own entry limit) keys the same way, and the random-race table already rolls *Wood Elf* directly.

This asserts the only elf in the game is a Wood Elf, which is true of the whole corpus. A sourcebook adding a second elf race with no Table 2-1 column of its own would need a column-key mapping reintroduced; none does, so it is not carried speculatively.

### 2.3 Schema versioning

`schemaVersion` is mandatory **on both user documents — the character and the encounter — and this section governs both.** Migration is a pure function `v(n) → v(n+1)` applied on read; the document is rewritten on next save. No in-place database migration of `jsonb`.

**The two documents version independently.** Nothing couples their counters. An encounter's combatants hold **references**, never copies — `{ "type": "character", "id": … }` or `{ "type": "statblock", "slug": … }` — so a character migrating from v1 to v2 never forces an encounter migration, and slug tombstones already cover a reseed. An encounter's schema changes only when the encounter's own fields change.

**There is no discard path for an un-migratable encounter.** Encounters feel ephemeral, which invites a "just drop it" branch. A migration that cannot run is a bug, not a state to design for.

**Each version's shape is a committed JSON Schema in `/data/schema/`, one per document type per version** — `character.v1.schema.json`, `encounter.v1.schema.json`. The writer validates against the schema for the version it is writing, before persisting. A new version is a new schema file, never an edit to an existing one — otherwise nothing owns the field names that C# writes and TypeScript reads, and a rename surfaces at runtime only for a character that happens to exercise it. Seed JSON regenerates; saved characters do not.

### 2.4 Encounter document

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
  "log": [ { "ts": "...", "text": "Bandit A hits Left Arm for 5, 2 after TB+AP",
             "source": "rolled" } ]
}
```

A combatant referencing a `statblock` is a **live reference, not a copy** — the same swap-safety rule as §2.1. Per-combatant mutable state (wounds, conditions) lives in the encounter, not in the stat block.

**Four cross-field invariants JSON Schema cannot express, and every one belongs to the writer** (`WFRP.Rules` / the API), exactly as §2.2's do for the character. They are recorded in `encounter.v1.schema.json`'s root `$comment` and their reversed cases are deliberately *accepted* by that file, so a half-approximation fails loudly rather than shipping:

- **Wounds.** `0 <= wounds.current <= wounds.max`, asserted on save. Only the lower bound is expressible, and it is expressed as `minimum: 0`; the upper bound is a sibling field, so it cannot be a `maximum` keyword.
- **The active slot.** `combatants non-empty implies activeIndex < combatants.length`. The bound is the length of another field and moves whenever a combatant is added or dropped. An empty `combatants` with `activeIndex: 0` is a legitimate saved state, which is why the invariant is guarded on non-empty.
- **Slot identity.** `combatants[].id unique within the document`. The `id` is local and opaque — the log and the client address a slot by it. `uniqueItems` on the array rejects only a byte-identical duplicate, which is a never-legal subset; two slots sharing an `id` while differing elsewhere are the writer's to refuse.
- **Derived state.** `derived wound state is never written into conditions[]`. Exactly **two** conditions are derived from wounds — Lightly Wounded and Heavily Wounded (`Combat.md` 210-213; `rules-engine.md` §4) — and the writer refuses them in `conditions[]` (case-insensitive, trimmed, whitespace-collapsed). An earlier draft listed **four**; Stunned and Helpless are not derivable from wounds — they come from critical effects (`Combat.md` 267, 282, 284, 298) and circumstance — so they are legal free-text conditions the GM sets (decided 2026-10-02, story 27). A free-text array cannot tell one string from another, which is why the schema leaves all of this to the writer.

**Three field-level decisions, taken when `encounter.v1.schema.json` was authored, and this section is their authority:**

1. **`conditions[]` is an array of unique free-text labels** (1–120 characters), not condition slugs. No condition vocabulary exists in the corpus and condition tracking — diseases, poisons — is deferred out of v1 (`ingestion.md` §3), so a slug would give a combatant something the write boundary must resolve, which is exactly what has to survive a deletion. Free text resolves against nothing and cannot dangle. A future vocabulary needs no `v2`: a slug is also a string.
2. **`log[].source` is required, and is `rolled` or `manual`.** The runner renders the distinction and it cannot be recovered from the text — the app never claims to have rolled what the GM typed. It is added here rather than later because adding it later would cost a `v2` and leave every existing line indistinguishable. Lower-kebab because the book prints neither word; the vocabulary is the app's own and is closed at two.
3. **`criticalValue` is an integer 0–10, where `0` means none.** The cap is real and printed: Table 6-3 has ten columns, `+1..+10` (`rules-engine.md` §4). Unlike insanity's 6-IP breaking point — a threshold constant, not a maximum — this one is enforced by the schema.

**A reference that stops resolving is a state, not a crash.** Deleting a character or NPC always succeeds — there is no soft-delete, no tombstone and no snapshot on this side of the store, and an existing encounter is never a veto over the owner's decision. The dangling combatant is what absorbs the loss, and it absorbs it cheaply: because mutable state lives here and not in the stat block, `wounds`, `conditions` and `criticalValue` survive the deletion untouched. Only the derived stat block is gone.

Resolution therefore returns a typed **unresolved reference** for that combatant rather than throwing. The runner renders the slot with its surviving state and an unresolved marker; wounds stay directly editable, as they are for every combatant; the GM may drop the combatant. Any action needing stat-block data — a roll on its behalf, an enrichment read — returns a controlled refusal naming the missing `id`, in keeping with the core's rule that refusals are values, not exceptions.

This is the read-boundary counterpart to the write-boundary validation in §2.1: writes guarantee a reference resolved *when it was made*, and nothing can guarantee it still does.

### 2.5 Ownership

A `Character` belongs to exactly one `AppUser`. `IsPublic` allows read-only sharing by link. No sharing model beyond that in v1 — no groups, no co-editing.

### 2.6 Book filtering

Every rules table carries `SourceBookId`. A request-scoped `IBookFilter` — populated from `?books=WFRPCore,OWB`, falling back to `UserBookPreference`, falling back to all — drives an **EF Core global query filter** on `RulesDbContext`. Filtering is therefore implemented once and cannot be forgotten in a new endpoint.

**Absent and empty are different.** `?books=` omitted runs the fallback chain above. `?books=` present and empty is an **explicit empty set** and is honoured as such. Falling through to "all" on an empty value would mean deselecting every book shows everything — a content-gating filter failing *open*, silently, while looking like success. The response flags an empty selection distinguishably so the client can render *no books selected* rather than *no results*, and the empty set never reaches the saved-character resolver, which ignores query filters on every path regardless.

Saved characters are exempt: a character created with OWB active still resolves its OWB content even if the user later disables OWB. Disabling a book hides content from *pickers*; it does not corrupt existing records. The UI flags such content as "from a disabled book".

### 2.7 Consequence of the split store

A character record in Postgres references rules rows by **stable slug** (`career:agitator`, `weapon:hand-weapon`), not by integer surrogate key — because the rules DB is regenerated from source on every ingest and integer IDs are not stable across regenerations. This is a hard rule; violating it silently corrupts every saved character on the next reseed.

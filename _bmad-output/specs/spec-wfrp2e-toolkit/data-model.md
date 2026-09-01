# Data Model

Two stores, two `DbContext`s, no cross-store joins. The rules store is a read-only build artifact; the user store holds documents that reference it **by stable slug only**.

---

## 1. Rules store — SQLite, read-only

Every content entity carries `SourceBookId` and a stable `Slug`.

### 1.1 Core

```
SourceBook(Id, Code, Title, Description)
    Code ∈ { WFRPCore, NDM, OWB, AoM, RoS, BotD, RC, CotHR, SoE, SH, FoN,
             SoA, KotG, TiT, ToC, ToS, RotIQ, WC, … }

Skill(Id, Slug, Name, Characteristic, Type[Basic|Advanced],
      Description, IsGrouped, SourceBookId)
Talent(Id, Slug, Name, Description, MaxTimes, IsTrait,
       HasUnextractedRules, SourceBookId)
```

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
CareerTrappingOption(CareerId, GroupIndex, Text, TrappingId?, Quantity)
CareerExit(FromCareerId, ToCareerId)
```

**`GroupIndex` is load-bearing.** Career entries are choice groups, not flat lists:

> `Skills: Academic Knowledge (History) or Gossip, Academic Knowledge (Law) or Common Knowledge (the Empire), Concealment, …`
> `Talents: Coolheaded or Street Fighting, Flee!, Public Speaking`

Rows sharing a `GroupIndex` are alternatives — pick one. A single-row group is mandatory. Storing these as strings makes the NPC maker unable to resolve, validate or randomise a career's skill list, which is the single most-used operation in the app.

**`CareerExit` is the career graph.** A self-referencing edge table; no separate structure is needed for the Career Viewer. `Career Entries` in the source is the reverse edge and is used to *validate* the exit set rather than stored twice.

**Career notes.** 17 careers carry a `**Note:**` line. Most are race restrictions (`Only Dwarfs can enter this career`), some are flavour (`If this is your Starting Career, you are from Norsca`), one is a real mechanical gate: **Flagellant** — `You must have at least one insanity to enter this career` (`Careers List Core.md:778`).

`Note` is stored verbatim and always displayed. Only two machine-checkable facts are extracted, neither requiring prose parsing:

- `RaceRestriction` from **Table 2-5**, where a `—` in a race's column already means unavailable. Free, and authoritative.
- `RequiresInsanity`, a single boolean, set for Flagellant.

No general requirement DSL is built for 17 strings. If a later sourcebook adds a third kind of gate, it gets a column then.

### 1.3 Equipment

```
Weapon(Id, Slug, Name, Class[Melee|Missile], Cost, Encumbrance, GroupName,
       DamageFormula, Range, Reload, Availability, TwoHanded, SourceBookId)
WeaponQualityLink(WeaponId, QualityId)
WeaponQuality(Id, Slug, Name, Description)
Armour(Id, Slug, Name, Type[Light|Medium|Heavy], Cost, Encumbrance,
       LocationsCovered, ArmourPoints, Availability, SourceBookId)
Trapping(Id, Slug, Name, Category, Cost, Encumbrance, Availability, SourceBookId)
```

`DamageFormula` is stored **as written** (`SB`, `SB+1`, `SB-3`, `SB-4`) and evaluated by the rules engine. Craftsmanship (Best / Good / Common / Poor) is a modifier applied at the character link, not a duplicated row.

### 1.4 Magic

```
Lore(Id, Slug, Name, Type[Petty|Lesser|Arcane|Dark|Divine|Ritual],
     LoreSkill, IsNpcOnly, SourceBookId)
Spell(Id, Slug, LoreId, Name, CastingNumber, CastingTime,
      Ingredient, IngredientBonus, Description, SourceBookId)
```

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
SpecialRule(Id, Slug, Name, Text, SourceBookId)
```

- **`Kind = Benchmark`** holds Johann Schmidt, so the slaughter-margin simulator loads its opponent from the same table as everything else rather than from a hard-coded literal.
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
PermanentInjury(Id, Slug, Name, Description)   -- Lost Hand/Arm/Eye/Foot/Leg
```

The 20 disorders from `Table 9-1: Insanities` are content rows; the table itself is an ordinary `RandomTable` whose `ResultRef` points at the `Insanity` row — which is exactly why the generic table engine earns its keep. Insanities matter beyond flavour: **Flagellant requires at least one to enter the career**, so the builder needs them as real records, not free text.

`CriticalEffect` covers Tables 6-4 through 6-7 plus AP-7 (wing), keyed by location and effect number 1–10. Table 6-3 maps `(d100, CriticalValue 1..10) → EffectNumber` and is a `RandomTable` with `ColumnKey = "+1".."+10"`.

The rest of Chapter IX needs **no new schema** — every table is an ordinary `RandomTable`:

| Code | Table | Notes |
|---|---|---|
| `WFRPCore:9-1` | Insanities | `ResultRef` → `Insanity` row; paired-column source layout |
| `WFRPCore:9-2` | Insanity Surgery | keyed by Heal difficulty, not a roll — a lookup, `DieExpression` null |
| `WFRPCore:9-3` | Botched Surgery | d100 |
| `WFRPCore:9-4` | Quack Medicine | d100 |
| `WFRPCore:9-5` | Encounter Difficulty | keyed by difficulty label → xp; ingested, no v1 feature reads it |
| *(unnumbered)* | Host of Fiends daemon aspect | d100, defined inline inside the disorder's description |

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

Insanities are tracked as `insanities: [{ insanitySlug, gainedFrom }]` alongside the `IP` counter; permanent injuries as `injuries: [{ injurySlug, location }]`. Both are IDs, same rule as everywhere else.

### 2.2 Base vs. advances

`baseCharacteristics` and `advances` are stored separately and **never merged on write**. The current value is always `base + advance`, computed, never persisted. `careerHistory[].advancesTaken` records **which career** each advance was bought under, which is what the rules actually constrain — you may only buy advances your current career's scheme allows.

Derived values — SB, TB, encumbrance, armour points per location, wounds maximum — are **never** stored. They are computed by the rules engine from the document plus the rules DB.

### 2.3 Schema versioning

`schemaVersion` is mandatory. Migration is a pure function `v(n) → v(n+1)` applied on read; the document is rewritten on next save. No in-place database migration of `jsonb`.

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
  "log": [ { "ts": "...", "text": "Bandit A hits Left Arm for 5, 2 after TB+AP" } ]
}
```

A combatant referencing a `statblock` is a **live reference, not a copy** — the same swap-safety rule as §2.1. Per-combatant mutable state (wounds, conditions) lives in the encounter, not in the stat block.

### 2.5 Ownership

A `Character` belongs to exactly one `AppUser`. `IsPublic` allows read-only sharing by link. No sharing model beyond that in v1 — no groups, no co-editing.

### 2.6 Book filtering

Every rules table carries `SourceBookId`. A request-scoped `IBookFilter` — populated from `?books=WFRPCore,OWB`, falling back to `UserBookPreference`, falling back to all — drives an **EF Core global query filter** on `RulesDbContext`. Filtering is therefore implemented once and cannot be forgotten in a new endpoint.

Saved characters are exempt: a character created with OWB active still resolves its OWB content even if the user later disables OWB. Disabling a book hides content from *pickers*; it does not corrupt existing records. The UI flags such content as "from a disabled book".

### 2.7 Consequence of the split store

A character record in Postgres references rules rows by **stable slug** (`career:agitator`, `weapon:hand-weapon`), not by integer surrogate key — because the rules DB is regenerated from source on every ingest and integer IDs are not stable across regenerations. This is a hard rule; violating it silently corrupts every saved character on the next reseed.

"""The rules-store DDL (data-model.md §1), one ``CREATE TABLE`` per entity.

Every table gets an ``INTEGER PRIMARY KEY`` internal id (a bare ``rowid``
alias -- never exposed, never asserted stable across runs, per the story's
Boundaries). Every table that carries a real ``Slug`` column gets a
``UNIQUE`` index on it; the two families keyed differently
(``RandomTable`` by ``Code``, ``CriticalEffect`` by ``(Location,
EffectNumber)``) get the unique index appropriate to their own key instead
-- the spec's "every table's Slug column" is read as "every table that has
one".

A polymorphic pointer -- ``StatBlock.CareerSlug`` (may name a ``Career`` or
a ``CreatureCareer`` row) and ``RandomTableEntry.ResultRef`` (may name a row
in any content family) -- has no single FK target and is stored as a plain
``TEXT`` slug, resolved and validated by the loader at build time rather
than by a database constraint. Every other cross-reference that resolves to
exactly one target family is a real ``INTEGER`` FK.

``PRAGMA foreign_keys = ON`` is set by the caller (``build.py``) on every
connection before this DDL runs -- a pragma is a per-connection setting, not
part of the schema text.

**Fix-pass additions (post-story-8, matching the three seed schema
changes).** ``StatBlockWeapon``/``StatBlockTalent`` gain ``GroupIndex``,
the same choice-group convention ``CareerSkillOption`` already uses --
reconstructed from array position, never itself a source of truth.
``StatBlockTalent`` gains a nullable ``Parameter`` (``Scales (3)``'s
printed number). ``CareerTalentOption``/``CreatureCareerTalentOption``'s
``TalentId`` becomes nullable, gaining nullable sibling
``WildcardFamily``/``WildcardCount`` columns and a ``CHECK`` enforcing
exactly one of ``TalentId`` or ``(WildcardFamily, WildcardCount)`` is
non-null -- a wildcard option (`` `Lesser Magic (any two)` ``) has no
specific talent to point at by definition.

**Story 8c additions (full convergence, matching the four further seed
schema changes).** ``StatBlockSkill`` gains ``GroupIndex`` -- ``skills``
became a choice group the same way ``weapons``/``talents`` already are
(DW-28). ``StatBlockWeapon`` gains a nullable ``Quantity`` (``2
Javelins``'s printed count, DW-25). ``Weapon.Encumbrance``/
``Weapon.Availability`` become nullable -- null means "not commercially
available at all" (racial/unique items: ``Choppa``), a different null from
"the book prints a dash" (never true for these two fields elsewhere in the
corpus). ``CareerTalentOption``/``CreatureCareerTalentOption`` gain a
nullable ``ChooseN`` plus a sibling child table (``CareerTalentOptionFrom``/
``CreatureCareerTalentOptionFrom``, one row per slug in an
``explicitChoiceOfN``'s ``from`` list, the same one-row-per-item convention
every other child table here already uses) -- the ``CHECK`` extends to
exactly one of ``TalentId``, the wildcard pair, or ``ChooseN`` is non-null.
"""

from __future__ import annotations

DDL = """
CREATE TABLE SourceBook (
    Id INTEGER PRIMARY KEY,
    Code TEXT NOT NULL,
    Title TEXT NOT NULL,
    Description TEXT
);
CREATE UNIQUE INDEX UX_SourceBook_Code ON SourceBook(Code);

CREATE TABLE Race (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Race_Slug ON Race(Slug);

CREATE TABLE Skill (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Characteristic TEXT NOT NULL,
    Type TEXT NOT NULL,
    Description TEXT NOT NULL,
    IsGrouped INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Skill_Slug ON Skill(Slug);

CREATE TABLE Talent (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    MaxTimes INTEGER,
    IsTrait INTEGER NOT NULL,
    HasUnextractedRules INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Talent_Slug ON Talent(Slug);

CREATE TABLE WeaponQuality (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_WeaponQuality_Slug ON WeaponQuality(Slug);

CREATE TABLE Weapon (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Class TEXT NOT NULL,
    Cost TEXT,
    Encumbrance INTEGER,
    GroupName TEXT NOT NULL,
    DamageFormula TEXT NOT NULL,
    Range TEXT,
    Reload TEXT,
    Availability TEXT,
    TwoHanded INTEGER NOT NULL,
    Natural INTEGER NOT NULL,
    Unarmed INTEGER NOT NULL,
    SpecialRule TEXT,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Weapon_Slug ON Weapon(Slug);

CREATE TABLE WeaponQualityLink (
    Id INTEGER PRIMARY KEY,
    WeaponId INTEGER NOT NULL REFERENCES Weapon(Id),
    QualityId INTEGER NOT NULL REFERENCES WeaponQuality(Id)
);

CREATE TABLE Armour (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Type TEXT NOT NULL,
    Cost TEXT,
    Encumbrance INTEGER NOT NULL,
    LocationsCovered TEXT NOT NULL,
    ArmourPoints INTEGER NOT NULL,
    Availability TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Armour_Slug ON Armour(Slug);

CREATE TABLE Trapping (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Category TEXT NOT NULL,
    Cost TEXT,
    Encumbrance INTEGER NOT NULL,
    Availability TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Trapping_Slug ON Trapping(Slug);

CREATE TABLE Lore (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Type TEXT NOT NULL,
    LoreSkillId INTEGER REFERENCES Skill(Id),
    LoreSkillSpecialisation TEXT,
    IsNpcOnly INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Lore_Slug ON Lore(Slug);

CREATE TABLE Spell (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    LoreId INTEGER NOT NULL REFERENCES Lore(Id),
    Name TEXT NOT NULL,
    CastingNumber INTEGER NOT NULL,
    CastingTime TEXT NOT NULL,
    Range TEXT,
    Target TEXT,
    Duration TEXT,
    Ingredient TEXT,
    IngredientBonus INTEGER,
    Description TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Spell_Slug ON Spell(Slug);

CREATE TABLE Career (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Type TEXT NOT NULL,
    Description TEXT NOT NULL,
    Note TEXT,
    RaceRestriction TEXT,
    RequiresInsanity INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Career_Slug ON Career(Slug);

CREATE TABLE CareerAdvance (
    Id INTEGER PRIMARY KEY,
    CareerId INTEGER NOT NULL REFERENCES Career(Id),
    Stat TEXT NOT NULL,
    Value INTEGER NOT NULL
);

CREATE TABLE CareerSkillOption (
    Id INTEGER PRIMARY KEY,
    CareerId INTEGER NOT NULL REFERENCES Career(Id),
    GroupIndex INTEGER NOT NULL,
    SkillId INTEGER NOT NULL REFERENCES Skill(Id),
    Specialisation TEXT
);

CREATE TABLE CareerTalentOption (
    Id INTEGER PRIMARY KEY,
    CareerId INTEGER NOT NULL REFERENCES Career(Id),
    GroupIndex INTEGER NOT NULL,
    TalentId INTEGER REFERENCES Talent(Id),
    WildcardFamily TEXT,
    WildcardCount INTEGER,
    ChooseN INTEGER,
    CHECK (
        (TalentId IS NOT NULL AND WildcardFamily IS NULL AND WildcardCount IS NULL AND ChooseN IS NULL)
        OR
        (TalentId IS NULL AND WildcardFamily IS NOT NULL AND WildcardCount IS NOT NULL AND ChooseN IS NULL)
        OR
        (TalentId IS NULL AND WildcardFamily IS NULL AND WildcardCount IS NULL AND ChooseN IS NOT NULL)
    )
);

CREATE TABLE CareerTalentOptionFrom (
    Id INTEGER PRIMARY KEY,
    CareerTalentOptionId INTEGER NOT NULL REFERENCES CareerTalentOption(Id),
    TalentId INTEGER NOT NULL REFERENCES Talent(Id)
);

-- TrappingId is always NULL since 2026-11-17 (links live in CareerTrappingOptionItem);
-- kept one step so the API's EF model still matches, dropped with its EF mapping.
CREATE TABLE CareerTrappingOption (
    Id INTEGER PRIMARY KEY,
    CareerId INTEGER NOT NULL REFERENCES Career(Id),
    GroupIndex INTEGER NOT NULL,
    Text TEXT NOT NULL,
    TrappingId INTEGER REFERENCES Trapping(Id),
    Quantity INTEGER,
    Remainder TEXT
);

-- One row per item a career trapping option links (2026-11-17): exactly the FK
-- its Kind names is set.
CREATE TABLE CareerTrappingOptionItem (
    Id INTEGER PRIMARY KEY,
    CareerTrappingOptionId INTEGER NOT NULL REFERENCES CareerTrappingOption(Id),
    Kind TEXT NOT NULL CHECK (Kind IN ('trapping', 'weapon', 'armour')),
    TrappingId INTEGER REFERENCES Trapping(Id),
    WeaponId INTEGER REFERENCES Weapon(Id),
    ArmourId INTEGER REFERENCES Armour(Id),
    Quantity INTEGER NOT NULL,
    Craftsmanship TEXT,
    CHECK ((Kind = 'trapping') = (TrappingId IS NOT NULL)),
    CHECK ((Kind = 'weapon') = (WeaponId IS NOT NULL)),
    CHECK ((Kind = 'armour') = (ArmourId IS NOT NULL))
);

CREATE TABLE CareerExit (
    Id INTEGER PRIMARY KEY,
    FromCareerId INTEGER NOT NULL REFERENCES Career(Id),
    ToCareerId INTEGER NOT NULL REFERENCES Career(Id)
);

CREATE TABLE CreatureCareer (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    VampireOnly INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_CreatureCareer_Slug ON CreatureCareer(Slug);

CREATE TABLE CreatureCareerAdvance (
    Id INTEGER PRIMARY KEY,
    CreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id),
    Stat TEXT NOT NULL,
    Value INTEGER NOT NULL
);

CREATE TABLE CreatureCareerSkillOption (
    Id INTEGER PRIMARY KEY,
    CreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id),
    GroupIndex INTEGER NOT NULL,
    SkillId INTEGER NOT NULL REFERENCES Skill(Id),
    Specialisation TEXT
);

CREATE TABLE CreatureCareerTalentOption (
    Id INTEGER PRIMARY KEY,
    CreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id),
    GroupIndex INTEGER NOT NULL,
    TalentId INTEGER REFERENCES Talent(Id),
    WildcardFamily TEXT,
    WildcardCount INTEGER,
    ChooseN INTEGER,
    CHECK (
        (TalentId IS NOT NULL AND WildcardFamily IS NULL AND WildcardCount IS NULL AND ChooseN IS NULL)
        OR
        (TalentId IS NULL AND WildcardFamily IS NOT NULL AND WildcardCount IS NOT NULL AND ChooseN IS NULL)
        OR
        (TalentId IS NULL AND WildcardFamily IS NULL AND WildcardCount IS NULL AND ChooseN IS NOT NULL)
    )
);

CREATE TABLE CreatureCareerTalentOptionFrom (
    Id INTEGER PRIMARY KEY,
    CreatureCareerTalentOptionId INTEGER NOT NULL REFERENCES CreatureCareerTalentOption(Id),
    TalentId INTEGER NOT NULL REFERENCES Talent(Id)
);

CREATE TABLE CreatureCareerTrappingOption (
    Id INTEGER PRIMARY KEY,
    CreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id),
    GroupIndex INTEGER NOT NULL,
    Text TEXT NOT NULL,
    TrappingId INTEGER REFERENCES Trapping(Id),
    Quantity INTEGER,
    Remainder TEXT
);

CREATE TABLE CreatureCareerTrappingOptionItem (
    Id INTEGER PRIMARY KEY,
    CreatureCareerTrappingOptionId INTEGER NOT NULL REFERENCES CreatureCareerTrappingOption(Id),
    Kind TEXT NOT NULL CHECK (Kind IN ('trapping', 'weapon', 'armour')),
    TrappingId INTEGER REFERENCES Trapping(Id),
    WeaponId INTEGER REFERENCES Weapon(Id),
    ArmourId INTEGER REFERENCES Armour(Id),
    Quantity INTEGER NOT NULL,
    Craftsmanship TEXT,
    CHECK ((Kind = 'trapping') = (TrappingId IS NOT NULL)),
    CHECK ((Kind = 'weapon') = (WeaponId IS NOT NULL)),
    CHECK ((Kind = 'armour') = (ArmourId IS NOT NULL))
);

CREATE TABLE CreatureCareerExit (
    Id INTEGER PRIMARY KEY,
    FromCreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id),
    ToCreatureCareerId INTEGER NOT NULL REFERENCES CreatureCareer(Id)
);

CREATE TABLE RandomTable (
    Id INTEGER PRIMARY KEY,
    Code TEXT NOT NULL,
    Name TEXT NOT NULL,
    DieExpression TEXT,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id),
    SupersededBy INTEGER REFERENCES RandomTable(Id)
);
CREATE UNIQUE INDEX UX_RandomTable_Code ON RandomTable(Code);

CREATE TABLE RandomTableEntry (
    Id INTEGER PRIMARY KEY,
    TableId INTEGER NOT NULL REFERENCES RandomTable(Id),
    ColumnKey TEXT,
    RollMin INTEGER NOT NULL,
    RollMax INTEGER NOT NULL,
    Result TEXT NOT NULL,
    ResultRef TEXT
);

CREATE TABLE Insanity (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_Insanity_Slug ON Insanity(Slug);

CREATE TABLE CriticalEffect (
    Id INTEGER PRIMARY KEY,
    Location TEXT NOT NULL,
    EffectNumber INTEGER NOT NULL,
    Text TEXT NOT NULL,
    IsPermanent INTEGER NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_CriticalEffect_Location_EffectNumber ON CriticalEffect(Location, EffectNumber);

CREATE TABLE PermanentInjury (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_PermanentInjury_Slug ON PermanentInjury(Slug);

CREATE TABLE SpecialRule (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Text TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_SpecialRule_Slug ON SpecialRule(Slug);

-- Authored test bonuses (docs/superpowers/specs/2026-11-03-skill-totals-design.md):
-- owned by exactly one talent or special rule, aimed at exactly one skill or
-- characteristic. Condition NULL = always on; otherwise the situation's label.
CREATE TABLE TestBonus (
    Id INTEGER PRIMARY KEY,
    TalentId INTEGER REFERENCES Talent(Id),
    SpecialRuleId INTEGER REFERENCES SpecialRule(Id),
    SkillId INTEGER REFERENCES Skill(Id),
    Specialisations TEXT,
    Characteristic TEXT,
    Bonus INTEGER NOT NULL,
    Condition TEXT,
    CHECK ((TalentId IS NULL) <> (SpecialRuleId IS NULL)),
    CHECK ((SkillId IS NULL) <> (Characteristic IS NULL))
);

-- What a talent adds to the Starting Profile (2026-11-17): Coolheaded, Hardy,
-- Very Strong and the rest. Characteristic is a profile key (WS..Fel, W, M).
CREATE TABLE TalentProfileBonus (
    Id INTEGER PRIMARY KEY,
    TalentId INTEGER NOT NULL REFERENCES Talent(Id),
    Characteristic TEXT NOT NULL,
    Bonus INTEGER NOT NULL
);

-- Same shape as SpecialRule (`blood_gift.seed.schema.json` is a copy of
-- `special_rule.seed.schema.json` with the family renamed) -- NDM:7-4's
-- ResultRef points here (DEF-11: this table did not exist, so every
-- NDM:7-4 resultRef was unresolved).
CREATE TABLE BloodGift (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Text TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_BloodGift_Slug ON BloodGift(Slug);

CREATE TABLE StatBlock (
    Id INTEGER PRIMARY KEY,
    Slug TEXT NOT NULL,
    Name TEXT NOT NULL,
    Kind TEXT NOT NULL,
    Description TEXT,
    Faction TEXT,
    RaceId INTEGER REFERENCES Race(Id),
    CareerSlug TEXT,
    SlaughterMarginPrinted TEXT,
    SlaughterMarginComputed REAL,
    HitLocationTableCode TEXT NOT NULL,
    SourceBookId INTEGER NOT NULL REFERENCES SourceBook(Id)
);
CREATE UNIQUE INDEX UX_StatBlock_Slug ON StatBlock(Slug);

CREATE TABLE StatBlockCharacteristics (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    WS INTEGER, BS INTEGER, S INTEGER, T INTEGER,
    Ag INTEGER, Int INTEGER, WP INTEGER, Fel INTEGER,
    A INTEGER, W INTEGER, SB INTEGER, TB INTEGER,
    M INTEGER, Mag INTEGER, IP INTEGER, FP INTEGER
);

CREATE TABLE StatBlockSkill (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    GroupIndex INTEGER NOT NULL,
    SkillId INTEGER NOT NULL REFERENCES Skill(Id),
    Specialisation TEXT,
    Mastery INTEGER NOT NULL
);

CREATE TABLE StatBlockTalent (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    GroupIndex INTEGER NOT NULL,
    TalentId INTEGER NOT NULL REFERENCES Talent(Id),
    Parameter INTEGER
);

CREATE TABLE StatBlockWeapon (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    GroupIndex INTEGER NOT NULL,
    WeaponId INTEGER NOT NULL REFERENCES Weapon(Id),
    Quantity INTEGER,
    Note TEXT,
    DamageFormula TEXT
);

CREATE TABLE StatBlockArmour (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    ArmourText TEXT NOT NULL,
    APHead INTEGER NOT NULL,
    APArms INTEGER NOT NULL,
    APBody INTEGER NOT NULL,
    APLegs INTEGER NOT NULL
);

CREATE TABLE StatBlockTrapping (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    Text TEXT NOT NULL,
    TrappingId INTEGER REFERENCES Trapping(Id),
    Quantity INTEGER
);

CREATE TABLE StatBlockSpecialRule (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    SpecialRuleId INTEGER NOT NULL REFERENCES SpecialRule(Id)
);

CREATE TABLE StatBlockLore (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    LoreId INTEGER NOT NULL REFERENCES Lore(Id)
);

CREATE TABLE StatBlockSpell (
    Id INTEGER PRIMARY KEY,
    StatBlockId INTEGER NOT NULL REFERENCES StatBlock(Id),
    SpellId INTEGER NOT NULL REFERENCES Spell(Id)
);
"""


def create_schema(conn) -> None:
    conn.executescript(DDL)

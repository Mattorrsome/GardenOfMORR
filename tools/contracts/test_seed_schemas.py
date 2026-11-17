"""Tests for the per-family seed schemas.

One row of story 1b's I/O matrix, one reason, plus accepts and rejects per
family. Nothing here encodes today's schedule: the families come from
``common.schema.json`` and the files on disk, so a later story adding a family
fails one named test asking for a valid row rather than breaking the suite for
doing what it is meant to do.

    uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q
"""

from __future__ import annotations

import copy
import json
from functools import lru_cache

import pytest
from conftest import (
    SCHEMA_SRC,
    bound_probes,
    errors_for,
    families,
    fixture_root,
    joined,
    schema_doc,
    set_at,
)
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from validate_contracts import (
    REGISTRY_FILE,
    REPO_ROOT,
    SEED_SUFFIX,
    _looks_like_book_codes,
    _walk_constraints,
    check,
)

# All 18 families now have a schema: story 1b landed the 14 flat ones and 1c the
# four that carry child collections -- career, creature_career, stat_block,
# random_table. Nothing here encodes that history either: a nineteenth family
# needs a VALID_ROWS entry and everything below picks it up.


@lru_cache(maxsize=None)
def _seed_text(family: str) -> str:
    return (SCHEMA_SRC / f"{family}{SEED_SUFFIX}").read_text("utf-8")


def seed_schema(family: str) -> dict:
    """A fresh parse of a cached read.

    Caching the file saves the disk hit across several hundred parametrised
    cases; caching the *dict* would hand every test the same object, and the
    tests that mutate a schema to break it would corrupt every later case.
    """
    return json.loads(_seed_text(family))


@lru_cache(maxsize=None)
def _resources() -> Registry:
    resources = []
    for path in sorted(SCHEMA_SRC.rglob("*.schema.json")):
        doc = json.loads(path.read_text("utf-8"))
        resources.append((doc["$id"], Resource.from_contents(doc)))
    return Registry().with_resources(resources)


@lru_cache(maxsize=None)
def validator(family: str) -> Draft202012Validator:
    return Draft202012Validator(seed_schema(family), registry=_resources())


def on_disk() -> set[str]:
    return {p.name.removesuffix(SEED_SUFFIX) for p in SCHEMA_SRC.glob(f"*{SEED_SUFFIX}")}


def why(family: str, doc) -> str:
    return "\n".join(
        f"{'/'.join(str(p) for p in e.absolute_path) or '(root)'}: {e.message}"
        for e in validator(family).iter_errors(doc)
    ) or "(no errors)"


# --- one or more valid rows per family --------------------------------------

BOOK = "WFRPCore"

VALID_ROWS: dict[str, list[dict]] = {
    "source_book": [
        {
            "slug": "wfrp-core-rulebook",
            "code": BOOK,
            "title": "Warhammer Fantasy Roleplay",
            "description": None,
        }
    ],
    "skill": [
        {
            "slug": "academic-knowledge",
            "name": "Academic Knowledge",
            "characteristic": "Int",
            "type": "Advanced",
            "description": "You have studied a field of learning.",
            "isGrouped": True,
            "sourceBook": BOOK,
        }
    ],
    "talent": [
        {
            "slug": "strike-mighty-blow",
            "name": "Strike Mighty Blow",
            "description": "You add +1 to all damage you inflict in melee.",
            "maxTimes": 1,
            "isTrait": False,
            "hasUnextractedRules": False,
            "sourceBook": BOOK,
            "testBonuses": [
                {"skillSlug": "intimidate", "specialisations": None, "characteristic": None, "bonus": 10, "condition": None},
            ],
            "startingProfileBonus": [],
        },
        {
            # A talent that modifies the Starting Profile (2026-11-17), so the bonus
            # item's own bounds are reached by the depth sweep.
            "slug": "very-strong",
            "name": "Very Strong",
            "description": "You gain a permanent +5% bonus to your Strength Characteristic.",
            "maxTimes": None,
            "isTrait": False,
            "hasUnextractedRules": False,
            "sourceBook": BOOK,
            "testBonuses": [],
            "startingProfileBonus": [{"characteristic": "S", "bonus": 5}],
        },
    ],
    "weapon": [
        {
            "slug": "hand-weapon",
            "name": "Hand Weapon",
            "class": "Melee",
            "cost": "1 GC",
            "encumbrance": 50,
            "groupName": "Ordinary",
            "damageFormula": "SB",
            "range": None,
            "reload": None,
            "availability": "Common",
            "twoHanded": False,
            "natural": False,
            "unarmed": False,
            "qualities": ["balanced"],
            "specialRule": None,
            "sourceBook": BOOK,
        },
        # A real missile weapon: flat-integer damage, a range, a reload. Without
        # it every conditional and every missile-only bound goes unexercised.
        {
            "slug": "bow",
            "name": "Bow",
            "class": "Missile",
            "cost": "9 GC",
            "encumbrance": 100,
            "groupName": "Ordinary",
            "damageFormula": "3",
            "range": "24/48",
            "reload": "Half action",
            "availability": "Common",
            "twoHanded": True,
            "natural": False,
            "unarmed": False,
            "qualities": [],
            "specialRule": None,
            "sourceBook": BOOK,
        },
    ],
    "weapon_quality": [
        {
            "slug": "balanced",
            "name": "Balanced",
            "description": "Grants +5% to Weapon Skill when parrying.",
            "sourceBook": BOOK,
        }
    ],
    "armour": [
        {
            "slug": "leather-jack",
            "name": "Leather Jack",
            "type": "Light",
            "cost": "1 GC",
            "encumbrance": 40,
            "locationsCovered": ["Body", "Arms"],
            "armourPoints": 1,
            "availability": "Common",
            "sourceBook": BOOK,
        }
    ],
    "trapping": [
        {
            "slug": "rope",
            "name": "Rope",
            "category": "Tools and Kits",
            "cost": "10/-",
            "encumbrance": 50,
            "availability": "Common",
            "sourceBook": BOOK,
        }
    ],
    "lore": [
        {
            "slug": "lore-of-fire",
            "name": "Lore of Fire",
            "type": "Arcane",
            "loreSkill": {"skillSlug": "arcane-lore", "specialisation": "Fire"},
            "isNpcOnly": False,
            "sourceBook": BOOK,
        }
    ],
    "spell": [
        {
            # A WFRPCore spell: range and duration are an NDM addition, so the book
            # prints neither and all three are null. Target is null on every row in
            # the current corpus -- it is never printed as a field.
            "slug": "magic-dart",
            "loreSlug": "petty-magic",
            "name": "Magic Dart",
            "castingNumber": 3,
            "castingTime": "Half action",
            "range": None,
            "target": None,
            "duration": None,
            "ingredient": "A sliver of iron",
            "ingredientBonus": 1,
            "description": "You hurl a dart of pure magic.",
            "sourceBook": BOOK,
        },
        {
            # An NDM spell, which does print the two lines, stored verbatim:
            # `1 minute/Magic` keeps its multiplier for the engine to evaluate.
            "slug": "fountains-of-blood",
            "loreSlug": "lore-of-nagash",
            "name": "Fountains of Blood",
            "castingNumber": 6,
            "castingTime": "Half action",
            "range": "12 yards (6 squares)",
            "target": None,
            "duration": "1 minute/Magic",
            "ingredient": "A leech",
            "ingredientBonus": 1,
            "description": "Blood erupts from the ground.",
            "sourceBook": BOOK,
        },
        {
            "slug": "dispel",
            "loreSlug": "petty-magic",
            "name": "Dispel",
            "castingNumber": 8,
            "castingTime": "Half action",
            "range": None,
            "target": None,
            "duration": None,
            "ingredient": None,
            "ingredientBonus": None,
            "description": "You counter a spell as it is cast.",
            "sourceBook": BOOK,
        },
    ],
    "special_rule": [
        {
            "slug": "blood-drain",
            "name": "Blood Drain",
            "text": "On a successful grapple the vampire drains 1 Wound per round.",
            "sourceBook": BOOK,
            "testBonuses": [
                {"skillSlug": None, "specialisations": None, "characteristic": "WS", "bonus": -10, "condition": "grappling"},
            ],
        }
    ],
    "blood_gift": [
        {
            "slug": "blood-sense",
            "name": "Blood Sense",
            "text": "The vampire can smell fresh blood within 100 yards.",
            "sourceBook": BOOK,
        }
    ],
    "insanity": [
        {
            "slug": "the-fear",
            "name": "The Fear",
            "description": "The character is gripped by an all-consuming terror.",
            "sourceBook": BOOK,
        }
    ],
    "critical_effect": [
        {
            "location": "Arm",
            "effectNumber": 1,
            "text": "The blow shatters bone. The arm is useless for 1d10 rounds.",
            "isPermanent": False,
            "sourceBook": BOOK,
        }
    ],
    "permanent_injury": [
        {
            "slug": "lost-hand",
            "name": "Lost Hand",
            "description": "The character's hand is severed.",
            "sourceBook": BOOK,
        }
    ],
    "race": [{"slug": "wood-elf", "name": "Wood Elf", "sourceBook": BOOK}],
    "career": [
        {
            # Flagellant: the one real mechanical gate in the corpus, and a note
            # that is flavour-plus-gate rather than a race restriction.
            "slug": "flagellant",
            "name": "Flagellant",
            "type": "Basic",
            "description": "You wander the Empire scourging yourself for the sins of mankind.",
            "note": "You must have at least one insanity to enter this career.",
            "raceRestriction": None,
            "requiresInsanity": True,
            "advances": [{"stat": "WS", "value": 5}, {"stat": "W", "value": 2}],
            "skillOptions": [
                [
                    {"skillSlug": "academic-knowledge", "specialisation": "Theology"},
                    {"skillSlug": "gossip", "specialisation": None},
                ],
                [{"skillSlug": "concealment", "specialisation": None}],
            ],
            "talentOptions": [["coolheaded", "street-fighting"], ["flee"]],
            "trappingOptions": [
                # Linked to an item, with the unlinked rest kept as text (2026-11-17).
                [{"text": "Whip and Spare Lash", "quantity": None,
                  "items": [{"kind": "weapon", "slug": "whip", "quantity": 1, "craftsmanship": "Common"}],
                  "remainder": "Spare Lash"}],
                # A printed count of nothing is a null, not a defaulted 1.
                [{"text": "Guild licence", "quantity": None, "items": [], "remainder": None}],
                [{"text": "2 Torches", "quantity": 2,
                  "items": [{"kind": "trapping", "slug": "torch", "quantity": 2, "craftsmanship": None}],
                  "remainder": None}],
            ],
            "exits": ["zealot", "outlaw"],
            "sourceBook": BOOK,
        },
        # A race-restricted career, so the Table 2-5 extraction is exercised and
        # every child collection is also seen empty.
        {
            "slug": "troll-slayer",
            "name": "Troll Slayer",
            "type": "Advanced",
            "description": "You have taken the Slayer oath and seek death in battle.",
            "note": "Only Dwarfs can enter this career.",
            "raceRestriction": ["dwarf"],
            "requiresInsanity": False,
            "advances": [],
            "skillOptions": [],
            "talentOptions": [],
            "trappingOptions": [],
            "exits": [],
            "sourceBook": BOOK,
        },
    ],
    "creature_career": [
        {
            "slug": "vampire-thrall",
            "name": "Vampire Thrall",
            "description": "You serve a vampire lord in life and in death.",
            "vampireOnly": True,
            # Flat +X, no percentage scheme (data-model.md §1.6).
            "advances": [{"stat": "WS", "value": 5}, {"stat": "W", "value": 4}],
            "skillOptions": [[{"skillSlug": "concealment", "specialisation": None}]],
            "talentOptions": [["night-vision"]],
            "trappingOptions": [[{"text": "Hand Weapon and Spare Strap", "quantity": 1,
                                  "items": [{"kind": "weapon", "slug": "hand-weapon", "quantity": 1, "craftsmanship": "Common"}],
                                  "remainder": "Spare Strap"}]],
            "exits": ["vampire-count"],
            "sourceBook": BOOK,
        }
    ],
    "stat_block": [
        {
            "slug": "bestigor",
            "name": "Bestigor",
            "kind": "Creature",
            "description": "The toughest and most experienced Beastmen.",
            "faction": "Beastmen, Chaos",
            "race": None,
            "careerSlug": None,
            "slaughterMarginPrinted": "Challenging",
            "slaughterMarginComputed": None,
            "hitLocationTableCode": f"{BOOK}:AP-1",
            "characteristics": {
                "WS": 45, "BS": 25, "S": 41, "T": 47, "Ag": 37, "Int": 25,
                "WP": 35, "Fel": 27, "A": 1, "W": 14, "SB": 4, "TB": 4,
                "M": 5, "Mag": 0, "IP": 0, "FP": 0,
            },
            "skills": [
                [{"skillSlug": "intimidate", "specialisation": None, "mastery": 10}],
                [{"skillSlug": "speak-language", "specialisation": "Dark Tongue", "mastery": 0}],
            ],
            "talents": [
                [{"talentSlug": "keen-senses", "parameter": None}],
                [{"talentSlug": "strike-mighty-blow", "parameter": None}],
            ],
            "weapons": [
                [{"weaponSlug": "great-weapon", "quantity": None, "note": None, "damageFormula": None}],
                [{"weaponSlug": "horns", "quantity": None, "note": None, "damageFormula": "SB"}],
            ],
            "armour": [
                {
                    "armourText": "Medium Armour (Full Mail Armour)",
                    "apHead": 3, "apArms": 3, "apBody": 3, "apLegs": 3,
                }
            ],
            "trappings": [],
            "specialRules": ["chaos-mutations"],
            "lores": [],
            "spells": [],
            "sourceBook": BOOK,
        },
        # A Skeleton: null is not zero, and the difference is the whole point of
        # nullableCharacteristic. Also the profile that prints no faction, no
        # armour and no special rules.
        {
            "slug": "skeleton",
            "name": "Skeleton",
            "kind": "Creature",
            "description": None,
            "faction": None,
            "race": None,
            "careerSlug": None,
            "slaughterMarginPrinted": None,
            "slaughterMarginComputed": None,
            "hitLocationTableCode": f"{BOOK}:AP-1",
            "characteristics": {
                "WS": 25, "BS": 0, "S": 30, "T": 30, "Ag": 20, "Int": None,
                "WP": None, "Fel": None, "A": 1, "W": 9, "SB": 3, "TB": 3,
                "M": 4, "Mag": 0, "IP": 0, "FP": 0,
            },
            "skills": [],
            "talents": [[{"talentSlug": "undead", "parameter": None}]],
            "weapons": [[{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}]],
            # The one encoding of no armour. `Armour: None` with zeroed points is
            # the same state and arrives here, not as an armourText sentinel.
            "armour": [],
            "trappings": [],
            "specialRules": [],
            "lores": [],
            "spells": [],
            "sourceBook": BOOK,
        },
        # Johann Schmidt: the Benchmark that makes the slaughter-margin simulator
        # load its opponent from this table rather than from a hard-coded
        # literal. Also the profile that carries a real `race` and `careerSlug`,
        # so narrowing either to null fails here rather than in story 2.
        {
            "slug": "johann-schmidt",
            "name": "Johann Schmidt",
            "kind": "Benchmark",
            "description": "The yardstick the slaughter margins are measured against.",
            "faction": None,
            "race": "human",
            "careerSlug": "mercenary",
            "slaughterMarginPrinted": None,
            "slaughterMarginComputed": None,
            "hitLocationTableCode": f"{BOOK}:AP-1",
            "characteristics": {
                "WS": 41, "BS": 35, "S": 35, "T": 38, "Ag": 33, "Int": 30,
                "WP": 32, "Fel": 29, "A": 1, "W": 13, "SB": 3, "TB": 3,
                "M": 4, "Mag": 0, "IP": 0, "FP": 2,
            },
            "skills": [[{"skillSlug": "dodge-blow", "specialisation": None, "mastery": 0}]],
            "talents": [[{"talentSlug": "strike-mighty-blow", "parameter": None}]],
            "weapons": [[{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}]],
            "armour": [
                {
                    "armourText": "Light Armour (Leather Jack)",
                    "apHead": 0, "apArms": 0, "apBody": 1, "apLegs": 0,
                }
            ],
            "trappings": [],
            "specialRules": [],
            "lores": [],
            "spells": [],
            "sourceBook": BOOK,
        },
        {
            "slug": "bandit-chief",
            "name": "Bandit Chief",
            "kind": "NPC",
            "description": None,
            "faction": None,
            "race": "human",
            "careerSlug": "outlaw-chief",
            "slaughterMarginPrinted": "Average",
            "slaughterMarginComputed": None,
            "hitLocationTableCode": f"{BOOK}:AP-1",
            "characteristics": {
                "WS": 45, "BS": 38, "S": 36, "T": 37, "Ag": 36, "Int": 32,
                "WP": 34, "Fel": 33, "A": 2, "W": 14, "SB": 3, "TB": 3,
                "M": 4, "Mag": 0, "IP": 0, "FP": 1,
            },
            "skills": [[{"skillSlug": "intimidate", "specialisation": None, "mastery": 20}]],
            "talents": [[{"talentSlug": "menacing", "parameter": None}]],
            "weapons": [[{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}]],
            "armour": [],
            "trappings": [],
            "specialRules": [],
            "lores": [],
            "spells": [],
            "sourceBook": BOOK,
        },
    ],
    "random_table": [
        {
            "code": f"{BOOK}:9-1",
            "name": "Insanities",
            "dieExpression": "1d100",
            "supersededBy": None,
            "entries": [
                {
                    "columnKey": None,
                    "rollMin": 1,
                    "rollMax": 5,
                    "result": "The Fear",
                    "resultRef": "the-fear",
                },
                {
                    "columnKey": None,
                    "rollMin": 96,
                    "rollMax": 100,
                    "result": "Wheel of Dread and Pleasure",
                    "resultRef": "wheel-of-dread-and-pleasure",
                },
            ],
            "sourceBook": BOOK,
        },
        # A lookup: keyed by Heal difficulty, so it is not rollable and the null
        # dieExpression is the schema saying so.
        {
            "code": f"{BOOK}:9-2",
            "name": "Insanity Surgery",
            "dieExpression": None,
            "supersededBy": None,
            "entries": [
                {
                    "columnKey": "Very Hard",
                    "rollMin": 1,
                    "rollMax": 1,
                    "result": "The disorder is cured.",
                    "resultRef": None,
                }
            ],
            "sourceBook": BOOK,
        },
        # The one stub in the corpus: no entries, and a successor to redirect to.
        {
            "code": f"{BOOK}:11-1",
            "name": "Chaos Mutations",
            "dieExpression": "1d100",
            "supersededBy": "OWB:2-1",
            "entries": [],
            "sourceBook": BOOK,
        },
    ],
}

FAMILIES = sorted(VALID_ROWS)
SLUGGED = [f for f in FAMILIES if "slug" in VALID_ROWS[f][0]]


def row_of(family: str) -> dict:
    return VALID_ROWS[family][0]


def seed_file(family: str, rows=None, declared=None) -> dict:
    return {"family": declared or family, "rows": list(rows if rows is not None else VALID_ROWS[family])}


def rejects(family: str, row: dict) -> bool:
    return not validator(family).is_valid(seed_file(family, [row]))


# --- coverage: what exists, what this suite knows --------------------------


def test_this_suite_knows_every_seed_family_on_disk():
    """The gate that keeps everything below honest.

    Deleting a schema, or landing a new family without a valid row, fails here
    with a name rather than as a KeyError somewhere downstream.
    """
    assert set(VALID_ROWS) == on_disk(), (
        f"only in VALID_ROWS: {sorted(set(VALID_ROWS) - on_disk())}; "
        f"only on disk: {sorted(on_disk() - set(VALID_ROWS))}"
    )


def test_no_seed_schema_is_orphaned():
    """Every *.seed.schema.json names a family common.schema.json declares."""
    orphans = on_disk() - set(families())
    assert orphans == set(), f"orphaned seed schemas: {sorted(orphans)}"


def test_every_declared_family_has_a_seed_schema():
    """The other direction, assertable only now that DW-4 is closed.

    The validator polices the schemas that exist -- one file per family, and a
    filename that names a real family -- but nothing anywhere required a declared
    family to *have* a file. That gap could not be closed while four families
    were deliberately deferred; now it can, so a family added to
    ``common.schema.json`` with no schema beside it fails here rather than
    surfacing as a seed file with nothing to validate against.
    """
    missing = set(families()) - on_disk()
    assert missing == set(), f"families with no seed schema: {sorted(missing)}"


def test_the_slugless_families_are_the_two_that_key_on_something_else():
    """Computed, not narrated.

    Two schemas describe this fact in prose -- ``critical_effect`` keys on
    (location, effectNumber) and ``random_table`` on its namespaced code -- and
    nothing kept the two descriptions in sync or noticed a third family losing
    its slug. The set is derivable, so it is asserted instead.
    """
    slugless = {f for f in FAMILIES if "slug" not in seed_schema(f)["$defs"]["row"]["properties"]}
    assert slugless == {"critical_effect", "random_table"}, sorted(slugless)


def test_the_validator_sweeps_every_schema_and_exits_zero():
    """AC: the sweep is by directory, so the count is derived, never pinned."""
    checked, errors = check(REPO_ROOT)
    assert errors == [], joined(errors)
    expected = len(list((REPO_ROOT / "data" / "schema").rglob("*.schema.json"))) + 2
    assert len(checked) == expected, checked
    for family in FAMILIES:
        assert any(f"{family}{SEED_SUFFIX}" in line for line in checked), family


# --- the uniform envelope ---------------------------------------------------


@pytest.mark.parametrize("family", FAMILIES)
def test_valid_seed_file_is_accepted(family):
    doc = seed_file(family)
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", FAMILIES)
def test_an_empty_rows_array_is_accepted(family):
    """Counts stay 0 until parsers land, so a file with no rows must validate."""
    doc = seed_file(family, rows=[])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", FAMILIES)
def test_a_lying_envelope_is_rejected(family):
    other = next(f for f in FAMILIES if f != family)
    assert not validator(family).is_valid(seed_file(family, declared=other))


@pytest.mark.parametrize("family", FAMILIES)
def test_a_missing_envelope_is_rejected(family):
    assert not validator(family).is_valid({"rows": list(VALID_ROWS[family])})
    assert not validator(family).is_valid({"family": family})


@pytest.mark.parametrize("family", FAMILIES)
def test_an_unknown_envelope_key_is_rejected(family):
    assert not validator(family).is_valid({**seed_file(family), "row": []})


@pytest.mark.parametrize("family", FAMILIES)
def test_the_schema_pointer_is_allowed_on_the_envelope(family):
    doc = {"$schema": f"./{family}{SEED_SUFFIX}", **seed_file(family)}
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", FAMILIES)
def test_a_byte_identical_duplicate_row_is_rejected(family):
    row = row_of(family)
    assert not validator(family).is_valid(seed_file(family, [row, dict(row)])), family


# --- row 2: unknown field, every family ------------------------------------


@pytest.mark.parametrize("family", FAMILIES)
def test_an_unknown_row_field_is_rejected_naming_the_field(family):
    row = {**row_of(family), "damageFormulla": "SB+1"}
    errors = list(validator(family).iter_errors(seed_file(family, [row])))
    assert errors, f"{family} accepted an unnamed field"
    assert any("damageFormulla" in e.message for e in errors), [e.message for e in errors]


def _walk(node, path="(root)"):
    if isinstance(node, dict):
        yield path, node
        for key, value in node.items():
            yield from _walk(value, f"{path}/{key}")
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _walk(value, f"{path}/{i}")


@pytest.mark.parametrize("family", FAMILIES)
def test_every_object_in_every_seed_schema_forbids_extras(family):
    """Gated on the declared type, not on having properties.

    ``{"type": "object"}`` is the most permissive shape there is; gating on
    ``properties`` let exactly that through the check meant to forbid it.
    """
    for path, node in _walk(seed_schema(family)):
        if node.get("type") == "object":
            assert node.get("additionalProperties") is False, f"{family}: {path}"


# --- row 5: attribution, and the one exemption -----------------------------

ATTRIBUTED = [f for f in FAMILIES if f != "source_book"]


@pytest.mark.parametrize("family", ATTRIBUTED)
def test_a_row_without_a_source_book_is_rejected(family):
    row = {k: v for k, v in row_of(family).items() if k != "sourceBook"}
    errors = list(validator(family).iter_errors(seed_file(family, [row])))
    assert errors, f"{family} accepted a row with no sourceBook"
    assert any("sourceBook" in e.message for e in errors), [e.message for e in errors]


@pytest.mark.parametrize("family", ATTRIBUTED)
def test_source_book_must_be_a_book_code_not_a_title(family):
    assert rejects(family, {**row_of(family), "sourceBook": "WFRP Core Rulebook"})


def test_a_source_book_row_carries_code_and_not_a_source_book():
    """The one exemption: a book row *is* the attribution target.

    Carrying both would be two owners of one fact that JSON Schema cannot keep
    equal, so the schema names neither a redundant field nor an optional one.
    """
    props = seed_schema("source_book")["$defs"]["row"]
    assert "sourceBook" not in props["properties"], "source_book is exempt (spec boundary)"
    assert "code" in props["required"]
    assert rejects("source_book", {**row_of("source_book"), "sourceBook": BOOK})
    assert rejects("source_book", {k: v for k, v in row_of("source_book").items() if k != "code"})


@pytest.mark.parametrize("family", FAMILIES)
def test_no_seed_schema_enumerates_book_codes(family):
    """AD-7, using the validator's own heuristic rather than a weaker copy.

    The ranked codes come from the registry: a test whose premise is that book
    codes must never be baked into a schema must not bake them into itself.
    """
    ranked = set(json.loads((REPO_ROOT / REGISTRY_FILE).read_text("utf-8"))["precedence"])
    for path, keyword, values in _walk_constraints(seed_schema(family)):
        assert not _looks_like_book_codes(values), f"{family}: {keyword} at {path} -- {values}"
        baked = [v for v in values if isinstance(v, str) and v in ranked]
        assert not baked, f"{family}: {keyword} at {path} lists {baked}"


# --- row 4: slugs, bare and book-qualified ---------------------------------


@pytest.mark.parametrize("family", SLUGGED)
def test_a_book_qualified_slug_is_accepted(family):
    """AD-4's collision loser takes book:slug and keeps it forever."""
    doc = seed_file(family, [{**row_of(family), "slug": "ndm:hand-weapon"}])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", SLUGGED)
def test_a_row_without_a_slug_is_rejected(family):
    assert rejects(family, {k: v for k, v in row_of(family).items() if k != "slug"})


@pytest.mark.parametrize(
    "bad",
    [
        "Hand_Weapon", "hand weapon", "hand--weapon", "-a", "a-", "händ", "", 7,
        # the qualified half had an accept test and no reject test
        "NDM:hand-weapon", "ndm:Hand-Weapon", "ndm:", ":hand-weapon", "a:b:c", "ndm::a",
    ],
)
def test_a_malformed_slug_is_rejected(bad):
    assert rejects("weapon", {**row_of("weapon"), "slug": bad}), bad


@pytest.mark.parametrize(
    "field,value",
    [
        ("loreSlug", "ndm:lore-of-fire"),
        ("loreSlug", "petty-magic"),
    ],
)
def test_a_spell_accepts_a_qualified_lore_pointer(field, value):
    """Narrowing this to the bare form would reject every spell whose lore lost
    an AD-4 contest -- and every other test would still pass."""
    doc = seed_file("spell", [{**row_of("spell"), field: value}])
    assert validator("spell").is_valid(doc), why("spell", doc)


@pytest.mark.parametrize("skill_slug", ["ndm:arcane-lore", "arcane-lore"])
def test_a_lore_accepts_a_qualified_skill_pointer(skill_slug):
    link = {"skillSlug": skill_slug, "specialisation": "Fire"}
    doc = seed_file("lore", [{**row_of("lore"), "loreSkill": link}])
    assert validator("lore").is_valid(doc), why("lore", doc)


def test_weapon_qualities_accept_qualified_slugs():
    doc = seed_file("weapon", [{**row_of("weapon"), "qualities": ["balanced", "ndm:impact"]}])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


@pytest.mark.parametrize("bad", ["NDM:impact", "Impact", "ndm:", ":impact"])
def test_weapon_qualities_reject_malformed_slugs(bad):
    assert rejects("weapon", {**row_of("weapon"), "qualities": [bad]}), bad


# --- row 6: the slugless family --------------------------------------------


def test_a_critical_effect_row_needs_no_slug():
    assert "slug" not in row_of("critical_effect")
    doc = seed_file("critical_effect")
    assert validator("critical_effect").is_valid(doc), why("critical_effect", doc)


def test_a_critical_effect_row_may_not_carry_a_slug():
    """Keyed by (location, effectNumber): a slug here is an unknown field."""
    row = {**row_of("critical_effect"), "slug": "shattered-arm"}
    errors = list(validator("critical_effect").iter_errors(seed_file("critical_effect", [row])))
    assert errors, "critical_effect accepted a slug"
    assert any("slug" in e.message for e in errors), [e.message for e in errors]


@pytest.mark.parametrize("number", [1, 5, 10])
def test_effect_numbers_one_to_ten_are_accepted(number):
    doc = seed_file("critical_effect", [{**row_of("critical_effect"), "effectNumber": number}])
    assert validator("critical_effect").is_valid(doc), why("critical_effect", doc)


@pytest.mark.parametrize("number", [0, -1, 11, 100, 1.5, "3", None])
def test_effect_numbers_outside_one_to_ten_are_rejected(number):
    assert rejects("critical_effect", {**row_of("critical_effect"), "effectNumber": number}), number


@pytest.mark.parametrize("location", ["Arm", "Leg", "Head", "Body", "Wing"])
def test_every_critical_location_is_accepted(location):
    doc = seed_file("critical_effect", [{**row_of("critical_effect"), "location": location}])
    assert validator("critical_effect").is_valid(doc), why("critical_effect", doc)


@pytest.mark.parametrize("location", ["arm", "Arms", "Tail", "", None])
def test_an_unknown_critical_location_is_rejected(location):
    assert rejects("critical_effect", {**row_of("critical_effect"), "location": location}), location


def test_the_composite_key_is_enforced_not_merely_described():
    """(location, effectNumber) is the primary key. Two rows for (Arm, 1) with
    different text is the real duplicate; uniqueItems alone lets it through."""
    base = row_of("critical_effect")
    clash = {**base, "text": "A different effect entirely, same table cell."}
    assert not validator("critical_effect").is_valid(seed_file("critical_effect", [base, clash]))


def test_the_composite_key_allows_every_distinct_cell():
    rows = [
        {**row_of("critical_effect"), "location": loc, "effectNumber": n}
        for loc in ("Arm", "Leg", "Head", "Body", "Wing")
        for n in range(1, 11)
    ]
    doc = seed_file("critical_effect", rows)
    assert validator("critical_effect").is_valid(doc), why("critical_effect", doc)


def test_a_book_need_not_print_every_location():
    """minContains 0: each key check is an upper bound, never a requirement."""
    rows = [{**row_of("critical_effect"), "location": "Arm", "effectNumber": n} for n in (1, 2)]
    doc = seed_file("critical_effect", rows)
    assert validator("critical_effect").is_valid(doc), why("critical_effect", doc)


# --- row 7: weapon qualities are an array, not a file ----------------------


def test_weapon_qualities_are_an_array_of_quality_slugs():
    doc = seed_file("weapon", [{**row_of("weapon"), "qualities": ["balanced", "fast"]}])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


def test_a_weapon_with_no_qualities_carries_an_empty_array():
    doc = seed_file("weapon", [{**row_of("weapon"), "qualities": []}])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


@pytest.mark.parametrize(
    "qualities", ["balanced", [{"slug": "balanced"}], ["balanced", "balanced"], None]
)
def test_malformed_weapon_qualities_are_rejected(qualities):
    assert rejects("weapon", {**row_of("weapon"), "qualities": qualities}), qualities


# --- damage: both printed shapes, and nothing else -------------------------


@pytest.mark.parametrize("formula", ["SB", "SB+1", "SB-3", "SB-4", "SB-1", "SB+10", "SB-99"])
def test_sb_relative_damage_is_accepted(formula):
    doc = seed_file("weapon", [{**row_of("weapon"), "damageFormula": formula}])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


@pytest.mark.parametrize("formula", ["2", "3", "4", "0", "10"])
def test_flat_integer_damage_is_accepted(formula):
    """data-model.md §1.3: Bow 3, Crossbow 4, Sling 3, Pistol 4 are printed as
    flat integers. A flat integer is not a pre-computed value to refuse -- it is
    what the book prints, and refusing it rejects the whole missile table."""
    row = {**VALID_ROWS["weapon"][1], "damageFormula": formula}
    doc = seed_file("weapon", [row])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


@pytest.mark.parametrize(
    "formula",
    ["1d10", "SB plus 1d10", "4 plus 1d10", "sb+1", "SB +1", "SB+", "S+1", "SB+1.5",
     "SB+0", "SB+000", "007", 4, None, "", "SB++1"],
)
def test_a_malformed_damage_value_is_rejected(formula):
    """`1d10` is the die the rules add, never part of a printed Damage cell, and
    `SB+0` says with a modifier what `SB` says without one."""
    assert rejects("weapon", {**row_of("weapon"), "damageFormula": formula}), formula


# --- conditional nullability, expressed rather than described --------------


def test_a_melee_weapon_may_not_carry_a_range_or_a_reload():
    melee = row_of("weapon")
    assert validator("weapon").is_valid(seed_file("weapon", [melee]))
    assert rejects("weapon", {**melee, "range": "24/48"})
    assert rejects("weapon", {**melee, "reload": "Half action"})


def test_a_missile_weapon_must_carry_a_range():
    missile = VALID_ROWS["weapon"][1]
    assert validator("weapon").is_valid(seed_file("weapon", [missile]))
    assert rejects("weapon", {**missile, "range": None})


def test_a_thrown_missile_weapon_may_omit_its_reload():
    """Reload is deliberately left free on a missile row: thrown weapons print
    none, so null must stay legal there."""
    row = {**VALID_ROWS["weapon"][1], "slug": "javelin", "name": "Javelin",
           "damageFormula": "SB-1", "reload": None, "twoHanded": False}
    doc = seed_file("weapon", [row])
    assert validator("weapon").is_valid(doc), why("weapon", doc)


def test_an_ingredient_bonus_cannot_sit_beside_a_null_ingredient():
    """A bonus nothing can ever grant. The prose said so; nothing enforced it."""
    # Built from intent, not from a fixture index: indices shift whenever a row is
    # added, and this test needs specifically the ingredient-less shape.
    row = {**row_of("spell"), "ingredient": None, "ingredientBonus": 3}
    assert rejects("spell", row)


@pytest.mark.parametrize("field", ["range", "target", "duration"])
def test_a_spell_may_carry_no_range_target_or_duration(field):
    """Null is legal on all three, and means the book prints no such line.

    Range and duration are an NDM addition (Magic.md:1234), so every WFRPCore
    spell has both null. Target is never printed as a field in this corpus at
    all, so it is null on every row today and exists so a book that does print
    it needs data rather than a schema change.
    """
    row = {**row_of("spell"), field: None}
    doc = seed_file("spell", [row])
    assert validator("spell").is_valid(doc), why("spell", doc)


@pytest.mark.parametrize(
    "field,value",
    [
        ("range", "12 yards (6 squares)"),
        ("range", "Touch (you)"),
        ("duration", "1 minute/Magic"),
        ("duration", "See text"),
        ("target", "1"),
    ],
)
def test_a_printed_range_target_or_duration_is_kept_verbatim(field, value):
    """Stored as written. `1 minute/Magic` keeps its multiplier -- the engine
    evaluates it against the caster's Magic, exactly as with DamageFormula."""
    row = {**row_of("spell"), field: value}
    doc = seed_file("spell", [row])
    assert validator("spell").is_valid(doc), why("spell", doc)
    assert rejects("spell", {**row_of("spell"), field: ""}), f"{field} empty"


def test_a_printed_ingredient_whose_bonus_the_book_omits_stays_legal():
    """Only one direction is enforced; this converse is deliberately open."""
    row = {**row_of("spell"), "ingredient": "A pinch of ash", "ingredientBonus": None}
    doc = seed_file("spell", [row])
    assert validator("spell").is_valid(doc), why("spell", doc)


# --- special rules carry resolved text, never a pointer --------------------


@pytest.mark.parametrize("family", ["talent", "special_rule"])
@pytest.mark.parametrize(
    "bonus",
    [
        {"skillSlug": "perception", "specialisations": None, "characteristic": "Int", "bonus": 10, "condition": None},
        {"skillSlug": None, "specialisations": None, "characteristic": None, "bonus": 10, "condition": None},
        {"skillSlug": "perception", "specialisations": None, "characteristic": None, "bonus": 0, "condition": None},
    ],
    ids=["both-targets", "no-target", "zero-bonus"],
)
def test_a_test_bonus_needs_exactly_one_target_and_a_non_zero_value(family, bonus):
    assert rejects(family, {**row_of(family), "testBonuses": [bonus]})


@pytest.mark.parametrize(
    "pointer",
    [
        "See Blood Dragon Vampire for rules.",
        "see Blood Dragon Vampire for rules",
        "See the Necrarch entry.",
        "As per Blood Dragon Vampire.",
        "as per the Blood Dragon Vampire",
        "Refer to the Necrarch entry.",
        "See page 214.",
        "  See the Necrarch entry.  ",
        "\n  See page 214\n",
    ],
)
def test_a_special_rule_that_is_only_a_pointer_is_rejected(pointer):
    assert rejects("special_rule", {**row_of("special_rule"), "text": pointer}), pointer


@pytest.mark.parametrize(
    "text",
    [
        "The vampire drains 1 Wound per round; see Chapter VI for rules on grappling.",
        "See Chapter VI. The vampire then drains 1 Wound per round until released.",
        "Seeds of doubt take root: the victim gains 1 Insanity Point.",
    ],
)
def test_resolved_text_that_merely_cites_something_is_accepted(text):
    doc = seed_file("special_rule", [{**row_of("special_rule"), "text": text}])
    assert validator("special_rule").is_valid(doc), why("special_rule", doc)


# --- enumerated columns data-model.md spells out ---------------------------


@pytest.mark.parametrize(
    "family,field,good,bad",
    [
        ("skill", "type", ["Basic", "Advanced"], ["basic", "Expert", "", None]),
        (
            "skill",
            "characteristic",
            ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"],
            ["Str", "int", "A", "W", "Mag", "", None],
        ),
        ("weapon", "class", ["Melee"], ["melee", "Ranged", None]),
        ("armour", "type", ["Light", "Medium", "Heavy"], ["light", "Plate", None]),
        (
            "lore",
            "type",
            ["Petty", "Lesser", "Arcane", "Dark", "Divine", "Ritual"],
            ["petty", "Chaos", None],
        ),
        ("career", "type", ["Basic", "Advanced"], ["basic", "Expert", "", None]),
        # Benchmark is load-bearing: it holds Johann Schmidt, so the
        # slaughter-margin simulator loads its opponent from this table rather
        # than from a hard-coded literal. Removing it from the enum passed
        # everything until it was named here and seeded as a fixture row.
        (
            "stat_block",
            "kind",
            ["Creature", "NPC", "Animal", "Mount", "Benchmark"],
            ["creature", "Ally", "PC", "", None],
        ),
    ],
)
def test_enumerated_columns_accept_only_the_printed_values(family, field, good, bad):
    for value in good:
        doc = seed_file(family, [{**row_of(family), field: value}])
        assert validator(family).is_valid(doc), why(family, doc)
    for value in bad:
        assert rejects(family, {**row_of(family), field: value}), f"{field}={value!r}"


# --- labels: not enumerated, but not a free string either ------------------


@pytest.mark.parametrize(
    "family,field",
    [
        ("trapping", "category"),
        ("trapping", "availability"),
        ("weapon", "groupName"),
        ("weapon", "availability"),
        ("armour", "availability"),
        # The sixth label site. `Common Animals.md:226` prints `Very Easy` with
        # two trailing spaces, so the same printed rung would fragment into two
        # labels across the 85-profile regression set the simulator is
        # calibrated against.
        ("stat_block", "slaughterMarginPrinted"),
    ],
)
def test_labels_reject_the_casings_and_spacings_that_fragment_a_grouping(family, field):
    good = row_of(family)[field]
    doc = seed_file(family, [{**row_of(family), field: good}])
    assert validator(family).is_valid(doc), why(family, doc)
    for bad in (good.lower(), f" {good}", f"{good} ", good.replace(" ", "  "), "\t" + good):
        if bad == good:
            continue
        assert rejects(family, {**row_of(family), field: bad}), f"{family}.{field}={bad!r}"


# --- every declared bound is pinned by something ---------------------------


# The four helpers this sweep is built on moved to conftest.py when story 1d
# needed the same walk for character.v1: one owner, so a fix to the walk reaches
# both callers. Only the fixtures and the exemption set differ per module.


@pytest.mark.parametrize("family", FAMILIES)
def test_every_declared_bound_at_every_depth_is_pinned(family):
    """Generic, so a new family and a new nesting level both inherit it.

    Story 1c is the first story whose fields live below ``$defs/row`` -- in
    ``advance``, ``skillOption``, ``trappingOption``, ``skill``, ``weapon``,
    ``armour`` and ``entry`` -- and a sweep that read only the row's own
    properties left every one of those bounds unpinned: dropping a `minLength`,
    a `minimum` or a `uniqueItems` down there changed nothing observable. So the
    walk follows the fixture, not one level of the schema.

    Three probes are **unconditional**, because they are contract-wide rules and
    not per-field bounds: no field accepts an empty string, no integer field
    accepts a negative or its own string form, and no collection accepts a
    byte-identical duplicate. Reading each keyword off the node before probing it
    -- which is what the row-level sweep did -- means a *deleted* keyword deletes
    its own probe, so the sweep can only ever catch a bound being widened, never
    one being removed. Measured on 36 single-constraint mutations of these four
    schemas: with the keyword-gated probes only, 24 survived.

    ``pattern``, ``minItems`` and ``maximum`` stay keyword-derived -- an empty
    array and a specific ceiling are legal in most places, so there is no
    contract-wide constant to assert -- and each is additionally pinned by a
    named test above. Fields whose fixture value is null are unreachable here and
    are covered by their own named tests.
    """
    schema = seed_schema(family)
    probed: list[str] = []
    for row in VALID_ROWS[family]:
        found: list = []
        bound_probes(schema, schema["$defs"]["row"], row, [], found)
        for path, keyword, probe in found:
            where = "/".join(map(str, path))
            broken = set_at(copy.deepcopy(row), path, probe)
            assert rejects(family, broken), (
                f"{family}: {where} declares {keyword}, but {probe!r} was accepted"
            )
            probed.append(f"{where}.{keyword}")
    assert probed, f"{family}: no bound probed -- the pass would pass vacuously"


# --- fields with real consumers, asserted rather than assumed --------------


@pytest.mark.parametrize(
    "family,field",
    [
        ("skill", "isGrouped"),
        ("talent", "isTrait"),
        ("talent", "hasUnextractedRules"),
        ("lore", "isNpcOnly"),
        ("weapon", "twoHanded"),
        ("weapon", "natural"),
        ("weapon", "unarmed"),
        ("critical_effect", "isPermanent"),
        ("career", "requiresInsanity"),
    ],
)
def test_real_boolean_fields_are_required_and_strictly_boolean(family, field):
    """These drive UI markers, API filters and the advancement engine."""
    assert rejects(family, {k: v for k, v in row_of(family).items() if k != field})
    for bad in ("true", 1, 0, None):
        assert rejects(family, {**row_of(family), field: bad}), f"{field}={bad!r}"


def test_a_race_row_carries_no_column_key_field():
    """The slug *is* the table column key -- one value, one owner, nothing to drift."""
    assert rejects("race", {**row_of("race"), "tableColumnKey": "Wood Elf"})
    assert set(seed_schema("race")["$defs"]["row"]["properties"]) == {"slug", "name", "sourceBook"}


def test_a_lore_skill_is_a_slug_plus_a_specialisation():
    """A grouped skill is one row; the specialisation lives on the linker."""
    for link in (
        {"skillSlug": "channelling", "specialisation": None},
        {"skillSlug": "arcane-lore", "specialisation": "Fire"},
        None,
    ):
        doc = seed_file("lore", [{**row_of("lore"), "loreSkill": link}])
        assert validator("lore").is_valid(doc), why("lore", doc)
    for bad in (
        "Arcane Lore (Fire)",
        {"skillSlug": "arcane-lore"},
        {"specialisation": "Fire"},
        {"skillSlug": "arcane-lore", "specialisation": "Fire", "mastery": 10},
        {"skillSlug": "Arcane Lore", "specialisation": "Fire"},
    ):
        assert rejects("lore", {**row_of("lore"), "loreSkill": bad}), bad


def test_a_spell_points_at_its_lore_by_slug_not_by_id():
    """Integer ids are not stable across a reseed (data-model.md §2.7)."""
    assert "loreSlug" in seed_schema("spell")["$defs"]["row"]["properties"]
    assert rejects("spell", {**row_of("spell"), "loreSlug": 7})


def test_talent_max_times_is_nullable_but_never_zero():
    for good in (1, 3, None):
        doc = seed_file("talent", [{**row_of("talent"), "maxTimes": good}])
        assert validator("talent").is_valid(doc), why("talent", doc)
    for bad in (0, -1, "1", 1.5):
        assert rejects("talent", {**row_of("talent"), "maxTimes": bad}), bad


def test_armour_covers_at_least_one_known_location():
    for bad in ([], ["Wing"], ["Body", "Body"], "Body", None):
        assert rejects("armour", {**row_of("armour"), "locationsCovered": bad}), bad


def test_the_two_location_vocabularies_stay_separate_and_say_why():
    """Both are correct per §1.5 -- armour is the plural human-body table,
    criticals are the limb struck plus AP-7's Wing. Each says so, so the next
    reader does not helpfully unify them."""
    armour = seed_schema("armour")["$defs"]["row"]["properties"]["locationsCovered"]
    critical = seed_schema("critical_effect")["$defs"]["row"]["properties"]["location"]
    assert armour["items"]["enum"] == ["Head", "Arms", "Body", "Legs"]
    assert critical["enum"] == ["Arm", "Leg", "Head", "Body", "Wing"]
    assert "Wing" in armour["$comment"] and "Wing" in critical["$comment"]


# --- primitives have one owner ---------------------------------------------


@pytest.mark.parametrize("family", FAMILIES)
def test_primitives_are_referenced_never_redefined(family):
    """Widened past ``pattern`` to ``enum``, which is the case that occurred.

    A local copy of a shared def is a second owner, and the copy is the one that
    goes stale.
    """
    owned = {}
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))["$defs"]
    for name, node in common.items():
        for keyword in ("pattern", "enum"):
            if keyword in node:
                owned[(keyword, json.dumps(node[keyword], sort_keys=True))] = name
    for path, node in _walk(seed_schema(family)):
        for keyword in ("pattern", "enum"):
            if keyword in node:
                key = (keyword, json.dumps(node[keyword], sort_keys=True))
                assert key not in owned, f"{family}:{path} redefines common's {owned[key]!r}"


COMMON = "https://gardenofmorr.local/schema/common.schema.json#/$defs/"


@pytest.mark.parametrize("family", FAMILIES)
def test_the_shared_slug_def_has_exactly_one_owner(family):
    """Thirteen inline `slug`-or-`qualifiedSlug` copies were thirteen places for
    AD-4's qualified form to drift. Every slug-shaped field points at the one
    def now, and no file may re-compose the pair locally."""
    for path, node in _walk(seed_schema(family)):
        refs = {m.get("$ref") for m in node.get("anyOf", []) if isinstance(m, dict)}
        assert refs != {COMMON + "slug", COMMON + "qualifiedSlug"}, (
            f"{family}:{path} re-inlines common's anySlug instead of $ref'ing it"
        )
    if family in SLUGGED:
        assert COMMON + "anySlug" in _seed_text(family), family


# --- the validator's own seed checks ---------------------------------------


def test_a_dangling_ref_in_a_seed_schema_is_reported(tmp_path):
    """Nothing else forces a seed schema's $refs to resolve: it validates no
    instance until story 2's rows exist, so a primitive reference pointing
    nowhere would ship with the field it constrains unconstrained."""
    doc = seed_schema("weapon")
    doc["$defs"]["row"]["properties"]["sourceBook"] = {
        "$ref": "https://gardenofmorr.local/schema/common.schema.json#/$defs/bookCodeTYPO"
    }
    root = fixture_root(tmp_path, schemas={"weapon.seed.schema.json": doc})
    errors = errors_for(root)
    assert any(
        "weapon.seed.schema.json" in e and "unresolvable $ref" in e for e in errors
    ), joined(errors)


def test_a_dangling_local_ref_is_reported(tmp_path):
    doc = seed_schema("race")
    doc["properties"]["rows"]["items"] = {"$ref": "#/$defs/rows"}
    root = fixture_root(tmp_path, schemas={"race.seed.schema.json": doc})
    assert any("unresolvable $ref" in e for e in errors_for(root)), joined(errors_for(root))


def test_the_validator_rejects_a_seed_schema_whose_family_is_not_its_filename(tmp_path):
    doc = seed_schema("weapon")
    doc["$id"] = doc["$id"].replace("weapon.seed", "armour2.seed")
    root = fixture_root(tmp_path, schemas={"armour2.seed.schema.json": doc})
    errors = errors_for(root)
    assert any(
        "armour2.seed.schema.json" in e and "must not lie about itself" in e for e in errors
    ), joined(errors)


def test_the_validator_rejects_a_seed_schema_for_an_unknown_family(tmp_path):
    doc = schema_doc(
        "mutation.seed.schema.json",
        type="object",
        additionalProperties=False,
        required=["family", "rows"],
        properties={
            "family": {"const": "mutation"},
            "rows": {"type": "array", "items": {"$ref": "#/$defs/row"}, "uniqueItems": True},
        },
        **{"$defs": {"row": {"type": "object", "additionalProperties": False,
                             "required": ["sourceBook"], "properties": {"sourceBook": {}}}}},
    )
    root = fixture_root(tmp_path, schemas={"mutation.seed.schema.json": doc})
    errors = errors_for(root)
    assert any("is not a value of common.schema.json's family enum" in e for e in errors), joined(errors)


def test_two_files_may_not_claim_one_family(tmp_path):
    root = fixture_root(tmp_path, schemas={"nested/race.seed.schema.json": seed_schema("race")})
    errors = errors_for(root)
    assert any("already claimed by" in e and "one schema per family" in e for e in errors), joined(errors)


def test_a_broken_common_schema_does_not_silently_disable_the_family_check(tmp_path):
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))
    del common["$defs"]["family"]
    root = fixture_root(tmp_path, schemas={"common.schema.json": common})
    errors = errors_for(root)
    assert any("seed family names not checked" in e for e in errors), joined(errors)


@pytest.mark.parametrize(
    "break_it,expected",
    [
        (lambda d: d.pop("additionalProperties"), "additionalProperties false"),
        (lambda d: d.__setitem__("required", ["family"]), "require exactly family and rows"),
        (lambda d: d["properties"].pop("rows"), "properties/rows must be an array"),
        (
            lambda d: d["properties"]["rows"].__setitem__("items", {"type": "object"}),
            "properties/rows must be an array",
        ),
        (lambda d: d["properties"]["rows"].pop("uniqueItems"), "must set uniqueItems"),
        (lambda d: d.pop("$defs"), "no $defs/row"),
        (lambda d: d["$defs"]["row"].pop("additionalProperties"), "$defs/row must be type object"),
        (
            lambda d: d["$defs"]["row"]["required"].remove("sourceBook"),
            "every row property must be required",
        ),
        (
            lambda d: (d["$defs"]["row"]["required"].remove("sourceBook"),
                       d["$defs"]["row"]["properties"].pop("sourceBook")),
            "rows must require sourceBook",
        ),
    ],
)
def test_the_validator_polices_the_envelope_of_a_file_it_has_never_seen(tmp_path, break_it, expected):
    """The uniformity rules live in the validator, not only in a test that
    iterates the committed files -- otherwise nothing polices the fifteenth."""
    doc = seed_schema("race")
    break_it(doc)
    root = fixture_root(tmp_path, schemas={"race.seed.schema.json": doc})
    errors = errors_for(root)
    assert any(expected in e for e in errors), f"expected {expected!r} in:\n{joined(errors)}"


def test_a_committed_seed_schema_trips_none_of_those(tmp_path):
    assert errors_for(fixture_root(tmp_path)) == []


def test_a_book_code_enum_in_a_seed_schema_still_exits_non_zero(tmp_path):
    """Story 1's AD-7 guard must keep applying to the new files."""
    doc = seed_schema("weapon")
    doc["$defs"]["row"]["properties"]["sourceBook"] = {"enum": ["WFRPCore", "OWB", "NDM"]}
    root = fixture_root(tmp_path, schemas={"weapon.seed.schema.json": doc})
    errors = errors_for(root)
    assert any("weapon.seed.schema.json" in e and "never an enum" in e for e in errors), joined(errors)


# --- story 1c: the four families that carry child collections ---------------

CAREER_LIKE = ["career", "creature_career"]
# §1.6: the same shape, so the advancement engine treats both through one
# interface. One list, because two byte-identical ones can drift.
CAREER_CHILDREN = ["advances", "skillOptions", "talentOptions", "trappingOptions", "exits"]

CHILD_COLLECTIONS = {
    "career": CAREER_CHILDREN,
    "creature_career": CAREER_CHILDREN,
    "stat_block": [
        "characteristics", "skills", "talents", "weapons", "armour", "trappings", "specialRules", "lores", "spells",
    ],
    "random_table": ["entries"],
}
NESTED = sorted(CHILD_COLLECTIONS)

# One reachable object inside each child collection, as a path from the row.
CHILD_OBJECTS = [
    ("career", ["advances", 0]),
    ("career", ["skillOptions", 0, 0]),
    ("career", ["trappingOptions", 0, 0]),
    ("career", ["trappingOptions", 0, 0, "items", 0]),
    ("creature_career", ["advances", 0]),
    ("creature_career", ["skillOptions", 0, 0]),
    ("creature_career", ["trappingOptions", 0, 0]),
    ("creature_career", ["trappingOptions", 0, 0, "items", 0]),
    ("stat_block", ["characteristics"]),
    ("stat_block", ["skills", 0, 0]),
    ("stat_block", ["talents", 0, 0]),
    ("stat_block", ["weapons", 0, 0]),
    ("stat_block", ["armour", 0]),
    ("random_table", ["entries", 0]),
]

# What the parent key would be called if a child carried one, per family.
PARENT_KEY = {
    "career": "careerId",
    "creature_career": "creatureCareerId",
    "stat_block": "statBlockId",
    "random_table": "tableId",
}


def with_child_field(family: str, pointer: list, field: str, value) -> dict:
    """A copy of the family's first valid row with one field set inside a child.

    The path is asserted rather than indexed blind: a fixture whose first row has
    an empty collection at the pointer would otherwise raise IndexError, and a
    test that dies on its own setup proves nothing about the schema.
    """
    row = copy.deepcopy(row_of(family))
    node = row
    for i, step in enumerate(pointer):
        here = "/".join(map(str, pointer[:i] or ["(row)"]))
        if isinstance(step, int):
            assert isinstance(node, list) and len(node) > step, (
                f"{family}: no element {step} at {here} -- the first fixture row must reach "
                f"this child for the probe to be constructible"
            )
        else:
            assert isinstance(node, dict) and step in node, f"{family}: no {step!r} at {here}"
        node = node[step]
    assert isinstance(node, dict), f"{family}: {pointer} does not name an object"
    node[field] = value
    return row


@pytest.mark.parametrize("family", NESTED)
def test_a_nested_family_declares_its_child_collections(family):
    """The children are the point of these four: 1b took the flat families and
    deliberately left the ones carrying collections. A child quietly dropped
    would leave every other test here passing over a smaller row."""
    props = seed_schema(family)["$defs"]["row"]["properties"]
    missing = [c for c in CHILD_COLLECTIONS[family] if c not in props]
    assert missing == [], f"{family}: {missing}"


@pytest.mark.parametrize("family,pointer", CHILD_OBJECTS)
def test_an_unknown_field_in_a_child_object_is_rejected_naming_it(family, pointer):
    """additionalProperties false has to reach every depth, not just the row."""
    row = with_child_field(family, pointer, "speciailsation", "Fire")
    errors = list(validator(family).iter_errors(seed_file(family, [row])))
    assert errors, f"{family} accepted an unnamed field at {pointer}"
    assert any("speciailsation" in e.message for e in errors), [e.message for e in errors]


@pytest.mark.parametrize("family,pointer", CHILD_OBJECTS)
def test_a_child_may_not_carry_its_parent_key(family, pointer):
    """Nesting already says which parent the child belongs to. Carrying the key
    too would be two owners of one fact, and a seed row has no surrogate key to
    carry anyway.

    Parametrized over the same list as the unknown-field test rather than a
    second hand-maintained one, which covered 6 of these 11.
    """
    key = PARENT_KEY[family]
    assert rejects(family, with_child_field(family, pointer, key, 7)), f"{family}.{key}"


# --- choice groups: arrays of arrays, not a flat list plus an index ---------

GROUPS = {
    "skillOptions": [
        [
            {"skillSlug": "gossip", "specialisation": None},
            {"skillSlug": "academic-knowledge", "specialisation": "Law"},
        ],
        [{"skillSlug": "concealment", "specialisation": None}],
    ],
    "talentOptions": [["coolheaded", "street-fighting"], ["public-speaking"]],
    "trappingOptions": [
        [
            {"text": "Rope", "quantity": 1,
             "items": [{"kind": "trapping", "slug": "rope-20-yards", "quantity": 1, "craftsmanship": None}],
             "remainder": None},
            {"text": "Sack", "quantity": 2, "items": [], "remainder": None},
        ],
        [{"text": "Writing kit", "quantity": 1,
          "items": [{"kind": "trapping", "slug": "writing-kit", "quantity": 1, "craftsmanship": None}],
          "remainder": None}],
    ],
}


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("field", sorted(GROUPS))
def test_a_choice_group_is_an_inner_array_and_a_single_element_group_is_mandatory(family, field):
    """`[[a, b], [c]]` -- one inner array per group, alternatives inside it, and
    `[c]` is a mandatory pick rather than a one-way choice."""
    doc = seed_file(family, [{**row_of(family), field: GROUPS[field]}])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("field", sorted(GROUPS))
def test_an_empty_choice_group_is_rejected(family, field):
    """A group with no options is not a choice."""
    assert rejects(family, {**row_of(family), field: [[]]}), f"{family}.{field}"


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("field", sorted(GROUPS))
def test_a_flat_option_list_is_rejected(family, field):
    """The grouping is the structure. A flat list is the shape that needs a
    groupIndex beside it, and the malformed states -- a duplicate index, a gap in
    the sequence, an orphan claiming a group that does not exist -- are exactly
    what the array of arrays makes unrepresentable."""
    assert rejects(family, {**row_of(family), field: GROUPS[field][0]}), f"{family}.{field}"


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_an_option_may_not_carry_a_group_index(family):
    """GroupIndex is the inner array's position; build-rulesdb reconstructs it.
    Carrying it as a field would be the second owner the nesting removed."""
    assert rejects(family, with_child_field(family, ["skillOptions", 0, 0], "groupIndex", 0))


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("field", sorted(GROUPS))
def test_a_repeated_alternative_inside_one_group_is_rejected(family, field):
    """The same option twice in one group is a parser artefact, not a choice."""
    option = GROUPS[field][0][0]
    row = {**row_of(family), field: [[option, copy.deepcopy(option)]]}
    assert rejects(family, row), f"{family}.{field}"


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("field", sorted(GROUPS))
def test_a_repeated_choice_group_is_rejected(family, field):
    """The identical artefact one level up. `[[gossip], [gossip]]` would become
    two mandatory picks of one skill, because the group index is positional and
    has no value to compare."""
    group = GROUPS[field][0]
    row = {**row_of(family), field: [group, copy.deepcopy(group)]}
    assert rejects(family, row), f"{family}.{field}"


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_career_with_no_exits_is_terminal_not_malformed(family):
    """`**Career Exits:** None` is printed (`Creature Careers.md:74`), so the
    empty array is a real state and every exit named in the corpus is itself a
    career of the same family."""
    doc = seed_file(family, [{**row_of(family), "exits": []}])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize(
    "family,field",
    [
        ("career", "exits"),
        ("creature_career", "exits"),
        ("stat_block", "specialRules"),
        ("stat_block", "lores"),
        ("stat_block", "spells"),
    ],
)
@pytest.mark.parametrize("bad", ["Zealot", "the zealot career", "zealot ", "Night Vision", 7])
def test_a_slug_array_holds_slugs_and_never_display_names(family, field, bad):
    """The items' `$ref` is the only thing standing between these arrays and a
    free string, and swapping it for `{"type": "string"}` was invisible: every
    fixture value happens to be a legal slug, so nothing failed."""
    assert rejects(family, {**row_of(family), field: [bad]}), f"{family}.{field}={bad!r}"


# --- fix-pass additions: stat_block choice groups, wildcard talents, parameter -


@pytest.mark.parametrize("field", ["talents", "weapons"])
def test_stat_block_talents_and_weapons_are_choice_groups_like_career_options(field):
    """Fix-pass addition (post-story-8): the same array-of-arrays shape
    `career.talentOptions` already uses -- a flat option list (the pre-fix-
    pass shape) is rejected the same way `test_a_flat_option_list_is_rejected`
    already proves for career/creature_career."""
    row = row_of("stat_block")
    flat = [g[0] for g in row[field]]  # the old, pre-fix-pass flat shape
    assert rejects("stat_block", {**row, field: flat}), f"stat_block.{field}"


def test_a_stat_block_talent_group_may_hold_two_alternatives():
    row = row_of("stat_block")
    group = [
        {"talentSlug": "specialist-weapon-group-cavalry", "parameter": None},
        {"talentSlug": "specialist-weapon-group-throwing", "parameter": None},
    ]
    doc = seed_file("stat_block", [{**row, "talents": [group]}])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)


def test_a_stat_block_weapon_group_may_hold_two_alternatives():
    row = row_of("stat_block")
    group = [
        {"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None},
        {"weaponSlug": "shield", "quantity": None, "note": None, "damageFormula": None},
    ]
    doc = seed_file("stat_block", [{**row, "weapons": [group]}])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)


def test_a_stat_block_talent_carries_its_printed_parameter():
    """`Scales (3)` -> `{talentSlug: "scales", parameter: 3}` (DEF-7) -- never
    a fabricated `scales-3` slug."""
    row = with_child_field("stat_block", ["talents", 0, 0], "parameter", 3)
    doc = seed_file("stat_block", [row])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)


def test_a_wildcard_talent_option_is_accepted_on_career_and_creature_career():
    """Fix-pass addition (DEF-5a): `Lesser Magic (any two)` ->
    `{wildcardFamily, count}`, its own single-element mandatory group."""
    for family in CAREER_LIKE:
        row = row_of(family)
        doc = seed_file(family, [{**row, "talentOptions": [[{"wildcardFamily": "lesser-magic", "count": 2}]]}])
        assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_wildcard_talent_option_rejects_an_unknown_family(family):
    row = row_of(family)
    row = {**row, "talentOptions": [[{"wildcardFamily": "not-a-real-family", "count": 2}]]}
    assert rejects(family, row), f"{family}.talentOptions wildcardFamily"


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_wildcard_talent_option_may_not_mix_a_slug_and_wildcard_fields(family):
    """`talentChoice` is `anyOf` a bare slug or `wildcardTalent` -- never both
    at once on the same option."""
    row = row_of(family)
    row = {**row, "talentOptions": [[{"wildcardFamily": "lesser-magic", "count": 2, "talentSlug": "coolheaded"}]]}
    assert rejects(family, row), f"{family}.talentOptions mixed shape"


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_trapping_quantity_is_nullable_and_bounded(family):
    """Null is not 1. Defaulting an absent count would make `1 Sword` and
    `Sword` indistinguishable -- the same loss `nullableCharacteristic` refuses
    for a `–` characteristic."""
    for good in (1, 12, None):
        row = with_child_field(family, ["trappingOptions", 0, 0], "quantity", good)
        doc = seed_file(family, [row])
        assert validator(family).is_valid(doc), why(family, doc)
    for bad in (0, -1, 101, 10**6, "1", 1.5, True):
        assert rejects(family, with_child_field(
            family, ["trappingOptions", 0, 0], "quantity", bad)), bad


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_trapping_link_names_its_kind_and_slug(family):
    """A linked item is a trapping, weapon or armour row by slug (2026-11-17),
    with its own count and, for weapons and armour, a craftsmanship grade."""
    link = ["trappingOptions", 0, 0, "items", 0]
    for field, bad in (("kind", "gem"), ("kind", None), ("slug", None), ("quantity", 0),
                       ("quantity", 101), ("craftsmanship", "Superb")):
        assert rejects(family, with_child_field(family, link, field, bad)), (field, bad)
    for good in ("trapping", "weapon", "armour"):
        row = with_child_field(family, link, "kind", good)
        doc = seed_file(family, [row])
        assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_remainder_needs_linked_items(family):
    """The remainder is what the links leave of the printed text. An option with
    no links keeps its whole text, so a remainder beside empty links is a second
    copy of it."""
    option = ["trappingOptions", 0, 0]
    assert rejects(family, with_child_field(family, option, "items", []))
    row = with_child_field(family, option, "remainder", None)
    doc = seed_file(family, [row])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", CAREER_LIKE)
def test_a_trapping_option_no_longer_carries_a_trapping_slug(family):
    """`items` replaced the single `trappingSlug` (2026-11-17); the old field is unknown."""
    assert rejects(family, with_child_field(family, ["trappingOptions", 0, 0], "trappingSlug", None))


def test_a_starting_profile_bonus_is_positive_and_names_a_profile_key():
    """Coolheaded, Hardy, Very Strong and the rest raise the Starting Profile
    (2026-11-17): a Main characteristic, Wounds or Movement, by a positive amount."""
    talent = VALID_ROWS["talent"][1]
    for good in ([], [{"characteristic": "W", "bonus": 1}], [{"characteristic": "M", "bonus": 1}],
                 [{"characteristic": "Fel", "bonus": 5}]):
        doc = seed_file("talent", [{**talent, "startingProfileBonus": good}])
        assert validator("talent").is_valid(doc), why("talent", doc)
    for bad in ([{"characteristic": "S", "bonus": 0}], [{"characteristic": "S", "bonus": -5}],
                [{"characteristic": "SB", "bonus": 1}], [{"characteristic": "IP", "bonus": 1}],
                [{"bonus": 5}], [{"characteristic": "S", "bonus": 5, "condition": None}], None):
        assert rejects("talent", {**talent, "startingProfileBonus": bad}), bad


# --- career: the two extracted facts, and the verbatim note ----------------


def test_a_race_restriction_is_race_slugs_or_null():
    """The races that may enter the career, from its own note (2026-11-17; it was
    Table 2-5's starting-career dashes), keyed by race slug -- `wood-elf`, not
    `elf`. An array because a note can name any subset of the four races; null
    because a career open to everyone has no restriction, and empty because a
    career no race may enter is not a career."""
    for good in (None, ["dwarf"], ["dwarf", "human"], ["wood-elf"]):
        doc = seed_file("career", [{**row_of("career"), "raceRestriction": good}])
        assert validator("career").is_valid(doc), why("career", doc)
    for bad in ([], "dwarf", ["Dwarf"], ["dwarf", "dwarf"], ["Only Dwarfs can enter this career"]):
        assert rejects("career", {**row_of("career"), "raceRestriction": bad}), bad


@pytest.mark.parametrize(
    "note",
    [
        "Only Dwarfs can enter this career.",
        "If this is your Starting Career, you are from Norsca.",
        "you must have at least one insanity to enter this career",
        "**Note:** Only Dwarfs can enter this career",
        None,
    ],
)
def test_a_career_note_is_kept_verbatim(note):
    """Stored verbatim and always displayed; only RaceRestriction and
    RequiresInsanity are extracted, and neither from this text. Nothing here may
    reject a line for how it is written -- so no pattern, only non-emptiness."""
    doc = seed_file("career", [{**row_of("career"), "note": note}])
    assert validator("career").is_valid(doc), why("career", doc)
    assert rejects("career", {**row_of("career"), "note": ""})


def test_the_career_note_carries_no_pattern():
    node = seed_schema("career")["$defs"]["row"]["properties"]["note"]
    assert "pattern" not in node, "the note is verbatim prose, never parsed"


# --- advances: one shape, two readings -------------------------------------


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("stat", ["WS", "Fel", "A", "W", "M", "Mag"])
def test_an_advance_names_an_advanceable_characteristic(family, stat):
    row = with_child_field(family, ["advances", 0], "stat", stat)
    doc = seed_file(family, [row])
    assert validator(family).is_valid(doc), why(family, doc)


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("stat", ["IP", "FP", "SB", "TB", "ws", "Strength", "", None])
def test_an_advance_may_not_name_a_derived_or_unbuyable_characteristic(family, stat):
    """IP and FP are never bought -- no career prints `IP +n` or `FP +n`, and
    Chapter IX forbids buying Fate Points with experience. SB and TB are derived
    from S and T and are never advanced (data-model.md §2.2)."""
    assert rejects(family, with_child_field(family, ["advances", 0], "stat", stat)), stat


@pytest.mark.parametrize("family", CAREER_LIKE)
@pytest.mark.parametrize("value", [0, -5, "5", "+5", 1.5, None, 101, 10**6])
def test_an_advance_value_is_a_positive_bounded_integer(family, value):
    """A `—` in the scheme is the row's absence, never a zero, and the printed
    `+` and `%` are not part of the stored value. The ceiling is the percentile
    scale's: Careers List Core.md's own maxima are +40% and +8, so 101 is a
    parser that has read a characteristic column or a cost as an advance."""
    assert rejects(family, with_child_field(family, ["advances", 0], "value", value)), value


@pytest.mark.parametrize("shared", ["advance", "skillOption", "trappingOption", "trappingLink"])
def test_both_career_families_carry_the_same_child_shapes(shared):
    """§1.6: the same shape, so the advancement engine treats both through one
    interface. The difference is that a creature career's value is a flat +X and
    never a percentage, which is a reading, not a field.

    All three duplicated defs, not just `advance` -- silent drift between them is
    the whole risk the deliberate duplication accepts, and only one of the three
    was pinned.
    """
    shapes = {f: seed_schema(f)["$defs"][shared] for f in CAREER_LIKE}
    left, right = shapes["career"], shapes["creature_career"]
    assert set(left["properties"]) == set(right["properties"]), shared
    assert sorted(left["required"]) == sorted(right["required"]), shared
    for field in left["properties"]:
        for keyword in ("type", "enum", "minimum", "maximum", "minLength", "$ref"):
            assert left["properties"][field].get(keyword) == right["properties"][field].get(
                keyword
            ), f"{shared}.{field}: {keyword} drifted between the two families"


def test_a_creature_career_carries_no_career_only_field():
    """No Basic/Advanced tier, no note, no race restriction, no insanity gate:
    §1.6 names none of them, and a field the authority does not name is an
    unknown field, not an optional one."""
    props = seed_schema("creature_career")["$defs"]["row"]["properties"]
    for absent in ("type", "note", "raceRestriction", "requiresInsanity"):
        assert absent not in props, absent
        assert rejects("creature_career", {**row_of("creature_career"), absent: None}), absent


# --- stat block: null is not zero ------------------------------------------


CHARACTERISTIC_KEYS = [
    "WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel",
    "A", "W", "SB", "TB", "M", "Mag", "IP", "FP",
]


def test_the_sixteen_characteristics_are_named_and_not_merely_counted():
    """A count, a `$ref` check and `additionalProperties` all pass for `Agi`
    instead of `Ag` or `Wp` instead of `WP`, and every consumer then breaks on a
    key it cannot find -- the AD-6 failure that surfaces in the language that did
    not make the mistake. So the keys are asserted literally, in order."""
    node = seed_schema("stat_block")["$defs"]["characteristics"]
    assert list(node["properties"]) == CHARACTERISTIC_KEYS
    assert sorted(node["required"]) == sorted(CHARACTERISTIC_KEYS)


def test_every_characteristic_is_nullable_and_the_profile_is_complete():
    props = seed_schema("stat_block")["$defs"]["characteristics"]["properties"]
    for name, node in props.items():
        assert "$ref" in node, f"{name} is defined inline instead of by $ref"
        assert node["$ref"].endswith("#/$defs/nullableCharacteristic"), name
    row = copy.deepcopy(row_of("stat_block"))
    del row["characteristics"]["Mag"]
    assert rejects("stat_block", row), "a characteristic is a null, never an absent key"


@pytest.mark.parametrize("field", ["race", "careerSlug"])
def test_a_stat_block_pointer_takes_a_slug_and_never_a_display_name(field):
    """Both are null on a creature, which is what let them be narrowed to
    `{"type": "null"}` undetected -- making it impossible to seed any profile of
    a playable race or any NPC naming a career. The Benchmark fixture carries
    both for real; these are the accept and reject edges around it.

    `careerSlug` deliberately holds *either* family's slug: `Creature
    Careers.md:8` says a monster may use a career from Chapter 3, and slugs are
    globally unique, so one field resolves against both.
    """
    for good in ("human", "outlaw-chief", "ndm:vampire-thrall", None):
        doc = seed_file("stat_block", [{**row_of("stat_block"), field: good}])
        assert validator("stat_block").is_valid(doc), why("stat_block", doc)
    for bad in ("Human", "Wood Elf", "outlaw chief", "NDM:vampire-thrall", 7, ""):
        assert rejects("stat_block", {**row_of("stat_block"), field: bad}), bad


@pytest.mark.parametrize("sentinel", ["None", "none", "None."])
def test_no_armour_is_the_empty_collection_and_never_a_none_sentinel(sentinel):
    """One fact, one encoding -- the way null-versus-0 is settled for a
    characteristic. `Armour: None` with zeroed points and a profile printing no
    armour line are the same state, and two spellings of it is the drift that
    makes a reader ask which one the loader honoured."""
    assert rejects("stat_block", with_child_field(
        "stat_block", ["armour", 0], "armourText", sentinel))
    doc = seed_file("stat_block", [{**row_of("stat_block"), "armour": []}])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)
    # Anchored, so a real armour line that merely starts with those letters lives.
    kept = with_child_field("stat_block", ["armour", 0], "armourText", "Nonesuch Plate")
    doc = seed_file("stat_block", [kept])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)


def test_a_null_characteristic_and_a_zero_one_are_both_accepted_and_stay_distinct():
    """A Skeleton's Int is null and can never be tested; a Zombie's BS is 0, can
    be asked to shoot, and always fails. `Mindless` depends on the difference, so
    the parser must not default `–` to zero."""
    skeleton = VALID_ROWS["stat_block"][1]
    assert skeleton["characteristics"]["Int"] is None
    assert skeleton["characteristics"]["BS"] == 0
    doc = seed_file("stat_block", [skeleton])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)
    for good in (None, 0, 45):
        row = copy.deepcopy(skeleton)
        row["characteristics"]["Int"] = good
        doc = seed_file("stat_block", [row])
        assert validator("stat_block").is_valid(doc), why("stat_block", doc)
    for bad in (-1, "0", "–", 1.5, True):
        row = copy.deepcopy(skeleton)
        row["characteristics"]["Int"] = bad
        assert rejects("stat_block", row), bad


def test_the_computed_slaughter_margin_is_null_in_the_seed():
    """Baked at build time -- the artifact is read-only, so a value that lives in
    it must be sealed in. The parser cannot know it, so a non-null here is a
    parser inventing a computation."""
    assert row_of("stat_block")["slaughterMarginComputed"] is None
    for bad in ("Average", 3, 0, False):
        assert rejects("stat_block", {**row_of("stat_block"), "slaughterMarginComputed": bad}), bad


def test_the_printed_slaughter_margin_keeps_its_caveat():
    """85 profiles carry one, and it is a label with an optional parenthetical --
    not a number, and not an enumerable rung."""
    for good in ("Average", "Challenging (Impossible without a magic weapon or spells)", None):
        doc = seed_file("stat_block", [{**row_of("stat_block"), "slaughterMarginPrinted": good}])
        assert validator("stat_block").is_valid(doc), why("stat_block", doc)


@pytest.mark.parametrize("mastery", [0, 10, 20])
def test_a_stat_block_skill_carries_its_printed_mastery(mastery):
    """`Intimidate +10%` is mastery 10, parsed from the suffix and never left in
    the skill name."""
    row = with_child_field("stat_block", ["skills", 0, 0], "mastery", mastery)
    doc = seed_file("stat_block", [row])
    assert validator("stat_block").is_valid(doc), why("stat_block", doc)


@pytest.mark.parametrize("mastery", [5, 30, -10, "10", None])
def test_a_malformed_stat_block_mastery_is_rejected(mastery):
    assert rejects("stat_block", with_child_field("stat_block", ["skills", 0, 0], "mastery", mastery))


@pytest.mark.parametrize("field", ["apHead", "apArms", "apBody", "apLegs"])
@pytest.mark.parametrize("bad", [-1, "3", 11, 45, 10**6])
def test_armour_points_are_per_location_and_bounded(field, bad):
    """The corpus's maximum on any location is 5, so 45 is a parser reading a
    hit-location range (`Body 56`) or a characteristic where an AP column was
    expected. Bounded at 10 rather than 5 so heavier printed armour stays a data
    edit."""
    assert rejects("stat_block", with_child_field("stat_block", ["armour", 0], field, bad))


def test_a_hit_location_table_is_a_namespaced_code():
    """A bare number is never a key, and §1.5 marks this field without the `?`
    that CareerSlug carries -- a profile printing no table takes the standard
    biped table rather than a null."""
    for bad in (None, "AP-1", "1", "WFRPCore:AP", ""):
        assert rejects("stat_block", {**row_of("stat_block"), "hitLocationTableCode": bad}), bad


# --- the random table engine ----------------------------------------------


def test_a_random_table_row_is_keyed_by_code_not_by_slug():
    props = seed_schema("random_table")["$defs"]["row"]["properties"]
    assert "slug" not in props and "code" in props
    row = {**row_of("random_table"), "slug": "insanities"}
    errors = list(validator("random_table").iter_errors(seed_file("random_table", [row])))
    assert errors, "random_table accepted a slug"
    assert any("slug" in e.message for e in errors), [e.message for e in errors]


@pytest.mark.parametrize("field", ["code", "supersededBy"])
@pytest.mark.parametrize("bad", ["9-1", "9", "WFRPCore", "WFRPCore:9", "wfrpcore 9-1", "", 7])
def test_a_table_is_named_by_a_namespaced_code_and_never_a_bare_number(field, bad):
    """One test for both fields, applying one rule: each must be a `tableCode`
    and not a free string. Neither adds a rule the primitive does not have --
    `owb:2-1` is legal in both places precisely because `tableCode` composes
    `bookCode`, which is deliberately `[A-Za-z]`. Two tests disagreeing about
    that was the contradiction this replaces.
    """
    assert rejects("random_table", {**row_of("random_table"), field: bad}), (field, bad)


@pytest.mark.parametrize("field", ["code", "supersededBy"])
def test_the_book_prefix_of_a_table_code_is_owned_by_the_primitive(field):
    good = "owb:2-1" if field == "supersededBy" else "owb:9-1"
    doc = seed_file("random_table", [{**row_of("random_table"), field: good}])
    assert validator("random_table").is_valid(doc), why("random_table", doc)


def test_a_lookup_table_carries_a_null_die_expression():
    """`WFRPCore:9-2` is keyed by Heal difficulty and `9-5` by difficulty label:
    both are lookups, and the null is the schema saying they are not rollable.
    It is a legal, expected value -- not a missing field."""
    lookup = VALID_ROWS["random_table"][1]
    assert lookup["dieExpression"] is None
    doc = seed_file("random_table", [lookup])
    assert validator("random_table").is_valid(doc), why("random_table", doc)
    assert rejects("random_table", {**lookup, "dieExpression": ""})


def test_the_die_expression_is_stored_as_written():
    """Unpatterned deliberately: data-model.md names no die grammar, the engine
    owns evaluation, and a pattern invented here could reject a printed value."""
    node = seed_schema("random_table")["$defs"]["row"]["properties"]["dieExpression"]
    assert "pattern" not in node and "enum" not in node
    for good in ("1d100", "1d10", "2d10", "d100"):
        doc = seed_file("random_table", [{**row_of("random_table"), "dieExpression": good}])
        assert validator("random_table").is_valid(doc), why("random_table", doc)


def test_an_entry_less_stub_must_carry_a_successor():
    """`WFRPCore:11-1` → `OWB:2-1`. A stub exists so a historical citation
    resolves; with no entries and no redirect it can neither be rolled nor
    followed, so it resolves to nothing and defeats the mechanism."""
    stub = VALID_ROWS["random_table"][2]
    assert stub["entries"] == [] and stub["supersededBy"]
    doc = seed_file("random_table", [stub])
    assert validator("random_table").is_valid(doc), why("random_table", doc)
    assert rejects("random_table", {**stub, "supersededBy": None})


def test_a_table_with_entries_needs_no_successor():
    """The conditional is one-way: supersession is not the ordinary case."""
    assert row_of("random_table")["supersededBy"] is None
    doc = seed_file("random_table", [row_of("random_table")])
    assert validator("random_table").is_valid(doc), why("random_table", doc)


@pytest.mark.parametrize("field", ["rollMin", "rollMax"])
@pytest.mark.parametrize("bad", [0, -1, 101, 1000, 1.5, "5", None])
def test_a_roll_outside_one_to_a_hundred_is_rejected(field, bad):
    """Percentile dice read 01-00: there is no 0 and no 101, and the two
    off-by-one defects in the corpus were both exactly this."""
    assert rejects("random_table", with_child_field("random_table", ["entries", 0], field, bad))


@pytest.mark.parametrize("value", [1, 50, 100])
def test_the_percentile_bounds_are_inclusive(value):
    row = with_child_field("random_table", ["entries", 0], "rollMin", value)
    row["entries"][0]["rollMax"] = value
    doc = seed_file("random_table", [row])
    assert validator("random_table").is_valid(doc), why("random_table", doc)


@pytest.mark.parametrize("key", ["wood-elf", "Human", "+1", "+10", "Very Hard", None])
def test_a_column_key_is_a_free_string(key):
    """A race slug for Tables 2-1…2-5, `+1`…`+10` for Table 6-3's critical-value
    columns, a difficulty label for the lookups, null for a single-column table.
    Enumerating it would stop the generic engine being generic."""
    row = with_child_field("random_table", ["entries", 0], "columnKey", key)
    doc = seed_file("random_table", [row])
    assert validator("random_table").is_valid(doc), why("random_table", doc)


def test_the_column_key_is_not_enumerated():
    node = seed_schema("random_table")["$defs"]["entry"]["properties"]["columnKey"]
    assert "enum" not in node and "pattern" not in node
    assert rejects("random_table", with_child_field("random_table", ["entries", 0], "columnKey", ""))


def test_an_entry_result_is_required_and_never_empty():
    """The payload of the whole engine: the thing a roll actually returns. It was
    required with a minLength and nothing asserted either."""
    assert rejects("random_table", with_child_field("random_table", ["entries", 0], "result", ""))
    row = copy.deepcopy(row_of("random_table"))
    del row["entries"][0]["result"]
    errors = list(validator("random_table").iter_errors(seed_file("random_table", [row])))
    assert errors, "an entry with no result was accepted"
    assert any("result" in e.message for e in errors), [e.message for e in errors]


def test_an_entry_result_may_point_at_the_row_it_names():
    """Table 9-1's results are `insanity` rows, which is why the generic engine
    earns its keep. null where the result is only text."""
    for good in ("the-fear", "ndm:the-fear", None):
        row = with_child_field("random_table", ["entries", 0], "resultRef", good)
        doc = seed_file("random_table", [row])
        assert validator("random_table").is_valid(doc), why("random_table", doc)
    for bad in ("The Fear", 7, ""):
        assert rejects("random_table", with_child_field(
            "random_table", ["entries", 0], "resultRef", bad)), bad


def test_the_invariants_json_schema_cannot_express_are_left_to_ingest():
    """Behaviour, not wording.

    `rollMin <= rollMax`, range contiguity over `1..N`, a mixed keyed/unkeyed
    column set, a self- or cycle-forming `supersededBy`, and a `resultRef` that
    resolves: 2020-12 can express none of them soundly, and an approximation
    would read as coverage. All are ingest assertions (AD-7) belonging to story
    2, where the rows exist -- so each of these is *accepted* here, deliberately.
    An earlier version of this test also matched substrings in the `$comment`,
    which tested the prose: rephrasing broke it while changing nothing.
    """
    reversed_range = with_child_field("random_table", ["entries", 0], "rollMin", 9)
    reversed_range["entries"][0]["rollMax"] = 2

    mixed_keys = copy.deepcopy(row_of("random_table"))
    mixed_keys["entries"][0]["columnKey"] = "human"  # the sibling stays null

    self_superseding = {**row_of("random_table"), "supersededBy": row_of("random_table")["code"]}

    dangling_ref = with_child_field(
        "random_table", ["entries", 0], "resultRef", "no-such-insanity"
    )

    for row in (reversed_range, mixed_keys, self_superseding, dangling_ref):
        doc = seed_file("random_table", [row])
        assert validator("random_table").is_valid(doc), why("random_table", doc)


def test_a_creature_career_requires_vampire_only():
    """Thrall, Vampire Count and Vampire Lord are vampire-only; the flag is required, never absent."""
    assert rejects("creature_career", {k: v for k, v in row_of("creature_career").items() if k != "vampireOnly"})

"""Tests for the per-family seed schemas.

One row of story 1b's I/O matrix, one reason, plus accepts and rejects per
family. Nothing here encodes today's schedule: the families come from
``common.schema.json`` and the files on disk, so a later story adding a family
fails one named test asking for a valid row rather than breaking the suite for
doing what it is meant to do.

    uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q
"""

from __future__ import annotations

import json
from functools import lru_cache

import pytest
from conftest import SCHEMA_SRC, errors_for, families, fixture_root, joined, schema_doc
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

# The four nested families -- career, creature_career, stat_block, random_table
# -- are deferred as DW-4. That is a schedule, not an invariant, so it is a
# comment: when one lands it needs a VALID_ROWS entry and everything below picks
# it up. Nothing asserts their absence.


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
        }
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
            "qualities": ["balanced"],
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
            "qualities": [],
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


@pytest.mark.parametrize("family", FAMILIES)
def test_every_declared_bound_on_every_row_field_is_pinned(family):
    """Generic, so a new family inherits it.

    Each ``minLength``, ``pattern``, ``minimum``, ``maximum`` and integer type
    declared on a row field is probed with the value it exists to reject. Fields
    whose valid value is null, a list or an object are covered by their own named
    tests above; probing them here would prove nothing about the local bound.
    """
    props = seed_schema(family)["$defs"]["row"]["properties"]
    probed: list[str] = []
    for row in VALID_ROWS[family]:
        for field, node in props.items():
            current = row.get(field)
            if isinstance(current, str):
                if "minLength" in node:
                    assert rejects(family, {**row, field: ""}), f"{family}.{field} minLength"
                    probed.append(f"{field}.minLength")
                if "pattern" in node:
                    assert rejects(family, {**row, field: f"  {current}"}), f"{family}.{field} pattern"
                    probed.append(f"{field}.pattern")
            elif isinstance(current, int) and not isinstance(current, bool):
                assert rejects(family, {**row, field: str(current)}), f"{family}.{field} not integer"
                probed.append(f"{field}.type")
                if "minimum" in node:
                    # The probe is a CONSTANT, never node["minimum"] - 1. Deriving it
                    # from the bound makes the assertion tautological: widening
                    # `minimum: 0` to `-999` would simply move the probe to -1000 and
                    # still pass, so the test could never observe the widening it
                    # exists to catch. Every count-like row field floors at 0, and
                    # that value is asserted here rather than read back.
                    assert node["minimum"] >= 0, (
                        f"{family}.{field} declares minimum {node['minimum']!r}; "
                        f"no row field may admit a negative value"
                    )
                    assert rejects(family, {**row, field: -1}), f"{family}.{field} negative"
                    assert rejects(family, {**row, field: node["minimum"] - 1}), f"{family}.{field} minimum"
                    probed.append(f"{field}.minimum")
                if "maximum" in node:
                    assert rejects(family, {**row, field: node["maximum"] + 1}), f"{family}.{field} maximum"
                    assert rejects(family, {**row, field: 10**6}), f"{family}.{field} maximum absolute"
                    probed.append(f"{field}.maximum")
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
        ("critical_effect", "isPermanent"),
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

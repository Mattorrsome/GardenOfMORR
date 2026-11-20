"""Tests for the versioned user documents -- story 1d's ``character.v1``.

One row of the I/O matrix per test, plus the reason. Deliberately unlike
``test_seed_schemas.py``: there is no ``{ family, rows[] }`` envelope to sweep and
no ``sourceBook`` to demand, because a saved character is not content
attributable to a book. Seed JSON regenerates on every ingest; a saved character
never does, so the shape below is frozen and the tests that pin it are the point
rather than a formality.

    uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q
"""

from __future__ import annotations

import copy
import json
from functools import lru_cache

import pytest
from conftest import (
    SCHEMA_SRC,
    USER_DOCUMENTS,
    bound_probes,
    families,
    fixture_root,
    joined,
    set_at,
)
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from validate_contracts import (
    CONTROL_SCHEMAS,
    REPO_ROOT,
    SEED_SUFFIX,
    USER_DOC,
    _iter_objects,
    check,
)

DOC_NAME = "character.v1.schema.json"


@lru_cache(maxsize=None)
def _text() -> str:
    return (SCHEMA_SRC / DOC_NAME).read_text("utf-8")


def schema() -> dict:
    """A fresh parse of a cached read -- the tests that break a schema must not
    corrupt every later case."""
    return json.loads(_text())


@lru_cache(maxsize=None)
def _resources() -> Registry:
    """Every committed schema, keyed by its own ``$id``.

    A missing ``$id`` would be a KeyError here and a duplicate would let one
    schema silently shadow another for every test in this module, so both are
    named rather than left to surface as a confusing failure somewhere else.
    The validator's pass 1 owns the same two facts for the real repo; this is
    the test registry refusing to be built on a broken directory.
    """
    resources: list = []
    seen: dict[str, str] = {}
    for path in sorted(SCHEMA_SRC.rglob("*.schema.json")):
        doc = json.loads(path.read_text("utf-8"))
        schema_id = doc.get("$id")
        assert isinstance(schema_id, str) and schema_id, f"{path.name}: no $id"
        assert schema_id not in seen, f"{path.name}: $id already claimed by {seen[schema_id]}"
        seen[schema_id] = path.name
        resources.append((schema_id, Resource.from_contents(doc)))
    return Registry().with_resources(resources)


@lru_cache(maxsize=None)
def validator() -> Draft202012Validator:
    return Draft202012Validator(schema(), registry=_resources())


def why(doc) -> str:
    return "\n".join(
        f"{'/'.join(str(p) for p in e.absolute_path) or '(root)'}: {e.message}"
        for e in validator().iter_errors(doc)
    ) or "(no errors)"


def accepts(doc) -> bool:
    return validator().is_valid(doc)


def messages(doc) -> list[str]:
    return [
        f"{'/'.join(str(p) for p in e.absolute_path)}: {e.message}"
        for e in validator().iter_errors(doc)
    ]


# --- the document, verbatim from data-model.md §2.1 -------------------------
#
# Two deliberate departures from the section's example, both because
# common.schema.json is the one owner of the primitive:
#   craftsmanship is "Common", not "common" -- $defs/craftsmanship enumerates
#   Best/Good/Common/Poor and this document $refs it rather than redefining it.
# Everything else is the printed example plus §2.1's two closing sentences
# (insanities, injuries) and §2.2's state.fortune.

VALID: dict = {
    "schemaVersion": 1,
    "name": "Grethe Vogel",
    "kind": "npc",
    "race": "human",
    "sex": "female",
    "books": ["WFRPCore", "OWB"],
    "baseCharacteristics": {
        "WS": 31, "BS": 28, "S": 30, "T": 34,
        "Ag": 33, "Int": 29, "WP": 31, "Fel": 27,
        "A": 1, "W": 12, "M": 4, "Mag": 0, "IP": 0, "FP": 2,
    },
    "advances": {"WS": 10, "Ag": 5, "W": 2},
    "careerHistory": [
        {"careerSlug": "outlaw", "completed": True, "advancesTaken": {"WS": 10, "Ag": 5, "W": 2}},
        {"careerSlug": "outlaw-chief", "completed": False, "advancesTaken": {}},
    ],
    "freeAdvance": "WS",
    "skills": [{"skillSlug": "concealment", "spec": None, "mastery": 10, "source": "career:outlaw"}],
    "talents": [{"talentSlug": "rover", "times": 1, "source": "career:outlaw"}],
    "equipment": {
        "weapons": [{"weaponSlug": "hand-weapon", "craftsmanship": "Common", "equipped": True}],
        "armour": [{"armourSlug": "leather-jack", "craftsmanship": "Common"}],
        "trappings": [{"trappingSlug": "rope", "quantity": 1}],
        "money": {"gc": 3, "s": 12, "p": 4},
    },
    "spells": [{"spellSlug": "magic-dart"}],
    "vampire": None,
    "insanities": [],
    "injuries": [],
    "state": {"wounds": 12, "insanity": 0, "fate": 2, "fortune": 2},
    "xp": {"total": 400, "spent": 300},
    "notes": "",
}


def doc(**over) -> dict:
    out = copy.deepcopy(VALID)
    out.update(copy.deepcopy(over))
    return out


# Every collection populated and every nullable field given a value, so the
# generic bound sweep below can reach the bounds `VALID` leaves unvisited: a
# fixture whose list is empty or whose field is null produces no probe at all.
FULL: dict = doc(
    vampire={"type": "von-carstein", "bloodGifts": ["mesmerising-gaze"]},
    insanities=[{"insanitySlug": "the-fear", "gainedFrom": "Terror test on the road"}],
    injuries=[{"injurySlug": "lost-hand", "location": "Arm"}],
    skills=[{"skillSlug": "academic-knowledge", "spec": "History", "mastery": 20, "source": "career:scholar"}],
    notes="Owes money in Bogenhafen.",
)


# --- row 1: a valid character ----------------------------------------------


def test_the_section_2_1_document_is_accepted():
    """The whole point: the authority's own example validates."""
    assert accepts(VALID), why(VALID)


def test_the_fixture_holds_every_field_the_schema_names():
    """The gate that keeps every sweep below honest.

    Everything in this module iterates `VALID`, so a field added to the schema
    and forgotten here would be swept by nothing -- and `VALID` is documented as
    §2.1 verbatim, which only stays true if something checks.
    """
    assert set(VALID) == set(schema()["properties"]), (
        f"only in the fixture: {sorted(set(VALID) - set(schema()['properties']))}; "
        f"only in the schema: {sorted(set(schema()['properties']) - set(VALID))}"
    )


def test_every_named_field_is_required():
    """Optionality is a null on the wire, never an absent key (AD-6).

    A rename lands here as a missing key rather than as a null in whichever
    language did not make the mistake -- which is the AD-6 failure this file
    exists to prevent.
    """
    for key in VALID:
        thin = copy.deepcopy(VALID)
        del thin[key]
        assert not accepts(thin), f"{key!r} was optional"


def test_an_unknown_top_level_field_is_rejected_naming_the_field():
    hit = messages(doc(strengthBonus=3))
    assert hit, "an unnamed field was accepted"
    assert any("strengthBonus" in m for m in hit), hit


# --- row 2: the wrong version ----------------------------------------------


def test_schema_version_two_is_rejected():
    """A v2 is a new file, never this one (§2.3)."""
    assert not accepts(doc(schemaVersion=2))


def test_schema_version_is_pinned_to_const_one():
    """AC: a later v2 leaves this file untouched.

    Structural, not behavioural, because it is the *file* that must not move.
    Widening this to a range or an enum would let one schema claim two document
    shapes, and then nothing owns the field names C# writes and TypeScript reads.
    """
    version = schema()["properties"]["schemaVersion"]
    assert version.get("const") == 1, version
    for widened in ("minimum", "maximum", "enum", "anyOf", "oneOf"):
        assert widened not in version, f"schemaVersion widened with {widened!r}"
    assert "schemaVersion" in schema()["required"]


@pytest.mark.parametrize("bad", [0, 2, "1", None, True])
def test_no_other_version_value_passes(bad):
    assert not accepts(doc(schemaVersion=bad)), bad


# --- row 3: the forbidden advances -----------------------------------------


@pytest.mark.parametrize("field", ["IP", "FP"])
def test_a_forbidden_advance_is_rejected_naming_the_field(field):
    """No career prints an IP or FP advance, and Chapter IX bars buying Fate
    with XP (§2.2, rules-engine.md §3c). The error must name the field: a
    silently dropped key would leave the document looking legal."""
    hit = messages(doc(advances={**VALID["advances"], field: 1}))
    assert hit, f"advances.{field} was accepted"
    assert any(field in m for m in hit), hit


@pytest.mark.parametrize("field", ["IP", "FP"])
def test_a_forbidden_advance_is_rejected_inside_career_history_too(field):
    """The same map appears twice; one owner, so one refusal in both places."""
    history = copy.deepcopy(VALID["careerHistory"])
    history[0]["advancesTaken"][field] = 1
    assert not accepts(doc(careerHistory=history))


def test_the_advance_key_enum_matches_the_advances_properties():
    """Two statements of one fact, kept identical by assertion.

    JSON Schema cannot derive `freeAdvance`'s enum from `advances`'s property
    keys, so a characteristic added to one and forgotten in the other would let
    a free advance name a characteristic no advance can be bought for. The
    schema's $comment promises this test; here it is.
    """
    defs = schema()["$defs"]
    assert set(defs["advanceKey"]["enum"]) == set(defs["advances"]["properties"]), (
        f"only in advanceKey: {sorted(set(defs['advanceKey']['enum']) - set(defs['advances']['properties']))}; "
        f"only in advances: {sorted(set(defs['advances']['properties']) - set(defs['advanceKey']['enum']))}"
    )


@pytest.mark.parametrize("field", ["IP", "FP", "SB", "TB"])
def test_no_advance_key_names_a_characteristic_that_cannot_be_advanced(field):
    """IP and FP are barred by the rules; SB and TB are derived, never advanced."""
    assert field not in schema()["$defs"]["advanceKey"]["enum"]
    assert not accepts(doc(freeAdvance=field)), field


def test_a_free_advance_may_be_absent_as_a_null_but_not_as_a_missing_key():
    assert accepts(doc(freeAdvance=None)), why(doc(freeAdvance=None))
    thin = copy.deepcopy(VALID)
    del thin["freeAdvance"]
    assert not accepts(thin)


# --- row 4: base and advances stay unmerged --------------------------------


def test_base_and_advances_are_two_maps_of_different_shapes():
    """The current value is `base + advance`, computed, never persisted (§2.2).

    Only the shape is asserted here -- base complete, advances sparse and its
    own def. Whether a writer MERGED them is not a predicate over one document
    (a merged profile is indistinguishable from a legitimately high Starting
    Profile), so that rule is recorded as an unexpressible invariant below and
    its reversed case is pinned there, alongside the other seven.
    """
    assert sorted(schema()["properties"]["baseCharacteristics"]["required"]) == sorted(
        VALID["baseCharacteristics"]
    )
    assert "required" not in schema()["$defs"]["advances"], "advances must stay sparse"
    assert "properties" in schema()["$defs"]["advances"], "advances must stay its own map"


def test_advances_is_sparse_and_zero_is_not_a_spelling_of_absent():
    assert accepts(doc(advances={})), why(doc(advances={}))
    assert not accepts(doc(advances={"WS": 0})), "0 is a second spelling of an absent key"


@pytest.mark.parametrize("field", ["SB", "TB"])
def test_a_derived_bonus_may_not_be_persisted_in_the_profile(field):
    """SB and TB are the first digit of S and T, computed by the engine (§2.2)."""
    assert not accepts(doc(baseCharacteristics={**VALID["baseCharacteristics"], field: 3})), field


def test_the_profile_carries_no_wounds_maximum_encumbrance_or_armour_points():
    """Every one of them is derived from this document plus the rules DB (§2.2)."""
    for field in ("woundsMax", "encumbrance", "armourPoints"):
        assert not accepts(doc(**{field: 1})), field


def test_an_npc_built_from_a_stat_block_may_not_possess_a_characteristic():
    """null is not 0: a Skeleton's Int can never be tested, a Zombie's BS 0 can
    be and always fails (AD-14, §1.5).

    This is how a Skeleton is represented as a saved document -- `kind: "npc"`
    with the characteristics it lacks set null. There is no `kind: "creature"`:
    a bestiary creature is a `stat_block` seed row, and admitting one here would
    force it to assert a `sex`, a `race`, a `state.fate` and a `state.fortune`
    it does not have, in a file that can never be corrected.
    """
    base = {**VALID["baseCharacteristics"], "Int": None, "BS": 0}
    d = doc(kind="npc", baseCharacteristics=base)
    assert accepts(d), why(d)
    assert not accepts(doc(baseCharacteristics={**base, "Int": -1})), "-1 is not a sentinel"
    thin = copy.deepcopy(VALID)
    del thin["baseCharacteristics"]["Int"]
    assert not accepts(thin), "an absent key is not a null (AD-6)"


# --- the two closed vocabularies, pinned by set equality (not replacement) --


@pytest.mark.parametrize(
    "field, values, widenings",
    [
        ("kind", {"pc", "npc"}, ["creature", "NPC", "Benchmark", "mount", "animal", "statblock"]),
        ("sex", {"male", "female"}, ["other", "M", "F", "Male", "unknown"]),
    ],
)
def test_a_closed_vocabulary_cannot_be_widened_invisibly(field, values, widenings):
    """Set equality, because REPLACEMENT is what a fixture catches and WIDENING
    is not.

    Adding `"Benchmark"` to `kind` or `"other"` to `sex` leaves every existing
    document valid, so no accept/reject case anywhere observes it -- and
    widening `kind` toward StatBlock.Kind's vocabulary is precisely what that
    field's own $comment warns against. `advanceKey` and `injuries[].location`
    are pinned the same way; these two were the pair that was not.
    """
    assert set(schema()["properties"][field]["enum"]) == values, schema()["properties"][field]
    for bad in widenings:
        assert not accepts(doc(**{field: bad})), f"{field}={bad!r}"
    for good in sorted(values):
        assert accepts(doc(**{field: good})), why(doc(**{field: good}))


# --- row 5: past the breaking point ----------------------------------------


@pytest.mark.parametrize("insanity", [0, 6, 12, 30])
def test_insanity_has_no_maximum(insanity):
    """6 IP is a threshold constant, not a cap (§2.2, rules-engine.md §3b).

    A character sits at 12 legitimately: failing there deducts 6 and leaves 6.
    A `maximum` would approximate a rule that has no ceiling.
    """
    d = doc(state={**VALID["state"], "insanity": insanity})
    assert accepts(d), why(d)


def test_insanity_still_cannot_go_negative():
    assert not accepts(doc(state={**VALID["state"], "insanity": -1}))


def test_no_state_field_declares_a_maximum():
    """Computed, not narrated -- the mistake the shape invites is adding one."""
    for field, sub in schema()["properties"]["state"]["properties"].items():
        assert "maximum" not in sub, f"state.{field} declares a maximum"
        assert sub.get("minimum") == 0, f"state.{field} must floor at 0"


# --- row 6: fortune is the one true max/current pair -----------------------


def test_fortune_beside_an_equal_fate_is_accepted():
    d = doc(state={**VALID["state"], "fate": 2, "fortune": 2})
    assert accepts(d), why(d)


# --- the invariants JSON Schema cannot express -----------------------------


# Every invariant the schema cannot express, with the document that VIOLATES it.
# The string is matched against the schema text verbatim, so the list and the
# root $comment cannot drift apart, and the count below cannot rot.
INVARIANTS = [
    ({"state": {**VALID["state"], "fate": 1, "fortune": 3}}, "state.fortune <= state.fate"),
    ({"state": {**VALID["state"], "wounds": 999}}, "0 <= state.wounds <= base.W + advances.W"),
    ({"xp": {"total": 100, "spent": 400}}, "xp.spent <= xp.total"),
    # The free advance is "already counted inside advances" per its own
    # description, so a key absent from advances contradicts the document.
    ({"freeAdvance": "Fel", "advances": {"WS": 10}}, "freeAdvance is a key of advances"),
    # Provenance that adds up to more than the total it is provenance FOR.
    (
        {
            "advances": {"WS": 5},
            "careerHistory": [
                {"careerSlug": "outlaw", "completed": True, "advancesTaken": {"WS": 10}},
                {"careerSlug": "outlaw-chief", "completed": False, "advancesTaken": {"WS": 10}},
            ],
        },
        "sum(careerHistory[].advancesTaken[k]) <= advances[k]",
    ),
    # An advance on a characteristic the character does not possess. null can
    # never be tested, so there is nothing for +5% to be added to.
    (
        {"baseCharacteristics": {**VALID["baseCharacteristics"], "Int": None}, "advances": {"Int": 5}},
        "advances[k] requires baseCharacteristics[k] non-null",
    ),
    # No wounds maximum exists, so the only honest current value is 0.
    (
        {"baseCharacteristics": {**VALID["baseCharacteristics"], "W": None}, "advances": {}},
        "baseCharacteristics.W null implies state.wounds is 0",
    ),
    # A merged profile: WS 41 with the +10% advance dropped. Indistinguishable
    # from a Starting Profile that was simply rolled high, which is the point.
    (
        {"baseCharacteristics": {**VALID["baseCharacteristics"], "WS": 41}, "advances": {}},
        "baseCharacteristics is the Starting Profile and is never overwritten with base+advance",
    ),
]


@pytest.mark.parametrize("over, invariant", INVARIANTS, ids=[i for _, i in INVARIANTS])
def test_a_cross_field_invariant_is_recorded_and_not_approximated(over, invariant):
    """The reversed case is accepted ON PURPOSE, so a later half-approximation
    fails loudly instead of shipping.

    Every one of these is real and every one belongs to the writer (WFRP.Rules /
    the API), named verbatim in the root $comment. Most cannot be expressed at
    all: fortune's maximum is another mutable field, wounds' maximum is a sum of
    two fields in a different object, and the last is not a predicate over a
    single document in any form. Enforcing the handful that JSON Schema could
    reach would leave the rest looking policed when they are not, which is worse
    than enforcing none.
    """
    d = doc(**over)
    assert accepts(d), f"{invariant} was approximated in the schema: {why(d)}"
    assert invariant in _text(), f"{invariant} is not recorded verbatim in the schema"


def test_the_recorded_count_matches_the_recorded_list():
    """The $comment names a count in words; a ninth invariant added to one place
    and not the other is exactly the drift these tests exist to catch."""
    assert f"{len(INVARIANTS)} CROSS-FIELD INVARIANTS".replace("8", "EIGHT") in _text(), len(
        INVARIANTS
    )


def test_the_wounds_lower_bound_is_real_and_is_enforced():
    """Damage exceeding remaining wounds lands the combatant at 0 and converts
    the excess to a Critical Value, so wounds never go negative (§2.2). Unlike
    the upper bound, this one is expressible, so it is expressed."""
    assert accepts(doc(state={**VALID["state"], "wounds": 0}))
    assert not accepts(doc(state={**VALID["state"], "wounds": -1}))


# --- row 7: the race slug --------------------------------------------------


@pytest.mark.parametrize("race", ["human", "dwarf", "halfling", "wood-elf", "ndm:strigany"])
def test_a_race_slug_is_accepted(race):
    """`wood-elf` is a race in its own right and is also the column key every
    character-generation table is looked up by (§2.2)."""
    assert accepts(doc(race=race)), why(doc(race=race))


@pytest.mark.parametrize("bad", ["Wood Elf", "wood_elf", "Wood-Elf", "", "wood--elf", None, 3])
def test_a_race_that_is_not_a_slug_is_rejected(bad):
    assert not accepts(doc(race=bad)), bad


def test_the_document_carries_no_race_column_key_field():
    """One value, one owner, nothing to derive and nothing to drift (§2.2).

    The Race entity carries no table column key either -- ``race`` IS the key --
    so a `raceColumn`/`tableColumn` field here would be a second owner of it.
    """
    props = schema()["properties"]
    assert "race" in props
    assert not [k for k in props if "column" in k.lower()], sorted(props)
    for field in ("raceColumn", "tableColumn", "columnKey"):
        assert not accepts(doc(**{field: "Wood Elf"})), field


# --- row 8: nothing is copied ----------------------------------------------


@pytest.mark.parametrize(
    "field, value",
    [
        ("damage", "SB+1"),
        ("damageFormula", "SB+1"),
        ("name", "Hand Weapon"),
        ("encumbrance", 50),
        ("qualities", ["fast"]),
    ],
)
def test_a_weapon_link_carrying_copied_rule_data_is_rejected(field, value):
    """Slugs and deltas only. Nothing is copied, so nothing can go stale (§2.1).

    A copied damage value is the exact failure: the weapon row is regenerated on
    every ingest and the copy is not.
    """
    equipment = copy.deepcopy(VALID["equipment"])
    equipment["weapons"][0][field] = value
    hit = messages(doc(equipment=equipment))
    assert hit, f"a weapon link accepted a copied {field}"
    assert any(field in m for m in hit), hit


@pytest.mark.parametrize(
    "field, value",
    [
        ("armourPoints", 1),
        ("locationsCovered", ["Body"]),
        ("name", "Leather Jack"),
        ("encumbrance", 10),
        ("type", "Light"),
    ],
)
def test_an_armour_link_carrying_copied_rule_data_is_rejected(field, value):
    """The same rule as the weapon link, with plausible copied values: armour
    points per location are summed by the engine and never persisted (§2.2)."""
    equipment = copy.deepcopy(VALID["equipment"])
    equipment["armour"][0][field] = value
    hit = messages(doc(equipment=equipment))
    assert hit, f"an armour link accepted a copied {field}"
    assert any(field in m for m in hit), hit


def test_craftsmanship_sits_on_the_equipment_link_and_is_the_shared_primitive():
    """§1.3 puts craftsmanship on the character link, not the weapon row -- which
    is exactly here, and it is the primitive's first consumer since story 1b."""
    ref = "https://gardenofmorr.local/schema/common.schema.json#/$defs/craftsmanship"
    props = schema()["properties"]["equipment"]["properties"]
    for kind in ("weapons", "armour"):
        assert props[kind]["items"]["properties"]["craftsmanship"] == {"$ref": ref}, kind


@pytest.mark.parametrize("grade", ["Best", "Good", "Common", "Poor"])
def test_every_printed_craftsmanship_grade_is_accepted(grade):
    equipment = copy.deepcopy(VALID["equipment"])
    equipment["weapons"][0]["craftsmanship"] = grade
    assert accepts(doc(equipment=equipment)), why(doc(equipment=equipment))


@pytest.mark.parametrize("bad", ["common", "Superb", "", None])
def test_an_unprinted_craftsmanship_grade_is_rejected(bad):
    equipment = copy.deepcopy(VALID["equipment"])
    equipment["weapons"][0]["craftsmanship"] = bad
    assert not accepts(doc(equipment=equipment)), bad


@pytest.mark.parametrize(
    "path",
    [
        ("skills", "skillSlug"),
        ("talents", "talentSlug"),
        ("spells", "spellSlug"),
        ("insanities", "insanitySlug"),
        ("injuries", "injurySlug"),
    ],
)
def test_every_link_points_by_slug_and_never_by_integer_id(path):
    """The rules DB is regenerated on every ingest and integer ids are not stable
    across regenerations; violating this silently corrupts every saved character
    on the next reseed (§2.7)."""
    collection, field = path
    rows = copy.deepcopy(FULL[collection])
    assert rows, f"FULL has no {collection} row to probe -- the case would pass vacuously"
    rows[0][field] = 17
    assert not accepts(doc(**{collection: rows})), path
    rows[0][field] = "hand-weapon"
    assert accepts(doc(**{collection: rows})), why(doc(**{collection: rows}))


# --- row 9: an unresolved choice is a legitimate state ---------------------


def test_a_career_entered_with_nothing_yet_chosen_is_accepted():
    """Resolution happens in the engine, never in the client, and *unresolved* is
    a legitimate persisted state rather than something to silently fill
    (rules-engine.md §6)."""
    d = doc(
        careerHistory=[{"careerSlug": "outlaw", "completed": False, "advancesTaken": {}}],
        skills=[],
        talents=[],
        freeAdvance=None,
        advances={},
    )
    assert accepts(d), why(d)


def test_a_grouped_skill_without_its_specialisation_is_accepted_as_a_null():
    """`spec: null` where the skill takes none, and the Skill row's isGrouped is
    the authority on which -- never a guess frozen into the document."""
    for spec in (None, "History"):
        rows = [{"skillSlug": "academic-knowledge", "spec": spec, "mastery": 0, "source": None}]
        assert accepts(doc(skills=rows)), why(doc(skills=rows))
    rows = [{"skillSlug": "academic-knowledge", "spec": "", "mastery": 0, "source": None}]
    assert not accepts(doc(skills=rows)), "an empty specialisation is neither a value nor a null"


# --- row 10: this is not a seed family -------------------------------------


def test_the_validator_sweeps_the_user_document_and_faults_it_for_nothing():
    """AC: the validator sees the file and does not treat it as a seed family.

    The seed sweep keys on the `.seed.schema.json` suffix, so it never claimed
    this file; the real gap was the opposite direction, which
    `_check_user_documents` now closes. Scoped to errors NAMING this file on
    purpose -- asserting the whole repo is clean would make unrelated registry
    drift fail a user-document test, and the validator's own suite already owns
    that.
    """
    checked, errors = check(REPO_ROOT)
    assert any(DOC_NAME in line for line in checked), checked
    assert [e for e in errors if DOC_NAME in e] == [], joined(errors)


def test_the_user_document_carries_no_seed_envelope():
    doc_schema = schema()
    for key in ("family", "rows", "sourceBook"):
        assert key not in doc_schema["properties"], key
        assert key not in doc_schema.get("required", []), key
    assert doc_schema["type"] == "object"
    assert doc_schema["additionalProperties"] is False


def test_the_document_name_is_not_a_seed_family():
    """A user document is deliberately absent from the manifest and the slug
    registry, and both are keyed by family -- so a name that is not a family
    cannot have a manifest row or an issued slug. It is not content, so AD-7
    does not reach it and nothing attributes it to a book."""
    assert USER_DOC.match(DOC_NAME)["doc"] not in families()


# --- the guard itself, one fixture case per branch --------------------------
#
# Every branch of _check_user_documents is exercised through a real repo root,
# because a test that reads the committed schema dict observes the FILE and
# never runs the GUARD: deleting the guard would leave such a test green.


def broken(tmp_path, name=DOC_NAME, **mutate) -> list[str]:
    """A repo root whose user document has been broken one way.

    ``a__b__c=value`` sets ``schema["a"]["b"]["c"]``; ``None`` deletes the key.
    """
    doc_schema = schema()
    for pointer, value in mutate.items():
        keys = pointer.split("__")
        target = doc_schema
        for key in keys[:-1]:
            target = target[key]
        if value is None:
            del target[keys[-1]]
        else:
            target[keys[-1]] = value
    if name != DOC_NAME and "$id" not in mutate:
        doc_schema["$id"] = f"https://gardenofmorr.local/schema/{name}"
    return check(fixture_root(tmp_path, schemas={name: doc_schema}))[1]


@pytest.mark.parametrize(
    "mutate, expected",
    [
        # the version the filename promises. True == 1 in Python, so the bool
        # has to be refused before the comparison or it passes as version 1.
        ({"properties__schemaVersion": {"const": 2}}, "must be const 1"),
        ({"properties__schemaVersion": {"const": True}}, "must be const 1"),
        ({"properties__schemaVersion": {"minimum": 1}}, "must be const 1"),
        # required, and required as a LIST: `"schemaVersion" in "schemaVersion"`
        # is True by substring while nothing is actually required.
        ({"required": ["name"]}, "schemaVersion must be required"),
        ({"required": "schemaVersion"}, "required must be a list"),
        # the seed envelope, at the root and one level down
        ({"properties__family": {"const": "character"}}, "must not carry 'family'"),
        ({"properties__rows": {"type": "array"}}, "must not carry 'rows'"),
        ({"properties__sourceBook": {"type": "string"}}, "must not carry 'sourceBook'"),
        ({"properties__state__properties__rows": {"type": "array"}}, "must not carry 'rows'"),
        # an open object, at the root and one level down
        ({"additionalProperties": True}, "must set additionalProperties false"),
        ({"properties__state__additionalProperties": True}, "must set additionalProperties false"),
        ({"properties__xp__additionalProperties": None}, "must set additionalProperties false"),
        # an object that declares no type at all
        ({"properties__state__type": None}, "declares no type"),
        # a required key that is not a property, under additionalProperties
        # false -- the two together reject every document that could be written
        ({"properties__xp__required": ["total", "spent", "available"]}, "requires ['available']"),
    ],
)
def test_each_user_document_guard_branch_faults_a_real_root(tmp_path, mutate, expected):
    errors = broken(tmp_path, **mutate)
    assert any(DOC_NAME in e and expected in e for e in errors), joined(errors)


def test_a_committed_user_document_trips_none_of_those(tmp_path):
    """The other half: the real file must fault on nothing."""
    assert broken(tmp_path) == []


def test_a_user_document_lying_about_its_version_is_caught(tmp_path):
    """A v2 filename declaring const 1 -- the same guard from the other side, so
    DW-5's encounter.v2 inherits it."""
    errors = broken(
        tmp_path, name="character.v2.schema.json", properties__schemaVersion={"const": 1}
    )
    assert any("character.v2.schema.json" in e and "const 2" in e for e in errors), joined(errors)


def test_a_version_gap_leaves_the_migration_chain_unwritable(tmp_path):
    """v(n) -> v(n+1) is applied on read, so a v6 with no v5 has a missing link."""
    errors = broken(
        tmp_path, name="character.v6.schema.json", properties__schemaVersion={"const": 6}
    )
    assert any("no v5" in e for e in errors), joined(errors)


def test_two_files_cannot_own_one_version(tmp_path):
    """The seed sweep has this tie-break; without it here, two files disagree
    about a frozen version's shape with nothing to break the tie."""
    root = fixture_root(tmp_path, schemas={f"nested/{DOC_NAME}": schema()})
    errors = check(root)[1]
    assert any("already claimed by" in e and DOC_NAME in e for e in errors), joined(errors)


def test_a_user_document_carrying_another_versions_id_is_caught_by_pass_one(tmp_path):
    """Deliberately NOT repeated in _check_user_documents: pass 1's $id-basename
    rule applies to every schema in the directory, so a v1 file carrying a v2
    $id already fails there and DW-5's encounter.v1 inherits it free."""
    errors = broken(
        tmp_path, **{"$id": "https://gardenofmorr.local/schema/character.v2.schema.json"}
    )
    assert any(DOC_NAME in e and "$id basename" in e for e in errors), joined(errors)


def test_the_user_document_pattern_matches_the_versioned_files_only():
    assert USER_DOC.match(DOC_NAME)
    assert USER_DOC.match("encounter.v1.schema.json")
    for other in ("common.schema.json", "manifest.schema.json", "weapon.seed.schema.json"):
        assert not USER_DOC.match(other), other


def test_a_leading_zero_version_is_not_a_version():
    """v01 and v1 would both claim version 1, giving one link in the chain two
    owners while each file looked correctly named."""
    assert not USER_DOC.match("character.v01.schema.json")
    assert not USER_DOC.match("character.v0.schema.json")


def test_a_schema_matching_neither_sweep_is_an_error(tmp_path):
    """The proven hole, and how DW-5 would have got in unguarded: an
    `encounter.schema.json` missing its `.vN.` is skipped by the seed sweep for
    having no `.seed.`, skipped by the user sweep for having no version, and the
    sweep-count test only counts.
    """
    smuggled = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://gardenofmorr.local/schema/encounter.schema.json",
        "type": "object",
        "additionalProperties": True,
        "required": ["family", "rows"],
        "properties": {"family": {"const": "encounter"}, "rows": {"type": "array"}},
    }
    errors = check(fixture_root(tmp_path, schemas={"encounter.schema.json": smuggled}))[1]
    assert any("encounter.schema.json" in e and "matches no sweep" in e for e in errors), joined(
        errors
    )


def test_the_partition_is_exhaustive_over_the_committed_directory():
    """Computed, not narrated. Every file on disk is claimed by exactly one of
    the three, so the two structural sweeps between them see everything."""
    control, seed, user, orphans = set(), set(), set(), set()
    for path in sorted(SCHEMA_SRC.rglob("*.schema.json")):
        name = path.name
        if name in CONTROL_SCHEMAS:
            control.add(name)
        elif name.endswith(SEED_SUFFIX):
            seed.add(name)
        elif USER_DOC.match(name):
            user.add(name)
        else:
            orphans.add(name)
    assert orphans == set(), f"checked by neither sweep: {sorted(orphans)}"
    assert control == set(CONTROL_SCHEMAS), sorted(control)
    # The roster lives in conftest.py, so a third document is one line there
    # rather than one line in every module that sweeps the directory.
    assert user == set(USER_DOCUMENTS), sorted(user)
    assert DOC_NAME in USER_DOCUMENTS, USER_DOCUMENTS
    assert seed == {f"{f}{SEED_SUFFIX}" for f in families()}, sorted(seed)


# --- row 11: the vampire block ---------------------------------------------


def test_a_non_vampire_carries_an_explicit_null():
    assert accepts(doc(vampire=None)), why(doc(vampire=None))


def test_a_populated_vampire_block_is_accepted():
    d = doc(vampire={"type": "von-carstein", "bloodGifts": ["mesmerising-gaze", "unnatural-swiftness"]})
    assert accepts(d), why(d)


def test_a_vampire_with_no_gifts_yet_carries_an_empty_array():
    d = doc(vampire={"type": "von-carstein", "bloodGifts": []})
    assert accepts(d), why(d)


@pytest.mark.parametrize(
    "block",
    [
        {"type": "von-carstein"},
        {"bloodGifts": []},
        {"type": "von-carstein", "bloodGifts": [], "weakness": "running water"},
        {"type": "Von Carstein", "bloodGifts": []},
        {"type": "von-carstein", "bloodGifts": ["mesmerising-gaze", "mesmerising-gaze"]},
    ],
)
def test_a_malformed_vampire_block_is_rejected(block):
    assert not accepts(doc(vampire=block)), block


# --- the two collections §2.1 names in prose -------------------------------


def test_insanities_and_injuries_are_ids_like_everywhere_else():
    d = doc(
        insanities=[{"insanitySlug": "the-fear", "gainedFrom": "Terror test, Bögenhafen"}],
        injuries=[{"injurySlug": "lost-hand", "location": "Arm"}],
    )
    assert accepts(d), why(d)


def test_the_injury_location_vocabulary_is_the_critical_effect_one():
    """The five injuries are inflicted by the critical-effect tables, so the
    location is the limb actually struck -- singular, and including Wing for
    Table AP-7. Deliberately NOT armour's plural armour-point vocabulary; the
    schema's $comment promises this assertion."""
    ours = schema()["properties"]["injuries"]["items"]["properties"]["location"]["enum"]
    theirs = json.loads((SCHEMA_SRC / "critical_effect.seed.schema.json").read_text("utf-8"))
    assert ours == theirs["$defs"]["row"]["properties"]["location"]["enum"], ours

    armour = json.loads((SCHEMA_SRC / "armour.seed.schema.json").read_text("utf-8"))
    assert ours != armour["$defs"]["row"]["properties"]["locationsCovered"]["items"]["enum"]


@pytest.mark.parametrize("bad", ["Arms", "Legs", "arm", "Left Arm", "", None])
def test_an_unknown_injury_location_is_rejected(bad):
    rows = [{"injurySlug": "lost-hand", "location": bad}]
    assert not accepts(doc(injuries=rows)), bad


# --- the shape, swept ------------------------------------------------------


def test_every_object_requires_every_property_it_names():
    """Optionality is a null on the wire (AD-6).

    Uses the validator's own object walk, so a subschema that names
    ``properties`` WITHOUT declaring a type -- the shape that escapes a sweep
    keyed on ``type`` alone -- is swept here too rather than skipped. The
    ``additionalProperties`` half of this and the seed-key half both live in
    ``_check_user_documents`` now and are exercised against a real root above;
    required-completeness stays here because it is not a seed rule: `advances`
    is deliberately sparse.
    """
    swept = 0
    for pointer, node in _iter_objects(schema()):
        props = node.get("properties") or {}
        if pointer == "(root)/$defs/advances":
            assert "required" not in node, "advances is sparse by design"
            continue
        assert sorted(node.get("required") or []) == sorted(props), pointer
        swept += 1
    # 16 today: the root, seven nested objects, and every array's item shape,
    # less `advances`. A drop means the walk stopped reaching part of the file.
    assert swept == 16, f"{swept} objects swept, expected 16"


def test_no_primitive_is_redefined_that_common_already_owns():
    """One owner per pattern.

    Compared STRUCTURALLY, not by substring. The old text check pinned the
    absence of `slug`'s pattern, which is not `anySlug`'s -- `ndm:strigany` is
    accepted here and that pattern rejects it -- so a locally respelled slug
    pattern would have slipped straight past it.
    """
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))["$defs"]
    owned = {"slug", "qualifiedSlug", "anySlug", "bookCode", "nullableCharacteristic",
             "primaryCharacteristic", "mastery", "craftsmanship", "tableCode", "family"}
    respelled = []
    for pointer, node in _walk(schema()):
        if not isinstance(node, dict):
            continue
        for name in owned:
            spec = common[name]
            for keyword in ("pattern", "enum"):
                if keyword in spec and node.get(keyword) == spec[keyword]:
                    respelled.append(f"{pointer} respells common#/$defs/{name}'s {keyword}")
    assert respelled == [], respelled

    # And the refs that must be there, by value rather than by text search.
    refs = {ref for _, ref in _refs_in(schema())}
    base = "https://gardenofmorr.local/schema/common.schema.json#/$defs/"
    for name in ("anySlug", "bookCode", "craftsmanship", "mastery", "nullableCharacteristic"):
        assert base + name in refs, f"{name} is not $ref'd from common.schema.json"


def _walk(node, path="(root)"):
    if isinstance(node, dict):
        yield path, node
        for key, value in node.items():
            yield from _walk(value, f"{path}/{key}")
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _walk(value, f"{path}/{i}")


def _refs_in(node, path="(root)"):
    for pointer, sub in _walk(node, path):
        if isinstance(sub, dict) and isinstance(sub.get("$ref"), str):
            yield pointer, sub["$ref"]


def test_the_document_declares_one_id_matching_its_filename():
    assert schema()["$id"] == f"https://gardenofmorr.local/schema/{DOC_NAME}"
    assert schema()["$schema"] == "https://json-schema.org/draft/2020-12/schema"


# --- every declared bound, at every depth (story 1c's sweep, shared) --------

# The three unconditional probes in `bound_probes` are contract-wide rules for
# seed rows. Three paths here are legitimate exceptions, each named with its
# reason rather than switched off wholesale -- and each is the reason the
# corresponding `uniqueItems`/`minLength` is deliberately absent from the schema.
EXEMPT_PROBES = {
    # "" is the normal value of notes; §2.1 prints it.
    "notes.no empty string",
    # Laterality is not carried, so both arms lost is the same row twice.
    "injuries.no duplicate element",
    # Two identical unequipped daggers are two daggers: the row IS the count,
    # because a weapon link carries no quantity field.
    "equipment/weapons.no duplicate element",
    "equipment/armour.no duplicate element",
    # An ordered log of careers held: a career re-entered is a second entry.
    "careerHistory.no duplicate element",
}


@pytest.mark.parametrize("fixture", ["VALID", "FULL"], ids=["section-2.1", "everything-populated"])
def test_every_declared_bound_at_every_depth_is_pinned(fixture):
    """Story 1c's sweep, pointed at the user document.

    Generic on purpose: a bound added at any depth in a frozen file inherits a
    probe, and -- because three of the probes are unconditional rather than read
    off the node -- a bound DELETED from the schema still fails here instead of
    silently deleting its own test. Both fixtures are swept because a probe only
    exists where the fixture reaches: `VALID` leaves `vampire` null and two
    collections empty, so `FULL` is what reaches the bounds inside them.
    """
    document = VALID if fixture == "VALID" else FULL
    found: list = []
    bound_probes(schema(), schema(), document, [], found)
    probed: list[str] = []
    for path, keyword, probe in found:
        where = "/".join(map(str, path))
        if f"{where}.{keyword}" in EXEMPT_PROBES:
            continue
        broken_doc = set_at(copy.deepcopy(document), path, probe)
        assert not accepts(broken_doc), (
            f"{where} declares {keyword}, but {probe if len(repr(probe)) < 80 else '<long>'!r} "
            f"was accepted"
        )
        probed.append(f"{where}.{keyword}")
    assert len(probed) > 60, f"only {len(probed)} bounds probed -- the pass would be near-vacuous"


def test_every_exempt_probe_is_a_probe_that_actually_exists():
    """An exemption for a path no longer probed is an exemption silently
    covering nothing -- and would hide the day that path gains a bound."""
    seen = set()
    for document in (VALID, FULL):
        found: list = []
        bound_probes(schema(), schema(), document, [], found)
        seen |= {f"{'/'.join(map(str, p))}.{k}" for p, k, _ in found}
    assert EXEMPT_PROBES <= seen, sorted(EXEMPT_PROBES - seen)


@pytest.mark.parametrize(
    "over",
    [
        {"books": []},
        {"notes": ""},
        {"advances": {}},
        {"careerHistory": []},
        {"skills": []},
        {"equipment": {**VALID["equipment"], "weapons": [], "armour": [], "trappings": []}},
    ],
    ids=["no books", "empty notes", "no advances", "no careers", "no skills", "no equipment"],
)
def test_an_empty_collection_is_a_legitimate_state(over):
    """Nothing carries `minItems`: a freshly generated character owns nothing,
    and `""` is what §2.1 prints for notes. An accidental `minItems` would make
    a new character unsaveable."""
    assert accepts(doc(**over)), why(doc(**over))


@pytest.mark.parametrize(
    "over",
    [
        {"notes": None},
        {"name": None},
        {"books": ["WFRPCore", "WFRPCore"]},
        {"books": ["not a book code"]},
        {"books": "WFRPCore"},
        {"skills": [{**VALID["skills"][0], "mastery": 5}]},
        {"skills": [{**VALID["skills"][0], "mastery": 30}]},
        {"talents": [{**VALID["talents"][0], "times": 0}]},
        {"state": {**VALID["state"], "fate": None}},
        {"xp": {"total": 400, "spent": None}},
    ],
    ids=[
        "notes null", "name null", "duplicate book", "malformed book code", "books not an array",
        "unprinted mastery", "mastery above the cap", "talent taken zero times",
        "null fate", "null spent",
    ],
)
def test_a_value_the_document_has_no_reading_for_is_rejected(over):
    """The named cases the generic sweep cannot construct: it probes a fixture's
    own value, so it never reaches a null where the fixture holds an int, nor a
    non-array where it holds a list."""
    assert not accepts(doc(**over)), over


# --- character.v3: the NPC's bestiary entry (2026-11-06) --------------------
#
# v3 is v2 plus one required field. The two files are compared directly, so
# anything else changing in the copy fails here rather than in a saved row.

V2_NAME = "character.v2.schema.json"
V3_NAME = "character.v3.schema.json"


def _load(name: str) -> dict:
    return json.loads((SCHEMA_SRC / name).read_text("utf-8"))


@lru_cache(maxsize=None)
def v3_validator() -> Draft202012Validator:
    return Draft202012Validator(_load(V3_NAME), registry=_resources())


def v3_doc(**over) -> dict:
    return doc(**{"schemaVersion": 3, "shallyaMercyUsed": False, "statBlockSlug": "bestigor", **over})


def test_character_v3_requires_stat_block_slug():
    assert v3_validator().is_valid(v3_doc()), list(v3_validator().iter_errors(v3_doc()))
    d = v3_doc()
    del d["statBlockSlug"]
    assert not v3_validator().is_valid(d)


def test_character_v3_accepts_null_stat_block_slug():
    assert v3_validator().is_valid(v3_doc(statBlockSlug=None))
    assert not v3_validator().is_valid(v3_doc(statBlockSlug="Not A Slug"))


def test_character_v3_accepts_text_trappings():
    assert v3_validator().is_valid(v3_doc(textTrappings=[{"text": "Flail", "quantity": 1}]))
    assert not v3_validator().is_valid(v3_doc(textTrappings=[{"text": "", "quantity": 1}]))
    assert not v3_validator().is_valid(v3_doc(textTrappings=[{"text": "Flail", "quantity": 0}]))


def test_character_v3_is_v2_plus_npc_fields_only():
    v2, v3 = _load(V2_NAME), _load(V3_NAME)
    assert v3["required"] == [*v2["required"], "statBlockSlug"]
    assert v3["properties"]["schemaVersion"]["const"] == 3
    rest = {k: v for k, v in v3["properties"].items() if k not in ("schemaVersion", "statBlockSlug", "textTrappings")}
    assert rest == {k: v for k, v in v2["properties"].items() if k != "schemaVersion"}


def test_character_v2_is_untouched():
    v2 = _load(V2_NAME)
    assert v2["properties"]["schemaVersion"]["const"] == 2
    assert "statBlockSlug" not in v2["properties"]


# --- character.v4: each career's purchase log (2026-11-20 advancement) -------
#
# v4 is v3 plus `careerHistory[].purchases` (required) and nothing else.

V4_NAME = "character.v4.schema.json"


@lru_cache(maxsize=None)
def v4_validator() -> Draft202012Validator:
    return Draft202012Validator(_load(V4_NAME), registry=_resources())


def v4_doc(purchases=None, **over) -> dict:
    d = v3_doc(**{"schemaVersion": 4, **over})
    for entry in d["careerHistory"]:
        entry["purchases"] = copy.deepcopy(purchases if purchases is not None else [])
    return d


def test_character_v4_requires_purchases():
    assert v4_validator().is_valid(v4_doc()), list(v4_validator().iter_errors(v4_doc()))
    d = v4_doc()
    del d["careerHistory"][0]["purchases"]
    assert not v4_validator().is_valid(d)


def test_character_v4_purchase_shape():
    good = {"kind": "skill", "target": "speak-language", "spec": "Eltharin", "xp": 100}
    assert v4_validator().is_valid(v4_doc([good, {"kind": "characteristic", "target": "WS", "spec": None, "xp": 0}]))
    assert not v4_validator().is_valid(v4_doc([{**good, "kind": "career"}]))
    assert not v4_validator().is_valid(v4_doc([{**good, "xp": -1}]))
    assert not v4_validator().is_valid(v4_doc([{**good, "extra": 1}]))
    assert not v4_validator().is_valid(v4_doc([{k: v for k, v in good.items() if k != "spec"}]))


def test_character_v4_is_v3_plus_purchases_only():
    v3, v4 = _load(V3_NAME), _load(V4_NAME)
    assert v4["required"] == v3["required"]
    assert v4["properties"]["schemaVersion"]["const"] == 4
    skip = ("schemaVersion", "careerHistory")
    assert {k: v for k, v in v4["properties"].items() if k not in skip} == {k: v for k, v in v3["properties"].items() if k not in skip}
    h3, h4 = v3["properties"]["careerHistory"]["items"], v4["properties"]["careerHistory"]["items"]
    assert h4["required"] == [*h3["required"], "purchases"]
    assert {k: v for k, v in h4["properties"].items() if k != "purchases"} == h3["properties"]


def test_character_v3_is_untouched():
    v3 = _load(V3_NAME)
    assert v3["properties"]["schemaVersion"]["const"] == 3
    assert "purchases" not in v3["properties"]["careerHistory"]["items"]["properties"]

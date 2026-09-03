"""Tests for the encounter user document -- story 1e's ``encounter.v1``.

One row of the I/O matrix per test, plus the reason. The sibling module owns
``character.v1``; the two documents version independently, so they are two test
modules for the same reason they are two schema files. What is shared -- the
fixture root, the bound sweep, the user-document roster -- lives in
``conftest.py`` and is imported rather than copied.

The document under test is the one that must stay readable after the thing it
points at is DELETED, so the tests that pin an *acceptance* matter as much as
the ones that pin a rejection: an unresolved reference is a runtime state, and
every field a deletion cannot reach is a field no schema may start policing.

    uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q
"""

from __future__ import annotations

import copy
import json
from fnmatch import fnmatch
from functools import lru_cache

import pytest
from conftest import (
    SCHEMA_SRC,
    USER_DOCUMENTS,
    bound_probes,
    families,
    fixture_root,
    joined,
    object_props,
    set_at,
)
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from validate_contracts import (
    REPO_ROOT,
    USER_DOC,
    _iter_objects,
    check,
)

DOC_NAME = "encounter.v1.schema.json"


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


# --- the document, verbatim from data-model.md §2.4 ------------------------
#
# One deliberate departure: `log[].ts` is printed as "..." -- a placeholder
# rather than a value -- so a timestamp is written here instead. Nothing about
# its encoding is asserted anywhere; see the ts test below.
# `log[].source` is §2.4's own field: the section prints it and records why it
# was decided when this schema was authored rather than left to a later v2.
# Everything else is the printed example.

VALID: dict = {
    "schemaVersion": 1,
    "name": "Ambush on the Bögenhafen road",
    "combatants": [
        {
            "id": "c1",
            "label": "Bandit A",
            "ref": {"type": "statblock", "slug": "bandits"},
            "wounds": {"current": 12, "max": 12},
            "conditions": [],
            "criticalValue": 0,
            "notes": "",
        }
    ],
    "round": 1,
    "activeIndex": 0,
    "log": [
        {
            "ts": "2026-09-03T21:14:00Z",
            "text": "Bandit A hits Left Arm for 5, 2 after TB+AP",
            "source": "rolled",
        }
    ],
}


def doc(**over) -> dict:
    out = copy.deepcopy(VALID)
    out.update(copy.deepcopy(over))
    return out


def combatant(**over) -> dict:
    out = copy.deepcopy(VALID["combatants"][0])
    out.update(copy.deepcopy(over))
    return out


def with_combatant(**over) -> dict:
    return doc(combatants=[combatant(**over)])


# Every collection populated and every alternative branch taken, so the generic
# bound sweep below can reach the bounds `VALID` leaves unvisited: a fixture
# whose list is empty produces no probe at all, and §2.4's example refs a stat
# block, so the character branch of `ref` is only reached here.
FULL: dict = doc(
    combatants=[
        combatant(),
        combatant(
            id="c2",
            label="Grethe Vogel",
            ref={"type": "character", "id": "0f8b7c2e-1d4a-4a71-9f2b-6c3d5e8a1b90"},
            wounds={"current": 3, "max": 14},
            conditions=["prone", "on fire"],
            criticalValue=7,
            notes="Owes the coachman money.",
        ),
    ],
    round=2,
    activeIndex=1,
    log=[
        {"ts": "2026-09-03T21:12:00Z", "text": "Bandit C took cover behind the cart.", "source": "manual"},
        {"ts": "2026-09-03T21:14:00Z", "text": "Grethe hits Bandit A, Left Arm, 11 damage", "source": "rolled"},
    ],
)


# --- row 1: a valid encounter ----------------------------------------------


def test_the_section_2_4_document_is_accepted():
    """The whole point: the authority's own example validates."""
    assert accepts(VALID), why(VALID)


def test_the_everything_populated_fixture_is_accepted():
    assert accepts(FULL), why(FULL)


def test_the_fixture_holds_every_field_the_schema_names():
    """The gate that keeps every sweep below honest.

    Everything in this module iterates `VALID`, so a field added to the schema
    and forgotten here would be swept by nothing -- and `VALID` is documented as
    §2.4 verbatim, which only stays true if something checks. The combatant and
    the log entry are gated the same way one level down, which is where this
    document's fields actually live.
    """
    props = schema()["properties"]
    assert set(VALID) == set(props), (
        f"only in the fixture: {sorted(set(VALID) - set(props))}; "
        f"only in the schema: {sorted(set(props) - set(VALID))}"
    )
    assert set(VALID["combatants"][0]) == set(props["combatants"]["items"]["properties"])
    assert set(VALID["log"][0]) == set(props["log"]["items"]["properties"])


def test_every_named_field_is_required():
    """Optionality is a null on the wire, never an absent key (AD-6).

    A rename lands here as a missing key rather than as a null in whichever
    language did not make the mistake -- which is the AD-6 failure a frozen
    document schema exists to prevent.
    """
    for key in VALID:
        thin = copy.deepcopy(VALID)
        del thin[key]
        assert not accepts(thin), f"{key!r} was optional"
    for key in VALID["combatants"][0]:
        thin = combatant()
        del thin[key]
        assert not accepts(doc(combatants=[thin])), f"combatants[].{key!r} was optional"
    for key in VALID["log"][0]:
        thin = copy.deepcopy(VALID["log"][0])
        del thin[key]
        assert not accepts(doc(log=[thin])), f"log[].{key!r} was optional"


def test_an_unknown_top_level_field_is_rejected_naming_the_field():
    hit = messages(doc(status="ended"))
    assert hit, "an unnamed field was accepted"
    assert any("status" in m for m in hit), hit


@pytest.mark.parametrize("field", ["status", "ended", "archived", "phase", "initiative"])
def test_a_field_no_authority_names_is_rejected(field):
    """§2.4 prints six fields and no seventh. A status/ended/archived/phase field
    has no authority behind it, and an initiative field would be a second,
    drifting owner of the turn list's own order (SPEC.md:143)."""
    assert not accepts(doc(**{field: 1})), field
    assert not accepts(with_combatant(**{field: 1})), field


# --- row 2: the wrong version ----------------------------------------------


def test_schema_version_two_is_rejected():
    """A v2 is a new file, never this one (§2.3)."""
    assert not accepts(doc(schemaVersion=2))


def test_schema_version_is_pinned_to_const_one():
    """Structural, not behavioural, because it is the *file* that must not move.

    Widening this to a range or an enum would let one schema claim two document
    shapes, and then nothing owns the field names C# writes and TypeScript reads.
    The two user documents version independently, so this const has nothing to
    do with character.v1's.
    """
    version = schema()["properties"]["schemaVersion"]
    assert version.get("const") == 1, version
    for widened in ("minimum", "maximum", "enum", "anyOf", "oneOf"):
        assert widened not in version, f"schemaVersion widened with {widened!r}"
    assert "schemaVersion" in schema()["required"]


@pytest.mark.parametrize("bad", [0, 2, "1", None, True])
def test_no_other_version_value_passes(bad):
    assert not accepts(doc(schemaVersion=bad)), bad


# --- rows 3 and 4: the two reference shapes --------------------------------


@pytest.mark.parametrize(
    "ref",
    [
        {"type": "character", "id": "c-1"},
        {"type": "character", "id": "0f8b7c2e-1d4a-4a71-9f2b-6c3d5e8a1b90"},
        {"type": "character", "id": "42"},
        {"type": "statblock", "slug": "bandits"},
        {"type": "statblock", "slug": "giant-spider"},
        {"type": "statblock", "slug": "ndm:strigany-charlatan"},
    ],
    ids=["char id", "char guid", "char numeric-string", "slug", "kebab slug", "qualified slug"],
)
def test_both_reference_shapes_are_accepted(ref):
    """A live reference, never a copy (§2.4). The character id carries NO
    pattern: `Character(Id, ...)` declares no type for it and the corpus's only
    Guid mention is a prohibition, so a guessed format would reject a legal
    save -- the unrecoverable direction in a frozen file."""
    assert accepts(with_combatant(ref=ref)), why(with_combatant(ref=ref))


def test_a_creature_career_build_refs_as_a_character():
    """A creature-career build is a SAVED CHARACTER, so it refs as `character`.
    There is no third ref type for it, and inventing one would freeze a
    distinction the user store does not make."""
    ref = {"type": "character", "id": "beastman-champion-save"}
    assert accepts(with_combatant(ref=ref)), why(with_combatant(ref=ref))


# --- row 5: no third reference type ---------------------------------------


@pytest.mark.parametrize(
    "ref",
    [
        {"type": "creature", "slug": "giant-spider"},
        {"type": "creature_career", "slug": "beastman"},
        {"type": "statblock", "id": "bandits"},
        {"type": "character", "slug": "bandits"},
        {"type": "npc", "id": "c1"},
        {"type": "StatBlock", "slug": "bandits"},
        {"type": "statblock", "slug": "Bandits"},
        {"slug": "bandits"},
        {"id": "c1"},
        {},
        "bandits",
        None,
    ],
)
def test_a_reference_that_is_not_one_of_the_two_shapes_is_rejected(ref):
    """Exactly two shapes and no third (§2.4). Each branch is closed, so an `id`
    and a `slug` can never co-occur and neither can appear under the other
    branch's `type`."""
    assert not accepts(with_combatant(ref=ref)), ref


def test_a_mixed_reference_is_rejected_because_the_branches_are_exclusive():
    """`oneOf`, not `anyOf`: a document carrying both keys must fail rather than
    be matched by whichever branch happens to tolerate it. Flipping the keyword
    in the schema is what this test exists to catch."""
    assert "oneOf" in schema()["properties"]["combatants"]["items"]["properties"]["ref"]
    mixed = {"type": "character", "id": "c1", "slug": "bandits"}
    assert not accepts(with_combatant(ref=mixed)), mixed


@pytest.mark.parametrize(
    "ref_id, why_not",
    [
        ("", "an empty id is neither a value nor a null"),
        ("x" * 201, "past the id's maxLength"),
    ],
    ids=["empty", "over the cap"],
)
def test_a_character_reference_id_outside_its_bounds_is_rejected(ref_id, why_not):
    """Named rather than left to the generic sweep.

    The sweep reaches these two bounds only because `object_props` walks a
    `oneOf`, and `ref` is the first `oneOf` in any committed schema -- so the
    bounds are pinned here as well, independently of that helper. The id carries
    no `pattern` by design; a length is all there is to check.
    """
    assert not accepts(with_combatant(ref={"type": "character", "id": ref_id})), why_not


def test_the_two_reference_type_values_are_pinned_by_set_equality():
    """Set equality, because REPLACEMENT is what a fixture catches and WIDENING
    is not: a third branch added to the `oneOf` leaves every existing document
    valid, so no accept/reject case anywhere observes it."""
    branches = schema()["properties"]["combatants"]["items"]["properties"]["ref"]["oneOf"]
    assert {b["properties"]["type"]["const"] for b in branches} == {"character", "statblock"}
    assert len(branches) == 2, branches
    for branch in branches:
        assert branch["type"] == "object"
        assert branch["additionalProperties"] is False
        assert sorted(branch["required"]) == sorted(branch["properties"])


# --- row 6: nothing is copied ---------------------------------------------


@pytest.mark.parametrize(
    "field, value",
    [
        ("weaponSkill", 33),
        ("toughnessBonus", 3),
        ("armourPoints", 1),
        ("damage", "SB+1"),
        ("attacks", 1),
        ("movement", 4),
        ("skills", ["dodge-blow"]),
        ("statBlock", {"WS": 33}),
    ],
)
def test_a_combatant_carrying_a_copied_stat_block_value_is_rejected(field, value):
    """Reference, never a copy (§2.4). The stat block is regenerated on every
    ingest and the copy is not -- and copying it here would also defeat the
    point of the reference, which is that the referent stays swappable."""
    hit = messages(with_combatant(**{field: value}))
    assert hit, f"a combatant accepted a copied {field}"
    assert any(field in m for m in hit), hit


def test_the_document_carries_no_rule_text_and_no_source_book():
    """A user document is not content attributable to a book (AD-7 governs
    content rows), and rule text lives on the rules row it was printed on."""
    for field in ("sourceBook", "ruleText", "description"):
        assert not accepts(doc(**{field: "WFRPCore"})), field
        assert not accepts(with_combatant(**{field: "WFRPCore"})), field


# --- row 7: the deleted referent ------------------------------------------


def test_a_reference_to_a_deleted_character_is_still_a_valid_document():
    """Deleting a character always succeeds and an existing encounter is never a
    veto over the owner's decision (§2.4). The document is unchanged by the
    deletion -- the `ref` stays exactly as written -- so the same bytes that
    were valid before it are valid after it, and the surviving state is what the
    runner renders."""
    dangling = with_combatant(
        ref={"type": "character", "id": "deleted-0f8b7c2e"},
        wounds={"current": 3, "max": 14},
        conditions=["prone"],
        criticalValue=7,
    )
    assert accepts(dangling), why(dangling)


@pytest.mark.parametrize(
    "field", ["resolved", "unresolved", "missing", "dangling", "broken", "refValid", "snapshot"]
)
def test_nothing_marks_a_combatant_broken(field):
    """An unresolved reference is a RUNTIME state, not a document state.

    Resolution returns a typed unresolved reference at the read boundary
    (api-surface.md §6); a flag here would be a second owner of a fact only that
    boundary can know, and it would go stale the moment a slug is reseeded or a
    character is restored from a backup. `snapshot` is the other half of the
    same rule: a copied stat block is what the reference exists to avoid.
    """
    props = schema()["properties"]["combatants"]["items"]["properties"]
    assert field not in props, f"{field} is a document field"
    assert not accepts(with_combatant(**{field: True})), field


def test_every_mutable_value_the_deletion_must_not_reach_lives_on_the_combatant():
    """Computed, not narrated: `wounds`, `conditions` and `criticalValue` survive
    the referent's deletion untouched precisely because they are declared HERE
    and not on the stat block (§2.4, api-surface.md §6)."""
    items = schema()["properties"]["combatants"]["items"]
    for field in ("wounds", "conditions", "criticalValue"):
        assert field in items["properties"], field
        assert field in items["required"], field


# --- row 8: derived wound state, and row 9: wounds over max ---------------
#
# Both are recorded invariants; they are pinned as ACCEPTED with the rest below.


def test_wounds_at_zero_is_a_real_state_and_not_an_absence():
    """Damage exceeding remaining wounds lands the combatant at 0 and converts
    the excess to a Critical Value (`rules-engine.md` §4). Once there, any
    further damage exceeds 0 and always crits -- so 0 wounds beside a non-zero
    Critical Value is the ordinary shape of a downed combatant."""
    downed = with_combatant(wounds={"current": 0, "max": 12}, criticalValue=7)
    assert accepts(downed), why(downed)


def test_wounds_never_go_negative():
    """The one bound of invariant 1 that IS expressible, so it is expressed."""
    assert not accepts(with_combatant(wounds={"current": -1, "max": 12}))
    assert not accepts(with_combatant(wounds={"current": 12, "max": -1}))


def test_a_deleted_referents_wounds_bar_still_has_a_maximum():
    """`wounds.max` is persisted, and it is the only derived value in the system
    that is (§2.2). The maximum cannot be recomputed once the referent is gone,
    and a slot with a current value and no maximum has no renderable bar -- so
    the field is required, and the file says why."""
    items = schema()["properties"]["combatants"]["items"]
    assert sorted(items["properties"]["wounds"]["required"]) == ["current", "max"]
    stated = items["properties"]["wounds"]["properties"]["max"]["description"]
    assert "ONE EXCEPTION" in stated and "DELETED" in stated.upper(), stated
    thin = combatant(wounds={"current": 12})
    assert not accepts(doc(combatants=[thin])), "the maximum was optional"


@pytest.mark.parametrize("field", ["woundsMax", "strengthBonus", "toughnessBonus", "encumbrance"])
def test_no_second_derived_value_joins_wounds_max(field):
    """The exception is exactly one field wide. Every other derived value stays
    computed by the rules engine (§2.2); a second one here would read as
    precedent rather than as the one exception it is."""
    assert not accepts(with_combatant(**{field: 12})), field


# --- row 10: the critical-value cap ---------------------------------------


@pytest.mark.parametrize("value", [0, 1, 5, 10])
def test_every_printed_critical_value_is_accepted(value):
    """Table 6-3 prints `+1..+10`, and 0 means none -- the normal case, and what
    §2.4 prints."""
    assert accepts(with_combatant(criticalValue=value)), value


@pytest.mark.parametrize("value", [11, 20, -1, "7", None, 7.5])
def test_a_critical_value_past_the_cap_is_rejected(value):
    """The cap is PINNED, unlike insanity's threshold: Table 6-3 has ten columns
    and there is no eleventh to roll under (`rules-engine.md` §4)."""
    assert not accepts(with_combatant(criticalValue=value)), value


def test_the_critical_value_cap_is_the_only_maximum_in_the_file():
    """Computed, not narrated.

    character.v1 declares no `maximum` at all, and that absence is pinned by its
    own test. Here exactly one bound is printed by the book, so exactly one
    `maximum` is declared -- and any second one would be an approximation of a
    rule with no printed ceiling, which is the mistake this shape invites.
    """
    found = [
        (pointer, node[keyword])
        for pointer, node in _walk(schema())
        for keyword in ("maximum", "exclusiveMaximum")
        if keyword in node
    ]
    assert [p for p, _ in found] == [
        "(root)/properties/combatants/items/properties/criticalValue"
    ], found
    assert found[0][1] == 10, found


# --- row 11: the empty encounter ------------------------------------------


def test_an_encounter_nobody_has_joined_yet_is_accepted():
    """A legitimate saved state: the GM names an encounter and sets it up before
    anyone joins. A `minItems` here would make it unsaveable in a frozen file --
    and invariant 2 is guarded on non-empty for exactly this reason."""
    empty = doc(combatants=[], activeIndex=0, log=[])
    assert accepts(empty), why(empty)


@pytest.mark.parametrize(
    "over",
    [{"combatants": []}, {"log": []}],
    ids=["no combatants", "no log"],
)
def test_an_empty_collection_is_a_legitimate_state(over):
    assert accepts(doc(**over)), why(doc(**over))


def test_a_combatant_tracking_nothing_carries_an_empty_conditions_array():
    """§2.4 prints `"conditions": []`, and empty is not null: the key is always
    present (AD-6)."""
    assert accepts(with_combatant(conditions=[])), why(with_combatant(conditions=[]))
    assert not accepts(with_combatant(conditions=None))


# --- row 12: the round is 1-based -----------------------------------------


@pytest.mark.parametrize("bad", [0, -1, "1", None, 1.5, True])
def test_a_round_that_is_not_a_positive_integer_is_rejected(bad):
    """§2.4 prints `"round": 1` and the log counts `Round 2 begins` from there.
    An encounter that has not started is still in round 1, so there is no 0."""
    assert not accepts(doc(round=bad)), bad


@pytest.mark.parametrize("value", [1, 2, 47, 1000])
def test_a_round_has_no_maximum(value):
    """A round is a counter and combat has no printed length."""
    assert accepts(doc(round=value)), why(doc(round=value))


# --- row 13: duplicate ids ------------------------------------------------


def test_two_combatants_sharing_an_id_are_accepted():
    """Invariant 3, the writer's: `uniqueItems` cannot see one field, so two
    slots sharing an `id` while differing anywhere else pass here. Pinned as
    accepted so a later half-approximation fails loudly."""
    clash = doc(combatants=[combatant(), combatant(label="Bandit B", criticalValue=3)])
    assert accepts(clash), why(clash)


def test_two_byte_identical_combatants_are_refused():
    """The one shape of invariant 3's violation a keyword CAN see, and it is
    never a legal state: two byte-identical elements are two combatants sharing
    an `id`. Three identical bandits are three slots with three ids and three
    labels."""
    assert not accepts(doc(combatants=[combatant(), combatant()]))
    three = doc(
        combatants=[
            combatant(),
            combatant(id="c2", label="Bandit B"),
            combatant(id="c3", label="Bandit C"),
        ]
    )
    assert accepts(three), why(three)


def test_a_duplicate_condition_is_refused_but_a_duplicate_log_line_is_not():
    """`conditions` is a set of labels, so the same label twice is a second
    spelling of one fact. The log is a record of events, and the same event
    legitimately happens twice -- forbidding that would make a real history
    unrepresentable."""
    assert not accepts(with_combatant(conditions=["prone", "prone"]))
    twice = doc(log=[VALID["log"][0], copy.deepcopy(VALID["log"][0])])
    assert accepts(twice), why(twice)


# --- rows 14 and 15: the log ----------------------------------------------


@pytest.mark.parametrize("source", ["rolled", "manual"])
def test_both_log_sources_are_legal(source):
    """The runner renders the distinction and it cannot be recovered from the
    text: the app never claims to have rolled what the GM supplied."""
    line = {**VALID["log"][0], "source": source}
    assert accepts(doc(log=[line])), why(doc(log=[line]))


def test_a_log_line_without_a_source_is_rejected_naming_the_field():
    """Required. Adding it later would cost a v2 and leave every existing line
    indistinguishable, which is why §2.4's `{ts, text}` grows the field now."""
    line = {k: v for k, v in VALID["log"][0].items() if k != "source"}
    hit = messages(doc(log=[line]))
    assert hit, "a log line without a source was accepted"
    assert any("source" in m for m in hit), hit


def test_the_log_source_vocabulary_is_pinned_by_set_equality():
    """Set equality, because widening an enum leaves every existing document
    valid and is therefore invisible to any accept/reject case."""
    node = schema()["properties"]["log"]["items"]["properties"]["source"]
    assert set(node["enum"]) == {"rolled", "manual"}, node
    for bad in ("system", "imported", "Rolled", "ROLLED", "auto", "", None, 1):
        line = {**VALID["log"][0], "source": bad}
        assert not accepts(doc(log=[line])), bad


@pytest.mark.parametrize("bad", ["", None, 1, {"at": "21:14"}])
def test_a_log_line_without_a_usable_timestamp_or_text_is_rejected(bad):
    for field in ("ts", "text"):
        line = {**VALID["log"][0], field: bad}
        assert not accepts(doc(log=[line])), (field, bad)


def test_the_timestamp_carries_no_guessed_format():
    """§2.4 prints only `"..."`, so no authority declares the encoding. A
    `pattern` or an asserted `format` would reject a legal save in a file that
    can never be corrected -- and an unasserted `format` would look policed
    while enforcing nothing."""
    node = schema()["properties"]["log"]["items"]["properties"]["ts"]
    assert "pattern" not in node and "format" not in node, node
    for ts in ("2026-09-03T21:14:00Z", "2026-09-03T21:14:00.1234567+02:00", "1757012040"):
        line = {**VALID["log"][0], "ts": ts}
        assert accepts(doc(log=[line])), why(doc(log=[line]))


# --- the invariants JSON Schema cannot express -----------------------------


# Every invariant the schema cannot express, with the document that VIOLATES it.
# The string is matched against the schema text verbatim, so the list and the
# root $comment cannot drift apart, and the count below cannot rot.
INVARIANTS = [
    (
        with_combatant(wounds={"current": 20, "max": 12}),
        "0 <= wounds.current <= wounds.max",
    ),
    (
        doc(combatants=[combatant()], activeIndex=7),
        "combatants non-empty implies activeIndex < combatants.length",
    ),
    (
        doc(combatants=[combatant(), combatant(label="Bandit B")]),
        "combatants[].id unique within the document",
    ),
    (
        with_combatant(conditions=["Heavily Wounded", "Stunned", "Helpless"]),
        "derived wound state is never written into conditions[]",
    ),
]


@pytest.mark.parametrize("document, invariant", INVARIANTS, ids=[i for _, i in INVARIANTS])
def test_a_cross_field_invariant_is_recorded_and_not_approximated(document, invariant):
    """The reversed case is accepted ON PURPOSE, so a later half-approximation
    fails loudly instead of shipping.

    Every one of these is real and every one belongs to the writer (WFRP.Rules /
    the API), named verbatim in the root $comment. Most cannot be expressed at
    all: wounds' maximum is a sibling field, activeIndex's bound is the length
    of another field and moves whenever a combatant is added or dropped, and
    `conditions[]` cannot tell one string from another. Enforcing the handful
    JSON Schema could reach would leave the rest looking policed when they are
    not, which is worse than enforcing none.
    """
    assert accepts(document), f"{invariant} was approximated in the schema: {why(document)}"
    assert invariant in _text(), f"{invariant} is not recorded verbatim in the schema"


def test_the_recorded_count_matches_the_recorded_list():
    """The $comment names a count in words; a fifth invariant added to one place
    and not the other is exactly the drift these tests exist to catch.

    An explicit map rather than a digit-for-word substitution: a `replace("4",
    "FOUR")` spells exactly one number, so at five it would search for a digit
    the $comment correctly no longer holds, and at fourteen it would build
    `1FOUR`.
    """
    words = {4: "FOUR", 5: "FIVE", 6: "SIX", 7: "SEVEN"}
    spelled = words.get(len(INVARIANTS))
    assert spelled, f"{len(INVARIANTS)} invariants -- add the word to the map"
    assert f"{spelled} CROSS-FIELD INVARIANTS" in _text(), spelled


def test_derived_wound_state_is_never_a_condition_slug_or_an_enum():
    """No condition vocabulary exists in the corpus and condition tracking is
    deferred out of v1 (`ingestion.md` §3), so `conditions[]` is free text: a
    slug would give this combatant something the write boundary must resolve,
    which is exactly what has to survive a deletion. A future vocabulary needs
    no v2 -- a slug is also a string."""
    node = schema()["properties"]["combatants"]["items"]["properties"]["conditions"]["items"]
    assert node == {"type": "string", "minLength": 1, "maxLength": 120}, node
    for label in ("prone", "On Fire", "Blinded (2 rounds)", "entangled by the net"):
        assert accepts(with_combatant(conditions=[label])), label
    assert not accepts(with_combatant(conditions=[""])), "an empty label is neither a value nor a null"
    assert not accepts(with_combatant(conditions=[{"slug": "prone"}]))
    assert "Condition" not in families(), "a condition vocabulary would need a seed family"


# --- row 16: this is not a seed family -------------------------------------


def test_the_validator_sweeps_the_user_document_and_faults_it_for_nothing():
    """AC: the validator runs UNEDITED and the file is checked as a user
    document, not a seed family. Scoped to errors naming this file on purpose --
    asserting the whole repo is clean would make unrelated registry drift fail
    an encounter test, and the validator's own suite already owns that."""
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
    """Both control files are keyed by family, so a name that is not a family
    cannot have a manifest row or an issued slug. It is not content, so AD-7
    does not reach it and nothing attributes it to a book."""
    assert USER_DOC.match(DOC_NAME)["doc"] not in families()
    assert DOC_NAME in USER_DOCUMENTS, USER_DOCUMENTS


def test_the_committed_document_trips_no_guard_branch(tmp_path):
    """Through a real repo root, because a test that reads the committed schema
    dict observes the FILE and never runs the GUARD."""
    assert check(fixture_root(tmp_path))[1] == []


@pytest.mark.parametrize(
    "mutate, expected",
    [
        ({"properties__schemaVersion": {"const": 2}}, "must be const 1"),
        ({"required": ["name"]}, "schemaVersion must be required"),
        ({"properties__family": {"const": "encounter"}}, "must not carry 'family'"),
        ({"additionalProperties": True}, "must set additionalProperties false"),
        (
            {"properties__combatants__items__additionalProperties": True},
            "must set additionalProperties false",
        ),
        ({"properties__combatants__items__properties__wounds__type": None}, "declares no type"),
    ],
)
def test_the_user_document_guard_reaches_this_file_too(tmp_path, mutate, expected):
    """The guard `character.v1` bought is inherited unedited, including at depth:
    the combatant and its `wounds` are two and three levels down, where a
    root-only check reads as done and is not."""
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
    errors = check(fixture_root(tmp_path, schemas={DOC_NAME: doc_schema}))[1]
    assert any(DOC_NAME in e and expected in e for e in errors), joined(errors)


# --- the shape, swept ------------------------------------------------------


def test_every_object_requires_every_property_it_names():
    """Optionality is a null on the wire, never an absent key (AD-6).

    Uses the validator's own object walk, so a subschema that names
    ``properties`` WITHOUT declaring a type -- the shape that escapes a sweep
    keyed on ``type`` alone -- is swept here too rather than skipped. Nothing in
    this document is sparse, unlike the character's `advances`.
    """
    swept = 0
    for pointer, node in _iter_objects(schema()):
        props = node.get("properties") or {}
        assert sorted(node.get("required") or []) == sorted(props), pointer
        swept += 1
    # 6 today: the root, the combatant, its two `ref` branches, its `wounds`,
    # and the log entry. A drop means the walk stopped reaching part of the file.
    assert swept == 6, f"{swept} objects swept, expected 6"


def test_no_primitive_is_redefined_that_common_already_owns():
    """One owner per pattern, compared STRUCTURALLY rather than by substring.

    This document needs exactly one primitive -- `anySlug`, for the stat-block
    ref. The rest are character and seed concerns and are deliberately absent;
    what must not happen is one of them being respelled locally instead.
    """
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))["$defs"]
    respelled = []
    for pointer, node in _walk(schema()):
        if not isinstance(node, dict):
            continue
        for name, spec in common.items():
            for keyword in ("pattern", "enum"):
                if keyword in spec and node.get(keyword) == spec[keyword]:
                    respelled.append(f"{pointer} respells common#/$defs/{name}'s {keyword}")
    assert respelled == [], respelled

    refs = {ref for _, ref in _refs_in(schema())}
    base = "https://gardenofmorr.local/schema/common.schema.json#/$defs/"
    assert refs == {base + "anySlug"}, sorted(refs)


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


def test_the_frozen_notice_and_the_wounds_max_exception_are_both_stated():
    """A later reader with no context must find both facts in the file itself:
    that a v2 is a new file, and that the one persisted derived value is
    deliberate rather than an oversight."""
    assert _text().count("THIS FILE IS FROZEN") == 1
    assert "ONLY DERIVED VALUE IN THE SYSTEM THAT IS" in schema()["$comment"].upper()


# --- every declared bound, at every depth (story 1c's sweep, shared) --------

# The unconditional probes in `bound_probes` are contract-wide rules. Two FIELDS
# here are legitimate exceptions, each named with its reason rather than
# switched off wholesale -- and each is the reason the corresponding
# `uniqueItems`/`minLength` is deliberately absent from the schema.
#
# Keyed on the field path with `*` standing in for a collection index, so the
# exemption follows the FIELD and not a fixture's shape: a third combatant added
# to `FULL` must not fail with a message pointing at the schema.
EXEMPT_PROBES = {
    # "" is the normal value of a combatant's notes; §2.4 prints it.
    "combatants.*.notes.no empty string",
    # A log is a record of events: the same event legitimately happens twice.
    "log.no duplicate element",
}

# The bounds the sweep must actually reach, per fixture, asserted by NAME.
# Every one of these sits inside `ref`'s `oneOf`, which the sweep reaches only
# because `conftest.object_props` walks a `oneOf` as well as an `anyOf`. A count
# alone has slack to absorb losing that walk -- it was measured at 32/58 without
# it, still above any honest floor -- so the paths are named instead.
REQUIRED_PROBES = {
    "VALID": {
        "combatants.0.ref.type.no empty string",
        "combatants.0.ref.slug.no empty string",
    },
    "FULL": {
        "combatants.0.ref.type.no empty string",
        "combatants.0.ref.slug.no empty string",
        "combatants.1.ref.type.no empty string",
        "combatants.1.ref.id.no empty string",
        "combatants.1.ref.id.maxLength",
    },
}

# Exact, because a bound added or deleted at any depth must be a deliberate
# edit to this number rather than slack absorbed by an inequality.
PROBE_COUNTS = {"VALID": 34, "FULL": 63}


def exempt(probe: str) -> bool:
    return any(fnmatch(probe, pattern) for pattern in EXEMPT_PROBES)


@pytest.mark.parametrize("fixture", ["VALID", "FULL"], ids=["section-2.4", "everything-populated"])
def test_every_declared_bound_at_every_depth_is_pinned(fixture):
    """Story 1c's sweep, pointed at the encounter document.

    Generic on purpose: a bound added at any depth in a frozen file inherits a
    probe, and -- because several probes are unconditional rather than read off
    the node -- a bound DELETED from the schema still fails here instead of
    silently deleting its own test. Both fixtures are swept because a probe only
    exists where the fixture reaches: `VALID` leaves `conditions` empty and refs
    a stat block, so `FULL` is what reaches the character branch of `ref` and
    the bounds inside a condition label.
    """
    document = VALID if fixture == "VALID" else FULL
    found: list = []
    bound_probes(schema(), schema(), document, [], found)
    probed: list[str] = []
    for path, keyword, probe in found:
        where = ".".join(map(str, path))
        if exempt(f"{where}.{keyword}"):
            continue
        broken_doc = set_at(copy.deepcopy(document), path, probe)
        assert not accepts(broken_doc), (
            f"{where} declares {keyword}, but {probe if len(repr(probe)) < 80 else '<long>'!r} "
            f"was accepted"
        )
        probed.append(f"{where}.{keyword}")
    assert REQUIRED_PROBES[fixture] <= set(probed), sorted(
        REQUIRED_PROBES[fixture] - set(probed)
    )
    assert len(probed) == PROBE_COUNTS[fixture], (
        f"{len(probed)} bounds probed, expected {PROBE_COUNTS[fixture]} -- a bound was added "
        f"or deleted, so update the count deliberately"
    )


def test_every_exempt_probe_is_a_probe_that_actually_exists():
    """An exemption for a path no longer probed is an exemption silently
    covering nothing -- and would hide the day that path gains a bound.

    The positive half matters as much: an exemption is negative, so if `notes`
    later gained a `minLength` -- contradicting §2.4's printed `""` -- or the
    log gained `uniqueItems`, the probe would still be skipped and nothing would
    fail. Both absences are therefore asserted directly, the same way the
    timestamp's absent `format` is.
    """
    seen = set()
    for document in (VALID, FULL):
        found: list = []
        bound_probes(schema(), schema(), document, [], found)
        seen |= {f"{'.'.join(map(str, p))}.{k}" for p, k, _ in found}
    for pattern in EXEMPT_PROBES:
        assert any(fnmatch(probe, pattern) for probe in seen), pattern

    notes = schema()["properties"]["combatants"]["items"]["properties"]["notes"]
    assert "minLength" not in notes, "an empty note is the normal case (§2.4)"
    assert "uniqueItems" not in schema()["properties"]["log"], "the same event happens twice"


@pytest.mark.parametrize(
    "over",
    [
        {"name": None},
        {"name": ""},
        {"combatants": None},
        {"combatants": {}},
        {"log": "Round 2 begins"},
        {"activeIndex": None},
        {"activeIndex": 1.5},
        {"round": None},
    ],
    ids=[
        "name null", "name empty", "combatants null", "combatants not an array",
        "log not an array", "activeIndex null", "activeIndex fractional", "round null",
    ],
)
def test_a_value_the_document_has_no_reading_for_is_rejected(over):
    """The named cases the generic sweep cannot construct: it probes a fixture's
    own value, so it never reaches a null where the fixture holds an int, nor a
    non-array where it holds a list."""
    assert not accepts(doc(**over)), over


@pytest.mark.parametrize(
    "over",
    [
        {"wounds": None},
        {"wounds": 12},
        {"wounds": {"current": "12", "max": 12}},
        {"wounds": {"current": 12, "max": True}},
        {"criticalValue": True},
        {"conditions": "prone"},
        {"conditions": {"0": "prone"}},
        {"notes": None},
        {"label": None},
        {"id": 1},
        {"ref": {"type": "character", "id": None}},
    ],
    ids=[
        "wounds null", "wounds not an object", "current a string", "max a bool",
        "criticalValue a bool", "conditions a string", "conditions an object",
        "notes null", "label null", "id an integer", "ref id null",
    ],
)
def test_a_combatant_value_the_document_has_no_reading_for_is_rejected(over):
    """The same rule one level down, which is where this document's fields live.

    The bool cases are the ones that slip through: `True == 1` in Python, so a
    reader checking a value by equality would take `criticalValue: True` for a
    legal 1. JSON Schema is the authority here and says a boolean is not an
    integer -- asserted rather than assumed, because a writer in the other
    language would serialise it as `true` and this file could never be fixed.
    """
    assert not accepts(with_combatant(**over)), over


def test_object_props_merges_the_branches_a_bound_can_hide_behind():
    """`conftest.object_props` is shared by three modules and this document is
    its first `oneOf` consumer, so the helper is asserted directly rather than
    only through the sweep that depends on it.

    A plain node, an `anyOf` node and a `oneOf` node: a bound declared inside
    any branch must be reachable, because a branch is where a nullable block and
    a closed set of alternative shapes both put their properties.
    """
    doc_schema = {
        "$defs": {"named": {"type": "object", "properties": {"deep": {"type": "string"}}}}
    }
    plain = {"type": "object", "properties": {"a": {"type": "string"}}}
    assert set(object_props(doc_schema, plain)) == {"a"}
    assert object_props(doc_schema, {"type": "string"}) == {}

    nullable = {"anyOf": [{"$ref": "#/$defs/named"}, {"type": "null"}]}
    assert set(object_props(doc_schema, nullable)) == {"deep"}

    branches = {
        "oneOf": [
            {"type": "object", "properties": {"type": {"const": "a"}, "id": {"type": "string"}}},
            {"type": "object", "properties": {"type": {"const": "b"}, "slug": {"type": "string"}}},
        ]
    }
    assert set(object_props(doc_schema, branches)) == {"type", "id", "slug"}

    both = {"properties": {"own": {}}, "anyOf": [{"properties": {"x": {}}}],
            "oneOf": [{"properties": {"y": {}}}]}
    assert set(object_props(doc_schema, both)) == {"own", "x", "y"}

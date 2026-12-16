"""Persistent encounter numbering. Reuse the v2 document fixture."""

import json

import pytest
from conftest import SCHEMA_SRC
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from test_encounter_document_v2 import COMBATANT, doc


@pytest.fixture(scope="module")
def validator():
    docs = [json.loads(p.read_text("utf-8")) for p in SCHEMA_SRC.rglob("*.schema.json")]
    registry = Registry().with_resources((d["$id"], Resource.from_contents(d)) for d in docs)
    schema = json.loads((SCHEMA_SRC / "encounter.v3.schema.json").read_text("utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, registry=registry)


def test_numbered_and_manual(validator):
    base = "a" * 200
    slot = {**COMBATANT, "label": base + " #2147483647", "baseName": base}
    manual = {**COMBATANT, "id": "c2", "ref": {"type": "manual"}, "baseName": None}
    validator.validate(doc(schemaVersion=3, nameCounters={base: 2147483647}, combatants=[slot, manual]))
    validator.validate(doc(schemaVersion=3, nameCounters={"Bandit": 3}))
    validator.validate(doc(schemaVersion=3, nameCounters={}))


@pytest.mark.parametrize("count", [0, -1, 0.5, 2147483648, None, "1"])
def test_bad_counter(validator, count):
    assert not validator.is_valid(doc(schemaVersion=3, nameCounters={"Bandit": count}))


def test_required_closed_fields(validator):
    assert not validator.is_valid(doc(schemaVersion=3))
    assert not validator.is_valid(doc(schemaVersion=2, nameCounters={}))
    assert not validator.is_valid(doc(schemaVersion=3, nameCounters={}, unexpected=True))
    for slot in (COMBATANT, {**COMBATANT, "baseName": None},
                 {**COMBATANT, "ref": {"type": "manual"}, "baseName": "Bandit"},
                 {**COMBATANT, "baseName": "Bandit", "unexpected": True}):
        assert not validator.is_valid(doc(schemaVersion=3, nameCounters={}, combatants=[slot]))

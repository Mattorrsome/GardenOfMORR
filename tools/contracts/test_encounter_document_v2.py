"""Contract tests for ``encounter.v2`` -- v1 plus stored initiative, mode, phase
and manual entries (spec 2026-12-08). ``encounter.v1`` is frozen (AD-6) and
keeps its own module; this one pins only what v2 changed.

    uv run --with pytest --with jsonschema --with referencing pytest tools/contracts/ -q
"""

from __future__ import annotations

import copy
import hashlib
import json
from functools import lru_cache

import pytest
from conftest import SCHEMA_SRC
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

DOC_NAME = "encounter.v2.schema.json"
V1_SHA256 = "213643eafcae0f8a8fbf5f66f6f14d9bd6a8804cd2cbbd7d0027adbfb08c2341"


@lru_cache(maxsize=None)
def validator() -> Draft202012Validator:
    docs = [json.loads(p.read_text("utf-8")) for p in sorted(SCHEMA_SRC.rglob("*.schema.json"))]
    registry = Registry().with_resources([(d["$id"], Resource.from_contents(d)) for d in docs])
    schema = json.loads((SCHEMA_SRC / DOC_NAME).read_text("utf-8"))
    return Draft202012Validator(schema, registry=registry)


def accepts(doc) -> bool:
    return validator().is_valid(doc)


COMBATANT = {
    "id": "c1",
    "label": "Bandit A",
    "ref": {"type": "statblock", "slug": "bandits"},
    "wounds": {"current": 12, "max": 12},
    "conditions": [],
    "criticalValue": 0,
    "notes": "",
    "initiative": 31,
}


def doc(**over) -> dict:
    out = {
        "schemaVersion": 2, "name": "A", "mode": "edit", "phase": "setup",
        "combatants": [], "round": 1, "activeIndex": 0, "log": [],
    }
    out.update(copy.deepcopy(over))
    return out


def with_combatant(**over) -> dict:
    return doc(combatants=[{**copy.deepcopy(COMBATANT), **over}])


def test_minimal_v2_document_accepted():
    assert accepts(doc())


def test_v1_document_rejected():
    v1 = doc(schemaVersion=1)
    del v1["mode"], v1["phase"]
    assert not accepts(v1)


@pytest.mark.parametrize("over", [{"mode": "view"}, {"phase": "ended"}])
def test_mode_and_phase_closed_enums(over):
    assert not accepts(doc(**over))


@pytest.mark.parametrize("value", [None, 0, 31, 999])
def test_initiative_null_and_int_accepted(value):
    assert accepts(with_combatant(initiative=value))


def test_initiative_absent_rejected():
    c = copy.deepcopy(COMBATANT)
    del c["initiative"]
    assert not accepts(doc(combatants=[c]))


def test_initiative_negative_rejected():
    assert not accepts(with_combatant(initiative=-1))


def test_initiative_1000_rejected():
    assert not accepts(with_combatant(initiative=1000))


def test_manual_ref_accepted():
    assert accepts(with_combatant(ref={"type": "manual"}))


def test_manual_ref_with_id_rejected():
    assert not accepts(with_combatant(ref={"type": "manual", "id": "x"}))


def test_v1_file_untouched():
    raw = (SCHEMA_SRC / "encounter.v1.schema.json").read_bytes()
    assert hashlib.sha256(raw).hexdigest() == V1_SHA256


def _schema() -> dict:
    return json.loads((SCHEMA_SRC / DOC_NAME).read_text("utf-8"))


def test_enum_vocabularies_pinned_by_set_equality():
    props = _schema()["properties"]
    assert set(props["mode"]["enum"]) == {"edit", "run"}
    assert set(props["phase"]["enum"]) == {"setup", "combat"}
    source = props["log"]["items"]["properties"]["source"]
    assert set(source["enum"]) == {"rolled", "manual"}


def test_mixed_ref_rejected():
    assert not accepts(with_combatant(ref={"type": "character", "slug": "x"}))


# The writer's invariants, accepted on purpose (the root $comment records them
# and says this module pins that acceptance).
def test_activeindex_out_of_range_accepted():
    assert accepts(doc(combatants=[COMBATANT], activeIndex=7))


def test_duplicate_combatant_ids_accepted():
    assert accepts(doc(combatants=[COMBATANT, {**COMBATANT, "label": "Bandit B"}]))


def test_wounds_current_over_max_accepted():
    assert accepts(with_combatant(wounds={"current": 20, "max": 12}))


def test_derived_wound_condition_accepted():
    assert accepts(with_combatant(conditions=["Heavily Wounded"]))

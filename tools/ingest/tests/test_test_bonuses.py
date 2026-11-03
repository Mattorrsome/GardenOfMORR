"""Authored talent / special-rule test bonuses (docs/superpowers/specs/2026-11-03-skill-totals-design.md)."""
from __future__ import annotations

import json

from conftest import REPO_ROOT

from parsers.bonus_table import TEST_BONUSES


def _slugs(family: str) -> set[str]:
    rows = json.loads((REPO_ROOT / "data" / "seed" / f"{family}.seed.json").read_text(encoding="utf-8"))["rows"]
    return {r["slug"] for r in rows}


def _row(skill=None, bonus=0, condition=None, specialisations=None, characteristic=None):
    return {"skillSlug": skill, "specialisations": specialisations, "characteristic": characteristic,
            "bonus": bonus, "condition": condition}


def test_every_keyed_slug_exists():
    owners = _slugs("talent") | _slugs("special_rule")
    skills = _slugs("skill")
    assert set(TEST_BONUSES) <= owners
    assert {b["skillSlug"] for rows in TEST_BONUSES.values() for b in rows if b["skillSlug"]} <= skills


def test_always_on_values():
    assert TEST_BONUSES["keen-senses"] == [_row("perception", 20)]
    assert TEST_BONUSES["silent-as-the-beasts-of-the-woods"] == [_row("silent-move", 20), _row("concealment", 10)]
    assert _row("trade", 20, specialisations=["Artist"]) in TEST_BONUSES["artistic"]


def test_conditional_values():
    assert TEST_BONUSES["rover"] == [_row("concealment", 10, "rural"), _row("silent-move", 10, "rural")]
    assert TEST_BONUSES["night-goblins"] == [_row(None, 5, "vs Dwarfs", characteristic="WS")]
    assert TEST_BONUSES["frenzy"] == [
        _row(None, 10, "frenzied", characteristic="S"), _row(None, 10, "frenzied", characteristic="WP"),
        _row(None, -10, "frenzied", characteristic="WS"), _row(None, -10, "frenzied", characteristic="Int"),
    ]


def test_exactly_one_target():
    for rows in TEST_BONUSES.values():
        for b in rows:
            assert (b["skillSlug"] is None) != (b["characteristic"] is None), b


def test_the_seeds_carry_the_table_on_every_row():
    for family in ("talent", "special_rule"):
        rows = json.loads((REPO_ROOT / "data" / "seed" / f"{family}.seed.json").read_text(encoding="utf-8"))["rows"]
        for r in rows:
            assert r["testBonuses"] == TEST_BONUSES.get(r["slug"], []), r["slug"]

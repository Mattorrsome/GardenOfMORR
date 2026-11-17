"""The fixed career-data tables (2026-11-17, docs/superpowers/plans/2026-11-17-career-data-review.md):
every link names a real row of its kind, every key is a printed option text, and the
race limits and Starting Profile bonuses are exactly the approved ones."""

from __future__ import annotations

import json

from conftest import REPO_ROOT

from parsers.career_data_tables import ENTRY_RACE_LIMITS, PROFILE_BONUSES, TRAPPING_LINKS

SEED = REPO_ROOT / "data" / "seed"


def _rows(family: str) -> list[dict]:
    return json.loads((SEED / f"{family}.seed.json").read_text(encoding="utf-8"))["rows"]


def test_every_link_names_a_committed_row_of_its_kind():
    slugs = {kind: {r["slug"] for r in _rows(kind)} for kind in ("trapping", "weapon", "armour")}
    for text, (items, remainder) in TRAPPING_LINKS.items():
        assert items, f"{text!r}: an entry with no links does not belong in the table"
        assert remainder is None or remainder.strip(), text
        for item in items:
            assert item["slug"] in slugs[item["kind"]], f"{text!r}: unknown {item['kind']} {item['slug']!r}"
            assert 1 <= item["quantity"] <= 100, text
            assert (item["craftsmanship"] is None) == (item["kind"] == "trapping"), text


def test_every_key_is_a_printed_career_trapping_text():
    printed = {
        option["text"]
        for family in ("career", "creature_career")
        for row in _rows(family)
        for group in row["trappingOptions"]
        for option in group
    }
    assert set(TRAPPING_LINKS) <= printed, sorted(set(TRAPPING_LINKS) - printed)
    assert len(TRAPPING_LINKS) == 165  # the approved list's linked texts


def test_the_seeds_carry_the_tables_on_every_row():
    """Like `testBonuses`: the committed seeds hold exactly what the tables say,
    so the tables and the seeds can never drift apart."""
    for family in ("career", "creature_career"):
        for row in _rows(family):
            for group in row["trappingOptions"]:
                for option in group:
                    items, remainder = TRAPPING_LINKS.get(option["text"], ([], None))
                    assert (option["items"], option["remainder"]) == (items, remainder), option["text"]
    for row in _rows("career"):
        assert row["raceRestriction"] == ENTRY_RACE_LIMITS.get(row["slug"]), row["slug"]
    for row in _rows("talent"):
        assert row["startingProfileBonus"] == PROFILE_BONUSES.get(row["slug"], []), row["slug"]


def test_the_entry_race_limits_are_the_nine_approved_careers():
    assert ENTRY_RACE_LIMITS == {
        "envoy": ["wood-elf"],
        "fieldwarden": ["halfling"],
        "hedge-wizard": ["human", "wood-elf"],
        "kithband-warrior": ["wood-elf"],
        "runebearer": ["dwarf"],
        "troll-slayer": ["dwarf"],
        "daemon-slayer": ["dwarf"],
        "ghost-strider": ["wood-elf"],
        "giant-slayer": ["dwarf"],
    }


def test_the_starting_profile_bonuses_are_the_ten_talents():
    assert PROFILE_BONUSES == {
        "coolheaded": [{"characteristic": "WP", "bonus": 5}],
        "fleet-footed": [{"characteristic": "M", "bonus": 1}],
        "hardy": [{"characteristic": "W", "bonus": 1}],
        "lightning-reflexes": [{"characteristic": "Ag", "bonus": 5}],
        "marksman": [{"characteristic": "BS", "bonus": 5}],
        "savvy": [{"characteristic": "Int", "bonus": 5}],
        "suave": [{"characteristic": "Fel", "bonus": 5}],
        "very-resilient": [{"characteristic": "T", "bonus": 5}],
        "very-strong": [{"characteristic": "S", "bonus": 5}],
        "warrior-born": [{"characteristic": "WS", "bonus": 5}],
    }

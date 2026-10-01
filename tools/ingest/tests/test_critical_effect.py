"""Tables 6-4..6-7 (Combat.md) and AP-7 (Monster Optional Hit Location
Tables.md) -> ``critical_effect`` rows (story 26, data-model.md §1.8)."""

from __future__ import annotations

import pytest
from conftest import REPO_ROOT

from errors import IngestError
from parsers.critical_effect import build_rows, build_table


def _table(*rows: tuple[str, str]) -> list[list[str]]:
    return [["d10 Roll", "Effect"], *[[n, text] for n, text in rows]]


def _ten(location_word: str = "Thing") -> list[tuple[str, str]]:
    return [(str(n), f"{location_word} effect {n}.") for n in range(1, 11)]


def test_a_table_yields_ten_rows_keyed_by_location_and_effect_number():
    rows = build_table(_table(*_ten()), "Arm", "WFRPCore")

    assert [r["effectNumber"] for r in rows] == list(range(1, 11))
    assert rows[0] == {
        "location": "Arm",
        "effectNumber": 1,
        "text": "Thing effect 1.",
        "isPermanent": False,
        "sourceBook": "WFRPCore",
    }


def test_is_permanent_follows_the_printed_permanently_wording():
    ten = _ten()
    ten[6] = ("7", "Hand ruined. A Toughness Test is required or he loses the hand permanently.")
    rows = build_table(_table(*ten), "Arm", "WFRPCore")

    assert [r["effectNumber"] for r in rows if r["isPermanent"]] == [7]


def test_a_missing_effect_number_fails():
    with pytest.raises(IngestError, match="1..10"):
        build_table(_table(*_ten()[:9]), "Arm", "WFRPCore")


def test_an_unexpected_as_result_pointer_fails_rather_than_shipping_a_pointer():
    ten = _ten()
    ten[2] = ("3", "As result #2, but worse.")

    with pytest.raises(IngestError, match="pointer"):
        build_table(_table(*ten), "Head", "WFRPCore")


def test_the_real_corpus_yields_every_core_location_and_the_resolvable_wing_rows():
    rows = build_rows(REPO_ROOT / "Sources")
    by_key = {(r["location"], r["effectNumber"]): r for r in rows}

    for location in ("Arm", "Leg", "Head", "Body"):
        assert [n for (loc, n) in by_key if loc == location] == list(range(1, 11)), location
        assert all(by_key[(location, n)]["sourceBook"] == "WFRPCore" for n in range(1, 11))

    # AP-7 #7 and #8 print "As result #6, but ..." -- a pointer the schema forbids and the
    # source gives no resolved text for. Withheld (story 26 conflict, reported), never guessed.
    assert sorted(n for (loc, n) in by_key if loc == "Wing") == [1, 2, 3, 4, 5, 6, 9, 10]
    assert all(r["sourceBook"] == "OWB" for r in rows if r["location"] == "Wing")
    assert len(rows) == 48

    assert by_key[("Head", 7)]["text"] == (
        "Knocked out for 1d10 minutes. Use Sudden Death rules for any further Critical Hits on this character."
    )
    assert sorted(k for k, r in by_key.items() if r["isPermanent"]) == [
        ("Arm", 7), ("Arm", 8), ("Body", 8), ("Head", 8), ("Leg", 7), ("Leg", 8),
    ]

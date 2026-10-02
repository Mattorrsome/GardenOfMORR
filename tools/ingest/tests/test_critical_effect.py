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


def test_is_permanent_follows_unconditional_permanently_wording():
    ten = _ten()
    ten[6] = ("7", "Hand severed. He loses the hand permanently.")
    rows = build_table(_table(*ten), "Arm", "WFRPCore")

    assert [r["effectNumber"] for r in rows if r["isPermanent"]] == [7]


def test_a_loss_conditional_on_a_failed_test_is_not_permanent():
    # "Toughness Test ... or he loses X permanently" is the GM's call after a test, not a
    # guaranteed loss (Matthew, 2026-10-02).
    ten = _ten()
    ten[6] = ("7", "Hand ruined. A successful Toughness Test is required or he loses the hand permanently.")
    rows = build_table(_table(*ten), "Arm", "WFRPCore")

    assert not any(r["isPermanent"] for r in rows)


def test_a_missing_effect_number_fails():
    with pytest.raises(IngestError, match="1..10"):
        build_table(_table(*_ten()[:9]), "Arm", "WFRPCore")


def test_an_as_result_6_pointer_is_composed_from_heading_then_6_verbatim_then_the_rider():
    ten = _ten()
    ten[5] = ("6", "**Six.** Six body.")
    ten[6] = ("7", "**Seven.** As result #6, but worse, permanently.")
    rows = {r["effectNumber"]: r for r in build_table(_table(*ten), "Wing", "OWB")}

    assert rows[7]["text"] == "**Seven.** **Six.** Six body. worse, permanently."
    assert rows[7]["isPermanent"] is True
    assert rows[6]["text"] == "**Six.** Six body."


def test_a_pointer_at_any_result_other_than_6_fails():
    ten = _ten()
    ten[2] = ("3", "**Three.** As result #2, but worse.")

    with pytest.raises(IngestError, match="pointer"):
        build_table(_table(*ten), "Head", "WFRPCore")


def test_a_pointer_without_its_own_bold_heading_fails():
    ten = _ten()
    ten[6] = ("7", "As result #6, but worse.")

    with pytest.raises(IngestError, match="pointer"):
        build_table(_table(*ten), "Wing", "OWB")


def test_a_pointer_at_6_when_6_is_missing_fails():
    ten = _ten()
    ten[6] = ("7", "**Seven.** As result #6, but worse.")
    del ten[5]

    with pytest.raises(IngestError):
        build_table(_table(*ten), "Wing", "OWB")

def test_the_real_corpus_yields_every_core_location_and_the_resolvable_wing_rows():
    rows = build_rows(REPO_ROOT / "Sources")
    by_key = {(r["location"], r["effectNumber"]): r for r in rows}

    for location in ("Arm", "Leg", "Head", "Body"):
        assert [n for (loc, n) in by_key if loc == location] == list(range(1, 11)), location
        assert all(by_key[(location, n)]["sourceBook"] == "WFRPCore" for n in range(1, 11))

    assert [n for (loc, n) in by_key if loc == "Wing"] == list(range(1, 11))
    assert all(r["sourceBook"] == "OWB" for r in rows if r["location"] == "Wing")
    assert len(rows) == 50

    six = by_key[("Wing", 6)]["text"]
    assert six.startswith("**Base of wing cut open.** ")
    assert by_key[("Wing", 7)]["text"] == (
        "**Wing is turned into a bloody ruin and the creature is considered helpless.** " + six
        + " if the creature survives this combat, it must make a successful Toughness Test or lose the "
        "ability to fly permanently."
    )
    assert by_key[("Wing", 8)]["text"] == (
        "**Wing severed and creature considered helpless.** " + six
        + " the creature loses the ability to fly permanently."
    )
    assert by_key[("Head", 7)]["text"] == (
        "Knocked out for 1d10 minutes. Use Sudden Death rules for any further Critical Hits on this character."
    )
    assert sorted(k for k, r in by_key.items() if r["isPermanent"]) == [("Wing", 8)]

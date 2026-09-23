"""Golden-file tests, one per confirmed table shape (story 3's Code Map: six
shapes -- paired-column, label-lookup, plain-percentile, grid, heading-less,
stub -- not one per table), plus the roll/redirect semantics the Boundaries
block requires exercised against a *built row*.

Each golden case reads a fixed excerpt under ``fixtures/random_table/`` and
compares the builder's output against a checked-in expected JSON file --
the same convention ``test_ingest_pipeline.py`` uses for the whole pipeline.
"""

from __future__ import annotations

import json

import pytest
from conftest import FIXTURES

from assertions import slugify
from errors import IngestError
from pipe_tables import extract_pipe_table
from parsers.random_table import (
    assert_bloodline_slugs_match,
    build_grid,
    build_label_lookup,
    build_paired_percentile,
    build_percentile,
    build_percentile_grid,
    find_heading_less_table,
    stub_row,
)

RT_FIXTURES = FIXTURES / "random_table"


def _lines(name: str) -> list[str]:
    return (RT_FIXTURES / name).read_text("utf-8").splitlines()


def _expected(name: str):
    return json.loads((RT_FIXTURES / name).read_text("utf-8"))


# --- shape 1: paired-column -------------------------------------------------


def test_paired_percentile_golden_file():
    lines = _lines("paired_percentile.md")
    idx = find_heading_less_table(lines, "#### Table 9-1: Insanities")
    table = extract_pipe_table(lines, idx)
    name_to_slug = {
        "The Beast Within": "the-beast-within",
        "Heart of Despair": "heart-of-despair",
        "Blasphemous Rage": "blasphemous-rage",
        "Host of Fiends": "host-of-fiends",
    }
    entries = build_paired_percentile(table, "WFRPCore", "WFRPCore:9-1", name_to_slug=name_to_slug)
    assert entries == _expected("paired_percentile.expected.json")


def test_paired_percentile_without_a_slug_map_leaves_resultref_null():
    lines = _lines("paired_percentile.md")
    idx = find_heading_less_table(lines, "#### Table 9-1: Insanities")
    table = extract_pipe_table(lines, idx)
    entries = build_paired_percentile(table, "WFRPCore", "WFRPCore:9-1")
    assert all(e["resultRef"] is None for e in entries)


# --- shape 2: label lookup ---------------------------------------------------


def test_label_lookup_golden_file():
    lines = _lines("label_lookup.md")
    idx = find_heading_less_table(lines, "#### Table 9-2: Insanity Surgery")
    table = extract_pipe_table(lines, idx)
    entries = build_label_lookup(table, "WFRPCore", "WFRPCore:9-2")
    assert entries == _expected("label_lookup.expected.json")


# --- shape 3: plain percentile ----------------------------------------------


def test_plain_percentile_golden_file():
    lines = _lines("plain_percentile.md")
    idx = find_heading_less_table(lines, "#### Table 9-3: Botched Surgery")
    table = extract_pipe_table(lines, idx)
    entries = build_percentile(table, "WFRPCore", "WFRPCore:9-3")
    assert entries == _expected("plain_percentile.expected.json")


def test_plain_percentile_joins_extra_result_columns_with_an_em_dash():
    """OWB:2-1's shape: |Roll|Mutation|Effect| -- three columns, one result."""
    lines = ["| Roll | Mutation | Effect |", "|---|---|---|", "| 01-100 | Wings | Flier Talent |"]
    table = extract_pipe_table(lines, 0)
    entries = build_percentile(table, "OWB", "OWB:2-1")
    assert entries == [
        {"columnKey": None, "rollMin": 1, "rollMax": 100, "result": "Wings — Flier Talent", "resultRef": None}
    ]


# --- shape 4: grid -----------------------------------------------------------


def test_grid_golden_file():
    lines = _lines("grid.md")
    idx = find_heading_less_table(lines, "#### Table X-1: Mini Critical Hits")
    table = extract_pipe_table(lines, idx)
    entries = build_grid(table, "WFRPCore", "WFRPCore:X-1")
    assert entries == _expected("grid.expected.json")


def test_grid_with_a_column_key_transform_slugifies_the_header():
    """WFRPCore:2-2/2-3's shape: race column headers must become the race
    slug (`Wood Elf` -> `wood-elf`), not the literal header text."""
    lines = _lines("grid_race.md")
    idx = find_heading_less_table(lines, "### Table 2-2: Starting Wounds")
    table = extract_pipe_table(lines, idx)
    entries = build_grid(table, "WFRPCore", "WFRPCore:2-2", column_key=slugify)
    assert entries == _expected("grid_race.expected.json")


def test_grid_without_a_column_key_transform_keeps_the_literal_header():
    """Unaffected by the new param's default -- WFRPCore:6-3's literal
    `+1`...`+10` columns still come through unchanged."""
    lines = _lines("grid.md")
    idx = find_heading_less_table(lines, "#### Table X-1: Mini Critical Hits")
    table = extract_pipe_table(lines, idx)
    entries = build_grid(table, "WFRPCore", "WFRPCore:X-1")
    assert entries == _expected("grid.expected.json")


# --- shape 7: percentile grid (2-4/2-5) --------------------------------------


def test_percentile_grid_golden_file():
    lines = _lines("percentile_grid.md")
    idx = find_heading_less_table(lines, "### Table 2-4: Random Talents")
    table = extract_pipe_table(lines, idx)
    entries = build_percentile_grid(table, "WFRPCore", "WFRPCore:2-4", column_key=slugify)
    assert entries == _expected("percentile_grid.expected.json")


def test_percentile_grid_skips_a_dash_cell_entirely():
    """A `—` cell (a talent/career not offered to that race) must not become
    a spurious entry -- no zero-width range, no entry at all for that
    (code, race-slug) pair."""
    lines = _lines("percentile_grid.md")
    idx = find_heading_less_table(lines, "### Table 2-4: Random Talents")
    table = extract_pipe_table(lines, idx)
    entries = build_percentile_grid(table, "WFRPCore", "WFRPCore:2-4", column_key=slugify)
    night_vision_halfling = [
        e for e in entries if e["result"] == "Night Vision" and e["columnKey"] == "halfling"
    ]
    assert night_vision_halfling == []


# --- shape 5: heading-less ---------------------------------------------------


def test_heading_less_golden_file():
    lines = _lines("heading_less.md")
    idx = find_heading_less_table(lines, "roll percentile on the table below")
    table = extract_pipe_table(lines, idx)
    entries = build_percentile(table, "WFRPCore", "WFRPCore:9-6")
    assert entries == _expected("heading_less.expected.json")


def test_find_heading_less_table_raises_when_the_anchor_is_absent():
    with pytest.raises(IngestError, match="not found"):
        find_heading_less_table(["no anchor here"], "roll percentile on the table below")


def test_find_heading_less_table_raises_when_no_table_follows_the_anchor():
    lines = ["roll percentile on the table below", "no table follows"]
    with pytest.raises(IngestError, match="no pipe table"):
        find_heading_less_table(lines, "roll percentile on the table below")


# --- shape 6: the entry-less stub -------------------------------------------


def test_stub_row_golden_file():
    row = stub_row("WFRPCore:11-1", "Chaos Mutations", "1d100", "OWB:2-1", "WFRPCore")
    assert row == _expected("stub.expected.json")


# --- roll semantics from the Boundaries block (data-model.md §1.8) ---------
#
# There is no roll *engine* in this repository yet -- WFRP.Rules is a future
# story, and story 9 owns the runtime endpoint. What this story guarantees is
# that the *built row* carries everything such an engine needs to refuse a
# lookup roll and to follow a stub's redirect. These two tiny helpers exist
# only to prove that against a real built row -- they are not production code.


def _attempt_roll(row: dict, table_by_code: dict[str, dict]) -> tuple[str, ...]:
    if not row["entries"] and row["supersededBy"] is not None:
        return (row["code"], row["supersededBy"])
    if row["dieExpression"] is None:
        raise IngestError(f"{row['code']} is a lookup table, not rollable")
    return (row["code"],)


def test_a_roll_against_a_lookup_table_is_refused_naming_the_code():
    row = {"code": "WFRPCore:9-2", "dieExpression": None, "supersededBy": None, "entries": [{}]}
    with pytest.raises(IngestError, match="WFRPCore:9-2"):
        _attempt_roll(row, {})


def test_a_roll_against_the_stub_follows_the_redirect_and_returns_both_codes():
    row = stub_row("WFRPCore:11-1", "Chaos Mutations", "1d100", "OWB:2-1", "WFRPCore")
    assert _attempt_roll(row, {}) == ("WFRPCore:11-1", "OWB:2-1")


# --- NDM Chapter VII (7-1/7-3/7-4) -------------------------------------------


def test_ndm_types_of_vampires_golden_file():
    lines = _lines("ndm_vampire_types.md")
    idx = find_heading_less_table(lines, "#### Table 7-1: Types of Vampires")
    table = extract_pipe_table(lines, idx)
    entries = build_percentile(table, "NDM", "NDM:7-1")
    assert entries == _expected("ndm_vampire_types.expected.json")


def test_ndm_starting_wounds_golden_file():
    lines = _lines("ndm_starting_wounds.md")
    idx = find_heading_less_table(lines, "##### Table 7-3: Starting Wounds")
    table = extract_pipe_table(lines, idx)
    entries = build_grid(table, "NDM", "NDM:7-3", column_key=slugify)
    assert entries == _expected("ndm_starting_wounds.expected.json")


_BLOOD_GIFT_NAMES = [
    "Blademaster", "Aethyric Cipher", "Blood-Sated", "Bat Form", "Call Forth Thunder", "Blood Burst",
    "Furious Charge", "Corrupted Innocence", "Dark Majesty", "Carrier",
    "Iron Sinews", "Defy the Dawn", "Deathsight", "Curse of the Revenant", "Host",
    "Piercing Strike", "Domination", "Ethereal Mist", "Malformed",
    "Quickblood", "Mastery Over Flesh", "Monstrous Mass", "Persistent Image", "Psychic Drain",
    "Terrible Blows", "Familiar Form", "Nehekharan Scrolls", "Summon Ghouls", "Silvered Blood", "Ravenous",
    "Unhallowed Soul", "Noble Blood", "Summon Vermin", "Summon Wolves", "Scent Blood",
    "Unholy Regeneration", "Transfixing Gaze", "Stench",
    "Waterwalker", "Summon Ancients", "Walking Death", "Swarm Form",
    "Wolf Form", "Wellspring of Dhar", "Wings",
]


def test_ndm_blood_gifts_golden_file():
    lines = _lines("ndm_blood_gifts.md")
    idx = find_heading_less_table(lines, "#### Table 7-4: Blood Gifts")
    table = extract_pipe_table(lines, idx)
    name_to_slug = {name: slugify(name) for name in _BLOOD_GIFT_NAMES}
    entries = build_grid(table, "NDM", "NDM:7-4", column_key=slugify, name_to_slug=name_to_slug)
    assert entries == _expected("ndm_blood_gifts.expected.json")
    assert all(e["resultRef"] is not None for e in entries)


def test_build_grid_without_a_name_to_slug_map_leaves_resultref_null():
    lines = _lines("ndm_blood_gifts.md")
    idx = find_heading_less_table(lines, "#### Table 7-4: Blood Gifts")
    table = extract_pipe_table(lines, idx)
    entries = build_grid(table, "NDM", "NDM:7-4", column_key=slugify)
    assert all(e["resultRef"] is None for e in entries)


def test_build_grid_with_a_name_to_slug_map_raises_on_an_unresolved_result():
    rows = [["Roll", "Column"], ["1", "Mystery Gift"]]
    with pytest.raises(IngestError, match="NDM:7-4.*Mystery Gift"):
        build_grid(rows, "NDM", "NDM:7-4", name_to_slug={"Blademaster": "blademaster"})


# --- bloodline slug cross-check (this slice's own new assertion) ------------


def _ndm_entries(gifts_file: str) -> tuple[list[dict], list[dict], list[dict]]:
    types_lines = _lines("ndm_vampire_types.md")
    idx = find_heading_less_table(types_lines, "#### Table 7-1: Types of Vampires")
    types = build_percentile(extract_pipe_table(types_lines, idx), "NDM", "NDM:7-1")

    wounds_lines = _lines("ndm_starting_wounds.md")
    idx = find_heading_less_table(wounds_lines, "##### Table 7-3: Starting Wounds")
    wounds = build_grid(extract_pipe_table(wounds_lines, idx), "NDM", "NDM:7-3", column_key=slugify)

    gifts_lines = _lines(gifts_file)
    idx = find_heading_less_table(gifts_lines, "#### Table 7-4: Blood Gifts")
    gifts = build_grid(extract_pipe_table(gifts_lines, idx), "NDM", "NDM:7-4", column_key=slugify)

    return types, wounds, gifts


def test_bloodline_slugs_match_passes_against_the_real_tables():
    types, wounds, gifts = _ndm_entries("ndm_blood_gifts.md")
    assert_bloodline_slugs_match(types, wounds, gifts)  # must not raise


def test_bloodline_slugs_match_raises_on_a_mismatched_header():
    """`ndm_blood_gifts_mismatch.md` swaps 7-4's `Independent` column header
    for `Free Company` -- a header typo/reword that only this cross-check
    would catch (DW-41)."""
    types, wounds, gifts = _ndm_entries("ndm_blood_gifts_mismatch.md")
    with pytest.raises(IngestError, match="NDM vampire bloodline slug mismatch"):
        assert_bloodline_slugs_match(types, wounds, gifts)


# --- malformed input --------------------------------------------------------


def test_a_malformed_roll_cell_is_rejected_naming_the_cell():
    with pytest.raises(IngestError, match="not a valid roll range"):
        build_percentile([["Roll", "Result"], ["oops", "Something"]], "WFRPCore", "WFRPCore:9-3")

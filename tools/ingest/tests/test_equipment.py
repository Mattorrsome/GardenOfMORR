"""Direct unit tests for ``Equipment.md``'s parser (story 5, data-model.md
§1.3): the weapon quality catalog, the Spear/Improvised dual-row handling,
the two-handed marker strip, the armour divider-row -> type map and
``All``-location expansion, the trapping category-by-heading builder, and
the deferred-row exclusions.

**Deviation from the spec's named deferred-row list, discovered on direct
read (verify, don't trust the summary):** the spec names ~7-8 deferred
rows. Direct reading of `Equipment.md` finds considerably more real rows
whose required, non-nullable `encumbrance` or `availability` field prints
no schema-legal value (a dash, `varies`, `50+`, `1/30`) -- most visibly,
`Improvised` (both rows) and `Unarmed` print a dash `Availability`, which
the Boundaries' "Spear and Improvised each print two rows" instruction does
not anticipate. This module applies one mechanical rule uniformly (see
`equipment.py`'s module docstring) rather than hand-listing every name;
`deferred-work.md` carries the full accounting. This is flagged here
explicitly because it means `Improvised` does NOT get two rows, contrary to
the boundary's literal text -- a real, load-bearing deviation."""

from __future__ import annotations

import sys
from pathlib import Path

from conftest import REPO_ROOT

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import provenance  # noqa: E402
from parsers import equipment  # noqa: E402
from registry import SlugRegistry  # noqa: E402

_REGISTRY_DOC = {"precedence": {"WFRPCore": 0, "OWB": 10, "NDM": 20}, "assignments": [], "tombstones": []}


def _fresh_registry() -> SlugRegistry:
    import copy

    return SlugRegistry(copy.deepcopy(_REGISTRY_DOC))


def _real_lines() -> list[str]:
    return equipment.read_lines(REPO_ROOT / "Sources" / equipment.SOURCE_FILE)


# --- weapon qualities ---------------------------------------------------


def test_the_real_corpus_has_exactly_fourteen_weapon_qualities():
    raw = equipment.extract_weapon_qualities(_real_lines())
    names = [name for name, _ in raw]
    assert names == [
        "Armour Piercing", "Balanced", "Defensive", "Experimental", "Fast", "Impact", "Precise",
        "Pummelling", "Shrapnel", "Slow", "Snare", "Special", "Tiring", "Unreliable",
    ]


def test_a_qualities_cell_of_none_resolves_to_an_empty_list():
    assert equipment._resolve_qualities("None", {"Defensive": "defensive"}, "Dagger") == []


def test_special_is_a_real_quality_not_a_null_marker():
    slugs = equipment._resolve_qualities(
        "Defensive, Special", {"Defensive": "defensive", "Special": "special"}, "Shield"
    )
    assert slugs == ["defensive", "special"]


# --- two-handed marker ----------------------------------------------------


def test_a_trailing_escaped_asterisk_marks_two_handed_and_is_stripped():
    assert equipment._strip_two_handed("Great Weapon\\*") == ("Great Weapon", True)


def test_a_name_with_no_marker_is_unaffected():
    assert equipment._strip_two_handed("Dagger") == ("Dagger", False)


# --- clarifying parenthetical stripped from the slug only (DEF-4) ----------


def test_a_clarifying_parenthetical_is_stripped_from_the_slug_but_not_the_name():
    assert equipment._slug_name("Hand Weapon (sword etc.)") == "Hand Weapon"
    assert equipment._slug_name("Demilance (Cavalry Spear)") == "Demilance"
    assert equipment._slug_name("Dagger") == "Dagger"


def test_hand_weapon_and_demilance_resolve_to_the_bare_slug_no_collision():
    """Verified against the real corpus (Boundaries): stripping each row's
    own clarifying parenthetical produces `hand-weapon`/`demilance`, and
    neither slug is already taken by another weapon row."""
    registry = _fresh_registry()
    wq_rows, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    by_slug = {r["slug"]: r for r in rows}
    assert by_slug["hand-weapon"]["name"] == "Hand Weapon (sword etc.)"
    assert by_slug["demilance"]["name"] == "Demilance (Cavalry Spear)"
    slugs = [r["slug"] for r in rows]
    assert len(slugs) == len(set(slugs))  # no collision introduced


# --- Spear / Improvised dual rows -----------------------------------------


def test_spear_prints_two_rows_disambiguated_by_class():
    registry = _fresh_registry()
    wq_rows, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    spears = [r for r in rows if r["name"] == "Spear"]
    assert {r["slug"] for r in spears} == {"spear-melee", "spear-missile"}
    melee = next(r for r in spears if r["class"] == "Melee")
    missile = next(r for r in spears if r["class"] == "Missile")
    assert melee["range"] is None
    assert missile["range"] == "8/—"


def test_improvised_and_unarmed_are_deferred_no_printed_availability():
    """Both print a dash Availability -- a required, non-nullable schema
    field -- so neither is ingested this story, a deviation from the
    boundary's literal 'Spear and Improvised' framing (module docstring)."""
    registry = _fresh_registry()
    wq_rows, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    names = {r["name"] for r in rows}
    assert "Improvised" not in names
    assert "Unarmed" not in names


def test_lasso_and_net_are_deferred_no_damage_shape():
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    names = {r["name"] for r in rows}
    assert "Lasso" not in names
    assert "Net" not in names


def test_the_real_corpus_yields_38_kept_weapon_rows():
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    assert len(rows) == 38


# --- armour ----------------------------------------------------------------


def test_armour_type_comes_from_the_divider_row_not_ap():
    registry = _fresh_registry()
    rows = equipment.build_armour(_real_lines(), "WFRPCore", registry, "2026-01-01")
    by_name = {r["name"]: r for r in rows}
    assert by_name["Mail Shirt"]["type"] == "Medium"
    assert by_name["Leather Skullcap"]["type"] == "Light"
    assert by_name["Helmet"]["type"] == "Heavy"


def test_armour_all_locations_expands_to_the_four_schema_locations():
    registry = _fresh_registry()
    rows = equipment.build_armour(_real_lines(), "WFRPCore", registry, "2026-01-01")
    full_plate = next(r for r in rows if r["name"] == "Full Plate Armour")
    assert full_plate["locationsCovered"] == ["Head", "Arms", "Body", "Legs"]


def test_chaos_armour_is_absent_it_is_prose_not_a_table_row():
    registry = _fresh_registry()
    rows = equipment.build_armour(_real_lines(), "WFRPCore", registry, "2026-01-01")
    assert "Chaos Armour" not in {r["name"] for r in rows}


def test_the_real_corpus_yields_seventeen_armour_rows():
    registry = _fresh_registry()
    rows = equipment.build_armour(_real_lines(), "WFRPCore", registry, "2026-01-01")
    assert len(rows) == 17


# --- trappings ---------------------------------------------------------


def test_trapping_category_is_the_tables_own_heading_verbatim():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    robes = next(r for r in rows if r["name"] == "Robes")
    assert robes["category"] == "Clothing"


def test_a_cost_with_an_embedded_comma_is_kept_verbatim():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    book_illuminated = next(r for r in rows if r["name"] == "Book, Illuminated")
    assert book_illuminated["cost"] == "350 gc"


def test_delicacy_is_deferred_encumbrance_varies():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    assert "Delicacy" not in {r["name"] for r in rows}


def test_the_four_named_vehicles_are_deferred_dash_encumbrance():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    names = {r["name"] for r in rows}
    for deferred_name in ("Boat, River", "Cart", "Coach", "Wagon"):
        assert deferred_name not in names
    # Boat, Rowing prints a real Enc (900) and survives.
    assert "Boat, Rowing" in names


def test_additional_dash_encumbrance_rows_found_on_direct_read_are_also_deferred():
    """Beyond the spec's four named vehicles: Ship (also dash Enc, Table
    5-13), and the entire Mounts/Livestock/Draughts/Poisons/Oddities
    pattern -- proof the generic rule, not a magic list, is what excludes
    these (module docstring's flagged deviation)."""
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    names = {r["name"] for r in rows}
    for deferred_name in ("Ship", "Water Skin", "Match", "Trade Tools", "Destrier", "Black Lotus"):
        assert deferred_name not in names
    assert not any(r["category"] == "Livestock" for r in rows)
    # Saddle/Harness (Mounts) and Replacements/Appendages (Enc: 0, real) survive.
    assert "Saddle" in names
    assert "Earring" in names


def test_services_tables_are_out_of_scope():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    assert not any(r["category"] in ("Travel Services", "Lodging", "Services") for r in rows)


def test_the_real_corpus_yields_100_kept_trapping_rows():
    registry = _fresh_registry()
    rows = equipment.build_trappings(_real_lines(), "WFRPCore", registry, "2026-01-01")
    assert len(rows) == 100


# --- provenance smoke test (Suggested Review Order) -------------------------


def test_the_files_two_inline_source_markers_still_resolve_with_no_provenance_change():
    """Confirms `provenance.resolve_book` needs zero changes for
    `Equipment.md`'s two inline sections, the same way story 4 verified
    this for `Creature Careers.md` after its own fix -- even though this
    story's own row-building never calls it (module docstring: every table
    this story reads sits before both markers)."""
    lines = _real_lines()
    known_codes = {"WFRPCore", "OWB", "NDM"}
    chaos_armour_line = next(i for i, line in enumerate(lines, start=1) if line.strip() == "### Chaos Armour")
    result = provenance.resolve_book(lines, chaos_armour_line + 2, known_codes)
    assert result == "OWB"

    silvered_line = next(
        i for i, line in enumerate(lines, start=1) if line.strip() == "#### Silvered and Blessed Weapons"
    )
    result = provenance.resolve_book(lines, silvered_line + 2, known_codes)
    assert result == "NDM"

    # And a line well before either marker still resolves to the file's own
    # WFRPCore header default.
    dagger_line = next(i for i, line in enumerate(lines, start=1) if "| Dagger |" in line)
    assert provenance.resolve_book(lines, dagger_line, known_codes) == "WFRPCore"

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
from registry import Ask, SlugRegistry  # noqa: E402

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


# --- hand-authored additions: Choppa, Warplock Jezzail/Pistol (story 8c) ---


def _hand_authored_by_name() -> dict[str, dict]:
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    base_rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    return {r["name"]: r for r in equipment.build_hand_authored_weapons(base_rows, registry, "2026-01-01")}


def test_hand_authored_weapons_yields_twenty_two_owb_rows():
    by_name = _hand_authored_by_name()
    assert len(by_name) == 22
    assert all(r["sourceBook"] == "OWB" for r in by_name.values())
    assert {"Choppa", "Warplock Jezzail", "Warplock Pistol", "Wight Blade", "Horn", "Unarmed"} <= set(by_name)
    assert set(equipment.NATURAL_WEAPON_NAMES) <= set(by_name)


# --- natural weapons are their own rows (2026-11-02, reverses DW-22) ---------


def test_hand_authored_natural_weapons_are_sb_unpriced_and_natural():
    by_name = _hand_authored_by_name()
    assert "Horn" in equipment.NATURAL_WEAPON_NAMES and "Horns" in equipment.NATURAL_WEAPON_NAMES
    for name in equipment.NATURAL_WEAPON_NAMES:
        row = by_name[name]
        assert (row["damageFormula"], row["natural"], row["unarmed"], row["cost"]) == ("SB", True, False, None), name


def test_unarmed_row_is_sb_minus_4_and_flagged():
    unarmed = _hand_authored_by_name()["Unarmed"]
    assert (unarmed["damageFormula"], unarmed["unarmed"], unarmed["natural"]) == ("SB-4", True, False)


def test_catalog_weapons_are_neither_natural_nor_unarmed():
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    hand_weapon = next(r for r in rows if r["slug"] == "hand-weapon")
    assert (hand_weapon["natural"], hand_weapon["unarmed"]) == (False, False)
    assert not _hand_authored_by_name()["Choppa"]["natural"]


def test_choppa_is_unpriced_racial_equipment():
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    base_rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    rows = equipment.build_hand_authored_weapons(base_rows, registry, "2026-01-01")
    choppa = next(r for r in rows if r["name"] == "Choppa")
    assert choppa["class"] == "Melee"
    assert choppa["damageFormula"] == "SB"
    assert choppa["cost"] is None
    assert choppa["encumbrance"] is None
    assert choppa["availability"] is None
    assert choppa["groupName"] == "Ordinary"
    assert choppa["qualities"] == []


def test_wight_blade_and_horn_are_unpriced_with_their_printed_damage():
    """`Bestiary Creature Descriptions.md:2397-2408` (Wight Blade, `SB+2`,
    unconditional) and `:2042-2052` (Unicorn's Horn, `SB` -- the Natural
    Weapons baseline; the charge-only `SB+1`/Impact bonus stays in the
    special_rule text). Both name-collide bare with an already-committed
    `special_rule` slug (DEF-8/DEF-9), so `registry.assign_all` book-
    qualifies them -- `build-rulesdb/loader.py`'s `resolve()` retries
    book-qualified for exactly this reason, not this parser."""
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    base_rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    rows = equipment.build_hand_authored_weapons(base_rows, registry, "2026-01-01")
    by_name = {r["name"]: r for r in rows}
    wight_blade, horn = by_name["Wight Blade"], by_name["Horn"]
    for row in (wight_blade, horn):
        assert row["class"] == "Melee"
        assert row["cost"] is None
        assert row["encumbrance"] is None
        assert row["availability"] is None
    assert wight_blade["damageFormula"] == "SB+2"
    assert horn["damageFormula"] == "SB"


def test_wight_blade_loses_the_bare_slug_contest_to_an_existing_special_rule():
    """Against a fresh registry alone (no prior history), `Wight Blade`
    genuinely gets the bare slug -- nothing else has claimed it yet. The
    real corpus's `special_rule` family already committed `wight-blade`
    bare in an earlier ingest run, and the registry never reassigns a
    committed bare slug (AD-4/AD-5): pre-seed that one fact directly,
    rather than depending on incidental real-registry state or family
    processing order within a single run, to prove the book-qualification
    this story's `build-rulesdb/loader.py` fallback exists to handle."""
    registry = _fresh_registry()
    registry.assign_all(
        [Ask(family="special_rule", book="OWB", name="Wight Blade", candidate_slug="wight-blade")], "2026-01-01"
    )
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    base_rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    rows = equipment.build_hand_authored_weapons(base_rows, registry, "2026-01-01")
    wight_blade = next(r for r in rows if r["name"] == "Wight Blade")
    assert wight_blade["slug"] == "owb:wight-blade"


def test_warplock_jezzail_and_pistol_copy_their_named_base_row():
    """`Bestiary Creature Descriptions.md:1618`: "Treat the Warplock
    Jezzail as a Hochland Long Rifle with Damage 5. Treat the Warplock
    Pistol as a Pistol with Damage 5 and Range 10/20." -- every other stat
    copied verbatim from the real base row."""
    registry = _fresh_registry()
    _, q_map = equipment.build_weapon_qualities(_real_lines(), "WFRPCore", registry, "2026-01-01")
    base_rows = equipment.build_weapons(_real_lines(), "WFRPCore", registry, "2026-01-01", q_map)
    by_name = {r["name"]: r for r in base_rows}
    hochland, pistol = by_name["Hochland Long Rifle"], by_name["Pistol"]

    rows = equipment.build_hand_authored_weapons(base_rows, registry, "2026-01-01")
    jezzail_row = next(r for r in rows if r["name"] == "Warplock Jezzail")
    pistol_row = next(r for r in rows if r["name"] == "Warplock Pistol")

    assert jezzail_row["damageFormula"] == "5"
    assert jezzail_row["range"] == hochland["range"]
    assert jezzail_row["cost"] == hochland["cost"]
    assert jezzail_row["encumbrance"] == hochland["encumbrance"]
    assert jezzail_row["groupName"] == hochland["groupName"]
    assert jezzail_row["qualities"] == hochland["qualities"]

    assert pistol_row["damageFormula"] == "5"
    assert pistol_row["range"] == "10/20"
    assert pistol_row["cost"] == pistol["cost"]
    assert pistol_row["encumbrance"] == pistol["encumbrance"]
    assert pistol_row["groupName"] == pistol["groupName"]
    assert pistol_row["qualities"] == pistol["qualities"]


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

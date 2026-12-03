"""``StatBlock``/``SpecialRule`` parser tests (story 7, data-model.md §1.5):
the generic block-finder (name from the anchor, wrapper headings yield no
row), the null-vs-zero characteristic rule, the mastery-suffix skill
parser, ``Armour: None`` -> ``[]``, the special-rule dedup-and-resolve pass
(including its harder multi-variant-same-name shape and an unresolved
cross-reference failure), the ``Trappings`` field (Common NPCs only),
slaughter-margin whitespace normalisation, the Johann Schmidt Benchmark
row, careerSlug resolving against either family, and the real corpus's
overall counts.

Golden-file assertions run against the real corpus (four real source
files) exactly like ``test_magic.py``'s own posture; the harder
per-mechanism cases also get small synthetic fixtures so a regression
names the exact rule that broke, not just a shifted total.
"""

from __future__ import annotations

import pytest
from conftest import REPO_ROOT

from assertions import validate_seed
from errors import IngestError
from parsers import career, creature_career, magic, stat_block
from registry import SlugRegistry

SCHEMA_DIR = REPO_ROOT / "data" / "schema"
CORPUS_BOOKS = {"WFRPCore", "OWB", "NDM"}


def _fresh_registry() -> SlugRegistry:
    doc = {"precedence": {"WFRPCore": 0, "OWB": 10, "NDM": 20}, "assignments": [], "tombstones": []}
    return SlugRegistry(doc)


def _build(hit_locations=None):
    src = REPO_ROOT / "Sources"
    registry = _fresh_registry()
    today = "2026-01-01"

    career_lines = career.read_lines(src / career.SOURCE_FILE)
    career_rows, race_rows = career.build(career_lines, "WFRPCore", registry, today)

    cc_lines = creature_career.read_lines(src / creature_career.SOURCE_FILE)
    vr_lines = creature_career.read_lines(src / creature_career.VAMPIRE_RULES_SOURCE_FILE)
    creature_career_rows = creature_career.build(cc_lines, CORPUS_BOOKS, registry, today, vampire_rules_lines=vr_lines)

    race_name_to_slug = {r["name"]: r["slug"] for r in race_rows}
    career_name_to_slug = {r["name"].lower(): r["slug"] for r in career_rows}
    cc_name_to_slug = {r["name"].lower(): r["slug"] for r in creature_career_rows}
    if hit_locations is None:
        hit_locations = stat_block.load_hit_locations(REPO_ROOT / "data" / "mappings" / "hit_locations.json")

    lore_rows, spell_rows, _ = magic.build(
        magic.read_lines(src / magic.SOURCE_FILE), magic.read_lines(src / magic.VAMPIRE_RULES_SOURCE_FILE), registry, today
    )

    b_lines = stat_block.read_lines(src / stat_block.BESTIARY_SOURCE_FILE)
    n_lines = stat_block.read_lines(src / stat_block.COMMON_NPCS_SOURCE_FILE)
    a_lines = stat_block.read_lines(src / stat_block.COMMON_ANIMALS_SOURCE_FILE)
    m_lines = stat_block.read_lines(src / stat_block.MOUNTS_SOURCE_FILE)

    return stat_block.build(
        b_lines, n_lines, a_lines, m_lines, CORPUS_BOOKS, registry, today,
        race_name_to_slug, career_name_to_slug, cc_name_to_slug, hit_locations, lore_rows, spell_rows,
    )


# --- golden-file: schema validation, real counts ----------------------------


def test_the_real_corpus_yields_104_stat_blocks_and_110_special_rules_validating_clean():
    rows, special_rule_rows = _build()
    assert len(rows) == 104  # batch 6: core-book Destrier dropped (was 105)
    assert len(special_rule_rows) == 110
    validate_seed({"family": "stat_block", "rows": rows}, SCHEMA_DIR / "stat_block.seed.schema.json", SCHEMA_DIR)
    validate_seed(
        {"family": "special_rule", "rows": special_rule_rows}, SCHEMA_DIR / "special_rule.seed.schema.json", SCHEMA_DIR
    )


def test_per_file_counts_match_the_real_corpus_not_the_specs_own_summary():
    """73 Bestiary (``Were``'s modifier-shaped grid excluded, Johann Schmidt
    included) + 11 Common NPCs + 12 Common Animals (13 real anchors minus
    the core-book Destrier, dropped in batch 6) + 8 Mounts = 104."""
    rows, _ = _build()
    from collections import Counter

    by_file_kind = Counter(r["kind"] for r in rows)
    assert by_file_kind["NPC"] == 11
    assert by_file_kind["Animal"] == 12
    assert by_file_kind["Mount"] == 8
    # Bestiary rows are Creature + exactly one Benchmark.
    assert by_file_kind["Benchmark"] == 1
    assert by_file_kind["Creature"] == 73 - 1


def test_core_book_destrier_is_excluded_old_world_bestiary_destriers_stays():
    rows, _ = _build()
    assert not [r for r in rows if r["slug"] == "destrier"]
    mounts = [r for r in rows if r["slug"] == "destriers"]
    assert len(mounts) == 1 and mounts[0]["kind"] == "Mount"


def test_a_missing_hit_location_entry_still_raises():
    real = stat_block.load_hit_locations(REPO_ROOT / "data" / "mappings" / "hit_locations.json")
    assert "bear" in real
    with pytest.raises(IngestError, match="no hit_locations.json entry"):
        _build(hit_locations={k: v for k, v in real.items() if k != "bear"})


def test_were_is_excluded_a_modifier_shaped_grid_has_no_absolute_profile():
    rows, _ = _build()
    assert not any(r["name"] == "Were" for r in rows)
    # Its sibling under the same wrapper, with a real absolute profile, is kept.
    assert any(r["name"] == "Child of Ulric" for r in rows)


# --- the generic block-finder: name from the anchor, wrapper yields nothing -


def test_beastmen_wrapper_heading_yields_no_row_its_four_children_do():
    rows, _ = _build()
    names = {r["name"] for r in rows}
    assert "Beastmen" not in names
    assert {"Bestigor", "Centigor", "Gor", "Ungor and Bray"} <= names


def test_banshee_name_comes_from_the_statistics_line_not_the_heading():
    rows, _ = _build()
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["kind"] == "Creature"


def test_mounts_main_profile_anchor_falls_back_to_the_heading_for_its_name():
    rows, _ = _build()
    names = {r["name"] for r in rows if r["kind"] == "Mount"}
    assert "Chaos Steeds" in names  # heading text verbatim, Main Profile carries no name of its own


def test_johann_schmidt_is_the_one_benchmark_row():
    rows, _ = _build()
    johann = next(r for r in rows if r["kind"] == "Benchmark")
    assert johann["name"] == "Johann Schmidt, Well-Trained Imperial Soldier"
    assert johann["sourceBook"] == "OWB"
    # His 3-row Starting/Advance/Current grid: the LAST row is the real profile.
    assert johann["characteristics"]["WS"] == 36
    assert johann["characteristics"]["A"] == 2
    assert johann["characteristics"]["W"] == 13


# --- null vs zero: the single most load-bearing rule in the story ----------


def test_skeleton_int_is_null_zombie_bs_is_zero():
    rows, _ = _build()
    skeleton = next(r for r in rows if r["name"] == "Skeleton")
    zombie = next(r for r in rows if r["name"] == "Zombie")
    assert skeleton["characteristics"]["Int"] is None
    assert skeleton["characteristics"]["WP"] is None
    assert skeleton["characteristics"]["Fel"] is None
    assert zombie["characteristics"]["BS"] == 0
    assert zombie["characteristics"]["Int"] is None


# --- Armour: None -> [] -------------------------------------------------


def test_armour_none_is_the_empty_array_never_a_stored_none_sentinel():
    rows, _ = _build()
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["armour"] == []


def test_a_file_that_prints_no_armour_line_at_all_also_gets_the_empty_array():
    rows, _ = _build()
    bear = next(r for r in rows if r["name"] == "Bear")
    assert bear["armour"] == []


def test_a_real_armour_line_combines_text_and_points_into_one_row():
    rows, _ = _build()
    bandit = next(r for r in rows if r["name"] == "Bandit")
    assert bandit["armour"] == [
        {"armourText": "Light Armour (Leather Jack and Leather Skullcap)", "apHead": 1, "apArms": 1, "apBody": 1, "apLegs": 0}
    ]


# --- Trappings: Common NPCs only --------------------------------------------


def test_trappings_present_only_in_common_npcs():
    rows, _ = _build()
    bandit = next(r for r in rows if r["name"] == "Bandit")
    assert bandit["trappings"] == [{"text": "20 Arrows", "trappingSlug": None, "quantity": 20}]
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["trappings"] == []
    bear = next(r for r in rows if r["name"] == "Bear")
    assert bear["trappings"] == []


# --- slaughter margin whitespace normalisation -------------------------------


def test_slaughter_margin_whitespace_is_normalised_not_reformatted():
    rows, _ = _build()
    small_prey = next(r for r in rows if r["name"] == "Small Prey Animal")
    assert small_prey["slaughterMarginPrinted"] == "Very Easy"  # source prints two trailing spaces
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["slaughterMarginPrinted"] == "Challenging (Impossible without a magic weapon or spells)"


def test_slaughter_margin_computed_is_always_null():
    rows, _ = _build()
    assert all(r["slaughterMarginComputed"] is None for r in rows)


# --- race / careerSlug -------------------------------------------------------


def test_race_present_only_where_common_npcs_prints_a_race_line():
    rows, _ = _build()
    bandit = next(r for r in rows if r["name"] == "Bandit")
    assert bandit["race"] == "human"
    blacksmith = next(r for r in rows if r["name"] == "Blacksmith")
    assert blacksmith["race"] == "dwarf"
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["race"] is None


def test_career_slug_resolves_against_the_career_family():
    rows, _ = _build()
    bandit = next(r for r in rows if r["name"] == "Bandit")
    assert bandit["careerSlug"] == "outlaw"


def test_career_slug_absent_where_no_career_line_is_printed():
    rows, _ = _build()
    banshee = next(r for r in rows if r["name"] == "Banshee")
    assert banshee["careerSlug"] is None


# --- hit-location table code --------------------------------------------------


def test_hit_location_table_code_is_a_forward_reference_by_body_type():
    rows, _ = _build()
    by_name = {r["name"]: r for r in rows}
    assert by_name["Centigor"]["hitLocationTableCode"] == "OWB:AP-5"
    assert by_name["Bull Centaur"]["hitLocationTableCode"] == "OWB:AP-5"
    assert by_name["Dire Wolf"]["hitLocationTableCode"] == "OWB:AP-3"
    assert by_name["Dragon"]["hitLocationTableCode"] == "OWB:AP-4"
    assert by_name["Harpy"]["hitLocationTableCode"] == "OWB:AP-2"
    assert by_name["Great Eagle"]["hitLocationTableCode"] == "OWB:AP-6"
    assert by_name["Banshee"]["hitLocationTableCode"] == "OWB:AP-1"  # default biped


# --- special rule dedup + cross-reference resolution ------------------------


def test_a_real_cross_reference_chain_resolves_to_one_shared_row():
    rows, special_rule_rows = _build()
    by_name = {r["name"]: r for r in rows}
    by_slug = {r["slug"]: r for r in special_rule_rows}
    bestigor_slug = next(s for s in by_name["Bestigor"]["specialRules"] if by_slug[s]["name"] == "Silent as the Beasts of the Woods")
    for name in ("Gor", "Ungor and Bray"):
        gor_slug = next(s for s in by_name[name]["specialRules"] if by_slug[s]["name"] == "Silent as the Beasts of the Woods")
        assert gor_slug == bestigor_slug
    rule = by_slug[bestigor_slug]
    assert rule["text"].startswith("Beastmen are naturally stealthy")
    assert "See Bestigors" not in rule["text"]


def test_multi_variant_same_name_rules_do_not_collapse_into_one_row():
    """`Animosity` is restated with genuinely different text by Goblins,
    Hobgoblins and Common Orc, with Savage Orc's own bullet a real pointer
    naming Common Orc specifically -- deduping by name alone would keep
    only the first creature's wording and silently discard the rest."""
    rows, special_rule_rows = _build()
    by_name = {r["name"]: r for r in rows}
    by_slug = {r["slug"]: r for r in special_rule_rows}

    def animosity_text(creature):
        slug = next(s for s in by_name[creature]["specialRules"] if by_slug[s]["name"] == "Animosity")
        return by_slug[slug]["text"]

    goblin_text = animosity_text("Goblin and Night Goblin")
    common_orc_text = animosity_text("Common Orc")
    savage_orc_text = animosity_text("Savage Orc")
    assert goblin_text != common_orc_text
    assert savage_orc_text == common_orc_text  # Savage Orc's pointer resolves to Common Orc's real text
    assert "See Common Orc" not in savage_orc_text


def test_a_special_rule_rows_text_is_never_a_bare_pointer_sentence():
    _rows, special_rule_rows = _build()
    for row in special_rule_rows:
        assert not row["text"].strip().lower().startswith("see ")


def test_an_unresolved_special_rule_cross_reference_fails_the_build():
    raw_records = [
        {
            "name": "Wolf-Thing", "heading": "Wolf-Things", "description": None, "faction": None,
            "race_name": None, "career_name": None, "slaughter_margin": None,
            "characteristics": {}, "skills_raw": "", "talents_raw": "", "weapons_raw": "",
            "armour_text": None, "ap_text": None, "trappings_raw": None,
            "bullets": [("Mystery Rule", "See Nonexistent Creature for rules.")],
            "book": "OWB", "source_file": "synthetic.md", "kind": "Creature",
        }
    ]
    with pytest.raises(IngestError, match="unresolved special-rule cross-reference"):
        stat_block._resolve_special_rules(raw_records, {}, _fresh_registry(), "2026-01-01")


# --- mastery-suffix skill parsing --------------------------------------------


def test_plain_mastery_suffix_parses_into_mastery_field():
    assert stat_block.build_skill("Gossip +10%") == {"skillSlug": "gossip", "specialisation": None, "mastery": 10}
    assert stat_block.build_skill("Intimidate +20%") == {"skillSlug": "intimidate", "specialisation": None, "mastery": 20}


def test_no_or_splitting_at_all_a_top_level_or_stays_one_flat_entry():
    entry = stat_block.build_skill("Ride or Swim")
    assert entry == {"skillSlug": "ride-or-swim", "specialisation": None, "mastery": 0}


def test_mastery_stripped_symmetrically_from_both_sides_of_a_top_level_or():
    entry = stat_block.build_skill("Ride +10% or Sail +10%")
    assert entry == {"skillSlug": "ride-or-sail", "specialisation": None, "mastery": 10}


def test_mastery_inside_a_specialisation_parenthetical_is_left_verbatim():
    entry = stat_block.build_skill("Common Knowledge (Dragons +20%, Dwarfs, Elves +10%)")
    assert entry == {
        "skillSlug": "common-knowledge", "specialisation": "Dragons +20%, Dwarfs, Elves +10%", "mastery": 0,
    }


def test_a_trailing_mastery_after_a_closed_parenthetical_still_resolves():
    entry = stat_block.build_skill("Speak Arcane Language (Magick) +10%")
    assert entry == {"skillSlug": "speak-arcane-language", "specialisation": "Magick", "mastery": 10}


# --- weapon list splitting: choice groups (fix-pass addition) --------------


def test_weapons_split_on_semicolon_comma_and_the_word_and_a_top_level_or_is_a_group():
    weapons = stat_block.build_weapons("Demilance or Hand Weapon; Shield or 2 Throwing Axes; Hooves; Horns (SB-1 Damage)")
    assert weapons == [
        [{"weaponSlug": "demilance", "quantity": None, "note": None, "damageFormula": None}, {"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}],
        [{"weaponSlug": "shield", "quantity": None, "note": None, "damageFormula": None}, {"weaponSlug": "throwing-axe-hammer", "quantity": 2, "note": None, "damageFormula": None}],
        [{"weaponSlug": "hooves", "quantity": None, "note": None, "damageFormula": None}],
        [{"weaponSlug": "horns", "quantity": None, "note": None, "damageFormula": "SB-1"}],
    ]


def test_weapons_oxford_comma_and_is_handled():
    weapons = stat_block.build_weapons("Crossbow, Hand Weapon (Sword), and Shield")
    assert weapons == [
        [{"weaponSlug": "crossbow", "quantity": None, "note": None, "damageFormula": None}],
        [{"weaponSlug": "hand-weapon", "quantity": None, "note": "Sword", "damageFormula": None}],
        [{"weaponSlug": "shield", "quantity": None, "note": None, "damageFormula": None}],
    ]


def test_weapons_none_is_the_empty_array():
    assert stat_block.build_weapons("None") == []


def test_a_weapon_choice_group_reuses_split_top_level_hand_weapon_or_shield():
    assert stat_block.build_weapons("Hand Weapon or Shield") == [
        [{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}, {"weaponSlug": "shield", "quantity": None, "note": None, "damageFormula": None}],
    ]


def test_short_bow_two_words_resolves_to_the_real_one_word_catalog_slug():
    """Beyond the spec's own named list, found chasing every remaining
    unresolved weapon reference this pass could still reach: Goblin and
    Hobgoblin each print `Short bow`/`Short Bow`; the real catalog row
    (Equipment.md) is the one word `Shortbow`."""
    assert stat_block.build_weapon("Short bow") == {"weaponSlug": "shortbow", "quantity": None, "note": None, "damageFormula": None}
    assert stat_block.build_weapon("Short Bow") == {"weaponSlug": "shortbow", "quantity": None, "note": None, "damageFormula": None}


# --- natural weapons are their own weapons (DW-22 reversed, 2026-11-02) ----


def test_a_bare_natural_weapon_resolves_to_its_own_catalog_row():
    assert stat_block.build_weapon("Claws") == {"weaponSlug": "claws", "quantity": None, "note": None, "damageFormula": None}
    assert stat_block.build_weapon("Mighty Fists")["weaponSlug"] == "mighty-fists"
    assert stat_block.build_weapon("2 Claws") == {"weaponSlug": "claws", "quantity": 2, "note": None, "damageFormula": None}


def test_a_printed_natural_weapon_damage_becomes_the_damage_override():
    assert stat_block.build_weapon("Horns (SB-1 Damage)") == {
        "weaponSlug": "horns", "quantity": None, "note": None, "damageFormula": "SB-1",
    }
    assert stat_block.build_weapon("Horns (SB Damage)")["damageFormula"] == "SB"


def test_fists_and_unarmed_are_unarmed_unless_the_creature_has_natural_weapons():
    assert stat_block.build_weapon("Unarmed")["weaponSlug"] == "unarmed"
    assert stat_block.build_weapon("Fists")["weaponSlug"] == "unarmed"
    assert stat_block.build_weapon("Fists", has_natural_weapons=True)["weaponSlug"] == "fists"


def test_a_non_natural_weapon_keeps_its_note_and_no_override():
    assert stat_block.build_weapon("Lance (if mounted)") == {
        "weaponSlug": "lance", "quantity": None, "note": "if mounted", "damageFormula": None,
    }
    club = stat_block.build_weapon("Hand Weapon (Club)")
    assert club["note"] == "Club" and club["damageFormula"] is None


def test_a_natural_weapon_parenthetical_that_is_not_damage_fails_loudly():
    with pytest.raises(IngestError):
        stat_block.build_weapon("Claws (sharp)")


def test_wight_blade_is_excluded_from_natural_weapon_folding():
    """Verified against Wight's own entry (Bestiary Creature
    Descriptions.md:2402): a distinct named weapon, not a body-part
    flavour -- left as its own unresolved candidate slug rather than
    folded into Hand Weapon."""
    assert stat_block.build_weapon("Wight Blade") == {"weaponSlug": "wight-blade", "quantity": None, "note": None, "damageFormula": None}


# --- weapon quantity (DW-25, story 8c) --------------------------------------


def test_a_leading_digit_count_strips_into_quantity():
    assert stat_block.build_weapon("2 Javelins") == {"weaponSlug": "javelin", "quantity": 2, "note": None, "damageFormula": None}
    assert stat_block.build_weapon("2 Hand Weapons") == {"weaponSlug": "hand-weapon", "quantity": 2, "note": None, "damageFormula": None}
    assert stat_block.build_weapon("2 Warplock Pistols") == {
        "weaponSlug": "warplock-pistol", "quantity": 2, "note": None, "damageFormula": None
    }


def test_the_ordinal_word_second_means_quantity_two():
    """Hobgoblin's own `second Hand Weapon` (Bestiary Creature
    Descriptions.md:1089) -- a second one carried alongside the first, i.e.
    two total."""
    assert stat_block.build_weapon("second Hand Weapon") == {
        "weaponSlug": "hand-weapon", "quantity": 2, "note": None, "damageFormula": None
    }


def test_no_leading_count_is_quantity_none():
    assert stat_block.build_weapon("Hand Weapon") == {"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}


# --- weapon aliases: naming variants of existing catalog rows (DW-26) ------


def test_throwing_stars_and_star_alias_to_the_real_combined_catalog_row():
    assert stat_block.build_weapon("Throwing Stars") == {
        "weaponSlug": "throwing-dagger-star", "quantity": None, "note": None, "damageFormula": None
    }
    assert stat_block.build_weapon("Throwing Star") == {
        "weaponSlug": "throwing-dagger-star", "quantity": None, "note": None, "damageFormula": None
    }


def test_knuckle_dusters_aliases_to_the_real_combined_catalog_row():
    assert stat_block.build_weapon("Knuckle-dusters") == {
        "weaponSlug": "gauntlet-knuckle-duster", "quantity": None, "note": None, "damageFormula": None
    }


# --- bare Spear defaults to the melee catalog row (DW-27) -------------------


def test_bare_spear_defaults_to_spear_melee():
    """Every other bare weapon name on a stat block's `Weapons:` line names
    a wielded weapon, never a thrown one -- a deliberate, spec-confirmed
    default (story 8c), not an unresolved ambiguity."""
    assert stat_block.build_weapon("Spear") == {"weaponSlug": "spear-melee", "quantity": None, "note": None, "damageFormula": None}


# --- talents: choice groups + Scales parameter (fix-pass addition) ---------


def test_talents_choice_group_reuses_careers_or_expansion_specialist_weapon_group():
    talents = stat_block.build_talents("Specialist Weapon Group (Cavalry or Throwing), Menacing")
    assert talents == [
        [
            {"talentSlug": "specialist-weapon-group-cavalry", "parameter": None},
            {"talentSlug": "specialist-weapon-group-throwing", "parameter": None},
        ],
        [{"talentSlug": "menacing", "parameter": None}],
    ]


def test_talents_an_and_only_parenthetical_becomes_two_separate_groups():
    """`Specialist Weapon Group (Cavalry, Throwing)` (no `or`) -- the
    creature has BOTH, not one or the other."""
    talents = stat_block.build_talents("Specialist Weapon Group (Cavalry, Throwing), Menacing")
    assert talents == [
        [{"talentSlug": "specialist-weapon-group-cavalry", "parameter": None}],
        [{"talentSlug": "specialist-weapon-group-throwing", "parameter": None}],
        [{"talentSlug": "menacing", "parameter": None}],
    ]


def test_a_bare_talent_is_its_own_single_element_mandatory_group():
    assert stat_block.build_talents("Keen Senses") == [[{"talentSlug": "keen-senses", "parameter": None}]]


def test_scales_n_is_a_talent_parameter_not_a_fabricated_slug():
    assert stat_block.build_talents("Scales (3)") == [[{"talentSlug": "scales", "parameter": 3}]]
    assert stat_block.build_talents("Scales (5)") == [[{"talentSlug": "scales", "parameter": 5}]]


def test_talents_none_is_the_empty_array():
    assert stat_block.build_talents("None") == []


# --- Mummy's Great Weapon -> Two-handed typo (DEF-10, story 8c) -----------


def test_mummys_great_weapon_typo_resolves_to_the_real_two_handed_variant():
    """`Specialist Weapon Group (Flail, Great Weapon)` (Bestiary Creature
    Descriptions.md:1215) -- a source typo, corrected in the shared
    talent-parenthetical-expansion machinery (`career.py`'s
    `_VARIANT_TYPO_FIXES`), not `Sources/` itself."""
    talents = stat_block.build_talents("Specialist Weapon Group (Flail, Great Weapon)")
    assert talents == [
        [{"talentSlug": "specialist-weapon-group-flail", "parameter": None}],
        [{"talentSlug": "specialist-weapon-group-two-handed", "parameter": None}],
    ]


def test_the_real_mummy_row_resolves_the_great_weapon_typo():
    rows, _ = _build()
    mummy = next(r for r in rows if r["name"] == "Mummy")
    talent_slugs = {group[0]["talentSlug"] for group in mummy["talents"] if len(group) == 1}
    assert "specialist-weapon-group-two-handed" in talent_slugs
    assert "specialist-weapon-group-great-weapon" not in talent_slugs


# --- hand-authored weapon rows: Choppa, Warplock Jezzail/Pistol (DW-26) ----


def test_the_real_choppa_references_resolve():
    rows, _ = _build()
    black_orc = next(r for r in rows if r["name"] == "Black Orc")
    weapon_slugs = {opt["weaponSlug"] for group in black_orc["weapons"] for opt in group}
    assert "choppa" in weapon_slugs


def test_the_real_warplock_jezzail_and_pistol_references_resolve():
    rows, _ = _build()
    skirmisher = next(r for r in rows if r["name"] == "Clan Skryre Skirmisher")
    weapon_slugs = {opt["weaponSlug"] for group in skirmisher["weapons"] for opt in group}
    assert "warplock-jezzail" in weapon_slugs
    assert "warplock-pistol" in weapon_slugs
    pistol_group = next(g for g in skirmisher["weapons"] if any(o["weaponSlug"] == "warplock-pistol" for o in g))
    pistol_opt = next(o for o in pistol_group if o["weaponSlug"] == "warplock-pistol")
    assert pistol_opt["quantity"] == 2


# --- point fixes (DEF-6) ------------------------------------------------


def test_follow_trails_plural_resolves_to_the_real_singular_skill_slug():
    assert stat_block.build_skill("Follow Trails") == {
        "skillSlug": "follow-trail", "specialisation": None, "mastery": 0,
    }


def test_bare_dodge_resolves_to_the_real_dodge_blow_skill_slug():
    """Verified against the source (Warhawk, Bestiary Creature
    Descriptions.md:2296): the printed text is genuinely bare `Dodge`, not
    a parser truncation of `Dodge Blow`."""
    assert stat_block.build_skill("Dodge") == {"skillSlug": "dodge-blow", "specialisation": None, "mastery": 0}


def test_stouthearted_one_word_resolves_to_the_hyphenated_real_slug():
    assert stat_block.build_talents("Stouthearted") == [[{"talentSlug": "stout-hearted", "parameter": None}]]


def test_night_vision_moves_from_skills_to_talents_on_the_real_corpus():
    rows, _ = _build()
    daemonette = next(r for r in rows if r["name"] == "Daemonettes of Slaanesh")
    assert not any(
        len(group) == 1 and group[0]["skillSlug"] == "night-vision" for group in daemonette["skills"]
    )
    assert any(
        len(group) == 1 and group[0]["talentSlug"] == "night-vision" for group in daemonette["talents"]
    )


# --- duplicate items within one row's own list dedupe (uniqueItems) --------


def test_a_literal_duplicate_skill_in_the_real_corpus_is_deduplicated():
    rows, _ = _build()
    black_orc = next(r for r in rows if r["name"] == "Black Orc")
    swim_groups = [g for g in black_orc["skills"] if len(g) == 1 and g[0]["skillSlug"] == "swim"]
    assert len(swim_groups) == 1  # source prints "Swim" twice on this line


# --- skills: choice groups (fix-pass addition, DW-28, story 8c) ------------


def test_skills_choice_group_ride_or_swim():
    assert stat_block.build_skills("Ride or Swim") == [
        [
            {"skillSlug": "ride", "specialisation": None, "mastery": 0},
            {"skillSlug": "swim", "specialisation": None, "mastery": 0},
        ],
    ]


def test_skills_a_bare_skill_is_its_own_single_element_mandatory_group():
    assert stat_block.build_skills("Gossip") == [[{"skillSlug": "gossip", "specialisation": None, "mastery": 0}]]


def test_skills_none_is_the_empty_array():
    assert stat_block.build_skills("None") == []


def test_the_real_corpus_resolves_every_skill_level_or_reference():
    """`Ride or Swim`/`Ride +10% or Sail +10%`/`Scale Sheer Surface or
    Swim` (DW-28's own named references) each become a real two-option
    group once `skills` gains the choice-group shape."""
    rows, _ = _build()
    goblin = next(r for r in rows if r["name"] == "Goblin and Night Goblin")
    ride_or_swim = next(g for g in goblin["skills"] if len(g) == 2 and {o["skillSlug"] for o in g} == {"ride", "swim"})
    assert len(ride_or_swim) == 2
    marauder = next(r for r in rows if r["name"] == "Chaos Marauder")
    ride_or_sail = next(
        g for g in marauder["skills"] if len(g) == 2 and {o["skillSlug"] for o in g} == {"ride", "sail"}
    )
    assert all(o["mastery"] == 10 for o in ride_or_sail)


# --- story 30b: lores and spells derived from printed magic talents ---------


def test_casters_get_lores_and_spells_from_their_printed_magic_talents_only():
    """Design Notes table (story 30b): Necrarch prints Dark Lore
    (Necromancy), Lesser Magic (Dispel, Magic Lock), Petty Magic (Arcane);
    Carstein and Lahmian print Petty Magic (Arcane); Blood Dragon and
    Strigoi are Mag 1 with no magic talent; Horrors' sidebar spells are
    DW-74 -- all three of those get nothing, never an inferred lore."""
    rows, _ = _build()
    # This fresh registry never saw the collision that book-qualified the real
    # seed's `wfrpcore:petty-magic-arcane`; compare bare slugs.
    for r in rows:
        r["lores"] = [s.split(":")[-1] for s in r["lores"]]
    by_slug = {r["slug"]: r for r in rows}
    necrarch = by_slug["necrarch"]
    assert necrarch["lores"] == ["the-lore-of-necromancy", "petty-magic-arcane"]
    assert necrarch["spells"] == ["dispel", "magic-lock"]
    for slug in ("carstein", "lahmian"):
        assert (by_slug[slug]["lores"], by_slug[slug]["spells"]) == (["petty-magic-arcane"], [])
    for slug in ("blood-dragon", "strigoi", "horrors-of-tzeentch"):
        assert (by_slug[slug]["lores"], by_slug[slug]["spells"]) == ([], [])
    casters = {r["slug"] for r in rows if r["lores"] or r["spells"]}
    assert casters == {"necrarch", "carstein", "lahmian"}


_LORES = [
    {"slug": "wfrpcore:petty-magic-arcane", "name": "Petty Magic (Arcane)", "type": "Petty"},
    {"slug": "lesser-magic", "name": "Lesser Magic", "type": "Lesser"},
    {"slug": "the-lore-of-necromancy", "name": "The Lore of Necromancy", "type": "Dark"},
    {"slug": "the-lore-of-fire", "name": "The Lore of Fire", "type": "Arcane"},
    {"slug": "the-lore-of-the-heavens", "name": "The Lore of the Heavens", "type": "Arcane"},
    {"slug": "the-lore-of-sigmar", "name": "The Lore of Sigmar", "type": "Divine"},
    {"slug": "the-lore-of-ulric", "name": "The Lore of Ulric", "type": "Divine"},
]
_SPELLS = [{"slug": "dispel", "name": "Dispel", "loreSlug": "lesser-magic"}]


def _talents(*slugs):
    return [[{"talentSlug": s, "parameter": None}] for s in slugs]


def test_an_unmatched_lesser_magic_talent_fails_the_build():
    with pytest.raises(IngestError, match="lesser-magic-foo"):
        stat_block.resolve_magic(_talents("lesser-magic-foo"), _LORES, _SPELLS, "synthetic")


def test_an_unmatched_dark_lore_or_petty_magic_talent_fails_the_build():
    for slug in ("dark-lore-foo", "petty-magic-foo"):
        with pytest.raises(IngestError, match=slug):
            stat_block.resolve_magic(_talents(slug), _LORES, _SPELLS, "synthetic")


def test_each_arcane_lore_talent_grants_its_own_arcane_lore():
    """Decided Matthew 2026-10-14: `Arcane Lore (X)` is The Lore of X; each
    instance of the talent is a different lore."""
    assert stat_block.resolve_magic(
        _talents("arcane-lore-fire", "arcane-lore-heavens"), _LORES, _SPELLS, "x"
    ) == (["the-lore-of-fire", "the-lore-of-the-heavens"], [])


def test_a_divine_lore_talent_grants_its_gods_lore():
    assert stat_block.resolve_magic(_talents("divine-lore-sigmar"), _LORES, _SPELLS, "x") == (
        ["the-lore-of-sigmar"],
        [],
    )


def test_a_second_divine_lore_fails_the_build():
    """Decided Matthew 2026-10-14: a character can have only one divine lore."""
    with pytest.raises(IngestError, match="divine-lore-ulric"):
        stat_block.resolve_magic(_talents("divine-lore-sigmar", "divine-lore-ulric"), _LORES, _SPELLS, "synthetic")


def test_an_arcane_lore_talent_never_resolves_to_a_divine_lore():
    with pytest.raises(IngestError, match="arcane-lore-sigmar"):
        stat_block.resolve_magic(_talents("arcane-lore-sigmar"), _LORES, _SPELLS, "synthetic")


def test_dark_magic_grants_nothing():
    assert stat_block.resolve_magic(_talents("dark-magic", "dark-lore-necromancy"), _LORES, _SPELLS, "x") == (
        ["the-lore-of-necromancy"],
        [],
    )

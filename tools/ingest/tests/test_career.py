"""Direct unit tests for ``Careers List Core.md``'s parser (story 4,
data-model.md §1.2): the skill/talent/trapping option builders, the
Basic/Advanced heading split, the entry race limits, and the Career
Entries/Exits symmetry assertion -- on synthetic fixtures, plus a handful
of real-corpus sanity checks mirroring story 2/3's own real-tree tests."""

from __future__ import annotations

import pytest

from choice_groups import split_choice_groups
from conftest import REPO_ROOT
from errors import IngestError
from parsers import career


# --- skill / talent / trapping option builders ------------------------------


def test_a_skill_with_no_specialisation():
    assert career.build_skill_option("Gossip") == {"skillSlug": "gossip", "specialisation": None}


def test_a_skill_keeps_its_parenthetical_specialisation_verbatim():
    assert career.build_skill_option("Speak Language (Breton or Tilean)") == {
        "skillSlug": "speak-language",
        "specialisation": "Breton or Tilean",
    }


def test_a_talent_with_no_parenthetical_is_one_slug():
    assert career.build_talent_group(["Flee!"]) == [["flee"]]


def test_a_talents_parenthetical_or_expands_into_two_full_slugs():
    """The load-bearing subtlety: unlike a skill, a talent has no
    specialisation field, so `Specialist Weapon Group (Flail or
    Two-handed Weapon)` becomes two distinct talent slugs, not one talent
    plus a specialisation string (Boundaries, Design Notes)."""
    # "Two-handed Weapon" is itself a fix-pass point fix (deferred-work.md):
    # the real row is `specialist-weapon-group-two-handed`, printed with a
    # trailing "Weapon" nowhere else in the corpus.
    assert career.build_talent_group(["Specialist Weapon Group (Flail or Two-handed Weapon)"]) == [
        ["specialist-weapon-group-flail", "specialist-weapon-group-two-handed"],
    ]


# --- fix pass: wildcard talents (DEF-5a) -------------------------------------


def test_lesser_magic_any_two_is_a_structured_wildcard_not_a_garbled_slug():
    assert career.build_talent_group(["Lesser Magic (any two)"]) == [
        [{"wildcardFamily": "lesser-magic", "count": 2}],
    ]


def test_dark_lore_any_with_no_number_defaults_to_count_one():
    assert career.build_talent_group(["Dark Lore (any)"]) == [
        [{"wildcardFamily": "dark-lore", "count": 1}],
    ]


def test_a_wildcard_or_a_real_talent_stay_one_mixed_group():
    """`Dark Lore (any) or Strike Mighty Blow` -- one real talent, one
    wildcard, in the same choice group."""
    groups = split_choice_groups("Dark Lore (any) or Strike Mighty Blow")
    assert len(groups) == 1
    assert career.build_talent_group(groups[0]) == [
        [{"wildcardFamily": "dark-lore", "count": 1}, "strike-mighty-blow"],
    ]


def test_a_named_variant_in_parens_is_not_mistaken_for_a_wildcard():
    """`Petty Magic (Arcane)`/`Dark Lore (Necromancy)` name a real specific
    variant, not an open-ended pick -- only literal `any`/`any N` triggers
    the wildcard shape."""
    assert career.build_talent_group(["Petty Magic (Arcane)"]) == [["petty-magic-arcane"]]
    assert career.build_talent_group(["Dark Lore (Necromancy)"]) == [["dark-lore-necromancy"]]


def test_an_and_only_parenthetical_becomes_separate_mandatory_groups():
    """`Specialist Weapon Group (Cavalry, Throwing)` (no `or`) means the
    subject has BOTH -- two separate one-element groups, not one two-
    option choice group (that would wrongly claim "pick one of these")."""
    assert career.build_talent_group(["Specialist Weapon Group (Cavalry, Throwing)"]) == [
        ["specialist-weapon-group-cavalry"],
        ["specialist-weapon-group-throwing"],
    ]


def test_an_oxford_comma_or_list_is_one_choice_group_of_three():
    assert career.build_talent_group(["Specialist Weapon Group (Cavalry, Flail, or Two-handed)"]) == [
        ["specialist-weapon-group-cavalry", "specialist-weapon-group-flail", "specialist-weapon-group-two-handed"],
    ]


# --- fix pass: explicit choice-of-N and the Great Weapon typo (story 8c) ----


def test_great_weapon_typo_in_an_and_only_parenthetical_resolves_to_two_handed():
    """Mummy's own `Specialist Weapon Group (Flail, Great Weapon)`
    (Bestiary Creature Descriptions.md:1215, DEF-10) -- a source typo, the
    AND-list branch's own variant-typo-fix gap this story closes."""
    assert career.build_talent_group(["Specialist Weapon Group (Flail, Great Weapon)"]) == [
        ["specialist-weapon-group-flail"],
        ["specialist-weapon-group-two-handed"],
    ]


def test_choice_of_any_n_is_a_structured_explicit_choice_not_a_garbled_slug():
    """Entertainer's own `Choice of any two: (Contortionist, Lightning
    Reflexes, Mimic, Public Speaking, Quick Draw, Sharpshooter, Specialist
    Weapon Group (Throwing), Trick Riding, Very Strong, Wrestling)`
    (Careers List Core.md:131, DW-23)."""
    option = (
        "Choice of any two: (Contortionist, Lightning Reflexes, Mimic, Public Speaking, Quick Draw, "
        "Sharpshooter, Specialist Weapon Group (Throwing), Trick Riding, Very Strong, Wrestling)"
    )
    assert career.build_talent_group([option]) == [
        [
            {
                "chooseN": 2,
                "from": [
                    "contortionist", "lightning-reflexes", "mimic", "public-speaking", "quick-draw",
                    "sharpshooter", "specialist-weapon-group-throwing", "trick-riding", "very-strong",
                    "wrestling",
                ],
            }
        ],
    ]


def test_choice_of_any_one_is_the_singular_word_form():
    assert career.build_talent_group(["Choice of any one: (Flee!, Wrestling)"]) == [
        [{"chooseN": 1, "from": ["flee", "wrestling"]}],
    ]


# --- fix pass: skill-line "plus choice of one" intro phrase (story 8c) -----


def test_plus_choice_of_one_strips_the_intro_phrase_into_a_normal_choice_group():
    """Entertainer's own `plus choice of one: (Animal Training, Blather,
    Charm Animal, Hypnotism, Ride, Scale Sheer Surface, Sleight of Hand,
    Ventriloquism)` (Careers List Core.md:130, DW-23) -- needs no schema
    change, just the intro phrase stripped before the parenthetical is
    parsed as an ordinary comma-separated list."""
    option = "plus choice of one: (Animal Training, Blather, Charm Animal, Hypnotism)"
    assert career.build_skill_option_group(option) == [
        {"skillSlug": "animal-training", "specialisation": None},
        {"skillSlug": "blather", "specialisation": None},
        {"skillSlug": "charm-animal", "specialisation": None},
        {"skillSlug": "hypnotism", "specialisation": None},
    ]


def test_a_bare_skill_option_group_is_still_one_element():
    assert career.build_skill_option_group("Gossip") == [{"skillSlug": "gossip", "specialisation": None}]


@pytest.mark.parametrize(
    "text,quantity",
    [
        ("3 Torches", 3),
        ("One set of Good Craftsmanship Clothes", None),
        ("2d10 leaflets", None),
        ("Rope", None),
    ],
)
def test_trapping_quantity_only_from_a_leading_literal_digit(text, quantity):
    option = career.build_trapping_option(text)
    assert option == {"text": text, "trappingSlug": None, "quantity": quantity}


def test_a_currency_sum_outside_the_1_100_bound_keeps_quantity_null():
    """`1,000 gc in coin and trade goods` prints a leading count, but it is
    a currency sum, not a physical item count, and it exceeds the schema's
    own 1-100 bound -- quantity stays null rather than failing validation."""
    option = career.build_trapping_option("1,000 gc in coin and trade goods")
    assert option == {"text": "1,000 gc in coin and trade goods", "trappingSlug": None, "quantity": None}


# --- Table 2-5 race restriction ---------------------------------------------


def test_career_trapping_option_takes_its_links_from_the_fixed_table():
    """2026-11-17: a career's trapping option links trapping, weapon and armour
    rows from `career_data_tables.TRAPPING_LINKS`; what the links leave of the
    printed text is the remainder. An unlisted text links nothing."""
    assert career.career_trapping_option("Crossbow with 10 Bolts") == {
        "text": "Crossbow with 10 Bolts", "quantity": None,
        "items": [{"kind": "weapon", "slug": "crossbow", "quantity": 1, "craftsmanship": "Common"}],
        "remainder": "10 Bolts",
    }
    assert career.career_trapping_option("3 Torches") == {
        "text": "3 Torches", "quantity": 3,
        "items": [{"kind": "trapping", "slug": "torch", "quantity": 3, "craftsmanship": None}],
        "remainder": None,
    }
    assert career.career_trapping_option("Healing Draught") == {
        "text": "Healing Draught", "quantity": None, "items": [], "remainder": None,
    }


# --- Career Entries / Career Exits symmetry ---------------------------------


def _raw_career(name, entries="", exits=""):
    return {"name": name, "entries_raw": entries, "exits_raw": exits}


def test_symmetric_entries_and_exits_pass():
    careers = [_raw_career("Agitator", exits="Charlatan"), _raw_career("Charlatan", entries="Agitator")]
    known = {c["name"].lower(): c["name"] for c in careers}
    career.assert_entries_exits_symmetry(careers, known)  # does not raise


def test_an_asymmetric_entry_is_rejected_naming_both_careers():
    careers = [_raw_career("Agitator"), _raw_career("Charlatan", entries="Agitator")]
    known = {c["name"].lower(): c["name"] for c in careers}
    with pytest.raises(IngestError, match="Agitator"):
        career.assert_entries_exits_symmetry(careers, known)


def test_informal_entries_text_naming_no_real_career_is_silently_skipped():
    """`None (Starting Career Only)`, a flavour exit, etc. resolve to zero
    real names and carry nothing for the symmetry check to enforce."""
    careers = [_raw_career("Daemon Slayer", exits="Glorious death")]
    known = {c["name"].lower(): c["name"] for c in careers}
    career.assert_entries_exits_symmetry(careers, known)  # does not raise


# --- 60/53 heading split -----------------------------------------------------


def test_a_missing_advanced_heading_fails_naming_it():
    with pytest.raises(IngestError, match="Advanced Careers"):
        career.extract_careers(["### AGITATOR", "**Description:** x", "Main: WS +5% | Secondary: W +2"])


def _synthetic_career_block(name, extra=""):
    return [
        f"### {name}",
        "**Description:** Flavour text.",
        "Main: WS +5% | Secondary: W +2",
        *([extra] if extra else []),
        "",
    ]


def test_a_heading_split_count_mismatch_fails_naming_expected_and_actual():
    lines = []
    for i in range(59):
        lines += _synthetic_career_block(f"BASIC {i}")
    lines += ["## Advanced Careers"]
    lines += _synthetic_career_block("ADVANCED 0")
    with pytest.raises(IngestError, match="60 Basic and 53 Advanced"):
        career.extract_careers(lines)


# --- real corpus sanity checks (mirrors story 2/3's real-tree tests) -------


def test_the_real_corpus_yields_113_careers_60_basic_53_advanced():
    lines = career.read_lines(REPO_ROOT / "Sources" / career.SOURCE_FILE)
    careers = career.extract_careers(lines)
    assert len(careers) == 113
    assert sum(1 for c in careers if c["type"] == "Basic") == 60
    assert sum(1 for c in careers if c["type"] == "Advanced") == 53


def test_flagellant_requires_insanity_and_carries_its_note_verbatim():
    lines = career.read_lines(REPO_ROOT / "Sources" / career.SOURCE_FILE)
    careers = {c["name"]: c for c in career.extract_careers(lines)}
    flagellant = careers["Flagellant"]
    assert flagellant["note"] == "You must have at least one insanity to enter this career."
    assert flagellant["type"] == "Advanced"


def test_the_real_corpus_passes_its_own_entries_exits_symmetry_check():
    lines = career.read_lines(REPO_ROOT / "Sources" / career.SOURCE_FILE)
    careers = career.extract_careers(lines)
    known = {c["name"].lower(): c["name"] for c in careers}
    career.assert_entries_exits_symmetry(careers, known)  # does not raise


def test_race_restriction_comes_from_the_entry_table():
    """2026-11-17: the races that may enter a career come from its own note, via
    `career_data_tables.ENTRY_RACE_LIMITS` -- never Table 2-5, whose dashes are
    starting-career odds only."""
    from registry import SlugRegistry

    career_lines = career.read_lines(REPO_ROOT / "Sources" / career.SOURCE_FILE)
    registry = SlugRegistry.load(REPO_ROOT / "data" / "slugs" / "registry.json")
    rows, _ = career.build(career_lines, "WFRPCore", registry, "2026-01-01")
    limits = {r["slug"]: r["raceRestriction"] for r in rows}
    assert limits["troll-slayer"] == ["dwarf"]
    assert limits["hedge-wizard"] == ["human", "wood-elf"]
    assert limits["ghost-strider"] == ["wood-elf"]
    assert limits["agitator"] is None
    assert sum(1 for v in limits.values() if v is not None) == 9


def test_the_real_entertainer_career_resolves_both_ad_hoc_choice_lines():
    from registry import SlugRegistry

    career_lines = career.read_lines(REPO_ROOT / "Sources" / career.SOURCE_FILE)
    registry = SlugRegistry.load(REPO_ROOT / "data" / "slugs" / "registry.json")
    rows, _ = career.build(career_lines, "WFRPCore", registry, "2026-01-01")
    entertainer = next(r for r in rows if r["name"] == "Entertainer")

    # The skill-line "plus choice of one: (...)" is an ordinary 8-option
    # choice group, not the bogus fused slug it used to be.
    skill_choice = next(g for g in entertainer["skillOptions"] if len(g) == 8)
    assert {o["skillSlug"] for o in skill_choice} == {
        "animal-training", "blather", "charm-animal", "hypnotism", "ride",
        "scale-sheer-surface", "sleight-of-hand", "ventriloquism",
    }

    # The talent-line "Choice of any two: (...)" is a real explicitChoiceOfN.
    talent_choice = next(
        g for g in entertainer["talentOptions"] if len(g) == 1 and isinstance(g[0], dict) and "chooseN" in g[0]
    )
    assert talent_choice[0]["chooseN"] == 2
    assert len(talent_choice[0]["from"]) == 10
    assert "specialist-weapon-group-throwing" in talent_choice[0]["from"]

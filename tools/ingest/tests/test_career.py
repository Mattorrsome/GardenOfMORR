"""Direct unit tests for ``Careers List Core.md``'s parser (story 4,
data-model.md §1.2): the skill/talent/trapping option builders, the
Basic/Advanced heading split, Table 2-5 race restriction, and the Career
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


def test_race_restriction_from_a_synthetic_table_2_5():
    lines = [
        "### Table 2-5: Starting Career",
        "",
        "| Career | Dwarf | Wood Elf | Halfling | Human |",
        "|---|---|---|---|---|",
        "| Agitator | 01-02 | — | 01-03 | 01-02 |",
        "| Bailiff | — | — | — | 05 |",
    ]
    restrictions = career.build_race_restrictions(lines)
    assert restrictions == {"Agitator": ["Dwarf", "Halfling", "Human"], "Bailiff": ["Human"]}


def test_a_career_open_to_every_race_has_no_restriction_key_at_all():
    lines = [
        "### Table 2-5: Starting Career",
        "",
        "| Career | Dwarf | Wood Elf | Halfling | Human |",
        "|---|---|---|---|---|",
        "| Outlaw | 43-45 | 46-51 | 46-48 | 51-52 |",
    ]
    restrictions = career.build_race_restrictions(lines)
    # None here, not the four-item list -- every column populated means no
    # restriction at all, and `career.build` stores that as `raceRestriction:
    # null` directly, exactly as this function already resolves it.
    assert restrictions["Outlaw"] is None


def test_missing_table_2_5_heading_fails_naming_it():
    with pytest.raises(IngestError, match="Table 2-5"):
        career.build_race_restrictions(["no heading here"])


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


def test_the_real_race_table_names_the_four_corpus_consistent_races():
    lines = career.read_lines(REPO_ROOT / "Sources" / career.RACE_SOURCE_FILE)
    restrictions = career.build_race_restrictions(lines)
    assert restrictions["Agitator"] == ["Dwarf", "Halfling", "Human"]

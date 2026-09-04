"""Direct unit tests for the shared choice-group splitter (story 4,
data-model.md §1.2/§1.6): top-level `, ` then top-level ` or ` within each
item, where "top-level" means outside any parenthetical."""

from __future__ import annotations

from choice_groups import split_choice_groups, split_top_level


def test_a_plain_comma_list_is_all_mandatory_singles():
    assert split_choice_groups("Concealment, Charm, Perception") == [
        ["Concealment"], ["Charm"], ["Perception"],
    ]


def test_an_or_group_and_a_mandatory_single():
    assert split_choice_groups("Academic Knowledge (History) or Gossip, Concealment") == [
        ["Academic Knowledge (History)", "Gossip"],
        ["Concealment"],
    ]


def test_a_parenthetical_specialisation_is_preserved_whole():
    """The `or` inside `(Breton or Tilean)` is not a group boundary -- it
    stays part of one option's text; splitting it apart is `career.py`'s
    talent-only concern, not this shared splitter's."""
    assert split_choice_groups("Speak Language (Breton or Tilean)") == [
        ["Speak Language (Breton or Tilean)"],
    ]


def test_a_thousands_separator_comma_is_not_a_list_boundary():
    """`1,000 gc worth of Jewellery` (Vampire Count's trappings, Vampire
    Rules.md) must not shatter into `1` and `000 gc worth of Jewellery` --
    only a comma directly followed by a space is a real list separator."""
    assert split_choice_groups("Evil Laugh, 1,000 gc worth of Jewellery, Rampant Megalomania") == [
        ["Evil Laugh"], ["1,000 gc worth of Jewellery"], ["Rampant Megalomania"],
    ]


def test_a_parenthetical_with_its_own_internal_commas_is_one_item():
    assert split_choice_groups("Sizeable Lair (Keep, Manor House, Large Crypt or Citadel), Rampant Megalomania") == [
        ["Sizeable Lair (Keep, Manor House, Large Crypt or Citadel)"],
        ["Rampant Megalomania"],
    ]


def test_empty_text_is_no_groups_at_all():
    assert split_choice_groups("") == []
    assert split_choice_groups("   ") == []


def test_split_top_level_ignores_the_separator_inside_parens():
    assert split_top_level("Flail or Two-handed Weapon", " or ") == ["Flail", "Two-handed Weapon"]
    assert split_top_level("Specialist Weapon Group (Flail or Two-handed Weapon)", " or ") == [
        "Specialist Weapon Group (Flail or Two-handed Weapon)"
    ]

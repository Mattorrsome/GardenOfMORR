"""Direct unit tests for ``Creature Careers.md``'s parser (story 4,
data-model.md §1.6): the description-or-quote fallback, "absent section"
vs. explicit "None", the advance-grid `%`-stripping, and the two-file merge
with ``Vampire Rules.md``'s "Vampire Careers" section for Thrall/Vampire
Count/Vampire Lord -- on synthetic fixtures, plus real-corpus sanity
checks."""

from __future__ import annotations

import pytest

from conftest import REPO_ROOT
from errors import IngestError
from parsers import creature_career as cc


KNOWN_CODES = {"WFRPCore", "OWB", "NDM"}

_HEADER = "**Source:** WFRPCore"


def _lines(*body: str) -> list[str]:
    return [_HEADER, "", *body]


# --- description: explicit vs. quoted flavour -------------------------------


def test_explicit_description_line_is_used():
    lines = _lines(
        "### Chief",
        '**Description:** "Chiefs are powerful monsters."',
        "| WS | BS |",
        "|---|---|",
        "| +30% | — |",
        "| A | W |",
        "|---|---|",
        "| +2 | +8 |",
    )
    [entry] = cc.extract_creature_careers(lines)
    assert entry["description"] == "Chiefs are powerful monsters."


def test_quoted_flavour_paragraph_is_used_when_no_description_line():
    lines = _lines(
        "### Brute",
        '> "Brutes are lethally tough monsters."',
        "| WS | BS |",
        "|---|---|",
        "| +20% | +10% |",
        "| A | W |",
        "|---|---|",
        "| +1 | +6 |",
    )
    [entry] = cc.extract_creature_careers(lines)
    assert entry["description"] == "Brutes are lethally tough monsters."


def test_neither_description_nor_quote_fails_naming_the_career():
    lines = _lines("### Nothing", "**Skills:** Gossip")
    with pytest.raises(IngestError, match="Nothing"):
        cc.extract_creature_careers(lines)


# --- absent section vs. explicit None ---------------------------------------


def test_a_section_entirely_absent_is_an_empty_collection_not_an_error():
    lines = _lines(
        "### Sneak",
        '> "Sneaks are scouts and skirmishers."',
        "| WS | BS |",
        "|---|---|",
        "| +10% | +20% |",
        "| A | W |",
        "|---|---|",
        "| +1 | +4 |",
    )
    [entry] = cc.extract_creature_careers(lines)
    assert entry["skills_raw"] == ""
    assert entry["trappings_raw"] == ""
    assert entry["exits_names"] == []


def test_an_explicit_none_career_exits_is_also_empty():
    lines = _lines(
        "### Chief",
        '**Description:** "Flavour."',
        "| WS | BS |",
        "|---|---|",
        "| +30% | — |",
        "| A | W |",
        "|---|---|",
        "| +2 | +8 |",
        "**Career Exits:** None",
    )
    [entry] = cc.extract_creature_careers(lines)
    assert entry["exits_names"] == []


def test_a_missing_grid_entirely_yields_no_advances_rather_than_an_error():
    """The three NDM entries carry no grid of their own any more -- their
    mechanical data lives in Vampire Rules.md and overrides this file's
    contribution in `build` (Intent)."""
    lines = _lines("### Thrall (Advanced)", '> "Vampire thralls."', "**Full career rules:** see Vampire Rules.md.")
    [entry] = cc.extract_creature_careers(lines)
    assert entry["advances"] == []


# --- advance-grid value parsing ---------------------------------------------


def test_percent_primary_and_bare_secondary_strip_to_the_same_bare_integer():
    lines = _lines(
        "### Chief",
        '**Description:** "Flavour."',
        "| WS | BS |",
        "|---|---|",
        "| +30% | — |",
        "| A | W |",
        "|---|---|",
        "| +2 | +8 |",
    )
    [entry] = cc.extract_creature_careers(lines)
    assert entry["advances"] == [{"stat": "WS", "value": 30}, {"stat": "A", "value": 2}, {"stat": "W", "value": 8}]


# --- Vampire Rules.md: bullet grammar, italic `or`, footnote asterisk -------


def _vampire_rules_lines(*careers_md: str) -> list[str]:
    return [
        "**Source: (NDM) Night's Dark Masters — the entire file.**",
        "",
        "### Vampire Careers",
        "",
        *careers_md,
        "### The Vampire Un-Life",
    ]


def test_bullet_prefixed_fields_and_italic_or_alternator():
    lines = _vampire_rules_lines(
        "#### Vampire Count",
        "",
        "| WS | BS |",
        "|---|---|",
        "| +20% | +10% |",
        "| A | W |",
        "|---|---|",
        "| +2 | +7 |",
        "",
        "- **Skills:** Follow Trail *or* Shadowing, Charm",
        "- **Career Exits:** Vampire Lord\\*",
        "",
    )
    overrides = cc.extract_vampire_careers(lines)
    assert overrides["Vampire Count"]["skills_raw"] == "Follow Trail or Shadowing, Charm"
    assert overrides["Vampire Count"]["exits_names"] == ["Vampire Lord"]


def test_any_and_italic_flavour_are_not_career_exits():
    lines = _vampire_rules_lines(
        "#### Vampire Lord",
        "",
        "| WS | BS |",
        "|---|---|",
        "| +35% | +20% |",
        "| A | W |",
        "|---|---|",
        "| +3 | +11 |",
        "",
        "- **Career Exits:** *Infamy Across The Ages*",
        "",
    )
    overrides = cc.extract_vampire_careers(lines)
    assert overrides["Vampire Lord"]["exits_names"] == []


def test_special_requirement_colon_inside_bold_is_captured():
    lines = _vampire_rules_lines(
        "#### Thrall (Advanced, Special Requirement)",
        "",
        "**Special Requirement: You must be a Vampire to enter this career.**",
        "",
        "| WS | BS |",
        "|---|---|",
        "| +10% | — |",
        "| A | W |",
        "|---|---|",
        "| — | +5 |",
        "",
        "- **Skills:** Command, Torture",
        "- **Talents:** By bloodline. Independent Vampires gain no talents from the Thrall career.",
        "- **Trappings:** None",
        "",
    )
    overrides = cc.extract_vampire_careers(lines)
    thrall = overrides["Thrall"]
    assert thrall["special_requirement"] == "You must be a Vampire to enter this career."
    assert thrall["talents_raw"] == ""  # bloodline-conditional grants are out of scope (Boundaries)
    assert thrall["trappings_raw"] == ""  # printed "None"


def test_thralls_bloodline_suffix_is_cut_leaving_only_the_base_skill_list():
    lines = _vampire_rules_lines(
        "#### Thrall (Advanced, Special Requirement)",
        "",
        "| WS | BS |",
        "|---|---|",
        "| +10% | — |",
        "| A | W |",
        "|---|---|",
        "| — | +5 |",
        "",
        "- **Skills:** Command, Torture — **plus by bloodline:**",
        "",
    )
    overrides = cc.extract_vampire_careers(lines)
    assert overrides["Thrall"]["skills_raw"] == "Command, Torture"


def test_missing_vampire_careers_heading_fails_naming_it():
    with pytest.raises(IngestError, match="Vampire Careers"):
        cc.extract_vampire_careers(["no heading here"])


# --- the merge in build() ----------------------------------------------------


def test_build_merges_vampire_rules_data_over_the_stale_creature_careers_copy():
    creature_lines = _lines(
        "### Thrall (Advanced)",
        '> "Vampire thralls are Vampires who have sought out a mentor."',
        "**Full career rules:** see Vampire Rules.md.",
    )
    vampire_lines = _vampire_rules_lines(
        "#### Thrall (Advanced, Special Requirement)",
        "",
        "**Special Requirement: You must be a Vampire to enter this career.**",
        "",
        "| WS | BS |",
        "|---|---|",
        "| +10% | — |",
        "| A | W |",
        "|---|---|",
        "| — | +5 |",
        "",
        "- **Skills:** Command, Torture",
        "- **Career Exits:** Any",
        "",
    )
    registry = _FakeRegistry()
    rows = cc.build(creature_lines, KNOWN_CODES, registry, "2026-01-01", vampire_rules_lines=vampire_lines)
    [thrall] = rows
    assert thrall["advances"] == [{"stat": "WS", "value": 10}, {"stat": "W", "value": 5}]
    assert thrall["skillOptions"] == [
        [{"skillSlug": "command", "specialisation": None}],
        [{"skillSlug": "torture", "specialisation": None}],
    ]
    assert "You must be a Vampire to enter this career." in thrall["description"]
    assert "Vampire thralls are Vampires" in thrall["description"]
    assert thrall["vampireOnly"] is True


class _FakeRegistry:
    """The narrowest stand-in `SlugRegistry.assign_all` needs for these
    tests -- a bare candidate slug, unconditionally accepted, no collision
    handling. Real collision behaviour is `test_registry.py`'s concern."""

    def assign_all(self, asks, issued):
        return [ask.candidate_slug for ask in asks]


# --- real corpus sanity checks -----------------------------------------------


def test_the_real_corpus_yields_nine_creature_careers_across_three_books():
    from registry import SlugRegistry

    creature_lines = cc.read_lines(REPO_ROOT / "Sources" / cc.SOURCE_FILE)
    vampire_lines = cc.read_lines(REPO_ROOT / "Sources" / cc.VAMPIRE_RULES_SOURCE_FILE)
    registry = SlugRegistry.load(REPO_ROOT / "data" / "slugs" / "registry.json")
    rows = cc.build(creature_lines, KNOWN_CODES, registry, "2026-01-01", vampire_rules_lines=vampire_lines)
    assert len(rows) == 9
    by_book = {}
    for row in rows:
        by_book.setdefault(row["sourceBook"], []).append(row["name"])
    assert sorted(by_book["WFRPCore"]) == ["Brute", "Chief", "Sneak"]
    assert sorted(by_book["OWB"]) == ["Apprentice Shaman", "Shaman", "Shaman Lord"]
    assert sorted(by_book["NDM"]) == ["Thrall", "Vampire Count", "Vampire Lord"]
    assert sorted(r["name"] for r in rows if r["vampireOnly"]) == ["Thrall", "Vampire Count", "Vampire Lord"]


def test_the_real_thrall_vampire_count_lord_chain_is_wired_by_exits():
    from registry import SlugRegistry

    creature_lines = cc.read_lines(REPO_ROOT / "Sources" / cc.SOURCE_FILE)
    vampire_lines = cc.read_lines(REPO_ROOT / "Sources" / cc.VAMPIRE_RULES_SOURCE_FILE)
    registry = SlugRegistry.load(REPO_ROOT / "data" / "slugs" / "registry.json")
    rows = {r["name"]: r for r in cc.build(creature_lines, KNOWN_CODES, registry, "2026-01-01", vampire_rules_lines=vampire_lines)}
    assert rows["Thrall"]["exits"] == ["vampire-count"]
    assert rows["Vampire Count"]["exits"] == ["vampire-lord"]
    assert rows["Vampire Lord"]["exits"] == []  # "*Infamy Across The Ages*" is not a career
    assert rows["Thrall"]["advances"]  # non-empty: the merge actually overrode the stale grid

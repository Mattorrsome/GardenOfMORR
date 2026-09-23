"""Direct unit tests for the ``**Name** — description`` gift-paragraph
splitter, on synthetic fixtures covering the plain case and the two nested-
content cases the real corpus carries (an embedded stat-block table, and an
annotated sub-trait line that must NOT be extracted as its own row)."""

from __future__ import annotations

import pytest

from errors import IngestError
from parsers.blood_gift import extract_gifts


def test_a_plain_gift_paragraph_is_extracted():
    lines = [
        "#### Blood Gift Descriptions",
        "",
        "**Blademaster** — As a free action at the start of your turn each round, reduce the Attacks Characteristic of one opponent by 1.",
        "",
        "**Blood Burst** — Whenever you lose at least 1 Wound from an attack, blood sacs burst.",
        "",
        "### Vampire Careers",
    ]
    assert extract_gifts(lines) == [
        ("Blademaster", "As a free action at the start of your turn each round, reduce the Attacks Characteristic of one opponent by 1."),
        ("Blood Burst", "Whenever you lose at least 1 Wound from an attack, blood sacs burst."),
    ]


def test_an_embedded_table_and_its_trailing_paragraph_join_the_gift():
    """Bat Form: the gift's own stat-block table (including a nested
    ``##### Table`` heading two levels deeper than the block's own ####)
    interrupts its description, and everything after is still part of it,
    not a new entry -- the terminator is capped at the block's own heading
    level, unlike insanity.py's blanket 1-6 match."""
    lines = [
        "#### Blood Gift Descriptions",
        "",
        "**Bat Form** — As a half action, transform into a Vampire Bat.",
        "",
        "> **Vampire Bat Statistics**",
        ">",
        "> | WS | BS |",
        "> |---|---|",
        "> | 33% | 0% |",
        "",
        "##### Table 7-5: Summoned Creatures",
        "",
        "| Roll | Result |",
        "|---|---|",
        "| 1 | 3 |",
        "",
        "**Swarm Form** — As a half action, assume the form of a swarm of beetles.",
        "",
        "### Vampire Careers",
    ]
    gifts = extract_gifts(lines)
    assert [name for name, _ in gifts] == ["Bat Form", "Swarm Form"]
    bat_form_desc = gifts[0][1]
    assert "transform into a Vampire Bat." in bat_form_desc
    assert "> | 33% | 0% |" in bat_form_desc
    assert "##### Table 7-5: Summoned Creatures" in bat_form_desc
    assert "| 1 | 3 |" in bat_form_desc


def test_a_sub_trait_annotation_line_is_not_extracted_as_its_own_row():
    """Enhanced Senses: the italic ``*(sub-trait of Bat Form)*`` annotation
    between the bold name and the em dash breaks ``_ENTRY_START`` before the
    dash, so this is prose joining Bat Form's own description, not a
    separately-grantable gift -- deliberately, per the spec's Boundaries."""
    lines = [
        "#### Blood Gift Descriptions",
        "",
        "**Bat Form** — As a half action, transform into a Vampire Bat.",
        "",
        "**Enhanced Senses** *(sub-trait of Bat Form)* — You can see in complete darkness out to 30 yards.",
        "",
        "**Blademaster** — As a free action, reduce Attacks by 1.",
        "",
        "### Vampire Careers",
    ]
    gifts = extract_gifts(lines)
    assert [name for name, _ in gifts] == ["Bat Form", "Blademaster"]
    assert "Enhanced Senses" not in [name for name, _ in gifts]
    assert "You can see in complete darkness out to 30 yards." in gifts[0][1]


def test_missing_heading_fails_naming_it():
    with pytest.raises(IngestError, match="Blood Gift Descriptions"):
        extract_gifts(["no heading here"])


def test_the_real_corpus_yields_exactly_forty_nine_gifts():
    """Against the real committed source -- the count the manifest asserts."""
    from conftest import REPO_ROOT
    from parsers.blood_gift import SOURCE_FILE, read_lines

    lines = read_lines(REPO_ROOT / "Sources" / SOURCE_FILE)
    gifts = extract_gifts(lines)
    names = [name for name, _ in gifts]
    assert len(gifts) == 49
    assert names[0] == "Aethyric Cipher"
    assert names[-1] == "Wolf Form"
    assert "Enhanced Senses" not in names
    assert "Blood Drain" in names
    assert "Natural Necromancer" in names
    assert "Vampires' Curse" in names
    assert "Pass for Human" in names


def test_a_duplicate_gift_name_is_rejected():
    lines = [
        "#### Blood Gift Descriptions",
        "",
        "**Blademaster** — Reduce Attacks by 1.",
        "",
        "**Blademaster** — A second, distinct entry with the same name.",
        "",
        "### Vampire Careers",
    ]
    with pytest.raises(IngestError, match="Blademaster"):
        extract_gifts(lines)

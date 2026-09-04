"""Direct unit tests for the ``**Name** — description`` disorder-paragraph
splitter, on synthetic fixtures covering the plain case and both nested-
content cases the real corpus carries (a sub-bulleted disorder, and one
whose description is interrupted by an embedded table)."""

from __future__ import annotations

import pytest

from errors import IngestError
from parsers.insanity import extract_disorders


def test_a_plain_disorder_paragraph_is_extracted():
    lines = [
        "#### Insanity Disorders",
        "",
        "**The Beast Within** — The character becomes incapable of feeling guilt.",
        "",
        "**Firebug** — Sets fires he cannot resist.",
        "",
        "#### Curing Insanity",
    ]
    assert extract_disorders(lines) == [
        ("The Beast Within", "The character becomes incapable of feeling guilt."),
        ("Firebug", "Sets fires he cannot resist."),
    ]


def test_nested_sub_bullets_join_the_disorder_in_progress():
    lines = [
        "#### Insanity Disorders",
        "",
        "**The Glorious Corruption** — A progressive disorder:",
        "  - Week 1: a random penalty each day.",
        "  - After 1 week: a permanent penalty.",
        "",
        "#### Curing Insanity",
    ]
    [(name, desc)] = extract_disorders(lines)
    assert name == "The Glorious Corruption"
    assert desc == (
        "A progressive disorder:\n"
        "  - Week 1: a random penalty each day.\n"
        "  - After 1 week: a permanent penalty."
    )


def test_an_embedded_table_and_its_trailing_paragraph_join_the_disorder():
    """Host of Fiends: the disorder's own table interrupts its description,
    and the paragraph after the table is still part of it, not a new entry."""
    lines = [
        "#### Insanity Disorders",
        "",
        "**Host of Fiends** — roll percentile on the table below:",
        "",
        "| % Roll | Result |",
        "|---|---|",
        "| 01-50 | Aspect One |",
        "",
        "Further consequences follow.",
        "",
        "**Knives of Memory** — Each day a test is required.",
        "",
        "#### Curing Insanity",
    ]
    disorders = extract_disorders(lines)
    assert [name for name, _ in disorders] == ["Host of Fiends", "Knives of Memory"]
    host_desc = disorders[0][1]
    assert "roll percentile on the table below:" in host_desc
    assert "| 01-50 | Aspect One |" in host_desc
    assert "Further consequences follow." in host_desc


def test_missing_heading_fails_naming_it():
    with pytest.raises(IngestError, match="Insanity Disorders"):
        extract_disorders(["no heading here"])


def test_the_real_corpus_yields_exactly_twenty_disorders():
    """Against the real committed source -- the count the manifest asserts."""
    from pathlib import Path

    from conftest import REPO_ROOT
    from parsers.insanity import SOURCE_FILE, read_lines

    lines = read_lines(REPO_ROOT / "Sources" / SOURCE_FILE)
    disorders = extract_disorders(lines)
    assert len(disorders) == 20
    assert disorders[0][0] == "The Beast Within"
    assert disorders[-1][0] == "Wheel of Dread and Pleasure"


def test_a_duplicate_disorder_name_is_rejected():
    lines = [
        "#### Insanity Disorders",
        "",
        "**Firebug** — Sets fires he cannot resist.",
        "",
        "**Firebug** — A second, distinct entry with the same name.",
        "",
        "#### Curing Insanity",
    ]
    with pytest.raises(IngestError, match="Firebug"):
        extract_disorders(lines)

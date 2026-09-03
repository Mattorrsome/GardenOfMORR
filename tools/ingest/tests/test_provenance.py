"""Direct unit tests for ``provenance.resolve_book``.

Covers all three real header grammars the survey confirmed (story 2's Code
Map), plus the unresolvable case -- proven here on synthetic fixtures,
independent of any parser, exactly as the story requires.
"""

from __future__ import annotations

from provenance import ResolutionFailure, resolve_book

KNOWN = {"WFRPCore", "OWB", "NDM"}


def lines_of(text: str) -> list[str]:
    return text.splitlines()


# --- grammar 1: bold whole-file header, code in parens ----------------------


def test_bold_whole_file_header_resolves_content_anywhere_below_it():
    text = (
        "**Source: (WFRPCore) WFRP Core book — the entire file.** Chapter VI.\n"
        "\n"
        "## Chapter VI: Combat\n"
        "\n"
        "Some rule text far from the header.\n"
    )
    assert resolve_book(lines_of(text), 5, KNOWN) == "WFRPCore"


# --- grammar 2: bare prose, no bold marker at all, code in parens -----------


def test_bare_prose_header_resolves_via_the_header_scan():
    text = (
        "# Careers List\n"
        "    All these careers are from the WFRP Core book (WFRPCore)\n"
        "\n"
        "## Basic Careers\n"
        "\n"
        "### AGITATOR\n"
    )
    assert resolve_book(lines_of(text), 6, KNOWN) == "WFRPCore"


def test_bare_prose_header_further_than_line_one_still_counts_as_the_header():
    """``Creature Careers.md:10`` -- the header scan reads the first ~15
    lines, not just line 1."""
    lines = ["intro paragraph"] * 9 + ["All these careers are from the WFRP Core book (WFRPCore):"]
    lines += ["### Brute", "some content"]
    assert resolve_book(lines, 12, KNOWN) == "WFRPCore"


# --- grammar 3: per-entry marker, bare code, no parens ----------------------


def test_per_entry_marker_bare_code_resolves_the_entry_below_it():
    text = (
        "# Bestiary\n"
        "\n"
        "### Orc\n"
        "Some stat block prose.\n"
        "**Source:** OWB\n"
        "\n"
        "### Goblin\n"
    )
    assert resolve_book(lines_of(text), 7, KNOWN) == "OWB"


def test_nearest_enclosing_marker_wins_over_a_farther_header():
    """``Equipment.md``'s mixed provenance: an inline marker below the file
    header overrides the header for content below it, but not above it."""
    text = (
        "**Source: (WFRPCore) WFRP Core book** — Chapter V.\n"
        "\n"
        "### Ordinary equipment\n"
        "still WFRPCore\n"
        "\n"
        "### Chaos Armour\n"
        "\n"
        "**Source:** (OWB) Old World Bestiary\n"
        "\n"
        "Worn by particularly powerful Chaos Warriors.\n"
    )
    lines = lines_of(text)
    # Above the inline marker: the header still applies.
    assert resolve_book(lines, 4, KNOWN) == "WFRPCore"
    # At and below the inline marker: the nearer marker wins.
    assert resolve_book(lines, 9, KNOWN) == "OWB"


# --- the unresolvable case ---------------------------------------------------


def test_content_with_no_marker_and_no_header_fails_naming_the_line():
    text = "\n".join(f"line {n}" for n in range(1, 30))
    result = resolve_book(lines_of(text), 25, KNOWN)
    assert isinstance(result, ResolutionFailure)
    assert result.line == 25


def test_a_marker_naming_an_unknown_code_fails_with_no_header_present():
    text = (
        "**Source:** ZZZ\n"
        "\n"
        "content\n"
    )
    result = resolve_book(lines_of(text), 3, KNOWN)
    assert isinstance(result, ResolutionFailure)


def test_a_garbled_marker_fails_hard_even_when_a_valid_header_exists():
    """The marker was found -- it must resolve right there, or the ingest
    fails, never silently falling back to the file's header default. That
    fallback is the historical defect class ingestion.md documents: an
    "(OWD)" typo for OWB."""
    text = (
        "**Source: (WFRPCore) WFRP Core book — the entire file.**\n"
        "\n"
        "### Some Section\n"
        "content\n"
        "**Source:** ZZZ\n"
        "more content below the garbled marker\n"
    )
    result = resolve_book(lines_of(text), 6, KNOWN)
    assert isinstance(result, ResolutionFailure)


# --- the marker regex must not fire on ordinary bold text -------------------


def test_bold_text_starting_with_source_but_no_colon_is_not_a_marker():
    """"**Source material** for this creature is disputed..." must not be
    mistaken for a provenance marker; the file header still applies."""
    text = (
        "**Source: (WFRPCore) WFRP Core book — the entire file.**\n"
        "\n"
        "### Something\n"
        "**Source material** for this creature is disputed among sages.\n"
        "more content\n"
    )
    assert resolve_book(lines_of(text), 5, KNOWN) == "WFRPCore"

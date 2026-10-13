"""``#### Permanent Effects`` (Combat.md) -> ``permanent_injury`` rows (story 30a)."""

from __future__ import annotations

import pytest
from conftest import REPO_ROOT, TODAY, baseline_registry_doc

from errors import IngestError
from parsers.permanent_injury import (
    MAPPING_FILE,
    SOURCE_FILE,
    build,
    extract_injuries,
    load_resolutions,
    read_lines,
)
from registry import SlugRegistry


def _real():
    lines = read_lines(REPO_ROOT / "Sources" / SOURCE_FILE)
    resolutions = load_resolutions(REPO_ROOT / MAPPING_FILE)
    return lines, resolutions


def _rows():
    lines, resolutions = _real()
    registry = SlugRegistry(baseline_registry_doc())
    return build(lines, "WFRPCore", registry, TODAY, resolutions)


def test_the_real_corpus_yields_the_five_printed_injuries_in_source_order():
    rows = _rows()
    assert [r["slug"] for r in rows] == ["lost-hand", "lost-arm", "lost-eye", "lost-foot", "lost-leg"]
    assert [r["name"] for r in rows] == ["Lost Hand", "Lost Arm", "Lost Eye", "Lost Foot", "Lost Leg"]
    assert {r["sourceBook"] for r in rows} == {"WFRPCore"}


def test_lost_arm_drops_the_contradicted_shield_sentence_and_carries_the_rider():
    arm = next(r for r in _rows() if r["slug"] == "lost-arm")
    assert "can still be strapped" not in arm["description"]
    assert arm["description"].startswith("-20% penalty on Skill and Characteristic Tests requiring two hands")
    assert arm["description"].endswith("a shield cannot be strapped to the arm (there is none to strap it to).")
    assert "As Lost Hand" not in arm["description"]


def test_lost_leg_drops_including_dodge_and_ends_with_the_dodge_rider():
    leg = next(r for r in _rows() if r["slug"] == "lost-leg")
    assert "(including Dodge)" not in leg["description"]
    assert leg["description"].startswith("Movement Characteristic permanently halved")
    assert leg["description"].endswith("the character can no longer use the Dodge Skill.")
    assert "As Lost Foot" not in leg["description"]


def test_plain_rows_are_the_printed_text_verbatim():
    by_slug = {r["slug"]: r["description"] for r in _rows()}
    assert by_slug["lost-hand"] == (
        "-20% penalty on Skill and Characteristic Tests requiring two hands; cannot wield two-handed weapons. "
        "A shield can still be strapped to the injured arm."
    )


def test_the_intro_line_is_not_a_row():
    lines, _ = _real()
    names = [name for name, _ in extract_injuries(lines)]
    assert len(names) == 5


def test_a_drifted_pointer_fails_the_ingest():
    lines, resolutions = _real()
    lines = [
        line.replace("**Lost Arm:** As Lost Hand, but", "**Lost Arm:** As Lost Hand, except") for line in lines
    ]
    registry = SlugRegistry(baseline_registry_doc())
    with pytest.raises(IngestError, match="Lost Arm"):
        build(lines, "WFRPCore", registry, TODAY, resolutions)


def test_an_unmapped_pointer_fails_the_ingest():
    lines, resolutions = _real()
    resolutions = {k: v for k, v in resolutions.items() if k != "Lost Leg"}
    registry = SlugRegistry(baseline_registry_doc())
    with pytest.raises(IngestError, match="Lost Leg"):
        build(lines, "WFRPCore", registry, TODAY, resolutions)


def test_missing_heading_fails_naming_the_file():
    with pytest.raises(IngestError, match="Combat.md"):
        extract_injuries(["no heading here"])


def test_a_bullet_count_other_than_five_fails():
    lines = ["#### Permanent Effects", "", "- **Lost Hand:** text.", "", "### Next"]
    with pytest.raises(IngestError, match="Combat.md"):
        extract_injuries(lines)

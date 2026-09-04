"""Direct unit tests for ``Character Rules Summary.md``'s skill parser
(story 5, data-model.md §1.1): the Basic/Advanced type split, the
characteristic word map, the Trade placeholder, and ``isGrouped`` computed
from story 4's real ``skillOptions`` output rather than prose."""

from __future__ import annotations

from pathlib import Path

import pytest
from conftest import REPO_ROOT

from errors import IngestError
from parsers import skill

_LINES = [
    "#### Basic Skills",
    "",
    "**Charm (Fellowship):** Used to manipulate individuals.",
    "",
    "**Row (Strength):** Used to propel rowboats.",
    "",
    "#### Advanced Skills",
    "",
    "**Academic Knowledge (Intelligence):** Represents deep learning.",
    "",
    "**Trade (Varies):** Used to practice a craft or trade.",
    "",
    "### Table 4-1: Test Difficulty",
]


def test_basic_and_advanced_type_comes_from_which_heading_the_entry_sits_under():
    skills = skill.extract_skills(_LINES)
    by_name = {s["name"]: s for s in skills}
    assert by_name["Charm"]["type"] == "Basic"
    assert by_name["Row"]["type"] == "Basic"
    assert by_name["Academic Knowledge"]["type"] == "Advanced"
    assert by_name["Trade"]["type"] == "Advanced"


def test_a_plain_characteristic_word_resolves_to_its_abbreviation():
    assert skill._characteristic("Charm", "Fellowship") == "Fel"
    assert skill._characteristic("Academic Knowledge", "Intelligence") == "Int"


def test_trades_varies_characteristic_takes_the_documented_placeholder():
    """`Trade (Varies)` has no single characteristic -- the row stores the
    documented placeholder, never the literal 'Varies' text and never a
    guess at one specialisation's real value (Boundaries)."""
    assert skill._characteristic("Trade", "Varies") == skill.TRADE_PLACEHOLDER_CHARACTERISTIC
    assert skill.TRADE_PLACEHOLDER_CHARACTERISTIC == "Int"


def test_an_unknown_characteristic_word_fails_naming_it():
    with pytest.raises(IngestError, match="Mystery"):
        skill._characteristic("Some Skill", "Mystery")


def test_missing_heading_fails():
    with pytest.raises(IngestError, match="Basic Skills"):
        skill.extract_skills(["no heading here"])


# --- isGrouped, computed from story 4's real skillOptions -------------------


def test_a_skill_option_with_a_specialisation_marks_its_slug_grouped():
    career_rows = [
        {
            "skillOptions": [
                [{"skillSlug": "academic-knowledge", "specialisation": "History"}],
                [{"skillSlug": "gossip", "specialisation": None}],
            ]
        }
    ]
    grouped = skill.compute_grouped_slugs(career_rows, [])
    assert grouped == {"academic-knowledge"}


def test_creature_career_rows_contribute_to_the_same_set():
    career_rows = [{"skillOptions": [[{"skillSlug": "perception", "specialisation": None}]]}]
    creature_career_rows = [{"skillOptions": [[{"skillSlug": "speak-language", "specialisation": "Reikspiel"}]]}]
    grouped = skill.compute_grouped_slugs(career_rows, creature_career_rows)
    assert grouped == {"speak-language"}


def test_a_skill_never_printed_with_a_specialisation_is_not_grouped():
    career_rows = [{"skillOptions": [[{"skillSlug": "gossip", "specialisation": None}]]}]
    assert skill.compute_grouped_slugs(career_rows, []) == set()


# --- real corpus --------------------------------------------------------


def test_the_real_corpus_yields_exactly_20_basic_and_28_advanced_skills():
    lines = skill.read_lines(REPO_ROOT / "Sources" / skill.SOURCE_FILE)
    raw = skill.extract_skills(lines)
    assert sum(1 for s in raw if s["type"] == "Basic") == 20
    assert sum(1 for s in raw if s["type"] == "Advanced") == 28


def test_the_real_committed_career_data_marks_academic_knowledge_grouped():
    """Acceptance Criteria: every skillSlug story 4 ever linked with a
    non-null specialisation has isGrouped: true -- checked here against the
    real committed career.seed.json/creature_career.seed.json, the same
    ground truth `ingest.py` itself reads."""
    import json

    career_rows = json.loads((REPO_ROOT / "data" / "seed" / "career.seed.json").read_text("utf-8"))["rows"]
    creature_career_rows = json.loads(
        (REPO_ROOT / "data" / "seed" / "creature_career.seed.json").read_text("utf-8")
    )["rows"]
    grouped = skill.compute_grouped_slugs(career_rows, creature_career_rows)
    assert "academic-knowledge" in grouped
    assert "speak-language" in grouped
    assert "trade" in grouped

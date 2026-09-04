"""Direct unit tests for ``Character Rules Summary.md``'s talent parser
(story 5, data-model.md §1.1): the ``**Name**`` / description paragraph
splitter, the six multi-variant expansions, ``HasUnextractedRules``'s
phrase match and its empty-set resolution, and the OWB-trait / NDM-non-trait
split."""

from __future__ import annotations

from conftest import REPO_ROOT

from parsers import talent

_LINES = [
    "### Talent Descriptions",
    "",
    "Descriptions for all of the talents follow, presented in alphabetical order.",
    "",
    "**Acute Hearing**",
    "Your hearing is exceptionally good. You gain a +20% bonus on Perception.",
    "",
    "**Petty Magic**",
    "The most common Petty Magic talents are Arcane, Divine, and Hedge.",
    "",
    "**Frightening**",
    "You cause Fear, as detailed in Chapter 9: The Game Master.",
    "",
    "### Night's Dark Masters (NDM) New Talent",
    "",
    "**Focussed Strike**",
    "Allows you to make aimed strikes with exceptional accuracy.",
    "",
    "### WFRP: Old World Bestiary (OWB) New Talents",
    "",
    "The Old World Bestiary introduces five \"New Talents\" primarily intended for creatures.",
    "",
    "**Daemonic Aura**",
    "Protects Daemons against non-magical weapons.",
    "",
    "**Ethereal**",
    "Allows the creature to pass through solid objects.",
    "",
    "**Scales**",
    "Provides a specified number of Armour Points to all locations.",
    "",
    "**Unstoppable Blows**",
    "Attacks are so powerful they are difficult to parry.",
    "",
    "**Will of Iron**",
    "Grants immunity to fear, terror, the Intimidate skill, and the Unsettling talent.",
]


def test_a_plain_single_row_talent_is_extracted_verbatim():
    rows = talent.extract_talents(_LINES)
    acute = next(r for r in rows if r["name"] == "Acute Hearing")
    assert acute["description"] == "Your hearing is exceptionally good. You gain a +20% bonus on Perception."
    assert acute["sourceBook"] == "WFRPCore"
    assert acute["isTrait"] is False


def test_a_multi_variant_entry_expands_one_row_per_variant_sharing_the_description():
    rows = talent.extract_talents(_LINES)
    petty = [r for r in rows if r["name"].startswith("Petty Magic")]
    assert {r["name"] for r in petty} == {"Petty Magic (Arcane)", "Petty Magic (Divine)", "Petty Magic (Hedge)"}
    descriptions = {r["description"] for r in petty}
    assert descriptions == {"The most common Petty Magic talents are Arcane, Divine, and Hedge."}


def test_ndm_entry_is_not_a_trait():
    rows = talent.extract_talents(_LINES)
    focussed = next(r for r in rows if r["name"] == "Focussed Strike")
    assert focussed["sourceBook"] == "NDM"
    assert focussed["isTrait"] is False


def test_every_owb_entry_is_a_trait():
    rows = talent.extract_talents(_LINES)
    owb = [r for r in rows if r["sourceBook"] == "OWB"]
    assert {r["name"] for r in owb} == talent.OWB_TRAITS
    assert all(r["isTrait"] for r in owb)


def test_has_unextracted_rules_phrase_match():
    assert talent._has_unextracted_rules("You cause Fear, as detailed in Chapter 9: The Game Master.") is False
    assert talent._has_unextracted_rules("You are immune to fear. See Chapter 9 for more information.") is False
    assert talent._has_unextracted_rules("Not applicable here at all.") is False


def test_a_still_open_chapter_would_flag_the_talent():
    """The mechanism is generic, not a Frightening/Terrifying allowlist --
    proven against a chapter this corpus has NOT closed."""
    assert talent._has_unextracted_rules("You do a thing, as detailed in Chapter 12: Nonsense.") is True


# --- real corpus --------------------------------------------------------


def test_the_real_corpus_yields_126_talent_rows_across_the_three_books():
    """Story 6: NDM gains a second row -- `Focussed Strike` (story 5) plus
    `Lesser Magic (Shadowblood)`, the ninth Lesser Magic variant `Magic.md`'s
    NDM tail proves (Boundaries)."""
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    rows = talent.extract_talents(lines)
    from collections import Counter

    counts = Counter(r["sourceBook"] for r in rows)
    assert counts == {"WFRPCore": 119, "NDM": 2, "OWB": 5}


def test_shadowblood_is_the_ninth_lesser_magic_variant_and_is_ndm_sourced():
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    rows = talent.extract_talents(lines)
    shadowblood = next(r for r in rows if r["name"] == "Lesser Magic (Shadowblood)")
    assert shadowblood["sourceBook"] == "NDM"
    assert shadowblood["isTrait"] is False
    # Shares the catalog entry's description verbatim, same as every other variant.
    other_variant = next(r for r in rows if r["name"] == "Lesser Magic (Move)")
    assert shadowblood["description"] == other_variant["description"]


def test_the_six_multi_variant_entries_expand_to_the_spec_verified_counts():
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    rows = talent.extract_talents(lines)
    expected_counts = {
        "Arcane Lore": 8,
        "Dark Lore": 2,
        "Divine Lore": 9,
        "Lesser Magic": 9,  # story 6: Shadowblood added
        "Petty Magic": 3,
        "Specialist Weapon Group": 12,
    }
    for base, expected in expected_counts.items():
        names = [r["name"] for r in rows if r["name"].startswith(f"{base} (")]
        assert len(names) == expected, f"{base}: expected {expected} variants, got {len(names)}: {names}"


def test_frightening_and_terrifying_resolve_to_false_because_chapter_9_is_closed():
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    rows = talent.extract_talents(lines)
    by_name = {r["name"]: r for r in rows}
    for name in ("Frightening", "Terrifying"):
        assert talent._has_unextracted_rules(by_name[name]["description"]) is False
    # And Fearless, which mentions Chapter 9 without "as detailed in", never matches at all.
    assert talent._has_unextracted_rules(by_name["Fearless"]["description"]) is False


def test_no_real_talent_row_has_unextracted_rules_set():
    """Acceptance Criteria: the resolved set is empty -- asserted explicitly,
    the same check `ingest.py`'s post-parse block runs."""
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from registry import SlugRegistry

    doc = {"precedence": {"WFRPCore": 0, "OWB": 10, "NDM": 20}, "assignments": [], "tombstones": []}
    registry = SlugRegistry(doc)
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    rows = talent.build(lines, registry, "2026-01-01")
    flagged = [r["name"] for r in rows if r["hasUnextractedRules"]]
    assert flagged == []

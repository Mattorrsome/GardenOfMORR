"""``Character Rules Summary.md``'s ``### Talent Descriptions`` /
``### Night's Dark Masters (NDM) New Talent`` / ``### WFRP: Old World
Bestiary (OWB) New Talents`` parser (story 5, data-model.md §1.1).

A talent entry is ``**Name**`` alone on its own line, then a blank-line-
terminated description paragraph (never the ``**Name** — description``
grammar ``insanity.py``/``weapon_quality`` use, and never the
insanity/em-dash split) -- the same "one rule handles a nested continuation
line too" shape ``insanity.py`` already proved.

Six catalog entries are not one talent but many (Boundaries, Design Notes):
each hand-verified against its own "the most common ... are: ..." sentence,
never derived from a shared regex or reached into ``Magic.md``. Every
variant shares the catalog entry's description verbatim.

``sourceBook`` is NOT resolved via ``provenance.resolve_book`` here: this
file's own header (line 1) names WFRPCore as the whole-file default "except
where a section is explicitly marked otherwise", but the NDM/OWB talent
additions carry no nearer ``**Source:**`` marker of their own -- resolving
against the header alone would silently misattribute all six of them as
WFRPCore. The three sections are structurally disjoint (heading-delimited),
so the book is read directly off which of the three headings a talent's
entry falls under, the same posture as the OWB-trait/multi-variant lists.
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from registry import Ask, SlugRegistry
from parsers.bonus_table import TEST_BONUSES
from parsers.career_data_tables import PROFILE_BONUSES

FAMILY = "talent"
SOURCE_FILE = "Character Rules Summary.md"

_TALENT_DESCRIPTIONS_HEADING = "### Talent Descriptions"
_NDM_HEADING = "### Night's Dark Masters (NDM) New Talent"
_OWB_HEADING = "### WFRP: Old World Bestiary (OWB) New Talents"

_ENTRY_START = re.compile(r"^\*\*([^*]+)\*\*\s*$")

_VARIOUS_SUFFIX = " (Various)"

# name -> the variant list from that entry's own "the most common ... are:
# ..." sentence, hand-verified against Character Rules Summary.md
# (Boundaries) -- never re-derived generically, never reached into Magic.md.
MULTI_VARIANT: dict[str, list[str]] = {
    "Arcane Lore": ["Beasts", "Death", "Fire", "the Heavens", "Life", "Light", "Metal", "Shadow"],
    "Dark Lore": ["Chaos", "Necromancy"],
    "Divine Lore": [
        "Manann", "Morr", "Myrmidia", "Ranald", "Sigmar", "Shallya", "Taal/Rhya", "Ulric", "Verena",
    ],
    "Lesser Magic": [
        "Aethyric Armour", "Blessed Weapon", "Dispel", "Magic Alarm", "Magic Lock", "Move", "Silence", "Skywalk",
        "Shadowblood",  # story 6: Magic.md's NDM tail (`### New Lesser Spell: Shadowblood`) proves a real 9th
        # variant story 5's own Character Rules Summary.md-only list couldn't have found (Design Notes).
    ],
    "Petty Magic": ["Arcane", "Divine", "Hedge"],
    "Specialist Weapon Group": [
        "Cavalry", "Crossbow", "Engineer", "Entangling", "Fencing", "Flail",
        "Gunpowder", "Longbow", "Parrying", "Sling", "Throwing", "Two-handed",
    ],
}

# A multi-variant entry's variants all default to the catalog entry's own
# book (WFRPCore for every entry in this batch) -- except Shadowblood, whose
# OWN book is NDM (Magic.md's NDM tail), even though it shares the WFRPCore
# "Lesser Magic" catalog entry's description like every other variant (story
# 6's one addition to this dict; see MULTI_VARIANT above).
MULTI_VARIANT_SOURCE_OVERRIDE: dict[tuple[str, str], str] = {
    ("Lesser Magic", "Shadowblood"): "NDM",
}

# The five OWB new talents -- "all new talents introduced in Old World
# Bestiary are traits" (Vampire Rules.md, data-model.md §1.1). NDM's one
# addition, Focussed Strike, carries no such blanket rule.
OWB_TRAITS = {"Daemonic Aura", "Ethereal", "Scales", "Unstoppable Blows", "Will of Iron"}

# Set by exact phrase match. Chapter 9 is closed -- `Fear, Terror and
# Insanity.md` (story 3) already ingested its content as the `insanity`
# family -- so this phrase never actually leaves a talent flagged; the
# closed-chapter set is what "clears" the flag, not a per-talent allowlist
# of Frightening/Terrifying by name (Boundaries).
_UNEXTRACTED_CHAPTER = re.compile(r"as detailed in Chapter (\d+)")
_CLOSED_CHAPTERS = {9}


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def _find_heading(lines: list[str], heading: str) -> int:
    for i, line in enumerate(lines):
        if line.strip() == heading:
            return i
    raise IngestError(f"heading {heading!r} not found")


def _extract_entries(lines: list[str], start: int, end: int, heading: str) -> list[tuple[str, str]]:
    """(name, description) pairs within one heading section [start, end).
    A prose line before the first ``**Name**`` entry (both
    ``### Talent Descriptions`` and ``### WFRP: Old World Bestiary (OWB)
    New Talents`` open with one) is silently skipped, not an error --
    unlike ``insanity.py``'s stricter grammar, this section is known to
    carry section-level prose."""
    entries: list[tuple[str, list[str]]] = []
    for line in lines[start:end]:
        if not line.strip():
            continue
        m = _ENTRY_START.match(line)
        if m:
            entries.append((m.group(1).strip(), []))
        elif entries:
            entries[-1][1].append(line.rstrip())
        # else: section-level prose before the first entry -- skipped.
    if not entries:
        raise IngestError(f"no talent entries found under {heading!r}")
    return [(name, "\n".join(desc_lines)) for name, desc_lines in entries]


def _base_name(name: str) -> str:
    """Strip a literal ``(Various)`` suffix -- only ``Specialist Weapon
    Group (Various)`` carries one in its own entry heading; every other
    multi-variant entry's heading is already the bare name."""
    if name.endswith(_VARIOUS_SUFFIX):
        return name[: -len(_VARIOUS_SUFFIX)]
    return name


def _has_unextracted_rules(description: str) -> bool:
    m = _UNEXTRACTED_CHAPTER.search(description)
    if not m:
        return False
    return int(m.group(1)) not in _CLOSED_CHAPTERS


def extract_talents(lines: list[str]) -> list[dict]:
    """One dict per talent ROW (multi-variant entries already expanded),
    in source order: ``name``, ``description``, ``sourceBook``, ``isTrait``."""
    desc_start = _find_heading(lines, _TALENT_DESCRIPTIONS_HEADING) + 1
    ndm_start = _find_heading(lines, _NDM_HEADING)
    owb_start = _find_heading(lines, _OWB_HEADING)
    if not (desc_start <= ndm_start < owb_start):
        raise IngestError(
            f"expected {_TALENT_DESCRIPTIONS_HEADING!r} then {_NDM_HEADING!r} then {_OWB_HEADING!r} in source order"
        )

    main_entries = _extract_entries(lines, desc_start, ndm_start, _TALENT_DESCRIPTIONS_HEADING)
    ndm_entries = _extract_entries(lines, ndm_start + 1, owb_start, _NDM_HEADING)
    owb_entries = _extract_entries(lines, owb_start + 1, len(lines), _OWB_HEADING)

    rows: list[dict] = []
    for name, description in main_entries:
        base = _base_name(name)
        variants = MULTI_VARIANT.get(base)
        if variants is None:
            rows.append({"name": name, "description": description, "sourceBook": "WFRPCore", "isTrait": False})
        else:
            for variant in variants:
                source = MULTI_VARIANT_SOURCE_OVERRIDE.get((base, variant), "WFRPCore")
                rows.append(
                    {
                        "name": f"{base} ({variant})",
                        "description": description,
                        "sourceBook": source,
                        "isTrait": False,
                    }
                )

    for name, description in ndm_entries:
        rows.append({"name": name, "description": description, "sourceBook": "NDM", "isTrait": False})

    owb_names_seen = set()
    for name, description in owb_entries:
        owb_names_seen.add(name)
        rows.append(
            {"name": name, "description": description, "sourceBook": "OWB", "isTrait": name in OWB_TRAITS}
        )
    missing_traits = OWB_TRAITS - owb_names_seen
    if missing_traits:
        raise IngestError(f"expected OWB trait(s) not found under {_OWB_HEADING!r}: {sorted(missing_traits)}")

    return rows


def build(lines: list[str], registry: SlugRegistry, issued: str) -> list[dict]:
    raw = extract_talents(lines)
    asks = [
        Ask(family=FAMILY, book=t["sourceBook"], name=t["name"], candidate_slug=slugify(t["name"])) for t in raw
    ]
    slugs = registry.assign_all(asks, issued)

    rows = []
    for t, slug in zip(raw, slugs):
        rows.append(
            {
                "slug": slug,
                "name": t["name"],
                "description": t["description"],
                "maxTimes": None,  # verified: no talent in this batch prints a cap (Boundaries)
                "isTrait": t["isTrait"],
                "hasUnextractedRules": _has_unextracted_rules(t["description"]),
                "sourceBook": t["sourceBook"],
                "testBonuses": TEST_BONUSES.get(slug, []),
                "startingProfileBonus": PROFILE_BONUSES.get(slug, []),
            }
        )
    return rows

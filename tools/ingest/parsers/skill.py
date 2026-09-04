"""``Character Rules Summary.md``'s ``#### Basic Skills`` / ``#### Advanced
Skills`` parser (story 5, data-model.md §1.1).

Each entry is a one-line ``**Name (Characteristic):** description``
paragraph -- ``type`` comes from which of the two headings the entry sits
under, never from the separate name-only Table 4-2/4-3 (Code Map).

``Trade (Varies)`` is the one skill with no single characteristic: the real
per-specialisation value (Gunsmith=Ag, Smith=S, Apothecary=Int, ...) has no
field to live in on ``Skill`` (one row, one characteristic), so this row
takes a documented placeholder and the real mapping is hand-authored at
``data/mappings/trade_characteristics.json`` (Boundaries).

``isGrouped`` is never derived from prose here -- ``compute_grouped_slugs``
reads the ``skillOptions`` story 4's ``career``/``creature_career`` rows
already carry in this same run (real usage across 122 careers), not a
phrase match (Design Notes).
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from registry import Ask, SlugRegistry

FAMILY = "skill"
SOURCE_FILE = "Character Rules Summary.md"

_BASIC_HEADING = "#### Basic Skills"
_ADVANCED_HEADING = "#### Advanced Skills"
_END_HEADING = "### Table 4-1: Test Difficulty"
_ENTRY = re.compile(r"^\*\*([^*(]+) \(([^)]+)\):\*\*\s*(.*)$")

# Full characteristic word (as printed in a skill's own `(Characteristic)`
# parenthetical) -> the primaryCharacteristic abbreviation the schema wants.
_CHARACTERISTIC_WORDS = {
    "Weapon Skill": "WS",
    "Ballistic Skill": "BS",
    "Strength": "S",
    "Toughness": "T",
    "Agility": "Ag",
    "Intelligence": "Int",
    "Will Power": "WP",
    "Fellowship": "Fel",
}

TRADE_NAME = "Trade"
# Documented placeholder (Boundaries) -- Trade's real per-specialisation
# characteristic lives in data/mappings/trade_characteristics.json, never
# here. "Int" is the plurality value among the seven printed trades.
TRADE_PLACEHOLDER_CHARACTERISTIC = "Int"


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


def extract_skills(lines: list[str]) -> list[dict]:
    """One dict per skill, in source order: ``name``, ``characteristic_text``
    (the parenthetical exactly as printed -- ``characteristic`` resolution
    happens in ``build``), ``type`` and ``description``."""
    basic_idx = _find_heading(lines, _BASIC_HEADING)
    advanced_idx = _find_heading(lines, _ADVANCED_HEADING)
    end_idx = _find_heading(lines, _END_HEADING)
    if not (basic_idx < advanced_idx < end_idx):
        raise IngestError(
            f"expected {_BASIC_HEADING!r} < {_ADVANCED_HEADING!r} < {_END_HEADING!r} in source order"
        )

    skills = []
    for i in range(basic_idx + 1, end_idx):
        m = _ENTRY.match(lines[i])
        if not m:
            continue
        name, char_text, description = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
        skills.append(
            {
                "name": name,
                "characteristic_text": char_text,
                "type": "Basic" if i < advanced_idx else "Advanced",
                "description": description,
            }
        )
    if not skills:
        raise IngestError(f"no skill entries found between {_BASIC_HEADING!r} and {_END_HEADING!r}")
    return skills


def _characteristic(name: str, text: str) -> str:
    if name == TRADE_NAME:
        return TRADE_PLACEHOLDER_CHARACTERISTIC
    char = _CHARACTERISTIC_WORDS.get(text)
    if char is None:
        raise IngestError(f"{name}: unknown characteristic {text!r}")
    return char


def compute_grouped_slugs(career_rows: list[dict], creature_career_rows: list[dict]) -> set[str]:
    """Every ``skillSlug`` that appears in any ``skillOptions`` entry of
    either family's rows with a non-null ``specialisation`` -- real corpus
    usage, not a prose-pattern guess (Boundaries, Design Notes)."""
    grouped: set[str] = set()
    for rows in (career_rows, creature_career_rows):
        for row in rows:
            for group in row["skillOptions"]:
                for option in group:
                    if option["specialisation"] is not None:
                        grouped.add(option["skillSlug"])
    return grouped


def build(
    lines: list[str], book: str, registry: SlugRegistry, issued: str, grouped_slugs: set[str]
) -> list[dict]:
    raw = extract_skills(lines)
    asks = [Ask(family=FAMILY, book=book, name=s["name"], candidate_slug=slugify(s["name"])) for s in raw]
    slugs = registry.assign_all(asks, issued)

    rows = []
    for s, slug in zip(raw, slugs):
        rows.append(
            {
                "slug": slug,
                "name": s["name"],
                "characteristic": _characteristic(s["name"], s["characteristic_text"]),
                "type": s["type"],
                "description": s["description"],
                "isGrouped": slug in grouped_slugs,
                "sourceBook": book,
            }
        )
    return rows

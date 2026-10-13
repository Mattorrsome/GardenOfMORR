"""The `- **Name:** text` bullet splitter for Combat.md's
``#### Permanent Effects`` -- the five printed injuries (story 30a,
data-model.md §1.8).

Lost Arm and Lost Leg print a pointer ("As Lost Hand, but ..."); their
descriptions come from ``data/mappings/permanent_injury_resolutions.json``,
which records the printed pointer alongside the resolved text. The pointer
read here must equal the map's, so a source edit can't silently desync them.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from registry import Ask, SlugRegistry

FAMILY = "permanent_injury"
SOURCE_FILE = "Combat.md"
MAPPING_FILE = Path("data") / "mappings" / "permanent_injury_resolutions.json"

_HEADING = "#### Permanent Effects"
_HEADING_LEVEL = re.compile(r"^#{1,6}\s")
_ENTRY = re.compile(r"^- \*\*([^*:]+):\*\*\s*(.+)$")
_POINTER = re.compile(r"^As [^,]+, but ")
_EXPECTED = 5


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def load_resolutions(path: Path) -> dict[str, dict]:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise IngestError(f"{path}: could not read resolution map: {exc}") from exc
    return {row["name"]: row for row in doc["rows"]}


def extract_injuries(lines: list[str]) -> list[tuple[str, str]]:
    """(name, printed text) per bullet under the heading, source order. The
    intro paragraph isn't a bullet, so it's skipped."""
    start = next((i + 1 for i, line in enumerate(lines) if line.strip() == _HEADING), None)
    if start is None:
        raise IngestError(f"{SOURCE_FILE}: heading {_HEADING!r} not found")

    injuries = []
    for line in lines[start:]:
        if _HEADING_LEVEL.match(line):
            break
        m = _ENTRY.match(line.strip())
        if m:
            injuries.append((m.group(1).strip(), m.group(2).strip()))

    if len(injuries) != _EXPECTED:
        raise IngestError(
            f"{SOURCE_FILE}: expected {_EXPECTED} injuries under {_HEADING!r}, got {len(injuries)}"
        )
    return injuries


def build(
    lines: list[str], book: str, registry: SlugRegistry, issued: str, resolutions: dict[str, dict]
) -> list[dict]:
    injuries = []
    for name, text in extract_injuries(lines):
        if _POINTER.match(text) or name in resolutions:
            entry = resolutions.get(name)
            if entry is None:
                raise IngestError(f"{SOURCE_FILE}: {name!r} prints a pointer with no resolution: {text!r}")
            if entry["pointer"] != text:
                raise IngestError(
                    f"{SOURCE_FILE}: {name!r} pointer drifted from {MAPPING_FILE.as_posix()}: "
                    f"printed {text!r}, mapped {entry['pointer']!r}"
                )
            text = entry["description"]
        injuries.append((name, text))

    asks = [Ask(family=FAMILY, book=book, name=name, candidate_slug=slugify(name)) for name, _ in injuries]
    slugs = registry.assign_all(asks, issued)
    return [
        {"slug": slug, "name": name, "description": desc, "sourceBook": book}
        for (name, desc), slug in zip(injuries, slugs)
    ]

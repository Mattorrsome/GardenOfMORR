"""Critical-effect text: Tables 6-4..6-7 (Combat.md) plus AP-7 (wing,
Monster Optional Hit Location Tables.md), story 26, data-model.md §1.8.

Keyed by ``(location, effectNumber)``, never by slug -- the schema's own
``$comment`` -- so this module never touches the slug registry. Text is the
cell as printed (bold markup kept, the same verbatim convention ``insanity``
and ``spell`` follow). ``isPermanent`` is the printed "permanent(ly)" wording:
the six core effects that end in a lost hand/arm/foot/leg/eye or paralysis.
"""

from __future__ import annotations

import re
from pathlib import Path

from errors import IngestError
from parsers.random_table import find_heading_less_table
from pipe_tables import extract_pipe_table

FAMILY = "critical_effect"

COMBAT_FILE = "Combat.md"
WING_FILE = "Monster Optional Hit Location Tables.md"

_TABLES = [
    (COMBAT_FILE, "Table 6-4: Critical Effects—Arm", "Arm", "WFRPCore"),
    (COMBAT_FILE, "Table 6-5: Critical Effects—Leg", "Leg", "WFRPCore"),
    (COMBAT_FILE, "Table 6-6: Critical Effects—Head", "Head", "WFRPCore"),
    (COMBAT_FILE, "Table 6-7: Critical Effects—Body", "Body", "WFRPCore"),
    (WING_FILE, "Table AP-7: Critical Effects—Wing", "Wing", "OWB"),
]

# "As result #6, but ..." -- a pointer at another entry, which the schema forbids ("resolved --
# never a pointer"), and the book prints no resolved text to replace it with. AP-7 #7/#8 are the
# only two in the corpus; they are withheld rather than composed by hand (story 26 conflict,
# reported to the human). Any OTHER pointer, or either of these losing its pointer, fails the
# ingest so the list can never drift silently.
_POINTER = re.compile(r"\bAs result #\d+")
_WITHHELD_POINTERS = {("Wing", 7), ("Wing", 8)}


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def build_table(rows: list[list[str]], location: str, book: str) -> list[dict]:
    """One location's ``| d10 Roll | Effect |`` table -> rows. Every effect
    number 1..10 must be printed exactly once."""
    if len(rows[0]) != 2:
        raise IngestError(f"{location}: expected a 2-column effect table, got header {rows[0]!r}")

    numbers = []
    out = []
    for number_cell, text in rows[1:]:
        try:
            number = int(number_cell)
        except ValueError as exc:
            raise IngestError(f"{location}: {number_cell!r} is not an effect number") from exc
        numbers.append(number)

        key = (location, number)
        has_pointer = bool(_POINTER.search(text))
        if has_pointer and key not in _WITHHELD_POINTERS:
            raise IngestError(f"{location} #{number}: unresolved pointer in effect text: {text!r}")
        if key in _WITHHELD_POINTERS:
            if not has_pointer:
                raise IngestError(f"{location} #{number}: no longer a pointer -- stop withholding it")
            continue

        out.append({
            "location": location,
            "effectNumber": number,
            "text": text,
            "isPermanent": "permanent" in text.lower(),
            "sourceBook": book,
        })

    if sorted(numbers) != list(range(1, 11)):
        raise IngestError(f"{location}: expected effect numbers 1..10 exactly once, got {numbers}")
    return out


def build_rows(sources_dir: Path) -> list[dict]:
    rows: list[dict] = []
    for source_file, anchor, location, book in _TABLES:
        lines = read_lines(sources_dir / source_file)
        rows.extend(build_table(extract_pipe_table(lines, find_heading_less_table(lines, anchor)), location, book))
    return rows

"""Critical-effect text: Tables 6-4..6-7 (Combat.md) plus AP-7 (wing,
Monster Optional Hit Location Tables.md), story 26, data-model.md §1.8.

Keyed by ``(location, effectNumber)``, never by slug -- the schema's own
``$comment`` -- so this module never touches the slug registry. Text is the
cell as printed (bold markup kept, the same verbatim convention ``insanity``
and ``spell`` follow). ``isPermanent`` is an UNCONDITIONAL "permanent(ly)" loss:
only AP-7 Wing #8 today. The six core effects (lost hand/arm/foot/leg/eye,
paralysis) and Wing #7 make the loss conditional on a failed Toughness Test
("Test ... or he loses X permanently"); that is the GM's call, so they are
false (Matthew, 2026-10-02).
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

# "**Heading.** As result #6, but <rider>" -- AP-7 #7/#8 print a pointer at #6, which the schema
# forbids ("resolved -- never a pointer"). Resolved deterministically (decided 2026-10-02): the
# row's own bold heading, then #6's full text verbatim, then the rider as printed. Only a pointer
# at #6 in exactly that shape is composed; any other pointer fails the ingest.
_POINTER = re.compile(r"\bAs result #\d+")
_COMPOSABLE = re.compile(r"^(\*\*[^*]+\*\*) As result #6, but (.+)$")
# "Test ... or ... permanent" inside one sentence: the loss only follows a failed test.
_CONDITIONAL_LOSS = re.compile(r"\bTest\b[^.]*\bor\b[^.]*permanent", re.IGNORECASE)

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

    texts: dict[int, str] = {}
    numbers = []
    for number_cell, text in rows[1:]:
        try:
            number = int(number_cell)
        except ValueError as exc:
            raise IngestError(f"{location}: {number_cell!r} is not an effect number") from exc
        numbers.append(number)
        texts[number] = text

    if sorted(numbers) != list(range(1, 11)):
        raise IngestError(f"{location}: expected effect numbers 1..10 exactly once, got {numbers}")

    out = []
    for number in numbers:
        text = texts[number]
        if _POINTER.search(text):
            composable = _COMPOSABLE.match(text)
            if composable is None or _POINTER.search(texts[6]):
                raise IngestError(f"{location} #{number}: unresolvable pointer in effect text: {text!r}")
            text = f"{composable.group(1)} {texts[6]} {composable.group(2)}"

        out.append({
            "location": location,
            "effectNumber": number,
            "text": text,
            "isPermanent": "permanent" in text.lower() and not _CONDITIONAL_LOSS.search(text),
            "sourceBook": book,
        })
    return out

def build_rows(sources_dir: Path) -> list[dict]:
    rows: list[dict] = []
    for source_file, anchor, location, book in _TABLES:
        lines = read_lines(sources_dir / source_file)
        rows.extend(build_table(extract_pipe_table(lines, find_heading_less_table(lines, anchor)), location, book))
    return rows

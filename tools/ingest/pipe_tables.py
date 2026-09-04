"""Generic markdown pipe-table extraction (story 3).

One reader shared by every random-table shape builder in
``parsers/random_table.py``: a plain percentile table, a paired-column
table, a roll x column grid, and a label lookup are all, at the text level,
the same grammar -- a header row, a separator row, then data rows.
"""

from __future__ import annotations

import re

from errors import IngestError

_SEPARATOR_CELL = re.compile(r"^:?-+:?$")


def _is_row(line: str) -> bool:
    return line.strip().startswith("|")


def _split_row(line: str) -> list[str]:
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [cell.strip() for cell in s.split("|")]


def _is_separator(cells: list[str]) -> bool:
    return bool(cells) and all(_SEPARATOR_CELL.match(c) for c in cells)


def extract_pipe_table(lines: list[str], start_idx: int) -> list[list[str]]:
    """Read a markdown pipe table whose header row is ``lines[start_idx]``
    (0-based). Returns every row -- header included, separator excluded --
    as a list of trimmed cell strings. Stops at the first line that is not
    a pipe-table row.
    """
    if start_idx >= len(lines) or not _is_row(lines[start_idx]):
        raise IngestError(f"line {start_idx + 1} is not a pipe-table header row")

    header = _split_row(lines[start_idx])
    sep_idx = start_idx + 1
    if sep_idx >= len(lines) or not _is_row(lines[sep_idx]) or not _is_separator(_split_row(lines[sep_idx])):
        raise IngestError(f"line {sep_idx + 1} is not a pipe-table separator row")

    rows = [header]
    i = sep_idx + 1
    while i < len(lines) and _is_row(lines[i]):
        cells = _split_row(lines[i])
        if len(cells) != len(header):
            raise IngestError(
                f"line {i + 1} has {len(cells)} cell(s), expected {len(header)} to match "
                f"the header at line {start_idx + 1}: {lines[i]!r}"
            )
        rows.append(cells)
        i += 1
    return rows

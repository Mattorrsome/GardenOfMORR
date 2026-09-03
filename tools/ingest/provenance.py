"""Book attribution resolution (ingestion.md §2.14, story 2's Always block).

Resolution order, strict: nearest enclosing ``**Source:**`` marker (searching
**above** the content, never merely present anywhere in the file) -> the file
header (the first ~15 lines) -> fail.

The corpus prints the book code in one of two shapes, tried in that order
wherever a marker or header line is found:

1. ``(CODE)`` in parens -- the whole-file header (``Combat.md:1``), the bare
   prose header with no bold marker at all (``Careers List Core.md:2``), and
   ``Equipment.md``'s two inline markers (``:979``, ``:993``).
2. A bare ``CODE`` directly after ``**Source:**`` -- the per-entry markers in
   ``Bestiary Creature Descriptions.md``, ``Common NPCs.md``,
   ``Common Animals.md`` and ``Mounts.md``.

A header is not a separate grammar from a marker: a whole-file header (
``**Source: (WFRPCore) ... **``) matches the same "starts a marker" test a
per-entry ``**Source:**`` line does, so scanning backward for the nearest
marker line already finds it when nothing closer exists -- which is exactly
what "nearest enclosing, not merely present" requires for ``Equipment.md``'s
mixed-provenance sections. The separate header scan over the first ~15 lines
exists only for the bare-prose grammar, which carries no marker at all.

A marker that is *found* but names no known code is a hard failure right
there -- it must never silently fall back to the header default. That fallback
is exactly the historical defect class ingestion.md documents (an "(OWD)"
typo for OWB): the strict order is marker -> header -> fail, and a marker
that fails to resolve is not the same as no marker being present.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

HEADER_SCAN_LINES = 15

_MARKER = re.compile(r"\*\*Source:")
_PAREN_CODE = re.compile(r"\(([A-Za-z][A-Za-z0-9]*)\)")
_BARE_CODE_AFTER_MARKER = re.compile(r"\*\*Source:\*\*\s*([A-Za-z][A-Za-z0-9]*)\b")


@dataclass(frozen=True)
class ResolutionFailure:
    """Content with no resolvable book. Carries enough to name the line;
    the caller (which opened the file) names it alongside its own filename."""

    line: int
    reason: str

    def __str__(self) -> str:  # pragma: no cover - trivial
        return f"line {self.line}: {self.reason}"


def _extract_code(line: str, known_codes) -> str | None:
    """Try shape 1 (parens) then shape 2 (bare code after the marker)."""
    m = _PAREN_CODE.search(line)
    if m and m.group(1) in known_codes:
        return m.group(1)
    m = _BARE_CODE_AFTER_MARKER.search(line)
    if m and m.group(1) in known_codes:
        return m.group(1)
    return None


def resolve_book(lines: list[str], line_no: int, known_codes) -> str | ResolutionFailure:
    """Resolve the book attributing the content at ``line_no`` (1-indexed).

    ``lines`` is the whole file, one entry per line, no trailing newline
    required. ``known_codes`` is the set of book codes this run knows about
    (a mismatch a known code is one form of unresolvable content).
    """
    known_codes = set(known_codes)

    # Step 1: nearest enclosing marker, scanning upward from the content. A
    # marker that is found but names no known code fails right here -- it
    # must not fall through to the header default (see the module docstring).
    start = min(line_no, len(lines))
    for ln in range(start, 0, -1):
        line = lines[ln - 1]
        if _MARKER.search(line):
            code = _extract_code(line, known_codes)
            if code is not None:
                return code
            return ResolutionFailure(
                line=line_no,
                reason=f"line {ln} carries a **Source:** marker naming no known book "
                f"({line.strip()!r}) -- a marker must resolve, or the ingest fails here",
            )

    # Step 2: the file header, scanned independent of any marker syntax --
    # this is the only step that reaches the bare-prose grammar.
    for line in lines[:HEADER_SCAN_LINES]:
        code = _extract_code(line, known_codes)
        if code is not None:
            return code

    return ResolutionFailure(
        line=line_no,
        reason="no resolvable book -- no enclosing **Source:** marker and no "
        f"header in the first {HEADER_SCAN_LINES} lines",
    )

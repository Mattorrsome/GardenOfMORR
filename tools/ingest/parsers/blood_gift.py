"""The `**Name** — description` gift-paragraph splitter, 49 rows under
`#### Blood Gift Descriptions` (Vampire Rules.md, data-model.md §1.5's
`special_rule`-shaped family, spec-ndm-blood-gift-ingest.md).

Table 7-4's `resultRef` points at these rows -- the same reason
`insanity.build` exists for `WFRPCore:9-1` -- so ``build`` also returns a
name -> slug map for ``parsers.random_table.build_grid`` to consume.
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from registry import Ask, SlugRegistry

FAMILY = "blood_gift"
SOURCE_FILE = "Vampire Rules.md"

_HEADING = "#### Blood Gift Descriptions"
# Unlike insanity.py's identical-looking terminator, this one is capped at
# the block's own heading level (####, 4) rather than matching any heading
# 1-6: Table 7-5 (`##### Table 7-5: Summoned Creatures`, level 5) is a real
# markdown heading nested INSIDE Summon Ghouls/Vermin/Wolves's own
# descriptions ("Roll 1d10 on Table 7-5"), not a sibling section -- a blanket
# terminator would stop extraction there and lose the 11 entries after it.
# Insanity Disorders' own embedded table (Host of Fiends) has no heading at
# all, so insanity.py never had to distinguish the two cases.
_HEADING_LEVEL = re.compile(r"^#{1,4}\s")
_ENTRY_START = re.compile(r"^\*\*([^*]+)\*\*\s*—\s*(.*)$")
_BOLD = re.compile(r"\*\*(.+?)\*\*")


def _strip_bold(text: str) -> str:
    """Unlike Fear, Terror and Insanity.md (insanity.py's source) or the
    Bestiary's special-rule prose, Vampire Rules.md bolds nearly every
    mechanical clause. special_rule/insanity text is plain prose with no
    markdown by the time it reaches the UI's disclosure body -- this closes
    the same gap for blood_gift.text rather than shipping literal `**`
    asterisks to AD-12's stat-block renderer. Only `**bold**` is stripped;
    single `*` (the `\\*` footnote markers, e.g. Bat Form's "Use your own
    characteristics instead") is left alone -- those are not emphasis."""
    return _BOLD.sub(r"\1", text)


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def extract_gifts(lines: list[str]) -> list[tuple[str, str]]:
    """(name, text) pairs, in source order. A non-blank line that doesn't
    start a new gift -- a nested sub-bullet, an embedded stat-block table
    (Bat Form, Familiar Form) and its trailing prose, or an annotated
    sub-trait line that doesn't match the `**Name** — ` shape at all
    (Enhanced Senses, `*(sub-trait of Bat Form)*` breaks the regex before the
    em dash) -- is appended to the gift in progress verbatim, one rule
    handling all three rather than special-casing each."""
    start = None
    for i, line in enumerate(lines):
        if line.strip() == _HEADING:
            start = i + 1
            break
    if start is None:
        raise IngestError(f"heading {_HEADING!r} not found")

    gifts: list[tuple[str, list[str]]] = []
    for line in lines[start:]:
        if _HEADING_LEVEL.match(line):
            break
        if not line.strip():
            continue
        m = _ENTRY_START.match(line)
        if m:
            gifts.append((m.group(1).strip(), [m.group(2).strip()]))
        elif gifts:
            gifts[-1][1].append(line.rstrip())
        else:
            raise IngestError(f"content before the first gift entry: {line!r}")

    if not gifts:
        raise IngestError(f"no gift entries found under {_HEADING!r}")

    seen: set[str] = set()
    for name, _ in gifts:
        if name in seen:
            raise IngestError(f"gift {name!r} appears more than once under {_HEADING!r}")
        seen.add(name)

    return [(name, _strip_bold("\n".join(text_lines))) for name, text_lines in gifts]


def build(lines: list[str], book: str, registry: SlugRegistry, issued: str) -> tuple[list[dict], dict[str, str]]:
    gifts = extract_gifts(lines)
    asks = [Ask(family=FAMILY, book=book, name=name, candidate_slug=slugify(name)) for name, _ in gifts]
    slugs = registry.assign_all(asks, issued)

    rows = [
        {"slug": slug, "name": name, "text": text, "sourceBook": book}
        for (name, text), slug in zip(gifts, slugs)
    ]
    name_to_slug = {name: slug for (name, _), slug in zip(gifts, slugs)}
    return rows, name_to_slug

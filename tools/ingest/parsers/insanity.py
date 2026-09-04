"""The `**Name** — description` disorder-paragraph splitter, 20 rows under
`#### Insanity Disorders` (ingestion.md, data-model.md §1.8).

Table 9-1's `resultRef` points at these rows -- precisely why the generic
table engine earns its keep -- so ``build`` also returns a name -> slug map
for ``parsers.random_table.build_paired_percentile`` to consume.
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from registry import Ask, SlugRegistry

FAMILY = "insanity"
SOURCE_FILE = "Fear, Terror and Insanity.md"

_HEADING = "#### Insanity Disorders"
_HEADING_LEVEL = re.compile(r"^#{1,6}\s")
_ENTRY_START = re.compile(r"^\*\*([^*]+)\*\*\s*—\s*(.*)$")


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def extract_disorders(lines: list[str]) -> list[tuple[str, str]]:
    """(name, description) pairs, in source order. A non-blank line that
    doesn't start a new disorder -- a nested sub-bullet (Glorious Corruption,
    Wheel of Dread and Pleasure) or a whole embedded table and its trailing
    paragraph (Host of Fiends) -- is appended to the disorder in progress
    verbatim, one rule handling all three rather than special-casing each."""
    start = None
    for i, line in enumerate(lines):
        if line.strip() == _HEADING:
            start = i + 1
            break
    if start is None:
        raise IngestError(f"heading {_HEADING!r} not found")

    disorders: list[tuple[str, list[str]]] = []
    for line in lines[start:]:
        if _HEADING_LEVEL.match(line):
            break
        if not line.strip():
            continue
        m = _ENTRY_START.match(line)
        if m:
            disorders.append((m.group(1).strip(), [m.group(2).strip()]))
        elif disorders:
            disorders[-1][1].append(line.rstrip())
        else:
            raise IngestError(f"content before the first disorder entry: {line!r}")

    if not disorders:
        raise IngestError(f"no disorder entries found under {_HEADING!r}")

    seen: set[str] = set()
    for name, _ in disorders:
        if name in seen:
            raise IngestError(f"disorder {name!r} appears more than once under {_HEADING!r}")
        seen.add(name)

    return [(name, "\n".join(desc_lines)) for name, desc_lines in disorders]


def build(lines: list[str], book: str, registry: SlugRegistry, issued: str) -> tuple[list[dict], dict[str, str]]:
    disorders = extract_disorders(lines)
    asks = [Ask(family=FAMILY, book=book, name=name, candidate_slug=slugify(name)) for name, _ in disorders]
    slugs = registry.assign_all(asks, issued)

    rows = [
        {"slug": slug, "name": name, "description": desc, "sourceBook": book}
        for (name, desc), slug in zip(disorders, slugs)
    ]
    name_to_slug = {name: slug for (name, _), slug in zip(disorders, slugs)}
    return rows, name_to_slug

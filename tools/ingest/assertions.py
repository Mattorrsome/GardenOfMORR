"""The six AD-7 structural assertions (ingestion.md §2.18).

Absolute and book-agnostic: no allowlists, no documented skips. Each is a
standalone function, independently unit-tested on a synthetic fixture, so
story 3-7 parsers can call these without re-deriving them.

The sixth -- "every content row attributable to a book" -- is not a function
here: it *is* ``provenance.resolve_book`` succeeding. Nothing else is needed
to express it.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from errors import IngestError
from jsonschema import Draft202012Validator
from referencing import Registry, Resource

_TABLE_CITATION = re.compile(r"\bTable\s+([0-9]+-[0-9]+|AP-[0-9]+)\b")
# story 7: the real corpus never prints a bullet literally named "Rule" --
# a cross-reference bullet's own name is the special rule's real name
# (`*Silent as the Beasts of the Woods:* See Bestigors for rules.`), and it
# is THAT name -- not the "See X" target -- that must resolve against the
# canonical SpecialRule table (X is a creature to consult, a human-facing
# pointer, never itself a special_rule identity). The literal `\*Rule:\*`
# this pattern originally required could never match any real bullet --
# built in story 2, never exercised against real text until this story.
_RULE_POINTER = re.compile(r"\*([^*]+):\*\s*See\s+.+?\s+for rules\.", re.IGNORECASE)
_SLUG_WORD = re.compile(r"[^a-z0-9]+")


def assert_contiguous(ranges: list[tuple[int, int]], n: int) -> None:
    """Ranges must be non-overlapping and cover exactly ``1..n``.

    Takes one ``(ranges, n)`` pair. A table with columns (``columnKey``) --
    Table 6-3's ten ``+1``..``+10`` columns, each its own ``1..100`` -- has
    no single flat range list; the caller must group entries by
    ``columnKey`` first and call this once per group (story 3)."""
    ordered = sorted(ranges)
    expected = 1
    for lo, hi in ordered:
        if lo > hi:
            raise IngestError(f"range {lo}-{hi} is inverted (start after end)")
        if lo > expected:
            raise IngestError(f"gap in range coverage: {expected}-{lo - 1} is missing")
        if lo < expected:
            raise IngestError(f"overlapping ranges: {lo}-{hi} overlaps the range ending {expected - 1}")
        expected = hi + 1
    if expected - 1 != n:
        raise IngestError(f"ranges cover 1-{expected - 1}, expected exactly 1-{n}")


def assert_unique_table_codes(codes) -> None:
    """No two tables may share a namespaced code."""
    seen: set[str] = set()
    dupes: set[str] = set()
    for code in codes:
        if code in seen:
            dupes.add(code)
        seen.add(code)
    if dupes:
        raise IngestError(f"table code(s) defined more than once: {sorted(dupes)}")


def assert_table_references_resolve(text: str, book: str, known_codes, source: str = "<text>") -> None:
    """Every bare ``Table N-M`` / ``Table AP-N`` citation must resolve within
    the citing content's own book (ingestion.md §2.12: a bare reference
    resolves in the file's own book first; an unqualified cross-file bare
    reference is an ingest failure -- this function's caller is responsible
    for passing the *citing* book, not the target's)."""
    known = set(known_codes)
    for m in _TABLE_CITATION.finditer(text):
        code = f"{book}:{m.group(1)}"
        if code not in known:
            raise IngestError(f"{source}: unresolved table reference {m.group(0)!r} (would be {code!r})")


def assert_special_rule_references_resolve(text: str, known_slugs, source: str = "<text>") -> None:
    """``*Rule:* See X for rules.`` must resolve against the canonical
    SpecialRule table (ingestion.md §2.7)."""
    known = set(known_slugs)
    for m in _RULE_POINTER.finditer(text):
        name = m.group(1).strip()
        slug = slugify(name)
        if slug not in known:
            raise IngestError(f"{source}: unresolved special-rule cross-reference {name!r}")


def assert_result_refs_resolve(entries, known_slugs, source: str = "<table>") -> None:
    """Every entry's ``resultRef`` is either null or a slug already in
    ``known_slugs`` (data-model.md §1.7-§1.8) -- a thin set-membership check,
    mirroring ``assert_table_references_resolve``'s shape."""
    known = set(known_slugs)
    for entry in entries:
        ref = entry.get("resultRef")
        if ref is not None and ref not in known:
            raise IngestError(
                f"{source}: entry {entry.get('result')!r} has a dangling resultRef {ref!r}"
            )


def slugify(name: str) -> str:
    return _SLUG_WORD.sub("-", name.strip().lower()).strip("-")


def _load_json_schema(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise IngestError(f"{path}: could not read schema: {exc}") from exc
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise IngestError(f"{path}: not valid JSON: {exc}") from exc


def validate_seed(doc: dict, schema_path: Path, schema_dir: Path) -> None:
    """Schema-validate a seed envelope before it is written (AD-6). A thin
    wrapper over the Draft202012Validator + referencing.Registry pattern
    ``tools/contracts/validate_contracts.py`` already uses."""
    schema = _load_json_schema(schema_path)
    resources = Registry().with_resources(
        (loaded["$id"], Resource.from_contents(loaded))
        for loaded in (_load_json_schema(p) for p in schema_dir.glob("*.schema.json"))
        if "$id" in loaded
    )
    validator = Draft202012Validator(schema, registry=resources)
    errors = sorted(validator.iter_errors(doc), key=lambda e: [str(p) for p in e.absolute_path])
    if errors:
        lines = [
            f"{'/'.join(str(p) for p in e.absolute_path) or '(root)'}: {e.message}" for e in errors
        ]
        raise IngestError("seed row(s) failed schema validation:\n" + "\n".join(lines))

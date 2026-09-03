"""The one real parser this story wires end to end: ``source_book``.

``SourceBook`` carries no ``sourceBook`` field of its own -- it is the
attribution target, not something needing attribution -- so it needs no
per-row provenance resolution. Its rows come from a small hand-maintained
mapping, ``data/mappings/source_books.json``, the same technique
``ingestion.md`` §2.10 already sanctions for hit-location assignment.

The one genuine structural assertion this family exercises: the mapping's
codes must exactly equal the registry's ``precedence`` keys, checked both
ways (story 2's Always block).
"""

from __future__ import annotations

import json
from pathlib import Path

from errors import IngestError
from registry import Ask, SlugRegistry

FAMILY = "source_book"
REQUIRED_KEYS = {"code", "slug", "title", "description"}


def load_mapping(path: Path) -> list[dict]:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise IngestError(f"{path}: could not read source-book mapping: {exc}") from exc
    try:
        rows = json.loads(text)
    except json.JSONDecodeError as exc:
        raise IngestError(f"{path}: not valid JSON: {exc}") from exc
    if not isinstance(rows, list):
        raise IngestError(f"{path}: expected a JSON array of source-book rows")
    for i, row in enumerate(rows):
        if not isinstance(row, dict):
            raise IngestError(f"{path}: row {i} is not a JSON object")
        missing = REQUIRED_KEYS - row.keys()
        if missing:
            raise IngestError(
                f"{path}: row {i} ({row.get('code', '?')!r}) missing key(s) {sorted(missing)}"
            )
    return rows


def check_mapping_matches_registry(mapping: list[dict], precedence) -> None:
    """The mapping's codes and the registry's ranked codes must be the same
    set, checked in both directions -- a code in one absent from the other
    fails the ingest."""
    mapped = {row["code"] for row in mapping}
    ranked = set(precedence)
    only_mapped = sorted(mapped - ranked)
    only_ranked = sorted(ranked - mapped)
    if only_mapped:
        raise IngestError(
            f"source_books.json names book code(s) {only_mapped} with no precedence rank "
            f"in the slug registry"
        )
    if only_ranked:
        raise IngestError(
            f"the slug registry ranks book code(s) {only_ranked} with no row in "
            f"source_books.json"
        )


def build_rows(mapping: list[dict], registry: SlugRegistry, issued: str) -> list[dict]:
    """Resolve each mapping row's slug through the registry and build the
    seed rows. One row per book; a book publishes exactly itself."""
    asks = [
        Ask(family=FAMILY, book=row["code"], name=row["title"], candidate_slug=row["slug"])
        for row in mapping
    ]
    slugs = registry.assign_all(asks, issued)
    return [
        {
            "slug": slug,
            "code": row["code"],
            "title": row["title"],
            "description": row["description"],
        }
        for row, slug in zip(mapping, slugs)
    ]

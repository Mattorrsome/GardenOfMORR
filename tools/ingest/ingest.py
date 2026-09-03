#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["jsonschema>=4.26", "referencing>=0.36"]
# ///
"""The ingest entrypoint (CAP-1, story 2).

Resolves slugs through the registry, asserts record counts against the
manifest, validates the seed envelope against its schema, and writes
``data/seed/<family>.seed.json`` -- unless ``--check``, which runs the full
pipeline and reports whether a write would have changed anything, without
touching the working tree.

Calls the one parser this story ships, ``source_book``, directly. Story 3
designs the real multi-parser loop once there is a second parser to
generalize from; a one-item list here would be decoration, not an extension
point.

Usage:
    uv run --with jsonschema --with referencing tools/ingest/ingest.py [--check]
"""

from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from errors import IngestError  # noqa: E402
from manifest import assert_counts, load as load_manifest  # noqa: E402
from registry import SlugRegistry  # noqa: E402
from assertions import validate_seed  # noqa: E402
from parsers import source_book  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]


def _seed_json(doc: dict) -> str:
    return json.dumps(doc, indent=2) + "\n"


def run(*, check: bool, root: Path = REPO_ROOT) -> int:
    schema_dir = root / "data" / "schema"
    registry_file = root / "data" / "slugs" / "registry.json"
    manifest_file = root / "data" / "manifest" / "manifest.json"
    mapping_file = root / "data" / "mappings" / "source_books.json"
    seed_dir = root / "data" / "seed"

    today = dt.datetime.now(dt.UTC).date().isoformat()
    manifest = load_manifest(manifest_file)
    registry = SlugRegistry.load(registry_file)

    mapping = source_book.load_mapping(mapping_file)
    source_book.check_mapping_matches_registry(mapping, registry.precedence)

    corpus_books = {row["code"] for row in mapping}
    registry.require_books_present(corpus_books)

    rows = source_book.build_rows(mapping, registry, today)
    doc = {"family": source_book.FAMILY, "rows": rows}

    validate_seed(doc, schema_dir / f"{source_book.FAMILY}.seed.schema.json", schema_dir)

    counts: dict[str, int] = {}
    for row in rows:
        counts[row["code"]] = counts.get(row["code"], 0) + 1
    for book in registry.precedence:
        assert_counts(manifest, book, source_book.FAMILY, live=counts.get(book, 0), retired=0)

    seed_path = seed_dir / f"{source_book.FAMILY}.seed.json"
    new_seed_text = _seed_json(doc)
    old_seed_text = seed_path.read_text(encoding="utf-8") if seed_path.is_file() else None

    new_registry_text = registry.dumps()
    old_registry_text = registry_file.read_text(encoding="utf-8")

    would_change = new_seed_text != old_seed_text or new_registry_text != old_registry_text

    if check:
        if would_change:
            print("--check: a write would change the working tree", file=sys.stderr)
            return 1
        print("--check: no diff")
        return 0

    seed_path.parent.mkdir(parents=True, exist_ok=True)
    seed_path.write_text(new_seed_text, encoding="utf-8")
    if new_registry_text != old_registry_text:
        registry.write(registry_file)
    print(f"wrote {seed_path.relative_to(root).as_posix()}: {len(rows)} row(s)")
    return 0


def main(argv: list[str]) -> int:
    args = argv[1:]
    unrecognized = [a for a in args if a != "--check"]
    if unrecognized:
        print(f"usage: ingest.py [--check] -- unrecognized argument(s): {unrecognized}", file=sys.stderr)
        return 2
    try:
        return run(check="--check" in args)
    except IngestError as exc:
        print(f"ingest failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))

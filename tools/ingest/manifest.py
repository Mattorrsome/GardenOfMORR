"""``data/manifest/manifest.json``: load and assert (ingestion.md §2.18, AD-7).

Record counts are asserted against the manifest, never against literals in
code. The manifest itself is a hand-edited, committed control file -- adding
a family's expected counts for a book is a deliberate data edit the
implementer makes (mirroring ingestion.md §4's "add the book's expected
counts, then run the ingest"), not something this pipeline writes back. So
this module only reads and asserts; there is no write path here.
"""

from __future__ import annotations

import json
from pathlib import Path

from errors import IngestError


def load(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise IngestError(f"{path}: could not read manifest: {exc}") from exc
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise IngestError(f"{path}: not valid JSON: {exc}") from exc


def assert_counts(manifest: dict, book: str, family: str, live: int, retired: int) -> None:
    """The manifest's declared counts for (book, family) must equal the
    actual counts this run computed. A mismatch names family, book, and both
    numbers -- never a bare "counts don't match"."""
    row = manifest.get("books", {}).get(book, {}).get(family)
    if row is None:
        raise IngestError(f"manifest has no {family!r} row under book {book!r}")
    for label, actual in (("live", live), ("retired", retired)):
        declared = row.get(label)
        if declared != actual:
            raise IngestError(
                f"manifest count mismatch: {family}/{book} declares {label} {declared} but "
                f"this run produced {actual}"
            )

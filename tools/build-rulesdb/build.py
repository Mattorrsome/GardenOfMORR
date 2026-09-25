#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["jsonschema>=4.26", "referencing>=0.36"]
# ///
"""The build-rulesdb entrypoint (story 8).

Loads the 16 committed JSON seed families under ``data/seed/`` into a
read-only SQLite artifact, ``rules.sqlite``, matching the schema
``data-model.md`` §1 describes. Every seed file is re-validated against its
own ``.seed.schema.json`` (independent of whatever validation
``tools/ingest/`` already did when it wrote the seed -- ``ingestion.md``'s
own stated rationale: "neither language's types are the contract"), then
families load in dependency order, resolving every slug reference as they
go. Every unresolved reference and every post-load row-count mismatch is
collected and reported together, once, rather than stopping at the first
one -- see ``loader.py``'s module docstring for why.

**A failing run against the real corpus, today, is this story succeeding,
not broken.** A full manual cross-family sweep done while scoping this
story found ~150 real unresolved references in the committed seed data
(natural weapons never modelled as `weapon` rows, several slugging bugs,
several unhandled "(any N)"/"X or Y" choice patterns) -- already logged as
`DW-22` and `DEF-4` through `DEF-7`. This tool is built exactly as
designed: strict, no allowlist, fails loud on any unresolved reference or
row-count mismatch. Fixing those defects is a separate, deliberately
excluded follow-up story.

Usage:
    uv run --with jsonschema --with referencing tools/build-rulesdb/build.py [--out PATH]
"""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

_HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(_HERE))
sys.path.insert(0, str(_HERE.parents[0] / "ingest"))  # reuse assertions.validate_seed + errors.IngestError, unedited

from errors import IngestError  # noqa: E402
from assertions import validate_seed  # noqa: E402

import loader  # noqa: E402
import schema  # noqa: E402

REPO_ROOT = _HERE.parents[1]


def _read_json(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise IngestError(f"{path}: could not read seed file: {exc}") from exc
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise IngestError(f"{path}: not valid JSON: {exc}") from exc


def _load_and_validate_all(seed_dir: Path, schema_dir: Path) -> dict[str, dict]:
    """Phase 1: read + schema-validate every seed file, before any table is
    touched (I/O matrix: "Exit non-zero before any table is touched"). A
    required family's seed file must exist; the two unclaimed families
    (`critical_effect`, `permanent_injury`, DW-12) may be absent -- schema-
    complete tables with zero rows is the correct, non-error outcome."""
    docs: dict[str, dict] = {}

    for family in loader.REQUIRED_FAMILIES:
        path = seed_dir / f"{family}.seed.json"
        if not path.is_file():
            raise IngestError(f"required seed file missing: {path}")
        doc = _read_json(path)
        validate_seed(doc, schema_dir / f"{family}.seed.schema.json", schema_dir)
        docs[family] = doc

    for family in loader.OPTIONAL_FAMILIES:
        path = seed_dir / f"{family}.seed.json"
        if path.is_file():
            doc = _read_json(path)
            validate_seed(doc, schema_dir / f"{family}.seed.schema.json", schema_dir)
            docs[family] = doc
        else:
            docs[family] = {"family": family, "rows": []}

    return docs


def _run_margin_bake(sqlite_path: Path) -> None:
    """Story 21's calibration gate: runs `MarginBake` against the just-loaded temp sqlite --
    bakes every non-Benchmark `StatBlock.SlaughterMarginComputed` and re-checks the 80%-within-
    one-step calibration against the values it just wrote. A regression (or any other non-zero
    exit) raises `IngestError` with the tool's combined output; the caller's existing
    except-BaseException block discards the temp file exactly as any other build failure does."""
    project = REPO_ROOT / "tools" / "build-rulesdb" / "MarginBake"
    try:
        result = subprocess.run(
            ["dotnet", "run", "--project", str(project), "--", str(sqlite_path)],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=300,
        )
    except subprocess.TimeoutExpired as exc:
        raise IngestError(f"MarginBake timed out after {exc.timeout:.0f}s") from exc
    except FileNotFoundError as exc:
        raise IngestError(f"dotnet not found on PATH: {exc}") from exc

    if result.returncode != 0:
        raise IngestError(
            f"MarginBake failed (exit {result.returncode}):\n{result.stdout}\n{result.stderr}"
        )


def build(*, seed_dir: Path, schema_dir: Path, out_path: Path) -> None:
    """Runs the full pipeline. Raises ``IngestError`` on any failure --
    schema-invalid seed, unresolved reference, or row-count mismatch -- and
    on any failure leaves ``out_path`` untouched (atomic write: build into a
    temp file, rename over the target only on full success)."""
    docs = _load_and_validate_all(seed_dir, schema_dir)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".rules-", suffix=".sqlite.tmp", dir=str(out_path.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        conn = sqlite3.connect(str(tmp_path))
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            schema.create_schema(conn)

            ids = loader.Ids()
            errors: list[str] = []
            for family in loader.REQUIRED_FAMILIES + loader.OPTIONAL_FAMILIES:
                loader.LOADERS[family](conn, ids, docs[family], errors)

            if errors:
                raise IngestError(
                    f"{len(errors)} unresolved reference(s) / row-count mismatch(es):\n" + "\n".join(errors)
                )

            conn.commit()
        finally:
            conn.close()

        _run_margin_bake(tmp_path)

        os.replace(tmp_path, out_path)
    except BaseException:
        if tmp_path.exists():
            tmp_path.unlink()
        raise


def main(argv: list[str]) -> int:
    args = argv[1:]
    out_arg: str | None = None
    unrecognized: list[str] = []
    i = 0
    while i < len(args):
        if args[i] == "--out" and i + 1 < len(args):
            out_arg = args[i + 1]
            i += 2
            continue
        unrecognized.append(args[i])
        i += 1
    if unrecognized:
        print(f"usage: build.py [--out PATH] -- unrecognized argument(s): {unrecognized}", file=sys.stderr)
        return 2

    seed_dir = REPO_ROOT / "data" / "seed"
    schema_dir = REPO_ROOT / "data" / "schema"
    out_path = Path(out_arg) if out_arg else REPO_ROOT / "rules.sqlite"

    try:
        build(seed_dir=seed_dir, schema_dir=schema_dir, out_path=out_path)
    except IngestError as exc:
        print(f"build-rulesdb failed: {exc}", file=sys.stderr)
        return 1
    print(f"wrote {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

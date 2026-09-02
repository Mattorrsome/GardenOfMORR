"""Shared fixture construction for the contract tests.

Both test modules build the same thing: a repo root under ``tmp_path`` holding
the real committed schemas plus baseline control files, so a test never depends
on content story 2 will add. It lives here rather than in one test module the
other reaches into, and putting it in ``conftest.py`` also puts this directory
on ``sys.path``, so the modules can import ``validate_contracts`` directly.
"""

from __future__ import annotations

import datetime as dt
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from validate_contracts import (  # noqa: E402
    MANIFEST_FILE as MANIFEST,
    REGISTRY_FILE as REGISTRY,
    REPO_ROOT,
    SCHEMA_BASE,
    check,
)

SCHEMA_SRC = REPO_ROOT / "data" / "schema"
TODAY = dt.datetime.now(dt.UTC).date().isoformat()
DIALECT = "https://json-schema.org/draft/2020-12/schema"


def common_defs() -> dict:
    return json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))["$defs"]


def families() -> list[str]:
    return common_defs()["family"]["enum"]


def baseline_registry(**over) -> dict:
    doc = {
        "$schema": "../schema/slug-registry.schema.json",
        "precedence": {"WFRPCore": 0, "OWB": 10, "NDM": 20},
        "assignments": [],
        "tombstones": [],
    }
    doc.update(over)
    return doc


def baseline_manifest(books=("WFRPCore", "OWB", "NDM")) -> dict:
    return {
        "$schema": "../schema/manifest.schema.json",
        "books": {b: {f: {"live": 0, "retired": 0} for f in families()} for b in books},
    }


def _reconcile(manifest: dict, registry: dict) -> None:
    """Raise the manifest counts to match the registry, so a fixture that adds a
    slug fails for the reason it is testing and not for a stale count."""
    tombed = {t.get("slug") for t in registry.get("tombstones", []) if isinstance(t, dict)}
    for row in registry.get("assignments", []):
        if not isinstance(row, dict):
            continue
        book = manifest["books"].setdefault(
            row.get("book"), {f: {"live": 0, "retired": 0} for f in families()}
        )
        cell = book.setdefault(row.get("family"), {"live": 0, "retired": 0})
        cell["retired" if row.get("slug") in tombed else "live"] += 1


def fixture_root(tmp_path: Path, *, registry=None, manifest=None, schemas=None) -> Path:
    """A repo root holding the real schemas plus baseline control files."""
    shutil.copytree(SCHEMA_SRC, tmp_path / "data" / "schema")
    registry = baseline_registry() if registry is None else registry
    if manifest is None:
        manifest = baseline_manifest(tuple(sorted(registry.get("precedence") or {})))
        _reconcile(manifest, registry)
    for rel, doc in ((REGISTRY, registry), (MANIFEST, manifest)):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text(json.dumps(doc, indent=2), encoding="utf-8")
    for name, doc in (schemas or {}).items():
        path = tmp_path / "data" / "schema" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(doc if isinstance(doc, str) else json.dumps(doc, indent=2), encoding="utf-8")
    return tmp_path


def assignment(slug="hand-weapon", family="weapon", name="Hand Weapon", book="WFRPCore", issued=None):
    return {"slug": slug, "family": family, "name": name, "book": book, "issued": issued or TODAY}


def tombstone(slug="hand-weapon", family="weapon", retired=None, redirect=None):
    row = {"slug": slug, "family": family, "retired": retired or TODAY}
    if redirect is not None:
        row["redirect"] = redirect
    return row


def registry_with(assignments=(), tombstones=(), precedence=None) -> dict:
    doc = baseline_registry()
    doc["assignments"] = list(assignments)
    doc["tombstones"] = list(tombstones)
    if precedence is not None:
        doc["precedence"] = precedence
    return doc


def schema_doc(name: str, **body) -> dict:
    return {"$schema": DIALECT, "$id": SCHEMA_BASE + name, **body}


def joined(errors: list[str]) -> str:
    return "\n".join(errors) or "(no errors)"


def errors_for(root: Path) -> list[str]:
    return check(root)[1]

"""Shared fixture construction for the ingest tests.

Puts ``tools/ingest`` on ``sys.path`` so the test modules can import
``provenance``, ``registry``, ``manifest``, ``assertions`` and
``parsers.source_book`` directly -- the same flat-script convention
``tools/contracts/conftest.py`` uses for ``validate_contracts``.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_DIR = REPO_ROOT / "data" / "schema"
FIXTURES = Path(__file__).resolve().parent / "fixtures"

TODAY = "2026-01-01"


def baseline_precedence() -> dict:
    return {"WFRPCore": 0, "OWB": 10, "NDM": 20}


def baseline_registry_doc(**over) -> dict:
    doc = {
        "$schema": "../schema/slug-registry.schema.json",
        "precedence": baseline_precedence(),
        "assignments": [],
        "tombstones": [],
    }
    doc.update(over)
    return doc


def write_json(path: Path, doc) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")

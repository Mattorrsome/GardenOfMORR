"""Seed schema validation for build-rulesdb (AD-6).

Kept from the retired ingest pipeline: the seed files are now the source of
truth and are edited by hand, so only the schema check survives.
"""

from __future__ import annotations

import json
from pathlib import Path

from errors import IngestError
from jsonschema import Draft202012Validator
from referencing import Registry, Resource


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

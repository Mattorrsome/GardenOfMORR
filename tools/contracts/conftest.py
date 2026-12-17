"""Shared fixture construction for the contract tests.

Every test module builds the same thing: a repo root under ``tmp_path`` holding
the real committed schemas plus baseline control files, so a test never depends
on content story 2 will add. It lives here rather than in one test module the
others reach into, and putting it in ``conftest.py`` also puts this directory
on ``sys.path``, so the modules can import ``validate_contracts`` directly.

The generic bound sweep lives here for the same reason. Story 1c built it for
the seed rows; story 1d's user document has the same problem -- bounds nested
several levels down that a per-field test never reaches, and no way to notice a
bound being *deleted* -- so it is shared rather than copied. The seed and
user-document callers differ only in their fixtures and in a short exemption
set, which each module owns.
"""

from __future__ import annotations

import copy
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

# The committed versioned user documents. One place names them, because the
# partition check asserts set equality against it: a third document is one line
# here rather than one line in every module that sweeps the directory.
USER_DOCUMENTS = (
    "character.v1.schema.json",
    "character.v2.schema.json",
    "character.v3.schema.json",
    "character.v4.schema.json",
    "encounter.v1.schema.json",
    "encounter.v2.schema.json",
    "encounter.v3.schema.json",
)
# A duplicated entry would collapse in the `set()` the partition check compares
# against and pass while naming one file twice.
assert len(USER_DOCUMENTS) == len(set(USER_DOCUMENTS)), USER_DOCUMENTS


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


# --- the generic bound sweep (story 1c, shared with 1d) ---------------------


def local_ref(schema: dict, node):
    """Follow a local ``$ref``.

    A ``common.schema.json`` reference is deliberately left unfollowed: the
    primitive owns its own bounds and its own tests, and probing it from here
    would assert one shared def from twenty places.
    """
    for _ in range(10):
        if not isinstance(node, dict) or not node.get("$ref", "").startswith("#/$defs/"):
            return node
        node = schema["$defs"][node["$ref"].removeprefix("#/$defs/")]
    raise AssertionError("$ref cycle")


def object_props(schema: dict, node: dict) -> dict:
    """The properties an object-shaped node declares.

    Looks inside ``anyOf`` and ``oneOf`` as well: ``X or null`` is how every
    optional nested object here is written and a closed set of alternative
    shapes -- the encounter combatant's ``ref`` -- is how the other is, and the
    bounds inside a branch must stay reachable either way. Branches are merged,
    so a key two branches both declare is probed with the last branch's node;
    the probes that matter are the unconditional ones, which every branch shares.
    """
    props = dict(node.get("properties") or {})
    for branch in (*(node.get("anyOf") or ()), *(node.get("oneOf") or ())):
        if isinstance(branch, dict):
            props.update(local_ref(schema, branch).get("properties") or {})
    return props


def bound_probes(schema: dict, node, value, path: list, out: list) -> None:
    """Collect (path, keyword, probe-value) for every bound reachable in a fixture.

    Walks the fixture and the schema in lockstep, so a bound at any depth is
    probed with the value it exists to reject -- and only where a fixture
    actually reaches it, which is also what makes the probe constructible.

    Three probes are **unconditional**, because they are contract-wide rules and
    not per-field bounds: no field accepts an empty string, no integer field
    accepts a negative or its own string form, and no collection accepts a
    byte-identical duplicate. Reading each keyword off the node before probing it
    means a *deleted* keyword deletes its own probe, so the sweep could only ever
    catch a bound being widened, never one being removed. A caller with a
    legitimate exception -- ``notes: ""`` on a character, two identical injuries
    where laterality is not carried -- exempts that one path by name.
    """
    node = local_ref(schema, node)
    if not isinstance(node, dict):
        return
    if isinstance(value, dict):
        for field, child in object_props(schema, node).items():
            if field in value:
                bound_probes(schema, child, value[field], path + [field], out)
    elif isinstance(value, list):
        if value:
            out.append((path, "no duplicate element", value + [copy.deepcopy(value[-1])]))
        if "minItems" in node:
            out.append((path, "minItems", []))
        if node.get("items") is not None:
            for i, item in enumerate(value):
                bound_probes(schema, node["items"], item, path + [i], out)
    elif isinstance(value, str):
        out.append((path, "no empty string", ""))
        if "pattern" in node:
            out.append((path, "pattern", f"  {value}"))
        if "maxLength" in node:
            # A cap can only be added before a document shape freezes, so a cap
            # once declared must stay observable: widening or deleting it is
            # invisible to every fixture, which all sit far below it.
            out.append((path, "maxLength", "x" * (node["maxLength"] + 1)))
    elif isinstance(value, int) and not isinstance(value, bool):
        out.append((path, "integer, not a string", str(value)))
        out.append((path, "no negative value", -1))
        if "minimum" in node:
            # The absolute probe is a CONSTANT, never only node["minimum"] - 1.
            # Deriving it from the bound makes the assertion tautological:
            # widening `minimum: 0` to `-999` would simply move the derived probe
            # to -1000 and still pass, so the test could never observe the
            # widening it exists to catch. No field may admit a negative value,
            # and that is asserted rather than read back.
            assert node["minimum"] >= 0, (
                f"{'/'.join(map(str, path))} declares minimum {node['minimum']!r}; "
                f"no field may admit a negative value"
            )
            out.append((path, "minimum", node["minimum"] - 1))
        if "maximum" in node:
            out.append((path, "maximum", node["maximum"] + 1))
            out.append((path, "maximum", 10**6))


def set_at(row: dict, path: list, value):
    node = row
    for step in path[:-1]:
        node = node[step]
    node[path[-1]] = value
    return row

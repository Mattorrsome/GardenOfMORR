#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["jsonschema>=4.26", "referencing>=0.36"]
# ///
"""Validate the identity control plane.

Three passes, in this order:

1. Metaschema -- every ``data/schema/**/*.schema.json`` is valid JSON Schema
   2020-12, declares 2020-12, and carries one unique ``$id`` whose basename is
   its filename. Runs first: content checks against a broken schema are
   meaningless. The ``$id``-basename rule is what stops a versioned user
   document from carrying another version's ``$id``, so no later pass repeats it.
2. Instance -- ``data/slugs/registry.json`` and ``data/manifest/manifest.json``
   validate against their schemas, and each must declare the schema it is in
   fact validated against.
3. Cross-file -- the assertions no single schema can express: unique ranks,
   slug uniqueness, no reassignment, every tombstone owned by an assignment,
   redirects that resolve transitively to a live slug, real dates, manifest
   counts reconciled against the registry, every ``$ref`` resolving, and the
   book-code ``enum`` trap (AD-7).

Pass 3 also holds the two structural sweeps and the partition that keeps them
exhaustive, because a schema no sweep claims is checked by nothing:

- ``_check_seed_schemas`` -- the uniform ``{family, rows[]}`` envelope, one file
  per family, and a filename naming a real family. Keyed on ``SEED_SUFFIX``.
- ``_check_user_documents`` -- a ``*.vN.schema.json`` is one frozen user
  document and stays one: no seed envelope at any depth, a ``schemaVersion``
  const equal to the filename's version, one file per version, and no gap in
  the ``v(n) -> v(n+1)`` chain. Keyed on ``USER_DOC``.
- ``_check_schema_partition`` -- every schema is a named control file or is
  claimed by exactly one of those two sweeps. Without it a file matching
  neither -- ``encounter.schema.json``, missing its ``.vN.`` -- passes every
  check by being seen by none of them.

Retirement keeps the assignment row (AD-5: nothing is ever deleted) and adds a
tombstone. A slug is therefore *expected* in both lists; a tombstone whose slug
was never assigned is the error. That is also what makes the manifest's two
numbers reconcilable: ``live`` counts assignments with no tombstone, ``retired``
counts the ones that have one, and their sum is every slug the book ever issued.

The schema sweep is by directory, never a hard-coded list, so the deferred
per-family seed schemas are checked automatically the day they land.

Usage:
    uv run --with jsonschema tools/contracts/validate_contracts.py [repo-root]

Exit: 0 all contracts hold, 1 one or more failed, 2 bad invocation.
"""

from __future__ import annotations

import datetime as dt
import json
import posixpath
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError
from referencing import Registry, Resource
from referencing.exceptions import Unresolvable

METASCHEMA = "https://json-schema.org/draft/2020-12/schema"
SCHEMA_BASE = "https://gardenofmorr.local/schema/"
COMMON_ID = SCHEMA_BASE + "common.schema.json"

SCHEMA_DIR = Path("data/schema")
SEED_SUFFIX = ".seed.schema.json"
# A versioned user document -- character.v1.schema.json, encounter.v1.schema.json.
# NOT a seed family: no {family, rows[]} envelope, no sourceBook, and `character`
# is not a value of common.schema.json's family enum. The seed sweep is keyed on
# SEED_SUFFIX and therefore already passes over these; _check_user_documents
# asserts the other direction, so neither sweep can quietly claim the other's files.
# The version group refuses a leading zero: v01 and v1 would otherwise both claim
# version 1, giving one link in the v(n) -> v(n+1) chain two owners.
USER_DOC = re.compile(r"^(?P<doc>[a-z_]+)\.v(?P<version>[1-9][0-9]*)\.schema\.json$")
# The schemas that describe neither a seed family nor a user document. Named,
# because the partition check must be exhaustive to mean anything.
CONTROL_SCHEMAS = frozenset(
    {"common.schema.json", "manifest.schema.json", "slug-registry.schema.json"}
)
# The seed envelope's three keys. A user document must carry none of them.
SEED_KEYS = ("family", "rows", "sourceBook")
REGISTRY_FILE = Path("data/slugs/registry.json")
MANIFEST_FILE = Path("data/manifest/manifest.json")
R = REGISTRY_FILE.as_posix()
M = MANIFEST_FILE.as_posix()

# instance file -> the $id of the schema it is validated against
CONTROL_FILES = {
    REGISTRY_FILE: SCHEMA_BASE + "slug-registry.schema.json",
    MANIFEST_FILE: SCHEMA_BASE + "manifest.schema.json",
}

REPO_ROOT = Path(__file__).resolve().parents[2]

# Mirrors common.schema.json#/$defs/bookCode. Only the AD-7 guard reads it.
BOOK_CODE = re.compile(r"^[A-Za-z][A-Za-z0-9]{0,31}$")
_UPPER = re.compile(r"[A-Z]")


# --- loading ----------------------------------------------------------------


def _load(root: Path, rel: Path, errors: list[str]) -> dict | None:
    """Read one JSON object. Records an error and returns None on any failure."""
    name = rel.as_posix()
    path = root / rel
    if not path.is_file():
        errors.append(f"{name}: missing -- the contract must exist before anything parses")
        return None
    try:
        text = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError) as exc:
        errors.append(f"{name}: unreadable: {exc}")
        return None
    try:
        doc = json.loads(text)
    except json.JSONDecodeError as exc:
        errors.append(f"{name}: not valid JSON: {exc}")
        return None
    if not isinstance(doc, dict):
        errors.append(f"{name}: top level must be a JSON object, got {type(doc).__name__}")
        return None
    return doc


def _instance_errors(validator: Draft202012Validator, instance) -> list[str]:
    """Every validation error as ``path: message``, shallowest path first."""
    ordered = sorted(validator.iter_errors(instance), key=lambda e: [str(p) for p in e.absolute_path])
    return [
        f"{'/'.join(str(p) for p in err.absolute_path) or '(root)'}: {err.message}"
        for err in ordered
    ]


# --- dates ------------------------------------------------------------------


def _as_date(value) -> dt.date | None:
    if not isinstance(value, str):
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        return None


def _check_date(errors: list[str], label: str, value, today: dt.date) -> dt.date | None:
    """A ledger date must be a real calendar day and must not be in the future."""
    parsed = _as_date(value)
    if parsed is None:
        if isinstance(value, str):  # shape passed the schema; the day does not exist
            errors.append(f"{label} {value!r} is not a real calendar date")
        return None
    if parsed > today:
        errors.append(f"{label} {value!r} is in the future")
        return None
    return parsed


# --- pass 3: the slug registry ----------------------------------------------


def _ident(row: dict) -> tuple:
    return (row.get("family"), row.get("name"), row.get("book"))


def _entity(row: dict) -> str:
    return f"{row.get('family')}/{row.get('name')} ({row.get('book')})"


def _check_registry(
    registry: dict, today: dt.date
) -> tuple[list[str], Counter, Counter]:
    """Returns (errors, live counts, retired counts) keyed by (book, family)."""
    # ponytail: reassignment is detected within the file only -- the same slug
    # carried by two different entities. An in-place rewrite of a single row
    # leaves one occurrence and passes. Diff against the committed baseline
    # (git show HEAD:data/slugs/registry.json) once story 2's parser issues
    # the first slug and there is something to protect.
    errors: list[str] = []
    live: Counter = Counter()
    retired: Counter = Counter()

    ranks = registry.get("precedence")
    if isinstance(ranks, dict):
        by_rank: dict = defaultdict(list)
        for code in sorted(ranks):
            by_rank[ranks[code]].append(code)
        for rank in sorted(by_rank, key=str):
            codes = by_rank[rank]
            if len(codes) > 1:
                errors.append(
                    f"{R}: books {', '.join(codes)} share precedence rank {rank!r} -- AD-4's "
                    f"collision winner is then undefined; ranks are spaced by 10 so a book can "
                    f"be inserted without renumbering"
                )
        if ranks.get("WFRPCore") != 0:
            errors.append(
                f"{R}: WFRPCore must be precedence rank 0 -- the core book is always correct "
                f"(AD-4); got {ranks.get('WFRPCore')!r}"
            )
    else:
        ranks = {}

    assignments = registry.get("assignments")
    tombstones = registry.get("tombstones")
    if not isinstance(assignments, list) or not isinstance(tombstones, list):
        return errors, live, retired  # the schema pass owns this finding

    # --- assignments
    assigned: dict[str, dict] = {}
    for row in assignments:
        if not isinstance(row, dict):
            continue
        slug = row.get("slug")
        if not isinstance(slug, str) or not slug:
            continue  # the schema pass owns malformed slugs
        prior = assigned.get(slug)
        if prior is None:
            assigned[slug] = row
        elif _ident(prior) == _ident(row):
            errors.append(
                f"{R}: duplicate assignment of slug {slug!r} -- {_entity(prior)} listed twice"
            )
        else:
            errors.append(
                f"{R}: slug {slug!r} reassigned from {_entity(prior)} to {_entity(row)} "
                f"-- the registry is append-only and never reassigns (AD-5)"
            )

        book = row.get("book")
        if ranks and isinstance(book, str) and book not in ranks:
            errors.append(f"{R}: assignment {_entity(row)} names unranked book {book!r}")
        if ":" in slug and isinstance(book, str):
            prefix = slug.split(":", 1)[0]
            if prefix != book.lower():
                errors.append(
                    f"{R}: qualified slug {slug!r} is prefixed {prefix!r} but the row's book is "
                    f"{book!r} -- the prefix is the owning book, lowercased (AD-4)"
                )
        _check_date(errors, f"{R}: assignment {slug!r} issued", row.get("issued"), today)

    # --- tombstones. Retirement keeps the assignment; the tombstone needs one.
    tombed: dict[str, dict] = {}
    for row in tombstones:
        if not isinstance(row, dict):
            continue
        slug = row.get("slug")
        if not isinstance(slug, str) or not slug:
            continue
        if slug in tombed:
            errors.append(f"{R}: duplicate tombstone for slug {slug!r}")
            continue
        tombed[slug] = row

        owner = assigned.get(slug)
        if owner is None:
            errors.append(
                f"{R}: tombstone {slug!r} has no assignment row -- retirement keeps the "
                f"assignment and adds a tombstone, so a tombstone for a slug never issued is "
                f"the error (AD-5)"
            )
            continue
        if row.get("family") != owner.get("family"):
            errors.append(
                f"{R}: tombstone {slug!r} says family {row.get('family')!r} but its assignment "
                f"says {owner.get('family')!r}"
            )
        retired_on = _check_date(errors, f"{R}: tombstone {slug!r} retired", row.get("retired"), today)
        issued_on = _as_date(owner.get("issued"))
        if retired_on and issued_on and retired_on < issued_on:
            errors.append(
                f"{R}: tombstone {slug!r} retired {row.get('retired')} before its assignment "
                f"issued {owner.get('issued')}"
            )

    for slug, row in assigned.items():
        (retired if slug in tombed else live)[(row.get("book"), row.get("family"))] += 1

    errors += _check_redirects(assigned, tombed)
    return errors, live, retired


def _check_redirects(assigned: dict[str, dict], tombed: dict[str, dict]) -> list[str]:
    """Every redirect must resolve, transitively, to a slug that is still live."""
    errors: list[str] = []
    for slug, row in tombed.items():
        if "redirect" not in row:
            continue  # valid -- nothing replaced it
        target = row["redirect"]
        if not isinstance(target, str) or not target:
            continue  # the schema pass owns it
        if target == slug:
            errors.append(f"{R}: tombstone {slug!r} redirects to itself")
            continue
        if target not in assigned:
            errors.append(
                f"{R}: tombstone {slug!r} redirects to unknown slug {target!r} "
                f"-- every redirect must resolve"
            )
            continue
        owner = assigned.get(slug)
        if owner is not None and assigned[target].get("family") != owner.get("family"):
            errors.append(
                f"{R}: tombstone {slug!r} ({owner.get('family')}) redirects across families to "
                f"{target!r} ({assigned[target].get('family')}) -- a slug's replacement is in "
                f"its own family"
            )

        chain = [slug]
        cur = target
        while True:
            if cur in chain:
                errors.append(f"{R}: redirect cycle: {' -> '.join(chain + [cur])}")
                break
            chain.append(cur)
            nxt = tombed.get(cur)
            if nxt is None:
                break  # a live slug -- the chain terminates correctly
            if "redirect" not in nxt:
                errors.append(
                    f"{R}: redirect chain {' -> '.join(chain)} ends at retired slug {cur!r} "
                    f"with no redirect -- a chain must reach a live slug"
                )
                break
            hop = nxt["redirect"]
            if not isinstance(hop, str) or hop not in assigned:
                break  # that tombstone's own row reports the break
            cur = hop
    return errors


# --- pass 3: the manifest ---------------------------------------------------


def _family_list(common: dict | None) -> tuple[list | None, str]:
    if common is None:
        return None, "common.schema.json did not pass the metaschema check"
    defs = common.get("$defs")
    family = defs.get("family") if isinstance(defs, dict) else None
    if not isinstance(family, dict):
        return None, "common.schema.json has no $defs/family"
    enum = family.get("enum")
    if not isinstance(enum, list) or not enum:
        return None, "common.schema.json $defs/family/enum is missing or not a non-empty list"
    return enum, ""


# random_table and critical_effect are the two families the registry never
# assigns a slug for (data-model.md §1.7: a table is keyed by its book-namespaced
# `code`; §1.8: a critical effect by `(location, effectNumber)`), so their
# manifest counts cannot be reconciled against registry assignments the way
# every slug-addressed family's can.
_UNSLUGGED_FAMILIES = {"random_table", "critical_effect"}


def _check_manifest(
    manifest: dict, registry: dict, common: dict | None, live: Counter, retired: Counter
) -> list[str]:
    errors: list[str] = []
    books = manifest.get("books")
    ranks = registry.get("precedence")
    if not isinstance(books, dict) or not isinstance(ranks, dict):
        return errors  # the schema pass owns this finding

    for code in sorted(books):
        if code not in ranks:
            errors.append(
                f"{M}: book {code!r} has a manifest row but no precedence rank -- a rank is "
                f"needed to resolve a future collision (AD-4)"
            )
    for code in sorted(ranks):
        if code not in books:
            errors.append(f"{M}: book {code!r} is ranked in {R} but has no manifest row")

    families, reason = _family_list(common)
    if families is None:
        errors.append(f"{M}: family coverage not checked: {reason}")

    for code in sorted(books):
        row = books[code]
        if not isinstance(row, dict):
            continue
        for family in families or ():
            if family not in row:
                errors.append(f"{M}: book {code!r} has no row for family {family!r}")
        for family in sorted(row):
            counts = row[family]
            if not isinstance(counts, dict):
                continue
            if family in _UNSLUGGED_FAMILIES:
                # random_table.seed.schema.json's own $comment: a table row is
                # keyed by its book-namespaced `code`, not by slug, so it never
                # touches the registry `assign_all` counts here reconcile
                # against. Its manifest count is still an assertion -- ingest.py
                # checks it against the seed's own row count -- just not one
                # this registry-based reconciliation can see.
                continue
            for label, actual in (("live", live[(code, family)]), ("retired", retired[(code, family)])):
                declared = counts.get(label)
                if isinstance(declared, bool) or not isinstance(declared, int):
                    continue  # the schema pass owns the shape
                if declared != actual:
                    errors.append(
                        f"{M}: {code}/{family} declares {label} {declared} but {R} holds "
                        f"{actual} -- the manifest is an assertion, not a note (AD-7)"
                    )
    return errors


# --- pass 3: every $ref resolves --------------------------------------------


def _iter_refs(node, path: tuple = ()):
    """Yield (pointer-to-the-``$ref``, uri) for every ``$ref`` in a schema."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str):
                yield "/".join(path) or "(root)", value
            else:
                yield from _iter_refs(value, path + (str(key),))
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _iter_refs(value, path + (str(i),))


def _check_refs(id_of: dict[str, str], docs: dict[str, dict], resources: Registry) -> list[str]:
    """Every ``$ref`` in every schema must resolve.

    Nothing else forces resolution of a schema that validates no instance: the
    control files exercise their own refs, but only along the paths their content
    happens to reach, and a seed schema validates nothing at all until story 2's
    rows exist. So a primitive reference pointing nowhere -- ``bookCodeTYPO`` for
    ``bookCode`` -- would pass every other check and ship, with the field it was
    meant to constrain silently unconstrained.
    """
    # ponytail: resolves each $ref against the document's own $id. Correct for
    # every schema here; a subschema declaring its own nested $id would shift the
    # base and could report a false positive. Thread the real base through
    # referencing's walker if one is ever introduced -- it fails loudly, not
    # silently, so it can wait.
    errors: list[str] = []
    for rel, schema_id in sorted(id_of.items()):
        resolver = resources.resolver(base_uri=schema_id)
        for pointer, ref in dict(_iter_refs(docs[rel])).items():
            try:
                resolver.lookup(ref)
            except Unresolvable:
                # referencing's own message inlines the whole target resource;
                # the file, the pointer and the uri are the whole finding.
                errors.append(
                    f"{rel}: unresolvable $ref {ref} at {pointer} -- the field it was meant to "
                    f"constrain is unconstrained"
                )
    return errors


# --- pass 3: the seed envelope ----------------------------------------------


def _check_envelope(rel: str, stem: str, doc: dict) -> list[str]:
    """The uniform envelope, asserted rather than trusted.

    Story 1b fixes one shape for every seed family so the sweep reads them
    generically. A test over the committed files cannot police the fifteenth, so
    the shape lives here.
    """
    errors: list[str] = []
    props = doc.get("properties") if isinstance(doc.get("properties"), dict) else {}

    family = props.get("family")
    declared = family.get("const") if isinstance(family, dict) else None
    if declared != stem:
        errors.append(
            f"{rel}: envelope declares family {declared!r} but the filename says {stem!r} -- the "
            f"envelope must not lie about itself; the filename is the only second opinion on which "
            f"family a seed file carries"
        )

    if doc.get("type") != "object" or doc.get("additionalProperties") is not False:
        errors.append(
            f"{rel}: the envelope must be type object with additionalProperties false -- an "
            f"unnamed key must fail the build, not arrive as a null on the other side (AD-6)"
        )
    if sorted(doc.get("required") or []) != ["family", "rows"]:
        errors.append(
            f"{rel}: the envelope must require exactly family and rows, got "
            f"{doc.get('required')!r}"
        )

    rows = props.get("rows") if isinstance(props.get("rows"), dict) else {}
    if rows.get("type") != "array" or rows.get("items") != {"$ref": "#/$defs/row"}:
        errors.append(
            f"{rel}: properties/rows must be an array of #/$defs/row -- one shape in every family "
            f"is what lets the sweep stay generic"
        )
    if rows.get("uniqueItems") is not True:
        errors.append(
            f"{rel}: properties/rows must set uniqueItems -- a byte-identical duplicate row is "
            f"never intended and would double a manifest count"
        )

    defs = doc.get("$defs") if isinstance(doc.get("$defs"), dict) else {}
    row = defs.get("row")
    if not isinstance(row, dict):
        errors.append(f"{rel}: no $defs/row -- every seed schema names its row shape there")
        return errors
    if row.get("type") != "object" or row.get("additionalProperties") is not False:
        errors.append(
            f"{rel}: $defs/row must be type object with additionalProperties false -- a parser "
            f"typo must fail the build (AD-6)"
        )

    required = row.get("required") if isinstance(row.get("required"), list) else []
    row_props = row.get("properties") if isinstance(row.get("properties"), dict) else {}
    if sorted(required) != sorted(row_props):
        errors.append(
            f"{rel}: every row property must be required -- optionality is a null on the wire, "
            f"never an absent key (AD-6); required {sorted(required)!r} vs properties "
            f"{sorted(row_props)!r}"
        )
    if stem != "source_book" and "sourceBook" not in required:
        errors.append(
            f"{rel}: rows must require sourceBook -- AD-7 attributes every content row to a book, "
            f"and source_book is the only family exempt, being the attribution target itself"
        )
    return errors


def _check_seed_schemas(docs: dict[str, dict], common: dict | None) -> list[str]:
    """Filename, family enum, one file per family, and the uniform envelope."""
    errors: list[str] = []
    seed = {
        rel: doc for rel, doc in sorted(docs.items()) if Path(rel).name.endswith(SEED_SUFFIX)
    }
    if not seed:
        return errors

    families, reason = _family_list(common)
    if families is None:
        errors.append(
            f"{SCHEMA_DIR.as_posix()}/: seed family names not checked: {reason} -- a broken "
            f"common.schema.json must not silently disable the check"
        )

    claimed: dict[str, str] = {}
    for rel, doc in seed.items():
        stem = Path(rel).name.removesuffix(SEED_SUFFIX)
        prior = claimed.setdefault(stem, rel)
        if prior != rel:
            errors.append(
                f"{rel}: family {stem!r} is already claimed by {prior} -- one schema per family, "
                f"or two files disagree about a family's shape with nothing to break the tie"
            )
        if families is not None and stem not in families:
            errors.append(
                f"{rel}: {stem!r} is not a value of common.schema.json's family enum -- the "
                f"filename must name a real family"
            )
        errors += _check_envelope(rel, stem, doc)
    return errors


# --- pass 3: the versioned user documents -----------------------------------


def _refines_fields(clause, schema) -> bool:
    """A conditional may narrow fields already closed by the enclosing schema."""
    if not isinstance(clause, dict) or not isinstance(schema, dict):
        return False
    if set(clause) == {"const"}:
        return True
    if set(clause) == {"type"}:
        return clause["type"] in ("string", "null", "integer", "number", "boolean")
    if set(clause) != {"properties"} or not isinstance(clause["properties"], dict):
        return False
    if "oneOf" in schema:
        return all(_refines_fields(clause, branch) for branch in schema["oneOf"])
    fields = schema.get("properties", {})
    return schema.get("additionalProperties") is False and all(
        name in fields and _refines_fields(rule, fields[name])
        for name, rule in clause["properties"].items()
    )


def _iter_objects(node, path: tuple = ("(root)",)):
    """Yield (pointer, subschema) for every subschema describing an object.

    Three shapes count, and the third is why this is not a ``type`` test: a
    subschema saying ``type: object``; one whose ``type`` is a union including
    it, as a nullable block is; and one that names ``properties`` without
    declaring a type at all, which is the shape that slips past a check keyed on
    ``type`` alone while still describing an object.
    """
    # ponytail: a `const` or `enum` whose VALUE is an object carrying a
    # "properties" key would be misread as a subschema. No such value exists in
    # any committed schema, and one would fail loudly here rather than silently.
    if isinstance(node, dict):
        declared = node.get("type")
        types = [declared] if isinstance(declared, str) else list(declared or ())
        if "object" in types or (not types and isinstance(node.get("properties"), dict)):
            yield "/".join(path), node
        for key, value in node.items():
            if key in ("if", "then", "else") and _refines_fields(value, node):
                continue
            yield from _iter_objects(value, path + (str(key),))
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _iter_objects(value, path + (str(i),))


def _check_user_documents(docs: dict[str, dict], common: dict | None) -> list[str]:
    """A ``*.vN.schema.json`` is a single frozen user document, and stays one.

    The mirror of the seed envelope check. Seed JSON regenerates on every ingest;
    a saved character never does, so this file is frozen and a v2 is a new file
    rather than an edit to it (AD-6, data-model.md §2.3). Four things make that
    enforceable rather than merely written down: the filename's version is the
    version the schema declares, so a file cannot come to describe a document it
    is not named for; one file owns each version; the chain has no gap, so
    ``v(n) -> v(n+1)`` always has both ends; and the seed shape stays out at
    every depth, so the envelope habit cannot leak across from the eighteen
    files next door one level down where a root-only check would miss it.

    A user document is deliberately absent from ``data/manifest/manifest.json``
    and ``data/slugs/registry.json``. It is asserted rather than left implied:
    the document's name must not be a value of the family ``enum``, and since
    both control files are keyed by family, a name that is not a family cannot
    have a manifest row or an issued slug. It is not content, so AD-7 does not
    reach it and nothing attributes it to a book.

    ``$id``-versus-filename is *not* repeated here. Pass 1 asserts it for every
    schema in the directory, so a ``character.v1.schema.json`` carrying a v2
    ``$id`` already fails there, and DW-5's ``encounter.v1`` inherits it.
    """
    errors: list[str] = []
    families, _ = _family_list(common)
    claimed: dict[tuple[str, int], str] = {}
    versions: dict[str, set[int]] = defaultdict(set)

    for rel, doc in sorted(docs.items()):
        match = USER_DOC.match(Path(rel).name)
        if match is None:
            continue
        name, want = match["doc"], int(match["version"])

        prior = claimed.setdefault((name, want), rel)
        if prior != rel:
            errors.append(
                f"{rel}: version {want} of the {name!r} document is already claimed by {prior} "
                f"-- one file per document per version, or two files disagree about a version's "
                f"shape with nothing to break the tie"
            )
        versions[name].add(want)

        if families is not None and name in families:
            errors.append(
                f"{rel}: {name!r} is a value of common.schema.json's family enum -- a user "
                f"document is not a seed family, and a name that is both would need a manifest "
                f"row and an issued slug for a document that is neither content nor attributable "
                f"to a book (AD-7)"
            )

        props = doc.get("properties") if isinstance(doc.get("properties"), dict) else {}
        version = props.get("schemaVersion")
        declared = version.get("const") if isinstance(version, dict) else None
        # True == 1 in Python, so a bool must be refused before the comparison.
        if isinstance(declared, bool) or declared != want:
            errors.append(
                f"{rel}: properties/schemaVersion must be const {want} -- the filename says v{want} "
                f"and this got {declared!r}; the migration chain's v(n) shapes are the schema files "
                f"themselves, so a file describing a version it is not named for has no owner"
            )

        required = doc.get("required")
        if not isinstance(required, list):
            errors.append(
                f"{rel}: required must be a list, got {type(required).__name__} -- a string is "
                f"read character by character by JSON Schema and requires nothing at all"
            )
        elif "schemaVersion" not in required:
            errors.append(
                f"{rel}: schemaVersion must be required -- it is mandatory on both user documents "
                f"(data-model.md §2.3) and migration is dispatched on it"
            )

        errors += _check_user_document_objects(rel, doc)

    for name in sorted(versions):
        seen = versions[name]
        gaps = sorted(set(range(1, max(seen) + 1)) - seen)
        if gaps:
            errors.append(
                f"{SCHEMA_DIR.as_posix()}/: the {name!r} document has "
                f"version(s) {sorted(seen)} but no v{gaps[0]} -- migration is a chain of "
                f"v(n) -> v(n+1) applied on read, and a missing link cannot be written"
            )
    return errors


def _bounded_counter_map(node: dict) -> bool:
    """Counter keys are user names. Bound both keys and values instead of enumerating names."""
    names = node.get("propertyNames")
    counts = node.get("additionalProperties")
    return (
        "properties" not in node
        and isinstance(names, dict)
        and 0 < names.get("minLength", 0) <= names.get("maxLength", 0)
        and isinstance(counts, dict)
        and counts.get("type") == "integer"
        and 0 < counts.get("minimum", 0) <= counts.get("maximum", 0)
    )


def _check_user_document_objects(rel: str, doc: dict) -> list[str]:
    """Every object in a user document, at every depth.

    Root-only versions of these two checks are the ones that read as done and
    are not: an open object or a leaked seed key one level down passes a check
    that only ever looked at the top.
    """
    errors: list[str] = []
    for pointer, node in _iter_objects(doc):
        if node.get("type") != "object" and "object" not in (node.get("type") or ()):
            errors.append(
                f"{rel}: {pointer} names properties but declares no type -- an untyped object "
                f"escapes every check keyed on `type`, so it must say what it is"
            )
        if node.get("additionalProperties") is not False and not _bounded_counter_map(node):
            errors.append(
                f"{rel}: {pointer} must set additionalProperties false -- an unnamed key must "
                f"fail before it is persisted, not arrive as a null on the other side (AD-6), "
                f"and on a saved character that null is unrecoverable"
            )

        props = node.get("properties") if isinstance(node.get("properties"), dict) else {}
        required = node.get("required") if isinstance(node.get("required"), list) else []
        for key in SEED_KEYS:
            if key in props or key in required:
                errors.append(
                    f"{rel}: {pointer} must not carry {key!r} -- the seed "
                    f"{{family, rows[]}} envelope is not a user document's shape, and a "
                    f"sourceBook attributes content to a book, which a user document is not"
                )
        unsatisfiable = sorted(set(required) - set(props))
        if unsatisfiable and node.get("additionalProperties") is False:
            errors.append(
                f"{rel}: {pointer} requires {unsatisfiable} but names no such propert(y/ies) "
                f"while forbidding extras -- the two together reject every document, so nothing "
                f"could ever be persisted"
            )
    return errors


# --- pass 3: the partition that keeps the two sweeps exhaustive -------------


def _check_schema_partition(docs: dict[str, dict]) -> list[str]:
    """Every schema is a control file, a seed family, or a versioned user document.

    Computed, not narrated. Both structural sweeps are keyed on a filename
    pattern, so a file matching neither is checked by neither -- and the sweep
    count only counts, so it passes too. ``encounter.schema.json`` with its
    ``.vN.`` missing was the proven case: seed envelope, open objects, no
    ``schemaVersion``, exit 0.
    """
    errors: list[str] = []
    for rel in sorted(docs):
        name = Path(rel).name
        if name in CONTROL_SCHEMAS or name.endswith(SEED_SUFFIX) or USER_DOC.match(name):
            continue
        errors.append(
            f"{rel}: matches no sweep -- a schema here is one of the control files "
            f"({', '.join(sorted(CONTROL_SCHEMAS))}), a seed family named *{SEED_SUFFIX}, or a "
            f"versioned user document named *.vN.schema.json. This file is structurally checked "
            f"by nothing, which is how an unversioned user document ships unguarded"
        )
    return errors


# --- pass 3: the AD-7 book-code enum trap -----------------------------------


def _walk_constraints(node, path: tuple = ()):
    """Yield (path-to-owning-subschema, keyword, values) for every enum and const."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "enum" and isinstance(value, list):
                yield "/".join(path) or "(root)", "enum", value
            elif key == "const":
                yield "/".join(path) or "(root)", "const", [value]
            else:
                yield from _walk_constraints(value, path + (str(key),))
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from _walk_constraints(value, path + (str(i),))


def _looks_like_book_codes(values: list) -> bool:
    """Every value is a bookCode-shaped string carrying two or more capitals.

    Two capitals is what separates a book code (``OWB``, ``AoM``, ``RotIQ``,
    ``WFRPCore``) from an ordinary capitalised term (``Best``, ``Advanced``,
    ``Melee``), so the guard fires on an unranked future code without tripping
    over the legitimate ``craftsmanship`` enum next door.
    """
    if not values:
        return False
    return all(
        isinstance(v, str) and BOOK_CODE.match(v) and len(_UPPER.findall(v)) >= 2 for v in values
    )


def _check_no_book_enums(docs: dict[str, dict], registry: dict) -> list[str]:
    """AD-7 / CAP-17: no schema may enumerate book codes.

    Three triggers, any one conclusive: the values include a book the registry
    ranks; every value is book-code shaped; or the owning key is named for
    books.
    """
    # ponytail: heuristics, and the owning-key one has a known ceiling -- a
    # legitimate enum under a key like `bookBinding` trips it and needs a
    # validator edit. Accepted deliberately: a false positive costs one line,
    # a missed book-code enum breaches AD-7 with no error when it happens.
    errors: list[str] = []
    ranks = registry.get("precedence")
    ranked = set(ranks) if isinstance(ranks, dict) else set()
    for rel, doc in sorted(docs.items()):
        for path, keyword, values in _walk_constraints(doc):
            owner = path.rsplit("/", 1)[-1]
            named = sorted(v for v in values if isinstance(v, str) and v in ranked)
            if named:
                errors.append(
                    f"{rel}: {keyword} at {path} lists book code(s) {', '.join(named)} -- "
                    f"book codes are a pattern, never an enum (AD-7)"
                )
            elif _looks_like_book_codes(values):
                errors.append(
                    f"{rel}: {keyword} at {path} -- every value is book-code shaped; "
                    f"book codes are a pattern, never an enum (AD-7)"
                )
            elif "book" in owner.lower():
                errors.append(
                    f"{rel}: {keyword} at {path} -- {owner!r} looks like book codes; "
                    f"book codes are a pattern, never an enum (AD-7)"
                )
    return errors


# --- passes 1 and 2 ---------------------------------------------------------


def _check_declared_schema(rel: Path, instance: dict, schema_id: str) -> list[str]:
    """A control file must declare the schema it is in fact validated against."""
    want = (SCHEMA_DIR / schema_id.rsplit("/", 1)[-1]).as_posix()
    declared = instance.get("$schema")
    if not isinstance(declared, str):
        return [f"{rel.as_posix()}: no $schema -- declare the contract it must satisfy ({want})"]
    got = posixpath.normpath(posixpath.join(rel.parent.as_posix(), declared))
    if got != want:
        return [
            f"{rel.as_posix()}: $schema {declared!r} resolves to {got}, but this file is "
            f"validated against {want}"
        ]
    return []


def _check_weapon_special_rules(root: Path) -> list[str]:
    """A weapon carrying the `special` quality must say what the Special rule is."""
    path = root / "data" / "seed" / "weapon.seed.json"
    if not path.is_file():
        return []
    try:
        rows = json.loads(path.read_text(encoding="utf-8")).get("rows", [])
    except (OSError, ValueError, AttributeError):
        return []  # a broken seed file is the schema/build's error to report
    rows = [r for r in rows if isinstance(r, dict)]
    errors = [
        f"weapon: {r.get('slug')} has the 'special' quality but no specialRule"
        for r in rows
        if "special" in (r.get("qualities") or []) and not r.get("specialRule")
    ]
    # Mojibake markers (UTF-8 read as cp1252): an em dash arriving as 'a-circumflex, euro, quote'.
    errors += [
        f"weapon: {r.get('slug')} specialRule contains mojibake"
        for r in rows
        if isinstance(r.get("specialRule"), str) and any(m in r["specialRule"] for m in ("â€", "Ã"))
    ]
    errors += [
        f"weapon: {r.get('slug')} specialRule must be a string or null"
        for r in rows
        if r.get("specialRule") is not None and not isinstance(r["specialRule"], str)
    ]
    return errors


# A pointer into a printed book ("see page 96", "Chapter 7"); `Table N-N` references are allowed.
_PAGE_REFERENCE = re.compile(r"(?i)\bpage\s*\d|\bp\.\s*\d|\bpg\.?\s*\d|\bchapter\s+\d")


def _check_seed_text(root: Path) -> list[str]:
    """Seed text is shown as-is: no markdown bold, no page/chapter pointers."""
    errors: list[str] = []

    def walk(node, family: str, slug, field: str) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                walk(value, family, slug, f"{field}.{key}" if field else key)
        elif isinstance(node, list):
            for value in node:
                walk(value, family, slug, field)
        elif isinstance(node, str):
            if "**" in node:
                errors.append(f"{family}: {slug} {field} contains markdown '**'")
            if _PAGE_REFERENCE.search(node):
                errors.append(f"{family}: {slug} {field} contains a page reference")

    for path in sorted((root / "data" / "seed").glob("*.seed.json")):
        try:
            rows = json.loads(path.read_text(encoding="utf-8")).get("rows", [])
        except (OSError, ValueError, AttributeError):
            continue  # a broken seed file is the schema/build's error to report
        family = path.name.removesuffix(".seed.json")
        for index, row in enumerate(rows):
            if isinstance(row, dict):
                walk(row, family, row.get("slug") or row.get("code") or index, "")
    return sorted(set(errors))


def check(root: Path) -> tuple[list[str], list[str]]:
    """Validate the contracts under ``root``. Returns (checked-lines, errors)."""
    checked: list[str] = []
    errors: list[str] = []
    today = dt.datetime.now(dt.UTC).date()

    # --- pass 1: metaschema -------------------------------------------------
    schema_dir = root / SCHEMA_DIR
    schema_paths: list[Path] = []
    if not schema_dir.is_dir():
        errors.append(f"{SCHEMA_DIR.as_posix()}/: directory missing -- the schemas are the contract")
    else:
        json_paths = sorted(schema_dir.rglob("*.json"))
        for path in json_paths:
            if path.name.endswith(".schema.json"):
                schema_paths.append(path)
            else:
                errors.append(
                    f"{path.relative_to(root).as_posix()}: not named *.schema.json -- "
                    f"the sweep would skip it"
                )
        if not schema_paths:
            errors.append(f"{SCHEMA_DIR.as_posix()}/: no *.schema.json files found")

    good: dict[str, dict] = {}  # $id -> doc, 2020-12 and metaschema-valid only
    docs: dict[str, dict] = {}  # rel path -> doc, parsed only
    id_of: dict[str, str] = {}  # rel path -> $id, for the docs in `good`
    seen_ids: dict[str, str] = {}
    for path in schema_paths:
        rel = path.relative_to(root)
        name = rel.as_posix()
        checked.append(f"schema    {name}")
        doc = _load(root, rel, errors)
        if doc is None:
            continue
        docs[name] = doc

        dialect_ok = doc.get("$schema") == METASCHEMA
        if not dialect_ok:
            errors.append(f"{name}: $schema must be {METASCHEMA}, got {doc.get('$schema')!r}")

        schema_id = doc.get("$id")
        if not isinstance(schema_id, str) or not schema_id:
            errors.append(f"{name}: missing $id -- one $id per file")
            schema_id = None
        elif schema_id in seen_ids:
            errors.append(f"{name}: $id {schema_id} already claimed by {seen_ids[schema_id]}")
            schema_id = None
        else:
            seen_ids[schema_id] = name
            basename = schema_id.rsplit("/", 1)[-1]
            if basename != path.name:
                errors.append(
                    f"{name}: $id basename {basename!r} does not match the filename -- two "
                    f"files could swap $ids and silently redirect every $ref"
                )

        try:
            Draft202012Validator.check_schema(doc)
        except SchemaError as exc:
            errors.append(f"{name}: not valid JSON Schema 2020-12: {exc.message}")
            continue
        if schema_id and dialect_ok:
            good[schema_id] = doc
            id_of[name] = schema_id

    # --- pass 2: control-file instances ------------------------------------
    resources = Registry().with_resources(
        (sid, Resource.from_contents(doc)) for sid, doc in good.items()
    )
    instances: dict[Path, dict] = {}
    for rel, schema_id in CONTROL_FILES.items():
        name = rel.as_posix()
        checked.append(f"instance  {name}")
        instance = _load(root, rel, errors)
        if instance is None:
            continue
        instances[rel] = instance
        errors += _check_declared_schema(rel, instance, schema_id)
        if schema_id not in good:
            errors.append(f"{name}: its schema {schema_id} did not pass the metaschema check")
            continue
        validator = Draft202012Validator(good[schema_id], registry=resources)
        try:
            messages = _instance_errors(validator, instance)
        except Unresolvable as exc:
            errors.append(f"{name}: unresolvable $ref {getattr(exc, 'ref', exc)}")
            continue
        errors += [f"{name}: {msg}" for msg in messages]

    # --- pass 3: cross-file assertions -------------------------------------
    registry = instances.get(REGISTRY_FILE) or {}
    manifest = instances.get(MANIFEST_FILE) or {}
    registry_errors, live, retired = _check_registry(registry, today)
    errors += registry_errors
    errors += _check_manifest(manifest, registry, good.get(COMMON_ID), live, retired)
    errors += _check_refs(id_of, docs, resources)
    errors += _check_seed_schemas(docs, good.get(COMMON_ID))
    errors += _check_user_documents(docs, good.get(COMMON_ID))
    errors += _check_schema_partition(docs)
    errors += _check_no_book_enums(docs, registry)
    errors += _check_weapon_special_rules(root)
    errors += _check_seed_text(root)
    return checked, errors


def main(argv: list[str]) -> int:
    if len(argv) > 1:
        root = Path(argv[1]).resolve()
        if not root.is_dir():
            print(f"not a directory: {argv[1]}", file=sys.stderr)
            return 2
    else:
        root = REPO_ROOT
    checked, errors = check(root)
    for line in checked:
        print(line)
    for err in errors:
        print(f"FAIL      {err}", file=sys.stderr)
    if errors:
        print(f"\n{len(errors)} contract failure(s)", file=sys.stderr)
        return 1
    print(f"\nok -- {len(checked)} file(s) checked under {root}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

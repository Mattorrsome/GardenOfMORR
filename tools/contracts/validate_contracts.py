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
   meaningless.
2. Instance -- ``data/slugs/registry.json`` and ``data/manifest/manifest.json``
   validate against their schemas, and each must declare the schema it is in
   fact validated against.
3. Cross-file -- the assertions no single schema can express: unique ranks,
   slug uniqueness, no reassignment, every tombstone owned by an assignment,
   redirects that resolve transitively to a live slug, real dates, manifest
   counts reconciled against the registry, every ``$ref`` resolving, the uniform
   seed envelope, and the book-code ``enum`` trap (AD-7).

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
    errors += _check_no_book_enums(docs, registry)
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

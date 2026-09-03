"""The golden-file test for ``source_book`` plus the pipeline-level cases
from the story's I/O matrix: idempotent rerun, ``--check``, and the
manifest/mapping mismatch scenarios.

Builds an isolated repo root under ``tmp_path`` -- the real schemas (read
only, never mutated) plus the fixed input fixtures in ``fixtures/`` -- so
these tests never touch the real committed ``data/``.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
from conftest import FIXTURES, REPO_ROOT, SCHEMA_DIR, write_json

import ingest
from errors import IngestError

EXPECTED_SEED = json.loads((FIXTURES / "expected_source_book.seed.json").read_text("utf-8"))


def test_the_real_committed_artifacts_are_self_consistent():
    """The one test that looks at the real repository tree, mirroring
    ``tools/contracts/test_validate_contracts.py``'s ``test_repo_contracts_pass``.

    Without this, nothing in the suite ever re-checks the committed
    ``data/seed/source_book.seed.json`` or ``data/mappings/source_books.json``
    against reality -- every other case here runs against an isolated
    ``tmp_path`` fixture. A hand-edit to either committed file (a blanked
    title, a dropped row) must fail here."""
    assert ingest.run(check=True, root=REPO_ROOT) == 0


def make_root(tmp_path: Path, *, mapping=None, registry=None, manifest=None) -> Path:
    shutil.copytree(SCHEMA_DIR, tmp_path / "data" / "schema")
    mapping_doc = mapping if mapping is not None else json.loads((FIXTURES / "source_books.json").read_text("utf-8"))
    registry_doc = registry if registry is not None else json.loads((FIXTURES / "registry.json").read_text("utf-8"))
    manifest_doc = manifest if manifest is not None else json.loads((FIXTURES / "manifest.json").read_text("utf-8"))
    write_json(tmp_path / "data" / "mappings" / "source_books.json", mapping_doc)
    write_json(tmp_path / "data" / "slugs" / "registry.json", registry_doc)
    write_json(tmp_path / "data" / "manifest" / "manifest.json", manifest_doc)
    return tmp_path


# --- the golden-file test ----------------------------------------------------


def test_a_real_run_writes_the_expected_seed_json(tmp_path):
    root = make_root(tmp_path)
    assert ingest.run(check=False, root=root) == 0

    seed_path = root / "data" / "seed" / "source_book.seed.json"
    written = json.loads(seed_path.read_text("utf-8"))
    assert written == EXPECTED_SEED

    registry = json.loads((root / "data" / "slugs" / "registry.json").read_text("utf-8"))
    assert len(registry["assignments"]) == 3
    assert {a["slug"] for a in registry["assignments"]} == {
        "wfrp-core", "nights-dark-masters", "old-world-bestiary"
    }


def test_rerun_is_idempotent_and_adds_no_new_registry_rows(tmp_path):
    root = make_root(tmp_path)
    ingest.run(check=False, root=root)
    seed_after_first = (root / "data" / "seed" / "source_book.seed.json").read_text("utf-8")
    registry_after_first = (root / "data" / "slugs" / "registry.json").read_text("utf-8")

    assert ingest.run(check=False, root=root) == 0

    assert (root / "data" / "seed" / "source_book.seed.json").read_text("utf-8") == seed_after_first
    assert (root / "data" / "slugs" / "registry.json").read_text("utf-8") == registry_after_first


# --- --check ------------------------------------------------------------


def test_check_against_an_unrun_corpus_reports_a_diff_and_writes_nothing(tmp_path, capsys):
    root = make_root(tmp_path)
    assert ingest.run(check=True, root=root) == 1
    assert not (root / "data" / "seed" / "source_book.seed.json").exists()
    registry_untouched = json.loads((root / "data" / "slugs" / "registry.json").read_text("utf-8"))
    assert registry_untouched["assignments"] == []


def test_check_after_a_real_run_reports_no_diff(tmp_path):
    root = make_root(tmp_path)
    ingest.run(check=False, root=root)
    seed_before = (root / "data" / "seed" / "source_book.seed.json").read_text("utf-8")
    registry_before = (root / "data" / "slugs" / "registry.json").read_text("utf-8")

    assert ingest.run(check=True, root=root) == 0

    assert (root / "data" / "seed" / "source_book.seed.json").read_text("utf-8") == seed_before
    assert (root / "data" / "slugs" / "registry.json").read_text("utf-8") == registry_before


# --- manifest count mismatch --------------------------------------------


def test_a_manifest_count_mismatch_fails_naming_family_book_and_counts(tmp_path):
    manifest = json.loads((FIXTURES / "manifest.json").read_text("utf-8"))
    manifest["books"]["WFRPCore"]["source_book"]["live"] = 2  # actual will be 1
    root = make_root(tmp_path, manifest=manifest)
    with pytest.raises(IngestError, match="source_book/WFRPCore"):
        ingest.run(check=False, root=root)


# --- mapping / registry code mismatch (AD-7's one SourceBook assertion) -


def test_a_mapping_code_absent_from_the_registry_fails_naming_it(tmp_path):
    mapping = json.loads((FIXTURES / "source_books.json").read_text("utf-8"))
    mapping.append({"code": "AoM", "slug": "armies-of-the-moot", "title": "Armies of the Moot", "description": None})
    root = make_root(tmp_path, mapping=mapping)
    with pytest.raises(IngestError, match="AoM"):
        ingest.run(check=False, root=root)


def test_a_registry_code_absent_from_the_mapping_fails_naming_it(tmp_path):
    registry = json.loads((FIXTURES / "registry.json").read_text("utf-8"))
    registry["precedence"]["AoM"] = 30
    manifest = json.loads((FIXTURES / "manifest.json").read_text("utf-8"))
    manifest["books"]["AoM"] = {"source_book": {"live": 0, "retired": 0}}
    root = make_root(tmp_path, registry=registry, manifest=manifest)
    with pytest.raises(IngestError, match="AoM"):
        ingest.run(check=False, root=root)


# --- P8: an unrecognized argument must not silently mean write-mode --------


def test_main_rejects_an_unrecognized_argument():
    assert ingest.main(["ingest.py", "--chek"]) == 2


# --- corpus missing a book the registry already holds assignments for ---


# --- P3/P4: clean failures on broken control files and rows ---------------


def test_a_missing_mapping_file_fails_cleanly_naming_it(tmp_path):
    root = make_root(tmp_path)
    (root / "data" / "mappings" / "source_books.json").unlink()
    with pytest.raises(IngestError, match="source_books.json"):
        ingest.run(check=False, root=root)


def test_malformed_json_in_a_control_file_fails_cleanly(tmp_path):
    root = make_root(tmp_path)
    (root / "data" / "slugs" / "registry.json").write_text("not json", encoding="utf-8")
    with pytest.raises(IngestError, match="not valid JSON"):
        ingest.run(check=False, root=root)


def test_a_mapping_row_missing_a_required_key_fails_naming_it(tmp_path):
    mapping = json.loads((FIXTURES / "source_books.json").read_text("utf-8"))
    del mapping[0]["title"]
    root = make_root(tmp_path, mapping=mapping)
    with pytest.raises(IngestError, match="title"):
        ingest.run(check=False, root=root)


def test_a_corpus_missing_a_registered_book_fails_outright(tmp_path):
    mapping = [row for row in json.loads((FIXTURES / "source_books.json").read_text("utf-8")) if row["code"] != "NDM"]
    registry = json.loads((FIXTURES / "registry.json").read_text("utf-8"))
    registry["assignments"].append(
        {"slug": "nights-dark-masters", "family": "source_book", "name": "Night's Dark Masters",
         "book": "NDM", "issued": "2026-01-01"}
    )
    root = make_root(tmp_path, mapping=mapping, registry=registry)
    with pytest.raises(IngestError, match="NDM"):
        ingest.run(check=False, root=root)

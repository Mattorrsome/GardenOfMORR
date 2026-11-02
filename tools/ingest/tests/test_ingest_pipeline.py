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
    # random_table and insanity read the real corpus -- there is no synthetic
    # substitute for "the smallest real batch that exercises every shape"
    # (this story's own intent), so the isolated pipeline tests share it
    # read-only, same as they already share the real committed schemas.
    shutil.copytree(REPO_ROOT / "Sources", tmp_path / "Sources")
    mapping_doc = mapping if mapping is not None else json.loads((FIXTURES / "source_books.json").read_text("utf-8"))
    registry_doc = registry if registry is not None else json.loads((FIXTURES / "registry.json").read_text("utf-8"))
    manifest_doc = manifest if manifest is not None else json.loads((FIXTURES / "manifest.json").read_text("utf-8"))
    write_json(tmp_path / "data" / "mappings" / "source_books.json", mapping_doc)
    write_json(tmp_path / "data" / "slugs" / "registry.json", registry_doc)
    write_json(tmp_path / "data" / "manifest" / "manifest.json", manifest_doc)
    # story 7: the hand-maintained hit-location body-type map, shared
    # read-only exactly like source_books.json -- no synthetic substitute,
    # every real stat block's slug must resolve against it.
    shutil.copy2(REPO_ROOT / "data" / "mappings" / "hit_locations.json", tmp_path / "data" / "mappings" / "hit_locations.json")
    # story 30a: Lost Arm/Lost Leg pointer resolutions, shared read-only likewise.
    shutil.copy2(
        REPO_ROOT / "data" / "mappings" / "permanent_injury_resolutions.json",
        tmp_path / "data" / "mappings" / "permanent_injury_resolutions.json",
    )
    return tmp_path


# --- the golden-file test ----------------------------------------------------


def test_a_real_run_writes_the_expected_seed_json(tmp_path):
    root = make_root(tmp_path)
    assert ingest.run(check=False, root=root) == 0

    seed_path = root / "data" / "seed" / "source_book.seed.json"
    written = json.loads(seed_path.read_text("utf-8"))
    assert written == EXPECTED_SEED

    registry = json.loads((root / "data" / "slugs" / "registry.json").read_text("utf-8"))
    source_book_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "source_book"}
    assert source_book_slugs == {"wfrp-core", "nights-dark-masters", "old-world-bestiary"}
    insanity_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "insanity"}
    assert len(insanity_slugs) == 20  # story 3: the 20 disorders, real registry assignments
    blood_gift_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "blood_gift"}
    assert len(blood_gift_slugs) == 49  # blood-gift-ingest slice: the 49 Blood Gift Descriptions
    race_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "race"}
    assert race_slugs == {"dwarf", "wood-elf", "halfling", "human"}  # story 4
    career_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "career"}
    assert len(career_slugs) == 113  # story 4: 60 Basic + 53 Advanced
    creature_career_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "creature_career"}
    assert len(creature_career_slugs) == 9  # story 4
    skill_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "skill"}
    assert len(skill_slugs) == 48  # story 5: 20 Basic + 28 Advanced
    talent_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "talent"}
    assert len(talent_slugs) == 126  # story 5: 119 WFRPCore + 5 OWB; story 6 adds NDM's 2nd (Shadowblood)
    weapon_quality_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "weapon_quality"}
    assert len(weapon_quality_slugs) == 14  # story 5
    weapon_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "weapon"}
    assert len(weapon_slugs) == 60  # story 5: 38 printed rows (several deferred, DW-17); story 8c: +5 hand-authored (Choppa, Warplock Jezzail/Pistol, Wight Blade, Horn); 2026-11-02: +16 natural weapons, +1 Unarmed
    armour_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "armour"}
    assert len(armour_slugs) == 17  # story 5
    trapping_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "trapping"}
    assert len(trapping_slugs) == 100  # story 5
    lore_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "lore"}
    assert len(lore_slugs) == 26  # story 6: 3 Petty + 1 Lesser + 8 Arcane + 2 Dark + 9 Divine + Spirits + Ritual + Nagash
    spell_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "spell"}
    assert len(spell_slugs) == 204  # story 6
    stat_block_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "stat_block"}
    assert len(stat_block_slugs) == 105  # story 7: 73 Bestiary (Were excluded) + 11 NPCs + 13 Animals + 8 Mounts
    special_rule_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "special_rule"}
    assert len(special_rule_slugs) == 110  # story 7: deduplicated across all four source files
    permanent_injury_slugs = {a["slug"] for a in registry["assignments"] if a["family"] == "permanent_injury"}
    assert permanent_injury_slugs == {"lost-hand", "lost-arm", "lost-eye", "lost-foot", "lost-leg"}  # story 30a
    # An exact total, not just the per-family subsets above -- an assignment
    # landing under an unexpected family would otherwise pass.
    assert len(registry["assignments"]) == (
        len(source_book_slugs) + len(insanity_slugs) + len(blood_gift_slugs) + len(race_slugs) + len(career_slugs)
        + len(creature_career_slugs) + len(skill_slugs) + len(talent_slugs) + len(weapon_quality_slugs)
        + len(weapon_slugs) + len(armour_slugs) + len(trapping_slugs) + len(lore_slugs) + len(spell_slugs)
        + len(stat_block_slugs) + len(special_rule_slugs) + len(permanent_injury_slugs)
    ) == 1013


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


# --- story 3: per-column contiguity, duplicate codes, dangling resultRef --


def _grid_row(code: str, columns: dict[str | None, list[tuple[int, int, str]]]) -> dict:
    entries = [
        {"columnKey": col, "rollMin": lo, "rollMax": hi, "result": label, "resultRef": None}
        for col, ranges in columns.items()
        for (lo, hi, label) in ranges
    ]
    return {"code": code, "name": "Synthetic", "dieExpression": "1d100", "supersededBy": None,
            "entries": entries, "sourceBook": "WFRPCore"}


def test_a_gap_in_one_grid_column_is_rejected_naming_the_column():
    row = _grid_row("WFRPCore:6-3", {
        "+1": [(1, 100, "ok")],
        "+7": [(1, 40, "a"), (51, 100, "b")],  # 41-50 missing, per the story's own edge case
    })
    with pytest.raises(IngestError, match=r"\+7"):
        ingest._validate_random_table_rows([row], set())


def test_two_tables_sharing_a_code_are_rejected_naming_both():
    row_a = _grid_row("WFRPCore:9-9", {None: [(1, 100, "a")]})
    row_b = _grid_row("WFRPCore:9-9", {None: [(1, 100, "b")]})
    with pytest.raises(IngestError, match="WFRPCore:9-9"):
        ingest._validate_random_table_rows([row_a, row_b], set())


def test_a_dangling_result_ref_on_9_1_is_rejected():
    row = {
        "code": "WFRPCore:9-1", "name": "Insanities", "dieExpression": "1d100", "supersededBy": None,
        "entries": [{"columnKey": None, "rollMin": 1, "rollMax": 100, "result": "Ghost Slug",
                     "resultRef": "ghost-slug"}],
        "sourceBook": "WFRPCore",
    }
    with pytest.raises(IngestError, match="ghost-slug"):
        ingest._validate_random_table_rows([row], {"the-beast-within"})


def test_a_dangling_result_ref_on_any_table_is_rejected_not_just_9_1():
    """The check is generic, not hardcoded to WFRPCore:9-1 -- any table that
    ever carries a resultRef must have it resolve."""
    row = {
        "code": "WFRPCore:9-9", "name": "Made Up", "dieExpression": "1d100", "supersededBy": None,
        "entries": [{"columnKey": None, "rollMin": 1, "rollMax": 100, "result": "Ghost Slug",
                     "resultRef": "ghost-slug"}],
        "sourceBook": "WFRPCore",
    }
    with pytest.raises(IngestError, match="ghost-slug"):
        ingest._validate_random_table_rows([row], {"the-beast-within"})


def test_a_9_1_entry_with_no_result_ref_is_rejected():
    """A null resultRef on 9-1 means the printed disorder name and the
    extracted insanity name disagree -- a real defect, not a legitimate
    'no reference intended' state the way it is for every other table."""
    row = {
        "code": "WFRPCore:9-1", "name": "Insanities", "dieExpression": "1d100", "supersededBy": None,
        "entries": [{"columnKey": None, "rollMin": 1, "rollMax": 100, "result": "Mystery Disorder",
                     "resultRef": None}],
        "sourceBook": "WFRPCore",
    }
    with pytest.raises(IngestError, match="Mystery Disorder"):
        ingest._validate_random_table_rows([row], set())


def _die_row(code: str, die_expression: str, columns: dict[str | None, list[tuple[int, int, str]]]) -> dict:
    entries = [
        {"columnKey": col, "rollMin": lo, "rollMax": hi, "result": label, "resultRef": None}
        for col, ranges in columns.items()
        for (lo, hi, label) in ranges
    ]
    return {"code": code, "name": "Synthetic", "dieExpression": die_expression, "supersededBy": None,
            "entries": entries, "sourceBook": "WFRPCore"}


def test_a_d10_tables_contiguity_bound_is_10_not_100():
    row = _die_row("WFRPCore:2-2", "1d10", {"dwarf": [(1, 3, "a"), (4, 10, "b")]})
    ingest._validate_random_table_rows([row], set())  # does not raise


def test_a_d10_table_stopping_at_9_is_rejected_not_silently_accepted_as_short_of_100():
    row = _die_row("WFRPCore:2-2", "1d10", {"dwarf": [(1, 9, "a")]})
    with pytest.raises(IngestError, match="1-9, expected exactly 1-10"):
        ingest._validate_random_table_rows([row], set())


def test_a_d100_table_still_validates_against_100_no_regression():
    row = _die_row("WFRPCore:9-3", "1d100", {None: [(1, 100, "a")]})
    ingest._validate_random_table_rows([row], set())  # does not raise


def test_a_malformed_die_expression_is_rejected_naming_the_code_and_expression():
    row = _die_row("WFRPCore:9-9", "not-a-die", {None: [(1, 100, "a")]})
    with pytest.raises(IngestError, match=r"WFRPCore:9-9.*not-a-die"):
        ingest._validate_random_table_rows([row], set())


def test_a_lookup_tables_ordinal_ranges_are_not_contiguity_checked():
    """WFRPCore:9-2's ranges are ordinal positions (1, 2, 3, ...), not roll
    coverage over 1..100 -- a lookup table must not be run through the same
    check a rollable table is."""
    row = {
        "code": "WFRPCore:9-2", "name": "Insanity Surgery", "dieExpression": None, "supersededBy": None,
        "entries": [{"columnKey": "Challenging", "rollMin": 1, "rollMax": 1, "result": "x", "resultRef": None}],
        "sourceBook": "WFRPCore",
    }
    ingest._validate_random_table_rows([row], set())  # does not raise


# --- story 3: a stub with no successor fails schema validation -------------


def test_a_stub_with_no_successor_fails_seed_validation():
    doc = {
        "family": "random_table",
        "rows": [{
            "code": "WFRPCore:11-1", "name": "Chaos Mutations", "dieExpression": "1d100",
            "supersededBy": None, "entries": [], "sourceBook": "WFRPCore",
        }],
    }
    from assertions import validate_seed
    with pytest.raises(IngestError):
        validate_seed(doc, SCHEMA_DIR / "random_table.seed.schema.json", SCHEMA_DIR)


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

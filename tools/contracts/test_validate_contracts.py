"""Tests for the identity-contract validator.

One row of story 1's I/O matrix, one reason. Fixtures come from ``conftest.py``:
a repo root holding the committed schemas plus baseline control files, so a test
never depends on content story 2 will add. Exactly one test looks at the real
repository tree.

    uv run --with jsonschema --with referencing --with pytest pytest tools/contracts/ -q
"""

from __future__ import annotations

import json
import shutil

import pytest
from conftest import (
    DIALECT,
    SCHEMA_BASE,
    SCHEMA_SRC,
    assignment,
    baseline_manifest,
    baseline_registry,
    common_defs,
    errors_for,
    fixture_root,
    joined,
    registry_with,
    schema_doc,
    tombstone,
)
from jsonschema import Draft202012Validator

from validate_contracts import (
    COMMON_ID,
    MANIFEST_FILE as MANIFEST,
    REGISTRY_FILE as REGISTRY,
    REPO_ROOT,
    check,
    main,
)


# --- row 1: valid contracts -------------------------------------------------


def test_repo_contracts_pass():
    """The one test that looks at the real tree."""
    checked, errors = check(REPO_ROOT)
    assert errors == [], joined(errors)
    for expected in ("data/schema/common.schema.json", REGISTRY.as_posix(), MANIFEST.as_posix()):
        assert any(expected in line for line in checked), expected
    assert len(checked) == len(set(checked))


def test_baseline_fixture_passes(tmp_path):
    assert errors_for(fixture_root(tmp_path)) == []


def test_retirement_keeps_the_assignment_and_passes(tmp_path):
    """AD-5: nothing is deleted, so a retired slug is in both arrays by design."""
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone()])
    )
    assert errors_for(root) == []


def test_tombstone_without_an_assignment_is_the_error(tmp_path):
    root = fixture_root(tmp_path, registry=registry_with([], [tombstone(slug="never-issued")]))
    errors = errors_for(root)
    assert any("has no assignment row" in e and "never-issued" in e for e in errors), joined(errors)


# --- main() and exit codes (finding 1) --------------------------------------


def test_main_exits_zero_on_a_good_tree(tmp_path, capsys):
    assert main(["prog", str(fixture_root(tmp_path))]) == 0
    assert "ok --" in capsys.readouterr().out


def test_main_exits_one_on_a_bad_tree(tmp_path, capsys):
    root = fixture_root(tmp_path, registry=registry_with([], [tombstone(slug="never-issued")]))
    assert main(["prog", str(root)]) == 1
    assert "contract failure" in capsys.readouterr().err


def test_main_exits_two_on_a_missing_root(tmp_path, capsys):
    assert main(["prog", str(tmp_path / "nope")]) == 2
    assert "not a directory" in capsys.readouterr().err


def test_main_exits_two_when_the_root_is_a_file(tmp_path, capsys):
    target = tmp_path / "a.txt"
    target.write_text("x", encoding="utf-8")
    assert main(["prog", str(target)]) == 2
    assert "not a directory" in capsys.readouterr().err


def test_main_defaults_to_the_repo_root(capsys):
    assert main(["prog"]) == 0
    assert str(REPO_ROOT) in capsys.readouterr().out


# --- the directory sweep (finding 2) ----------------------------------------


def test_a_future_schema_is_swept_and_must_declare_which_kind_it_is(tmp_path):
    """The sweep is by directory, so a file landing later is checked the day it
    lands -- and story 1d added the other half: it must also be classifiable.

    A valid schema named for nothing used to pass with no errors, which is how
    an unversioned user document would have shipped structurally unchecked. It
    is now swept AND faulted, and the only fault is the classification one.
    """
    root = fixture_root(
        tmp_path,
        schemas={"future-seed.schema.json": schema_doc("future-seed.schema.json", type="object")},
    )
    checked, errors = check(root)
    assert any("future-seed.schema.json" in line for line in checked)
    assert [e for e in errors if "matches no sweep" not in e] == [], joined(errors)
    assert any("future-seed.schema.json" in e and "matches no sweep" in e for e in errors)


def test_a_broken_future_schema_is_swept_and_rejected(tmp_path):
    root = fixture_root(tmp_path, schemas={"stub.schema.json": {"$schema": "x"}})
    checked, errors = check(root)
    assert any("stub.schema.json" in line for line in checked)
    assert any("stub.schema.json" in e for e in errors)


def test_nested_schemas_are_swept(tmp_path):
    """glob would have let data/schema/seed/*.json bypass every check."""
    root = fixture_root(tmp_path, schemas={"seed/weapon.schema.json": {"$schema": "x"}})
    checked, errors = check(root)
    assert any("seed/weapon.schema.json" in line for line in checked), checked
    assert any("seed/weapon.schema.json" in e for e in errors), joined(errors)


def test_a_nested_book_enum_is_still_caught(tmp_path):
    root = fixture_root(
        tmp_path,
        schemas={
            "seed/weapon.schema.json": schema_doc(
                "weapon.schema.json", properties={"source": {"enum": ["WFRPCore", "OWB"]}}
            )
        },
    )
    errors = errors_for(root)
    assert any("seed/weapon.schema.json" in e and "never an enum" in e for e in errors), joined(errors)


def test_a_json_file_not_named_schema_json_is_flagged(tmp_path):
    root = fixture_root(tmp_path, schemas={"notes.json": {"anything": 1}})
    errors = errors_for(root)
    assert any("notes.json" in e and "not named *.schema.json" in e for e in errors), joined(errors)


def test_missing_schema_directory_says_so(tmp_path):
    root = fixture_root(tmp_path)
    shutil.rmtree(root / "data" / "schema")
    errors = errors_for(root)
    assert any("directory missing" in e for e in errors), joined(errors)
    assert not any("no *.schema.json files found" in e for e in errors)


def test_empty_schema_directory_says_so(tmp_path):
    root = fixture_root(tmp_path)
    for path in (root / "data" / "schema").iterdir():
        path.unlink()
    errors = errors_for(root)
    assert any("no *.schema.json files found" in e for e in errors), joined(errors)


# --- row 2: invalid schema --------------------------------------------------


def test_not_valid_2020_12_names_the_file(tmp_path):
    root = fixture_root(tmp_path, schemas={"broken.schema.json": schema_doc("broken.schema.json", type="nonsense")})
    errors = errors_for(root)
    assert any("broken.schema.json" in e and "not valid JSON Schema 2020-12" in e for e in errors)


def test_wrong_metaschema_dialect_names_the_file(tmp_path):
    root = fixture_root(
        tmp_path,
        schemas={
            "old.schema.json": {
                "$schema": "http://json-schema.org/draft-07/schema#",
                "$id": SCHEMA_BASE + "old.schema.json",
            }
        },
    )
    errors = errors_for(root)
    assert any("old.schema.json" in e and "$schema must be" in e for e in errors), joined(errors)


def test_unknown_dialect_is_named_not_raised(tmp_path):
    """An unknown $schema with a valid $id used to reach the Registry and raise."""
    root = fixture_root(
        tmp_path,
        schemas={
            "alien.schema.json": {
                "$schema": "https://example.invalid/no-such-dialect",
                "$id": SCHEMA_BASE + "alien.schema.json",
            }
        },
    )
    errors = errors_for(root)  # must not raise UnknownDialect
    assert any("alien.schema.json" in e and "$schema must be" in e for e in errors), joined(errors)


def test_missing_id_is_named(tmp_path):
    root = fixture_root(tmp_path, schemas={"anon.schema.json": {"$schema": DIALECT, "type": "object"}})
    errors = errors_for(root)
    assert any("anon.schema.json" in e and "missing $id" in e for e in errors), joined(errors)


def test_duplicate_id_names_both_files(tmp_path):
    root = fixture_root(tmp_path, schemas={"copy.schema.json": schema_doc("common.schema.json")})
    errors = errors_for(root)
    hit = [e for e in errors if "already claimed by" in e]
    assert hit, joined(errors)
    assert "copy.schema.json" in hit[0] and "common.schema.json" in hit[0]


def test_id_basename_must_match_the_filename(tmp_path):
    """Two files that swap $ids would silently redirect every $ref."""
    root = fixture_root(tmp_path, schemas={"weapon.schema.json": schema_doc("armour.schema.json")})
    errors = errors_for(root)
    assert any("weapon.schema.json" in e and "$id basename" in e for e in errors), joined(errors)


def test_unresolvable_ref_is_reported_not_raised(tmp_path):
    """The registry schema $refs common.schema.json; break common's $id."""
    broken = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))
    broken["$schema"] = "https://example.invalid/no-such-dialect"
    root = fixture_root(tmp_path, schemas={"common.schema.json": broken})
    errors = errors_for(root)  # must not raise Unresolvable
    assert any("unresolvable $ref" in e for e in errors), joined(errors)


# --- unreadable / malformed documents (findings 6 and 8) --------------------


def test_missing_control_file_is_named(tmp_path):
    root = fixture_root(tmp_path)
    (root / REGISTRY).unlink()
    errors = errors_for(root)
    assert any(REGISTRY.as_posix() in e and "missing" in e for e in errors), joined(errors)


def test_unparseable_registry_is_named(tmp_path):
    root = fixture_root(tmp_path)
    (root / REGISTRY).write_text("{ not json", encoding="utf-8")
    errors = errors_for(root)
    assert any("not valid JSON" in e for e in errors), joined(errors)


@pytest.mark.parametrize("body", ["null", "[]", '"a string"', "42"])
def test_non_object_top_level_is_named(tmp_path, body):
    root = fixture_root(tmp_path)
    (root / REGISTRY).write_text(body, encoding="utf-8")
    errors = errors_for(root)
    assert any("top level must be a JSON object" in e for e in errors), joined(errors)


def test_undecodable_bytes_are_named(tmp_path):
    root = fixture_root(tmp_path)
    (root / REGISTRY).write_bytes(b"\xff\xfe\x00not utf-8")
    errors = errors_for(root)
    assert any("unreadable" in e for e in errors), joined(errors)


def test_control_file_must_declare_the_schema_it_is_checked_against(tmp_path):
    reg = baseline_registry()
    reg["$schema"] = "../schema/manifest.schema.json"
    root = fixture_root(tmp_path, registry=reg)
    errors = errors_for(root)
    assert any("resolves to" in e and "validated against" in e for e in errors), joined(errors)


def test_control_file_without_a_schema_pointer_is_named(tmp_path):
    reg = baseline_registry()
    del reg["$schema"]
    root = fixture_root(tmp_path, registry=reg)
    errors = errors_for(root)
    assert any("no $schema" in e for e in errors), joined(errors)


# --- row 3: duplicate slug --------------------------------------------------


def test_duplicate_slug_names_slug_and_both_entities(tmp_path):
    row = assignment()
    root = fixture_root(tmp_path, registry=registry_with([row, dict(row)]))
    hit = [e for e in errors_for(root) if "duplicate assignment" in e]
    assert hit, "no duplicate-assignment error"
    assert "hand-weapon" in hit[0] and "weapon/Hand Weapon" in hit[0]


# --- row 4: reassignment ----------------------------------------------------


def test_reassignment_names_old_and_new_owner(tmp_path):
    old = assignment()
    new = assignment(family="trapping", name="Spare Hand Weapon", book="NDM")
    root = fixture_root(tmp_path, registry=registry_with([old, new]))
    hit = [e for e in errors_for(root) if "reassigned" in e]
    assert hit, "no reassignment error"
    assert "weapon/Hand Weapon (WFRPCore)" in hit[0]
    assert "trapping/Spare Hand Weapon (NDM)" in hit[0]


# --- rows 5 and 6: tombstones -----------------------------------------------


def test_tombstone_without_redirect_is_accepted(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(slug="old-thing", family="talent", name="Old Thing")],
            [tombstone(slug="old-thing", family="talent")],
        ),
    )
    assert errors_for(root) == []


def test_duplicate_tombstone_is_named(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone(), tombstone()])
    )
    errors = errors_for(root)
    assert any("duplicate tombstone" in e for e in errors), joined(errors)


def test_tombstone_family_must_match_its_assignment(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone(family="talent")])
    )
    errors = errors_for(root)
    assert any("says family 'talent'" in e and "'weapon'" in e for e in errors), joined(errors)


# --- row 7: redirects (finding 14) ------------------------------------------


def test_dangling_redirect_is_named(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with([assignment()], [tombstone(redirect="no-such-slug")]),
    )
    errors = errors_for(root)
    assert any("redirects to unknown slug" in e and "no-such-slug" in e for e in errors), joined(errors)


def test_redirect_to_a_live_slug_is_accepted(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(), assignment(slug="great-weapon", name="Great Weapon")],
            [tombstone(redirect="great-weapon")],
        ),
    )
    assert errors_for(root) == []


def test_redirect_chain_to_a_live_slug_is_accepted(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [
                assignment(slug="a", name="A"),
                assignment(slug="b", name="B"),
                assignment(slug="c", name="C"),
            ],
            [tombstone(slug="a", redirect="b"), tombstone(slug="b", redirect="c")],
        ),
    )
    assert errors_for(root) == []


def test_self_redirect_is_named(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone(redirect="hand-weapon")])
    )
    errors = errors_for(root)
    assert any("redirects to itself" in e for e in errors), joined(errors)


def test_redirect_cycle_is_named(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(slug="a", name="A"), assignment(slug="b", name="B")],
            [tombstone(slug="a", redirect="b"), tombstone(slug="b", redirect="a")],
        ),
    )
    errors = errors_for(root)
    assert any("redirect cycle" in e for e in errors), joined(errors)


def test_redirect_chain_with_no_live_terminus_is_named(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(slug="a", name="A"), assignment(slug="b", name="B")],
            [tombstone(slug="a", redirect="b"), tombstone(slug="b")],
        ),
    )
    errors = errors_for(root)
    assert any("no redirect" in e and "must reach a live slug" in e for e in errors), joined(errors)


def test_cross_family_redirect_is_named(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(), assignment(slug="strike-mighty-blow", family="talent", name="SMB")],
            [tombstone(redirect="strike-mighty-blow")],
        ),
    )
    errors = errors_for(root)
    assert any("redirects across families" in e for e in errors), joined(errors)


# --- row 8: malformed slug --------------------------------------------------


@pytest.mark.parametrize(
    "bad", ["Hand_Weapon", "hand weapon", "hand-wäffe", "-hand-weapon", "", "hand--weapon"]
)
def test_malformed_slug_is_a_schema_error(tmp_path, bad):
    root = fixture_root(tmp_path, registry=registry_with([assignment(slug=bad)]))
    errors = errors_for(root)
    assert any(
        REGISTRY.as_posix() in e and "assignments/0/slug" in e for e in errors
    ), joined(errors)


def test_non_string_slug_does_not_crash_pass_three(tmp_path):
    root = fixture_root(tmp_path, registry=registry_with([assignment(slug=7)]))
    errors = errors_for(root)  # used to raise TypeError: unhashable type
    assert any("assignments/0/slug" in e for e in errors), joined(errors)


def test_two_rows_missing_slug_report_the_schema_defect_not_a_null_duplicate(tmp_path):
    rows = [assignment(), assignment()]
    for row in rows:
        del row["slug"]
    root = fixture_root(tmp_path, registry=registry_with(rows))
    errors = errors_for(root)
    assert any("'slug' is a required property" in e for e in errors), joined(errors)
    assert not any("duplicate assignment of slug None" in e for e in errors)


def test_qualified_slug_is_accepted(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with([assignment(slug="ndm:hand-weapon", book="NDM")])
    )
    assert errors_for(root) == []


def test_qualified_slug_prefix_must_be_its_own_book(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with([assignment(slug="owb:hand-weapon", book="NDM")])
    )
    errors = errors_for(root)
    assert any("is prefixed 'owb'" in e and "'NDM'" in e for e in errors), joined(errors)


# --- dates (finding 16) -----------------------------------------------------


@pytest.mark.parametrize("bad", ["2026-02-31", "2025-04-31", "2026-13-01"])
def test_impossible_date_is_rejected(tmp_path, bad):
    root = fixture_root(tmp_path, registry=registry_with([assignment(issued=bad)]))
    errors = errors_for(root)
    assert any("not a real calendar date" in e or "issued" in e for e in errors), joined(errors)


def test_future_issued_date_is_rejected(tmp_path):
    root = fixture_root(tmp_path, registry=registry_with([assignment(issued="9999-12-31")]))
    errors = errors_for(root)
    assert any("is in the future" in e for e in errors), joined(errors)


def test_retired_before_issued_is_rejected(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(
            [assignment(issued="2026-09-02")], [tombstone(retired="2026-09-01")]
        ),
    )
    errors = errors_for(root)
    assert any("before its assignment issued" in e for e in errors), joined(errors)


# --- row 9: precedence ranks ------------------------------------------------


def test_manifest_book_without_a_rank_names_the_book(tmp_path):
    manifest = baseline_manifest(("WFRPCore", "OWB", "NDM", "AoM"))
    root = fixture_root(tmp_path, manifest=manifest)
    errors = errors_for(root)
    assert any("'AoM'" in e and "no precedence rank" in e for e in errors), joined(errors)


def test_ranked_book_without_a_manifest_row_names_the_book(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(precedence={"WFRPCore": 0, "OWB": 10, "NDM": 20, "AoM": 30}),
        manifest=baseline_manifest(),
    )
    errors = errors_for(root)
    assert any("'AoM'" in e and "no manifest row" in e for e in errors), joined(errors)


def test_shared_precedence_rank_is_rejected(tmp_path):
    root = fixture_root(
        tmp_path, registry=registry_with(precedence={"WFRPCore": 0, "OWB": 10, "NDM": 10})
    )
    errors = errors_for(root)
    assert any("share precedence rank" in e for e in errors), joined(errors)


@pytest.mark.parametrize("ranks", [{"WFRPCore": 5, "OWB": 10}, {"OWB": 10, "NDM": 20}])
def test_wfrpcore_must_be_rank_zero(tmp_path, ranks):
    root = fixture_root(tmp_path, registry=registry_with(precedence=ranks))
    errors = errors_for(root)
    assert any("WFRPCore must be precedence rank 0" in e for e in errors), joined(errors)


def test_assignment_naming_an_unranked_book_is_named(tmp_path):
    root = fixture_root(tmp_path, registry=registry_with([assignment(book="AoM")]))
    errors = errors_for(root)
    assert any("names unranked book 'AoM'" in e for e in errors), joined(errors)


def test_a_fourth_book_needs_no_schema_edit(tmp_path):
    """AC: a manifest row plus a rank is the whole change."""
    root = fixture_root(
        tmp_path,
        registry=registry_with(precedence={"WFRPCore": 0, "OWB": 10, "NDM": 20, "AoM": 30}),
        manifest=baseline_manifest(("WFRPCore", "OWB", "NDM", "AoM")),
    )
    assert errors_for(root) == []
    for name in ("common", "manifest", "slug-registry"):
        rel = f"data/schema/{name}.schema.json"
        assert (REPO_ROOT / rel).read_bytes() == (root / rel).read_bytes(), rel


def test_a_single_letter_book_code_is_accepted(tmp_path):
    root = fixture_root(
        tmp_path,
        registry=registry_with(precedence={"WFRPCore": 0, "OWB": 10, "NDM": 20, "X": 30}),
        manifest=baseline_manifest(("WFRPCore", "OWB", "NDM", "X")),
    )
    assert errors_for(root) == []


# --- row 10: manifest families and counts -----------------------------------


def test_family_missing_retired_is_a_schema_error_naming_the_family(tmp_path):
    manifest = baseline_manifest()
    manifest["books"]["OWB"]["weapon"] = {"live": 0}
    root = fixture_root(tmp_path, manifest=manifest)
    errors = errors_for(root)
    assert any("books/OWB/weapon" in e and "retired" in e for e in errors), joined(errors)


def test_family_missing_entirely_names_the_family(tmp_path):
    manifest = baseline_manifest()
    del manifest["books"]["OWB"]["insanity"]
    root = fixture_root(tmp_path, manifest=manifest)
    errors = errors_for(root)
    assert any("'OWB'" in e and "'insanity'" in e for e in errors), joined(errors)


def test_family_coverage_not_checked_is_reported_explicitly(tmp_path):
    """A broken common.schema.json must not silently disable the coverage check."""
    manifest = baseline_manifest()
    del manifest["books"]["OWB"]["insanity"]
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))
    del common["$defs"]["family"]
    root = fixture_root(tmp_path, manifest=manifest, schemas={"common.schema.json": common})
    errors = errors_for(root)
    assert any("family coverage not checked" in e for e in errors), joined(errors)


def test_family_enum_not_a_list_is_reported_explicitly(tmp_path):
    common = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))
    common["$defs"]["family"] = {"type": "string"}
    root = fixture_root(tmp_path, schemas={"common.schema.json": common})
    errors = errors_for(root)
    assert any("family coverage not checked" in e for e in errors), joined(errors)


def test_manifest_live_count_is_reconciled_against_the_registry(tmp_path):
    manifest = baseline_manifest()  # all zeros, deliberately not reconciled
    root = fixture_root(tmp_path, registry=registry_with([assignment()]), manifest=manifest)
    errors = errors_for(root)
    assert any(
        "WFRPCore/weapon declares live 0" in e and "holds 1" in e for e in errors
    ), joined(errors)


def test_manifest_retired_count_is_reconciled_against_the_registry(tmp_path):
    manifest = baseline_manifest()
    manifest["books"]["WFRPCore"]["weapon"] = {"live": 1, "retired": 0}
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone()]), manifest=manifest
    )
    errors = errors_for(root)
    assert any("declares live 1" in e and "holds 0" in e for e in errors), joined(errors)
    assert any("declares retired 0" in e and "holds 1" in e for e in errors), joined(errors)


def test_a_correct_retirement_reconciles(tmp_path):
    manifest = baseline_manifest()
    manifest["books"]["WFRPCore"]["weapon"] = {"live": 0, "retired": 1}
    root = fixture_root(
        tmp_path, registry=registry_with([assignment()], [tombstone()]), manifest=manifest
    )
    assert errors_for(root) == []


# --- row 11: the AD-7 book-code enum trap -----------------------------------


def test_enum_of_known_book_codes_names_the_file(tmp_path):
    root = fixture_root(
        tmp_path,
        schemas={
            "trap.schema.json": schema_doc(
                "trap.schema.json", properties={"source": {"enum": ["WFRPCore", "OWB", "NDM"]}}
            )
        },
    )
    hit = [e for e in errors_for(root) if "trap.schema.json" in e]
    assert hit, "no AD-7 error"
    assert any("never an enum" in e and "WFRPCore" in e for e in hit), joined(hit)


def test_const_of_a_known_book_code_names_the_file(tmp_path):
    root = fixture_root(
        tmp_path,
        schemas={
            "trap.schema.json": schema_doc(
                "trap.schema.json", properties={"source": {"const": "OWB"}}
            )
        },
    )
    errors = errors_for(root)
    assert any("trap.schema.json" in e and "const at" in e for e in errors), joined(errors)


def test_enum_of_unranked_future_book_codes_names_the_file(tmp_path):
    """The likeliest real breach: codes no registry ranks yet, key not named 'book'."""
    root = fixture_root(
        tmp_path,
        schemas={
            "trap.schema.json": schema_doc(
                "trap.schema.json", properties={"provenance": {"enum": ["AoM", "TotT"]}}
            )
        },
    )
    errors = errors_for(root)
    assert any(
        "trap.schema.json" in e and "book-code shaped" in e for e in errors
    ), joined(errors)


def test_enum_under_a_book_named_key_names_the_file(tmp_path):
    root = fixture_root(
        tmp_path,
        schemas={
            "trap2.schema.json": schema_doc("trap2.schema.json", **{"$defs": {"bookCode": {"enum": ["Zzz1", "Zzz2"]}}})
        },
    )
    errors = errors_for(root)
    assert any(
        "trap2.schema.json" in e and "'bookCode' looks like book codes" in e for e in errors
    ), joined(errors)


def test_the_committed_schemas_own_enums_are_left_alone(tmp_path):
    """craftsmanship, mastery and family are enums by design."""
    assert not any("never an enum" in e for e in errors_for(fixture_root(tmp_path)))


@pytest.mark.parametrize(
    "values", [["Basic", "Advanced"], ["Light", "Medium", "Heavy"], ["Melee", "Missile"], [1, 2, 3]]
)
def test_ordinary_enums_do_not_trip_the_guard(tmp_path, values):
    """Scoped to the AD-7 guard, which is this test's subject.

    ``ok.schema.json`` is deliberately named for nothing, so story 1d's
    completeness partition faults it for matching no sweep -- correctly, and
    beside the point here.
    """
    root = fixture_root(
        tmp_path,
        schemas={
            "ok.schema.json": schema_doc("ok.schema.json", properties={"kind": {"enum": values}})
        },
    )
    hit = [e for e in errors_for(root) if "ok.schema.json" in e and "matches no sweep" not in e]
    assert hit == [], joined(hit)


# --- the primitives themselves (finding 25) ---------------------------------


def _validator(def_name: str) -> Draft202012Validator:
    doc = json.loads((SCHEMA_SRC / "common.schema.json").read_text("utf-8"))
    return Draft202012Validator({**doc, "$ref": f"#/$defs/{def_name}"})


@pytest.mark.parametrize(
    "name,good,bad",
    [
        (
            "slug",
            ["hand-weapon", "agitator", "a", "d100"],
            ["Hand_Weapon", "hand weapon", "hand--weapon", "-a", "a-", "ndm:hand-weapon", "händ", 7],
        ),
        (
            "qualifiedSlug",
            ["ndm:hand-weapon", "owb:a"],
            ["hand-weapon", "NDM:hand-weapon", "ndm:Hand-Weapon", "ndm:", ":a", "ndm:a:b"],
        ),
        ("bookCode", ["WFRPCore", "OWB", "NDM", "X", "AoM"], ["", "1st", "WFRP Core", "WFRP-Core", 7]),
        (
            "tableCode",
            ["WFRPCore:9-1", "NDM:7-4", "OWB:AP-1", "X:11-1"],
            ["9-1", "WFRPCore:9", "WFRPCore-9-1", "wfrpcore:9-1x", "WFRPCore:AP", ""],
        ),
        ("nullableCharacteristic", [None, 0, 1, 33], [-1, "0", 3.5, True]),
        ("mastery", [0, 10, 20], [5, 30, -10, "10", True, None]),
        (
            "craftsmanship",
            ["Best", "Good", "Common", "Poor"],
            ["best", "Superb", "", None, 1],
        ),
        ("family", ["weapon", "source_book", "race"], ["weapons", "Weapon", "", None]),
    ],
)
def test_primitive_accepts_and_rejects(name, good, bad):
    validator = _validator(name)
    for value in good:
        assert validator.is_valid(value), f"{name} should accept {value!r}"
    for value in bad:
        assert not validator.is_valid(value), f"{name} should reject {value!r}"


def test_absent_and_zero_are_both_legal_characteristics():
    """data-model.md 1.5: a Zombie's BS 0 is not a Skeleton's absent Int."""
    validator = _validator("nullableCharacteristic")
    assert validator.is_valid(None)
    assert validator.is_valid(0)
    assert not validator.is_valid(-1)


def test_composite_patterns_embed_the_atomic_ones():
    """JSON Schema cannot compose regexes; this is what catches the drift."""
    defs = common_defs()
    assert defs["qualifiedSlug"]["pattern"].endswith(defs["slug"]["pattern"].lstrip("^"))
    assert defs["tableCode"]["pattern"].startswith(defs["bookCode"]["pattern"].rstrip("$"))


# --- weapon seed: Special quality needs its rule text -------------------------


def _root_with_weapon_seed(tmp_path, **row):
    root = fixture_root(tmp_path)
    seed = root / "data" / "seed" / "weapon.seed.json"
    seed.parent.mkdir(parents=True)
    seed.write_text(json.dumps({"family": "weapon", "rows": [{"slug": "halberd", **row}]}), encoding="utf-8")
    return root


def test_special_weapon_without_rule_is_flagged(tmp_path):
    root = _root_with_weapon_seed(tmp_path, qualities=["special"], specialRule=None)
    assert "weapon: halberd has the 'special' quality but no specialRule" in errors_for(root)


def test_special_rule_with_mojibake_is_flagged(tmp_path):
    root = _root_with_weapon_seed(tmp_path, qualities=["special"], specialRule="a â€” b")
    assert "weapon: halberd specialRule contains mojibake" in errors_for(root)


def test_non_string_special_rule_is_an_error_not_a_crash(tmp_path):
    root = _root_with_weapon_seed(tmp_path, qualities=[], specialRule=5)
    assert "weapon: halberd specialRule must be a string or null" in errors_for(root)


def test_special_weapon_with_rule_passes(tmp_path):
    root = _root_with_weapon_seed(tmp_path, qualities=["special"], specialRule="Does a thing.")
    assert errors_for(root) == []


# --- seed text: no markdown bold, no page/chapter pointers ---------------------


def _root_with_seed(tmp_path, family, row):
    root = fixture_root(tmp_path)
    seed = root / "data" / "seed" / f"{family}.seed.json"
    seed.parent.mkdir(parents=True)
    seed.write_text(json.dumps({"family": family, "rows": [row]}), encoding="utf-8")
    return root


def test_bold_markdown_in_seed_text_is_flagged(tmp_path):
    root = _root_with_seed(tmp_path, "spell", {"slug": "glow", "description": "for **one hour**"})
    assert "spell: glow description contains markdown '**'" in errors_for(root)


def test_nested_seed_text_is_checked(tmp_path):
    root = _root_with_seed(tmp_path, "random_table", {"code": "X:1-1", "entries": [{"result": "**A** b"}]})
    assert "random_table: X:1-1 entries.result contains markdown '**'" in errors_for(root)


def test_page_reference_in_seed_text_is_flagged(tmp_path):
    root = _root_with_seed(tmp_path, "stat_block", {"slug": "hobgoblin", "description": "Wolves (see page 96)."})
    assert "stat_block: hobgoblin description contains a page reference" in errors_for(root)


def test_chapter_reference_in_seed_text_is_flagged(tmp_path):
    root = _root_with_seed(tmp_path, "talent", {"slug": "dark-magic", "description": "See Chapter 7: Magic."})
    assert "talent: dark-magic description contains a page reference" in errors_for(root)


def test_table_reference_is_allowed(tmp_path):
    root = _root_with_seed(tmp_path, "special_rule", {"slug": "x", "text": "Roll on Table 2-1: Expanded Chaos Mutations."})
    assert errors_for(root) == []

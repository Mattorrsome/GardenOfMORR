"""Direct unit tests for the AD-7 structural assertions, each on a synthetic
fixture per the story's task list."""

from __future__ import annotations

import pytest
from conftest import SCHEMA_DIR

from assertions import (
    assert_contiguous,
    assert_result_refs_resolve,
    assert_special_rule_references_resolve,
    assert_table_references_resolve,
    assert_unique_table_codes,
    validate_seed,
)
from errors import IngestError


# --- contiguity ---------------------------------------------------------


def test_contiguous_ranges_covering_1_to_n_are_accepted():
    assert_contiguous([(1, 50), (51, 100)], 100)  # does not raise


def test_a_gap_is_rejected_naming_it():
    with pytest.raises(IngestError, match="50-51"):
        assert_contiguous([(1, 49), (52, 100)], 100)


def test_an_overlap_is_rejected():
    with pytest.raises(IngestError, match="overlap"):
        assert_contiguous([(1, 60), (50, 100)], 100)


def test_ranges_stopping_short_of_n_are_rejected():
    with pytest.raises(IngestError):
        assert_contiguous([(1, 90)], 100)


# --- table-code uniqueness ------------------------------------------------


def test_unique_table_codes_are_accepted():
    assert_unique_table_codes(["WFRPCore:2-1", "OWB:2-1", "NDM:7-4"])  # does not raise


def test_duplicate_table_codes_are_rejected_naming_both():
    with pytest.raises(IngestError, match="WFRPCore:2-1"):
        assert_unique_table_codes(["WFRPCore:2-1", "WFRPCore:2-1"])


# --- table-reference resolution -------------------------------------------


def test_a_resolvable_table_reference_passes():
    assert_table_references_resolve(
        "See Table 9-1 for the full list.", "WFRPCore", {"WFRPCore:9-1"}
    )


def test_an_unresolvable_table_reference_is_rejected_naming_file_and_citation():
    with pytest.raises(IngestError, match="Table 9-9"):
        assert_table_references_resolve(
            "See Table 9-9 for the full list.",
            "WFRPCore",
            {"WFRPCore:9-1"},
            source="synthetic.md:1",
        )


# --- resultRef resolution (story 3) -----------------------------------------


def test_a_null_result_ref_is_accepted():
    entries = [{"result": "Wings", "resultRef": None}]
    assert_result_refs_resolve(entries, set())  # does not raise


def test_a_resolvable_result_ref_is_accepted():
    entries = [{"result": "The Beast Within", "resultRef": "the-beast-within"}]
    assert_result_refs_resolve(entries, {"the-beast-within"})  # does not raise


def test_a_dangling_result_ref_is_rejected_naming_the_entry_and_the_slug():
    entries = [{"result": "The Beast Within", "resultRef": "the-beast-wthin"}]
    with pytest.raises(IngestError, match="the-beast-wthin"):
        assert_result_refs_resolve(entries, {"the-beast-within"}, source="WFRPCore:9-1")


# --- special-rule cross-reference resolution ------------------------------


def test_a_resolvable_special_rule_pointer_passes():
    # Real corpus shape (Bestiary Creature Descriptions.md:130): the
    # bullet's OWN name ("Silent as the Beasts of the Woods") is what must
    # resolve, never the "See X" target ("Bestigors", a creature, not a
    # special_rule identity).
    assert_special_rule_references_resolve(
        "*Silent as the Beasts of the Woods:* See Bestigors for rules.",
        {"silent-as-the-beasts-of-the-woods"},
    )


def test_an_unresolvable_special_rule_pointer_is_rejected_naming_the_pointer():
    with pytest.raises(IngestError, match="Silent as the Beasts of the Woods"):
        assert_special_rule_references_resolve(
            "*Silent as the Beasts of the Woods:* See Bestigors for rules.", set(), source="synthetic.md:9"
        )


# --- schema validation before write ----------------------------------------


def test_a_valid_seed_row_passes_validation():
    doc = {
        "family": "source_book",
        "rows": [
            {"slug": "wfrp-core", "code": "WFRPCore", "title": "WFRP Core book", "description": None}
        ],
    }
    validate_seed(doc, SCHEMA_DIR / "source_book.seed.schema.json", SCHEMA_DIR)  # does not raise


def test_a_row_violating_its_schema_is_rejected_naming_the_field():
    doc = {
        "family": "source_book",
        "rows": [{"slug": "wfrp-core", "code": "WFRPCore", "title": "", "description": None}],
    }
    with pytest.raises(IngestError, match="title"):
        validate_seed(doc, SCHEMA_DIR / "source_book.seed.schema.json", SCHEMA_DIR)

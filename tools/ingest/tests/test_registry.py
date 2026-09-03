"""Direct unit tests for ``registry.SlugRegistry``.

Precedence, equal-precedence-fails-outright, missing-book-fails-outright and
reuse-across-runs (idempotency) -- all against a synthetic registry, per the
story's task list.
"""

from __future__ import annotations

import pytest
from conftest import TODAY, baseline_registry_doc

from errors import IngestError
from registry import Ask, SlugRegistry


def test_reuses_an_existing_identity_without_adding_a_row():
    doc = baseline_registry_doc(
        assignments=[
            {"slug": "orc", "family": "race", "name": "Orc", "book": "WFRPCore", "issued": TODAY}
        ]
    )
    reg = SlugRegistry(doc)
    slugs = reg.assign_all([Ask("race", "WFRPCore", "Orc", "orc")], TODAY)
    assert slugs == ["orc"]
    assert len(reg.assignments) == 1  # no duplicate row


def test_a_brand_new_slug_with_no_collision_is_issued_bare():
    reg = SlugRegistry(baseline_registry_doc())
    slugs = reg.assign_all([Ask("weapon", "WFRPCore", "Hand Weapon", "hand-weapon")], TODAY)
    assert slugs == ["hand-weapon"]
    assert reg.assignments[-1] == {
        "slug": "hand-weapon",
        "family": "weapon",
        "name": "Hand Weapon",
        "book": "WFRPCore",
        "issued": TODAY,
    }


def test_new_collision_unequal_precedence_higher_precedence_keeps_the_bare_slug():
    reg = SlugRegistry(baseline_registry_doc())
    asks = [
        Ask("weapon", "OWB", "Chaos Blade", "chaos-blade"),   # rank 10
        Ask("weapon", "WFRPCore", "Chaos Blade Prime", "chaos-blade"),  # rank 0, wins
    ]
    slugs = reg.assign_all(asks, TODAY)
    assert slugs == ["owb:chaos-blade", "chaos-blade"]


def test_new_collision_equal_precedence_fails_outright():
    doc = baseline_registry_doc(precedence={"WFRPCore": 0, "Alt": 0})
    reg = SlugRegistry(doc)
    asks = [
        Ask("weapon", "WFRPCore", "Thing A", "thing"),
        Ask("weapon", "Alt", "Thing B", "thing"),
    ]
    with pytest.raises(IngestError, match="no natural winner"):
        reg.assign_all(asks, TODAY)


def test_a_slug_the_registry_has_already_seen_is_never_reassigned():
    """The registry outranks precedence: a bare slug committed to a
    lower-precedence book in a prior run stays put even against a
    higher-precedence newcomer."""
    doc = baseline_registry_doc(
        assignments=[
            {"slug": "chaos-blade", "family": "weapon", "name": "First Claimant",
             "book": "OWB", "issued": TODAY}
        ]
    )
    reg = SlugRegistry(doc)
    slugs = reg.assign_all(
        [Ask("weapon", "WFRPCore", "Second Claimant", "chaos-blade")], TODAY
    )
    assert slugs == ["wfrpcore:chaos-blade"]


def test_missing_book_registered_but_absent_from_corpus_fails_outright():
    doc = baseline_registry_doc(
        assignments=[
            {"slug": "wight-blade", "family": "weapon", "name": "Wight Blade",
             "book": "OWB", "issued": TODAY}
        ]
    )
    reg = SlugRegistry(doc)
    with pytest.raises(IngestError, match="OWB"):
        reg.require_books_present({"WFRPCore", "NDM"})


def test_a_full_corpus_passes_the_presence_check():
    doc = baseline_registry_doc(
        assignments=[
            {"slug": "wight-blade", "family": "weapon", "name": "Wight Blade",
             "book": "OWB", "issued": TODAY}
        ]
    )
    reg = SlugRegistry(doc)
    reg.require_books_present({"WFRPCore", "OWB", "NDM"})  # does not raise


def test_an_unranked_book_cannot_be_assigned_a_slug():
    reg = SlugRegistry(baseline_registry_doc())
    with pytest.raises(IngestError, match="precedence"):
        reg.assign_all([Ask("weapon", "Unranked", "Thing", "thing")], TODAY)


def test_an_exact_duplicate_ask_is_rejected_as_a_duplicate_row_not_a_collision():
    """Two identical rows (e.g. an accidental duplicate in a hand-maintained
    mapping) must not be misreported as a precedence collision between a book
    and itself."""
    reg = SlugRegistry(baseline_registry_doc())
    asks = [
        Ask("source_book", "WFRPCore", "WFRP Core book", "wfrp-core"),
        Ask("source_book", "WFRPCore", "WFRP Core book", "wfrp-core"),
    ]
    with pytest.raises(IngestError, match="duplicate row"):
        reg.assign_all(asks, TODAY)


def test_missing_registry_keys_are_rejected_naming_them():
    with pytest.raises(IngestError, match="precedence"):
        SlugRegistry({"assignments": [], "tombstones": []})

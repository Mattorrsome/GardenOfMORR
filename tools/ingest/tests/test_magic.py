"""``Magic.md`` parser tests (story 6, data-model.md §1.4): the tier/lore
heading walker, the closed-enum ``Lore.type`` Petty-variant trap, the
nearest-enclosing ``IsNpcOnly`` marker scan (tier-level and lore-level),
``loreSkill`` extraction, the NDM 6-column spell table, the ritual bullet
grammar's non-schema-field folding, ``Shadowblood``'s bullet-format spell
shape plus its new ``talent`` row, and the cross-file dedup count.

All against the real corpus -- this batch has no synthetic substitute for
"the smallest real batch that exercises every shape" (ingestion.md's own
posture, already followed by ``test_talent.py``'s real-corpus assertions).
"""

from __future__ import annotations

from conftest import REPO_ROOT

from assertions import validate_seed
from parsers import magic, talent
from registry import SlugRegistry

SCHEMA_DIR = REPO_ROOT / "data" / "schema"


def _fresh_registry() -> SlugRegistry:
    doc = {"precedence": {"WFRPCore": 0, "OWB": 10, "NDM": 20}, "assignments": [], "tombstones": []}
    return SlugRegistry(doc)


def _build():
    magic_lines = magic.read_lines(REPO_ROOT / "Sources" / magic.SOURCE_FILE)
    vampire_lines = magic.read_lines(REPO_ROOT / "Sources" / magic.VAMPIRE_RULES_SOURCE_FILE)
    return magic.build(magic_lines, vampire_lines, _fresh_registry(), "2026-01-01")


# --- golden-file: schema validation, real counts ----------------------------


def test_the_real_corpus_yields_26_lore_rows_and_204_spell_rows_validating_clean():
    lore_rows, spell_rows, _dedup = _build()
    assert len(lore_rows) == 26
    assert len(spell_rows) == 204
    validate_seed({"family": "lore", "rows": lore_rows}, SCHEMA_DIR / "lore.seed.schema.json", SCHEMA_DIR)
    validate_seed({"family": "spell", "rows": spell_rows}, SCHEMA_DIR / "spell.seed.schema.json", SCHEMA_DIR)


def test_lore_and_spell_counts_by_book_match_the_manifest():
    from collections import Counter

    lore_rows, spell_rows, _dedup = _build()
    assert Counter(r["sourceBook"] for r in lore_rows) == {"WFRPCore": 24, "OWB": 1, "NDM": 1}
    assert Counter(r["sourceBook"] for r in spell_rows) == {"WFRPCore": 182, "OWB": 6, "NDM": 16}


# --- Lore.type's closed enum: the Petty-variant naming trap -----------------


def test_petty_magic_variants_are_all_type_petty_never_the_arcane_enum_value():
    lore_rows, _spell_rows, _dedup = _build()
    petty = {r["name"]: r for r in lore_rows if r["name"].startswith("Petty Magic")}
    assert set(petty) == {"Petty Magic (Arcane)", "Petty Magic (Divine)", "Petty Magic (Hedge)"}
    for name, row in petty.items():
        assert row["type"] == "Petty", f"{name}: expected type Petty, got {row['type']!r}"


def test_the_lore_of_spirits_is_a_tenth_divine_lore_sourced_owb():
    lore_rows, _spell_rows, _dedup = _build()
    spirits = next(r for r in lore_rows if r["name"] == "The Lore of Spirits")
    assert spirits["type"] == "Divine"
    assert spirits["sourceBook"] == "OWB"
    assert spirits["isNpcOnly"] is True
    assert spirits["loreSkill"] is None


def test_lesser_magic_has_no_sub_heading_and_is_one_lore_row():
    lore_rows, spell_rows, _dedup = _build()
    lesser = [r for r in lore_rows if r["name"] == "Lesser Magic"]
    assert len(lesser) == 1
    assert lesser[0]["type"] == "Lesser"
    lesser_spells = [r for r in spell_rows if r["loreSlug"] == lesser[0]["slug"]]
    assert len(lesser_spells) == 9  # 8 table spells + Shadowblood


# --- IsNpcOnly: nearest-enclosing marker, tier-level and lore-level ---------


def test_isnpcOnly_resolves_true_for_exactly_the_four_known_rows():
    lore_rows, _spell_rows, _dedup = _build()
    resolved_true = {r["name"] for r in lore_rows if r["isNpcOnly"]}
    assert resolved_true == {"The Lore of Chaos", "The Lore of Necromancy", "The Lore of Spirits", "The Lore of Nagash"}


def test_dark_lores_tier_level_marker_covers_both_sub_lores():
    lore_rows, _spell_rows, _dedup = _build()
    by_name = {r["name"]: r for r in lore_rows}
    assert by_name["The Lore of Chaos"]["isNpcOnly"] is True
    assert by_name["The Lore of Necromancy"]["isNpcOnly"] is True
    # A sibling tier with no marker of its own must not inherit one from
    # elsewhere in the file (the same nearest-enclosing scan must stop at
    # its own tier boundary).
    assert by_name["The Lore of Beasts"]["isNpcOnly"] is False
    assert by_name["Ritual Magic"]["isNpcOnly"] is False


def test_a_missing_npc_only_marker_is_a_real_ingest_failing_regression():
    """Mirrors `ingest.py`'s own post-parse assertion (`_assert_npc_only_lores_resolved`)."""
    lore_rows, _spell_rows, _dedup = _build()
    resolved_true = {r["name"] for r in lore_rows if r["isNpcOnly"]}
    expected = {"The Lore of Chaos", "The Lore of Necromancy", "The Lore of Spirits", "The Lore of Nagash"}
    assert expected <= resolved_true


# --- loreSkill: present only for the 8 Arcane + 2 Dark + Nagash -------------


def test_lore_skill_is_present_only_for_the_eleven_expected_lores():
    lore_rows, _spell_rows, _dedup = _build()
    expected_present = {
        "The Lore of Beasts", "The Lore of Death", "The Lore of Fire", "The Lore of the Heavens",
        "The Lore of Life", "The Lore of Light", "The Lore of Metal", "The Lore of Shadow",
        "The Lore of Chaos", "The Lore of Necromancy",
        "The Lore of Nagash",
    }
    present = {r["name"] for r in lore_rows if r["loreSkill"] is not None}
    assert present == expected_present


def test_lore_skill_parses_the_specialisation_parenthetical():
    lore_rows, _spell_rows, _dedup = _build()
    by_name = {r["name"]: r for r in lore_rows}
    assert by_name["The Lore of Beasts"]["loreSkill"] == {"skillSlug": "charm-animal", "specialisation": None}
    assert by_name["The Lore of the Heavens"]["loreSkill"] == {
        "skillSlug": "academic-knowledge", "specialisation": "Astronomy",
    }
    assert by_name["The Lore of Chaos"]["loreSkill"] == {
        "skillSlug": "speak-arcane-language", "specialisation": "Daemonic",
    }
    assert by_name["The Lore of Nagash"]["loreSkill"] == {
        "skillSlug": "speak-arcane-language", "specialisation": "High Nehekharan",
    }


# --- NDM 6-column spell table (Range/Duration) vs. the plain 4-column shape -


def test_only_the_lore_of_nagash_spells_carry_range_and_duration():
    lore_rows, spell_rows, _dedup = _build()
    nagash_slug = next(r["slug"] for r in lore_rows if r["name"] == "The Lore of Nagash")
    nagash_spells = [r for r in spell_rows if r["loreSlug"] == nagash_slug]
    assert len(nagash_spells) == 10
    for row in nagash_spells:
        assert row["range"] is not None
        assert row["duration"] is not None

    other_spells = [r for r in spell_rows if r["loreSlug"] != nagash_slug and r["name"] != "Shadowblood"]
    assert other_spells  # sanity: the filter actually matched something
    for row in other_spells:
        assert row["range"] is None
        # Shadowblood is excluded above (it prints a Duration, just no Range);
        # every remaining non-Nagash row (plain 4-column spells and rituals
        # alike) prints neither.
        assert row["duration"] is None


def test_a_nagash_spell_names_verbatim_range_and_duration():
    lore_rows, spell_rows, _dedup = _build()
    nagash_slug = next(r["slug"] for r in lore_rows if r["name"] == "The Lore of Nagash")
    gaze = next(r for r in spell_rows if r["loreSlug"] == nagash_slug and r["name"] == "Gaze of Nagash")
    assert gaze["range"] == "24 yards (12 squares)"
    assert gaze["duration"] == "1 round/Magic"
    assert gaze["ingredient"] == "A necromancer's eyeball"
    assert gaze["ingredientBonus"] == 2


def test_nagash_descriptions_are_matched_by_name_not_table_position():
    """Real-corpus finding: `The Lore of Nagash`'s description paragraphs are
    alphabetised, not printed in the table's own row order -- unlike every
    other lore in this batch."""
    lore_rows, spell_rows, _dedup = _build()
    nagash_slug = next(r["slug"] for r in lore_rows if r["name"] == "The Lore of Nagash")
    blight = next(r for r in spell_rows if r["loreSlug"] == nagash_slug and r["name"] == "Blight")
    assert "square mile" in blight["description"]
    fountains = next(r for r in spell_rows if r["loreSlug"] == nagash_slug and r["name"] == "Fountains of Blood")
    assert fountains["description"].startswith("All living creatures within range bleed more freely.")


# --- a spell-name collision across two different books resolves via AD-4 ---


def test_control_undead_collides_across_necromancy_and_nagash_and_resolves_by_precedence():
    lore_rows, spell_rows, _dedup = _build()
    matches = [r for r in spell_rows if r["name"] == "Control Undead"]
    assert len(matches) == 2
    by_book = {r["sourceBook"]: r for r in matches}
    assert by_book["WFRPCore"]["slug"] == "control-undead"  # WFRPCore wins the bare slug (precedence 0)
    assert by_book["NDM"]["slug"] == "ndm:control-undead"


# --- Ritual Magic: the bullet grammar, non-schema fields folded ------------


def test_ritual_non_schema_fields_fold_into_description_verbatim():
    _lore_rows, spell_rows, _dedup = _build()
    ritual = next(r for r in spell_rows if r["name"] == "The Beastly Transmogrification of the Omnipotent Tchar")
    assert ritual["loreSlug"] == "ritual-magic"
    assert ritual["sourceBook"] == "WFRPCore"
    assert ritual["castingNumber"] == 22
    assert ritual["castingTime"] == "4 hours"
    assert ritual["range"] is None
    assert ritual["target"] is None
    assert ritual["duration"] is None
    assert ritual["ingredient"] is None
    assert ritual["ingredientBonus"] is None
    for label in ("Type: Arcane", "Arcane Language: Daemonic", "Magic: 4", "XP: 400", "Ingredients:", "Conditions:", "Consequences:", "Description:"):
        assert label in ritual["description"], f"missing {label!r} in folded description"


def test_seven_rituals_total_across_both_books_all_pointing_at_one_lore_row():
    lore_rows, spell_rows, _dedup = _build()
    ritual_lore = next(r for r in lore_rows if r["name"] == "Ritual Magic")
    assert ritual_lore["type"] == "Ritual"
    assert ritual_lore["sourceBook"] == "WFRPCore"
    rituals = [r for r in spell_rows if r["loreSlug"] == ritual_lore["slug"]]
    assert len(rituals) == 7
    assert {r["sourceBook"] for r in rituals} == {"WFRPCore", "NDM"}
    names = {r["name"] for r in rituals}
    assert names == {
        "The Beastly Transmogrification of the Omnipotent Tchar",
        "The Awakening of the Slumbering Earth Dragon",
        "Father W'soran's Architect",
        "Legion of the Dead",
        "Rain of Blood",
        "Rebirth in Blood",
        "Summoning the Ship of the Damned",
    }


def test_a_rituals_trailing_effect_branches_fold_into_the_description_once():
    """Rebirth in Blood's two trailing '- **Casting Roll beaten by...**'
    bullets must not be double-counted (once as a bogus ritual-format field,
    once as description tail)."""
    _lore_rows, spell_rows, _dedup = _build()
    ritual = next(r for r in spell_rows if r["name"] == "Rebirth in Blood")
    assert ritual["description"].count("Casting Roll beaten by 5 or more") == 1


# --- Shadowblood: bullet-format spell, plus its new talent row -------------


def test_shadowblood_is_a_normal_spell_shape_in_an_abnormal_location():
    lore_rows, spell_rows, _dedup = _build()
    lesser_slug = next(r["slug"] for r in lore_rows if r["name"] == "Lesser Magic")
    shadowblood = next(r for r in spell_rows if r["name"] == "Shadowblood")
    assert shadowblood["loreSlug"] == lesser_slug
    assert shadowblood["sourceBook"] == "NDM"
    assert shadowblood["castingNumber"] == 14
    assert shadowblood["castingTime"] == "Full action"
    assert shadowblood["duration"] == "Instant"
    assert shadowblood["ingredient"] == "The blood of a Vampire"
    assert shadowblood["ingredientBonus"] == 2
    assert shadowblood["range"] is None
    assert shadowblood["target"] is None


def test_shadowblood_talent_row_exists_in_the_lesser_magic_expansion():
    lines = talent.read_lines(REPO_ROOT / "Sources" / talent.SOURCE_FILE)
    registry = _fresh_registry()
    rows = talent.build(lines, registry, "2026-01-01")
    shadowblood = next(r for r in rows if r["name"] == "Lesser Magic (Shadowblood)")
    assert shadowblood["slug"] == "lesser-magic-shadowblood"
    assert shadowblood["sourceBook"] == "NDM"
    assert shadowblood["isTrait"] is False


# --- deferred content never silently becomes a row --------------------------


def test_magic_items_and_out_of_scope_content_are_never_ingested():
    lore_rows, spell_rows, _dedup = _build()
    lore_names = {r["name"] for r in lore_rows}
    spell_names = {r["name"] for r in spell_rows}
    assert "Magic Items" not in lore_names
    assert "Controlling Summoned Undead" not in lore_names
    for deferred in ("Algrund's Orrery", "Asp Bow", "Spear of the Hierophant", "Ring of St. Horst",
                     "Tzeentch's Fire", "Uncontrollable Mutation"):
        assert deferred not in spell_names


# --- cross-file dedup: Magic.md <-> Vampire Rules.md ------------------------


def test_the_shared_duration_range_and_speak_arcane_language_text_is_detected_and_counted():
    _lore_rows, _spell_rows, dedup_count = _build()
    assert dedup_count > 0


def test_count_shared_lines_matches_by_heading_text_not_depth():
    """`Magic.md`'s copy sits at `###` (promoted per ingestion.md §2.6);
    `Vampire Rules.md`'s sits one level deeper at `####`, nested under its
    still-present `### The Black Art` wrapper. The two must still be
    recognised as the same shared block."""
    magic_lines = magic.read_lines(REPO_ROOT / "Sources" / magic.SOURCE_FILE)
    vampire_lines = magic.read_lines(REPO_ROOT / "Sources" / magic.VAMPIRE_RULES_SOURCE_FILE)
    assert magic.count_shared_lines(magic_lines, vampire_lines) == magic.count_shared_lines(
        magic_lines, vampire_lines
    )  # deterministic
    count = magic.count_shared_lines(magic_lines, vampire_lines)
    assert count >= 14  # the intro line, 2 labels, 6 Duration bullets, 4 Range bullets, the Nehekharan paragraph


def test_no_shared_lines_found_between_unrelated_texts():
    assert magic.count_shared_lines(["# Nothing", "just prose"], ["# Also nothing", "unrelated prose"]) == 0

"""Golden-file and edge-case tests for ``build.py``'s pipeline, against the
shared synthetic corpus (``conftest.py``) -- never the real committed seed
data, whose current, expected-to-fail state is exercised once, directly, by
running ``build.py`` against ``data/seed/`` (story 8's own Verification
section), not by a unit test here."""

from __future__ import annotations

import sqlite3

import pytest
from conftest import REPO_ROOT, SCHEMA_DIR, deep_copy_corpus, write_seed_dir

import build
from errors import IngestError

SCHEMA_DIR_ARG = REPO_ROOT / "data" / "schema"
assert SCHEMA_DIR_ARG == SCHEMA_DIR  # both names in play across the two conftest styles; keep them in sync


def _table_count(conn: sqlite3.Connection, table: str) -> int:
    return conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


def test_the_synthetic_corpus_builds_and_every_row_count_matches(tmp_path):
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert out_path.is_file()
    conn = sqlite3.connect(str(out_path))
    try:
        expected = {
            "SourceBook": 1, "Race": 1, "Skill": 2, "Talent": 2, "WeaponQuality": 1,
            "Insanity": 1, "Lore": 1, "Weapon": 1, "Armour": 1, "Trapping": 1,
            "Career": 2, "CreatureCareer": 2, "Spell": 1, "RandomTable": 2,
            "SpecialRule": 1, "StatBlock": 2, "CriticalEffect": 1, "PermanentInjury": 1,
        }
        for table, count in expected.items():
            assert _table_count(conn, table) == count, f"{table}: expected {count} row(s)"

        # The two-pass career exit edge and the either-family careerSlug
        # resolution both actually happened, not just "didn't error."
        assert _table_count(conn, "CareerExit") == 1
        assert _table_count(conn, "CreatureCareerExit") == 1
        stat_blocks = conn.execute("SELECT Slug, CareerSlug FROM StatBlock ORDER BY Slug").fetchall()
        by_slug = {row[0]: row[1] for row in stat_blocks}
        assert by_slug["johann-schmidt"] == "outlaw"  # resolved against career
        assert by_slug["bandit-chief-stat"] == "bandit-chief"  # resolved against creature_career

        # random_table's resultRef and its own supersededBy self-reference.
        entries = conn.execute("SELECT ResultRef FROM RandomTableEntry WHERE ResultRef IS NOT NULL").fetchall()
        assert len(entries) == 1
        old_table = conn.execute("SELECT SupersededBy FROM RandomTable WHERE Code = 'WFRPCore:9-8'").fetchone()
        assert old_table[0] is not None
    finally:
        conn.close()


def test_an_unresolved_reference_fails_naming_family_row_field_and_slug(tmp_path):
    corpus = deep_copy_corpus()
    corpus["career"]["rows"][0]["skillOptions"] = [[{"skillSlug": "no-such-skill", "specialisation": None}]]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError) as exc_info:
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    message = str(exc_info.value)
    assert "career" in message
    assert "outlaw" in message
    assert "skillOptions" in message
    assert "no-such-skill" in message
    assert not out_path.exists()


def test_a_skipped_row_surfaces_as_a_row_count_mismatch_too(tmp_path):
    """A race naming an unregistered source book is dropped (its own
    required, non-nullable reference failed) -- the resolution failure AND
    the resulting count mismatch must both surface, independently."""
    corpus = deep_copy_corpus()
    corpus["race"]["rows"][0]["sourceBook"] = "NoSuchBook"
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError) as exc_info:
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    message = str(exc_info.value)
    assert "unresolved source_book code 'NoSuchBook'" in message
    assert "row count mismatch" in message
    assert "table Race has 0 row(s), seed file declares 1" in message
    assert not out_path.exists()


def test_a_seed_file_violating_its_own_schema_fails_before_any_table_is_touched(tmp_path):
    corpus = deep_copy_corpus()
    del corpus["skill"]["rows"][0]["characteristic"]  # required field, per skill.seed.schema.json
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()
    # No stray temp file left behind either -- the mkstemp target itself,
    # not just the final name, must be cleaned up on this early a failure.
    leftovers = list(tmp_path.glob(".rules-*"))
    assert leftovers == []


def test_a_missing_required_seed_file_fails_cleanly(tmp_path):
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    (seed_dir / "career.seed.json").unlink()
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError, match="career"):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()


@pytest.mark.parametrize("family", ["critical_effect", "permanent_injury"])
def test_the_once_optional_families_are_now_required(tmp_path, family):
    """Story 30a: both seeds exist, so a missing one is a deleted file, not an empty table."""
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    (seed_dir / f"{family}.seed.json").unlink()
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError, match=f"required seed file missing: .*{family}"):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()


def test_slaughter_margin_computed_is_baked_except_for_the_benchmark_row(tmp_path):
    """Story 21: `build()` now shells out to `MarginBake` before the atomic rename, so
    `SlaughterMarginComputed` is populated for every non-`Benchmark` `StatBlock` -- the
    `Benchmark` row (`johann-schmidt`) doesn't duel itself and stays `NULL`, exactly as story 8
    left it before this story wired the bake in."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = dict(conn.execute("SELECT Slug, SlaughterMarginComputed FROM StatBlock").fetchall())
        assert rows["johann-schmidt"] is None  # Benchmark row: skipped, never duels itself
        assert rows["bandit-chief-stat"] is not None  # baked by MarginBake
        printed = conn.execute(
            "SELECT SlaughterMarginPrinted FROM StatBlock WHERE Slug = 'bandit-chief-stat'"
        ).fetchone()[0]
        assert printed == "Average"  # MarginBake never writes SlaughterMarginPrinted
    finally:
        conn.close()


def test_margin_bake_failure_aborts_the_build_with_no_artifact_written(tmp_path, monkeypatch):
    """Story 21's I/O matrix "Calibration regresses" row: a non-zero `MarginBake` exit must raise
    `IngestError` and leave `out_path` untouched, exactly like any other build failure -- covered
    here via a stand-in for `_run_margin_bake` rather than forcing a real calibration regression."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    def _fail(sqlite_path):
        raise IngestError("MarginBake failed (exit 1):\nCalibration: 0/1 (0.0%) within one step.")

    monkeypatch.setattr(build, "_run_margin_bake", _fail)

    with pytest.raises(IngestError, match="MarginBake failed"):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()


def test_a_real_calibration_regression_aborts_the_build_via_the_actual_marginbake_subprocess(tmp_path):
    """Unlike the test above, this drives the real `dotnet run ... MarginBake` subprocess end to
    end -- no monkeypatching `_run_margin_bake` -- so the exit-code plumbing between
    `MarginBaker.RunAsync`, `Program.Main`'s `return report.Passed ? 0 : 1`, and `build.py`'s
    `subprocess.run(...).returncode` check is exercised for real, not just in two disconnected
    halves. `bandit-chief-stat` (the corpus's one non-Benchmark stat block) duels the fixed-seed
    soldier and deterministically computes to a `Routine`-ish win rate (measured ~0.82 -> `Routine`)
    -- printing it as `Impossible` here puts it 5 label-steps away, well past the one-step
    tolerance, so this single row alone drives the pass rate to 0% and the real `MarginBake`
    process exits non-zero."""
    corpus = deep_copy_corpus()
    corpus["stat_block"]["rows"][1]["slaughterMarginPrinted"] = "Impossible"
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises(IngestError, match="MarginBake failed"):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()


def test_a_null_vs_zero_characteristic_stays_distinct(tmp_path):
    """bandit-chief-stat's Int/Fel are printed null (a dash) in the fixture;
    its BS is a real 30. A loader that ever defaults null to 0 -- or writes
    a sentinel like -1 -- fails this the same way the real Skeleton/Zombie
    distinction (data-model.md §1.5) would."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        row = conn.execute(
            "SELECT Int, Fel, BS FROM StatBlockCharacteristics sbc "
            "JOIN StatBlock sb ON sb.Id = sbc.StatBlockId WHERE sb.Slug = 'bandit-chief-stat'"
        ).fetchone()
        assert row == (None, None, 30)
    finally:
        conn.close()


def test_foreign_keys_are_enforced_at_the_database_level(tmp_path):
    """The database-level FK constraints (Boundaries: "a second line of
    defense") reject a direct insert violating referential integrity, not
    just the application-level resolve() calls."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"
    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO Race (Slug, Name, SourceBookId) VALUES (?, ?, ?)",
                ("orc", "Orc", 999999),
            )
    finally:
        conn.close()


# --- fix-pass additions: wildcard talents, GroupIndex, Parameter ----------


def test_a_wildcard_talent_option_loads_with_null_talent_id(tmp_path):
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        row = conn.execute(
            "SELECT TalentId, WildcardFamily, WildcardCount FROM CareerTalentOption "
            "WHERE WildcardFamily IS NOT NULL"
        ).fetchone()
        assert row == (None, "lesser-magic", 2)
    finally:
        conn.close()


def test_the_wildcard_check_constraint_rejects_both_null_and_both_set(tmp_path):
    """Exactly one of TalentId or (WildcardFamily, WildcardCount) must be
    non-null -- a database-level CHECK, not just loader discipline."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"
    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        career_id = conn.execute("SELECT Id FROM Career WHERE Slug = 'outlaw'").fetchone()[0]
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO CareerTalentOption (CareerId, GroupIndex, TalentId, WildcardFamily, WildcardCount) "
                "VALUES (?,?,NULL,NULL,NULL)",
                (career_id, 0),
            )
        talent_id = conn.execute("SELECT Id FROM Talent WHERE Slug = 'coolheaded'").fetchone()[0]
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO CareerTalentOption (CareerId, GroupIndex, TalentId, WildcardFamily, WildcardCount) "
                "VALUES (?,?,?,?,?)",
                (career_id, 0, talent_id, "lesser-magic", 2),
            )
    finally:
        conn.close()


def test_stat_block_weapon_and_talent_group_index_is_reconstructed_from_position(tmp_path):
    corpus = deep_copy_corpus()
    corpus["stat_block"]["rows"][0]["weapons"] = [
        [{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}],
        [{"weaponSlug": "hand-weapon", "quantity": None, "note": "second", "damageFormula": None}],
    ]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = conn.execute(
            "SELECT sbw.GroupIndex, sbw.Note FROM StatBlockWeapon sbw "
            "JOIN StatBlock sb ON sb.Id = sbw.StatBlockId WHERE sb.Slug = 'johann-schmidt' ORDER BY sbw.GroupIndex"
        ).fetchall()
        assert rows == [(0, None), (1, "second")]
    finally:
        conn.close()


def test_stat_block_talent_parameter_loads(tmp_path):
    corpus = deep_copy_corpus()
    corpus["stat_block"]["rows"][0]["talents"] = [[{"talentSlug": "coolheaded", "parameter": 3}]]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        row = conn.execute(
            "SELECT sbt.GroupIndex, sbt.Parameter FROM StatBlockTalent sbt "
            "JOIN StatBlock sb ON sb.Id = sbt.StatBlockId WHERE sb.Slug = 'johann-schmidt'"
        ).fetchone()
        assert row == (0, 3)
    finally:
        conn.close()


def test_stat_block_lore_and_spell_links_load(tmp_path):
    """Story 30b: `lores`/`spells` become StatBlockLore/StatBlockSpell rows."""
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        lores = conn.execute(
            "SELECT sb.Slug, l.Slug FROM StatBlockLore x JOIN StatBlock sb ON sb.Id = x.StatBlockId "
            "JOIN Lore l ON l.Id = x.LoreId"
        ).fetchall()
        spells = conn.execute(
            "SELECT sb.Slug, s.Slug FROM StatBlockSpell x JOIN StatBlock sb ON sb.Id = x.StatBlockId "
            "JOIN Spell s ON s.Id = x.SpellId"
        ).fetchall()
        assert lores == [("johann-schmidt", "petty-magic")]
        assert spells == [("johann-schmidt", "magic-dart")]
    finally:
        conn.close()


# --- story 8c additions: skills GroupIndex, weapon Quantity, nullable ------
# --- Weapon columns, and explicitChoiceOfN/ChooseN -------------------------


def test_stat_block_skill_group_index_is_reconstructed_from_position(tmp_path):
    corpus = deep_copy_corpus()
    corpus["stat_block"]["rows"][0]["skills"] = [
        [
            {"skillSlug": "gossip", "specialisation": None, "mastery": 0},
            {"skillSlug": "gossip", "specialisation": "History", "mastery": 0},
        ],
    ]
    corpus["skill"]["rows"][0]["isGrouped"] = True
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = conn.execute(
            "SELECT sbs.GroupIndex, sbs.Specialisation FROM StatBlockSkill sbs "
            "JOIN StatBlock sb ON sb.Id = sbs.StatBlockId WHERE sb.Slug = 'johann-schmidt' ORDER BY sbs.Specialisation"
        ).fetchall()
        assert rows == [(0, "History"), (0, None)] or rows == [(0, None), (0, "History")]
        assert {r[0] for r in rows} == {0}
    finally:
        conn.close()


def test_stat_block_weapon_quantity_loads(tmp_path):
    corpus = deep_copy_corpus()
    corpus["stat_block"]["rows"][0]["weapons"] = [[{"weaponSlug": "hand-weapon", "quantity": 2, "note": None, "damageFormula": None}]]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        row = conn.execute(
            "SELECT sbw.Quantity FROM StatBlockWeapon sbw JOIN StatBlock sb ON sb.Id = sbw.StatBlockId "
            "WHERE sb.Slug = 'johann-schmidt'"
        ).fetchone()
        assert row == (2,)
    finally:
        conn.close()


def test_natural_flags_and_weapon_override_are_loaded(tmp_path):
    corpus = deep_copy_corpus()
    horns = dict(corpus["weapon"]["rows"][0], slug="horns", name="Horns", cost=None, encumbrance=None,
                 availability=None, qualities=[], natural=True)
    corpus["weapon"]["rows"].append(horns)
    corpus["stat_block"]["rows"][0]["weapons"] = [[{"weaponSlug": "horns", "quantity": None, "note": None, "damageFormula": "SB-1"}]]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        assert conn.execute("SELECT Natural, Unarmed FROM Weapon WHERE Slug = 'horns'").fetchone() == (1, 0)
        assert conn.execute("SELECT DamageFormula FROM StatBlockWeapon").fetchall() == [("SB-1",)]
    finally:
        conn.close()


def test_test_bonuses_are_loaded(tmp_path):
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = conn.execute(
            "SELECT t.Slug, sr.Slug, s.Slug, b.Specialisations, b.Characteristic, b.Bonus, b.Condition FROM TestBonus b "
            "LEFT JOIN Talent t ON t.Id = b.TalentId LEFT JOIN SpecialRule sr ON sr.Id = b.SpecialRuleId "
            "LEFT JOIN Skill s ON s.Id = b.SkillId ORDER BY b.Id"
        ).fetchall()
        assert rows == [
            ("coolheaded", None, "gossip", None, None, 20, None),
            (None, "terror", None, None, "WP", -10, "terrified"),
        ]
    finally:
        conn.close()


def test_trapping_option_items_are_loaded(tmp_path):
    """2026-11-17: an option links zero or more trapping/weapon/armour rows, each by
    its own family's id, and keeps the unlinked rest of its text as `Remainder`."""
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        options = conn.execute(
            "SELECT o.GroupIndex, o.Text, o.Remainder FROM CareerTrappingOption o "
            "JOIN Career c ON c.Id = o.CareerId WHERE c.Slug = 'outlaw' ORDER BY o.Id"
        ).fetchall()
        assert options == [
            (0, "Rope", None),
            (1, "Hand Weapon and Leather Jack with a Spare Strap", "Spare Strap"),
            (1, "Guild licence", None),
        ]
        items = conn.execute(
            "SELECT o.Text, i.Kind, t.Slug, w.Slug, a.Slug, i.Quantity, i.Craftsmanship "
            "FROM CareerTrappingOptionItem i JOIN CareerTrappingOption o ON o.Id = i.CareerTrappingOptionId "
            "LEFT JOIN Trapping t ON t.Id = i.TrappingId LEFT JOIN Weapon w ON w.Id = i.WeaponId "
            "LEFT JOIN Armour a ON a.Id = i.ArmourId ORDER BY i.Id"
        ).fetchall()
        assert items == [
            ("Rope", "trapping", "rope", None, None, 1, None),
            ("Hand Weapon and Leather Jack with a Spare Strap", "weapon", None, "hand-weapon", None, 1, "Best"),
            ("Hand Weapon and Leather Jack with a Spare Strap", "armour", None, None, "leather-jack", 1, "Common"),
        ]
    finally:
        conn.close()


def test_talent_profile_bonuses_are_loaded(tmp_path):
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = conn.execute(
            "SELECT t.Slug, b.Characteristic, b.Bonus FROM TalentProfileBonus b JOIN Talent t ON t.Id = b.TalentId"
        ).fetchall()
        assert rows == [("coolheaded", "WP", 5)]
    finally:
        conn.close()


def test_weapon_encumbrance_and_availability_are_nullable(tmp_path):
    corpus = deep_copy_corpus()
    corpus["weapon"]["rows"][0]["encumbrance"] = None
    corpus["weapon"]["rows"][0]["availability"] = None
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        row = conn.execute("SELECT Encumbrance, Availability FROM Weapon WHERE Slug = 'hand-weapon'").fetchone()
        assert row == (None, None)
    finally:
        conn.close()


def test_an_explicit_choice_of_n_talent_option_loads_with_its_from_child_rows(tmp_path):
    corpus = deep_copy_corpus()
    corpus["career"]["rows"][0]["talentOptions"] = [
        [{"chooseN": 2, "from": ["coolheaded", "street-fighting"]}],
    ]
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        option = conn.execute(
            "SELECT Id, TalentId, WildcardFamily, WildcardCount, ChooseN FROM CareerTalentOption "
            "WHERE ChooseN IS NOT NULL"
        ).fetchone()
        assert option[1:] == (None, None, None, 2)
        from_rows = conn.execute(
            "SELECT TalentId FROM CareerTalentOptionFrom WHERE CareerTalentOptionId = ?", (option[0],)
        ).fetchall()
        assert len(from_rows) == 2
    finally:
        conn.close()


def test_the_talent_option_check_constraint_extends_to_choosen(tmp_path):
    """Exactly one of TalentId, the wildcard pair, or ChooseN must be
    non-null (story 8c: the CHECK extended, not replaced)."""
    corpus = deep_copy_corpus()
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"
    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        career_id = conn.execute("SELECT Id FROM Career WHERE Slug = 'outlaw'").fetchone()[0]
        talent_id = conn.execute("SELECT Id FROM Talent WHERE Slug = 'coolheaded'").fetchone()[0]
        # TalentId set alongside ChooseN: rejected.
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO CareerTalentOption (CareerId, GroupIndex, TalentId, WildcardFamily, WildcardCount, ChooseN) "
                "VALUES (?,?,?,NULL,NULL,?)",
                (career_id, 0, talent_id, 2),
            )
        # ChooseN alongside the wildcard pair: rejected.
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO CareerTalentOption (CareerId, GroupIndex, TalentId, WildcardFamily, WildcardCount, ChooseN) "
                "VALUES (?,?,NULL,?,?,?)",
                (career_id, 0, "lesser-magic", 2, 2),
            )
    finally:
        conn.close()


def test_slug_is_unique_per_table(tmp_path):
    corpus = deep_copy_corpus()
    corpus["race"]["rows"].append(dict(corpus["race"]["rows"][0]))  # byte-identical duplicate slug
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    with pytest.raises((IngestError, sqlite3.IntegrityError)):
        build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    assert not out_path.exists()


def test_weapon_special_rule_loads(tmp_path):
    corpus = deep_copy_corpus()
    corpus["weapon"]["rows"][0]["specialRule"] = "x"
    seed_dir = write_seed_dir(tmp_path, corpus)
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        assert conn.execute("SELECT SpecialRule FROM Weapon WHERE Slug = 'hand-weapon'").fetchone() == ("x",)
    finally:
        conn.close()


def test_creature_career_vampire_only_is_loaded(tmp_path):
    seed_dir = write_seed_dir(tmp_path, deep_copy_corpus())
    out_path = tmp_path / "rules.sqlite"

    build.build(seed_dir=seed_dir, schema_dir=SCHEMA_DIR, out_path=out_path)

    conn = sqlite3.connect(str(out_path))
    try:
        rows = conn.execute("SELECT Slug, VampireOnly FROM CreatureCareer ORDER BY Slug").fetchall()
        assert rows == [("bandit-chief", 0), ("bandit-lord", 1)]
    finally:
        conn.close()

#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["jsonschema>=4.26", "referencing>=0.36"]
# ///
"""The ingest entrypoint (CAP-1, story 2, 3 and 4).

Resolves slugs through the registry, asserts record counts against the
manifest, validates each seed envelope against its schema, and writes
``data/seed/<family>.seed.json`` -- unless ``--check``, which runs the full
pipeline and reports whether a write would have changed anything, without
touching the working tree.

Story 3 adds the second and third parsers: ``insanity`` (whose rows
``random_table``'s ``WFRPCore:9-1`` points at, so it must build first) and
``random_table`` itself, plus the per-column contiguity and resultRef
assertions that only make sense once entries exist.

Story 4 adds ``race``, ``career`` and ``creature_career``. ``race`` builds
before ``career`` since a career's ``raceRestriction`` needs real race
slugs (Table 2-5); the Career Entries/Exits symmetry check and the 60/53
heading-split count both live inside ``parsers.career.build`` itself
(asserted before this module ever sees the rows), not here.

Usage:
    uv run --with jsonschema --with referencing tools/ingest/ingest.py [--check]
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from errors import IngestError  # noqa: E402
from manifest import assert_counts, load as load_manifest  # noqa: E402
from registry import SlugRegistry  # noqa: E402
from assertions import (  # noqa: E402
    assert_contiguous,
    assert_result_refs_resolve,
    assert_unique_table_codes,
    validate_seed,
)
from parsers import (  # noqa: E402
    blood_gift,
    career,
    creature_career,
    critical_effect,
    equipment,
    insanity,
    magic,
    permanent_injury,
    random_table,
    skill,
    source_book,
    stat_block,
    talent,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def _seed_json(doc: dict) -> str:
    return json.dumps(doc, indent=2) + "\n"


def _assert_no_unextracted_rules(rows: list[dict]) -> None:
    """Story 5: `HasUnextractedRules` must resolve to the empty set --
    `Fear, Terror and Insanity.md` (story 3) closed the one Chapter IX gap
    the phrase match can find. A non-empty result here is a real
    regression, not a thing to allowlist (Boundaries)."""
    flagged = sorted(row["name"] for row in rows if row["hasUnextractedRules"])
    if flagged:
        raise IngestError(f"talent(s) with unresolved unextracted-rules flag (expected none): {flagged}")


_EXPECTED_NPC_ONLY_LORES = {"The Lore of Chaos", "The Lore of Necromancy", "The Lore of Spirits", "The Lore of Nagash"}


def _assert_npc_only_lores_resolved(rows: list[dict]) -> None:
    """Story 6 Boundaries: losing the ``> **NPC / Monster only.**`` marker
    for any of these four rows is a real ingest-failing regression, not a
    soft check -- named explicitly rather than merely "at least N true"."""
    resolved_true = {row["name"] for row in rows if row["isNpcOnly"]}
    missing = _EXPECTED_NPC_ONLY_LORES - resolved_true
    if missing:
        raise IngestError(f"lore(s) expected to resolve isNpcOnly=true did not: {sorted(missing)}")


_DIE_SIDES = re.compile(r"d(\d+)$")


def _die_bound(die_expression: str, code: str) -> int:
    """The contiguity bound is the die's own side count (`1d10` -> 10,
    `1d100` -> 100), not a hardcoded 100 -- DW-13's named bug, since 2-2/2-3
    roll `1d10`."""
    m = _DIE_SIDES.search(die_expression)
    if not m:
        raise IngestError(f"{code}: dieExpression {die_expression!r} has no trailing d<N>")
    return int(m.group(1))


def _validate_random_table_rows(rows: list[dict], insanity_slugs, blood_gift_slugs=frozenset()) -> None:
    assert_unique_table_codes(row["code"] for row in rows)

    by_column: dict[tuple[str, str | None], list[tuple[int, int]]] = defaultdict(list)
    bound_by_code: dict[str, int] = {}
    for row in rows:
        if row["dieExpression"] is None:
            continue  # a lookup's ranges are ordinal positions, not roll coverage
        bound_by_code[row["code"]] = _die_bound(row["dieExpression"], row["code"])
        for entry in row["entries"]:
            by_column[(row["code"], entry["columnKey"])].append((entry["rollMin"], entry["rollMax"]))
    for (code, column), ranges in by_column.items():
        try:
            assert_contiguous(ranges, bound_by_code[code])
        except IngestError as exc:
            column_label = f"column {column!r}" if column is not None else "its single column"
            raise IngestError(f"{code}: {column_label}: {exc}") from exc

    # Generic, not 9-1-specific: every row's entries may carry a resultRef,
    # and any non-null one must resolve. Every other table in this batch
    # carries resultRef: null uniformly, so this is a no-op for them. Two
    # tables now carry real references (WFRPCore:9-1 -> insanity, NDM:7-4 ->
    # blood_gift), so the known set is the union of both families' slugs.
    known_slugs = set(insanity_slugs) | set(blood_gift_slugs)
    for row in rows:
        assert_result_refs_resolve(row["entries"], known_slugs, source=row["code"])

    # 9-1-specific, because only 9-1 has a known 1:1 correspondence with
    # insanity content: a null resultRef here means the printed disorder name
    # and the extracted insanity name disagree, which is a real defect
    # (a typo in one extraction or the other) that must not pass silently as
    # "no reference intended" the way it legitimately does for every other table.
    nine_one = next((row for row in rows if row["code"] == "WFRPCore:9-1"), None)
    if nine_one is not None:
        unmapped = [e["result"] for e in nine_one["entries"] if e["resultRef"] is None]
        if unmapped:
            raise IngestError(
                f"WFRPCore:9-1: {len(unmapped)} entry(ies) have no resultRef -- the printed "
                f"name and the extracted insanity name disagree: {unmapped}"
            )

    # NDM:7-4-specific, belt-and-suspenders with build_grid's own name_to_slug
    # miss check (which already raises at build time) -- mirrors the 9-1
    # generic resolve check above, scoped to blood_gift_slugs specifically.
    ndm_seven_four = next((row for row in rows if row["code"] == "NDM:7-4"), None)
    if ndm_seven_four is not None:
        assert_result_refs_resolve(ndm_seven_four["entries"], blood_gift_slugs, source="NDM:7-4")


def run(*, check: bool, root: Path = REPO_ROOT) -> int:
    schema_dir = root / "data" / "schema"
    registry_file = root / "data" / "slugs" / "registry.json"
    manifest_file = root / "data" / "manifest" / "manifest.json"
    mapping_file = root / "data" / "mappings" / "source_books.json"
    sources_dir = root / "Sources"
    seed_dir = root / "data" / "seed"

    today = dt.datetime.now(dt.UTC).date().isoformat()
    manifest = load_manifest(manifest_file)
    registry = SlugRegistry.load(registry_file)

    mapping = source_book.load_mapping(mapping_file)
    source_book.check_mapping_matches_registry(mapping, registry.precedence)

    corpus_books = {row["code"] for row in mapping}
    registry.require_books_present(corpus_books)

    source_book_rows = source_book.build_rows(mapping, registry, today)

    insanity_lines = insanity.read_lines(sources_dir / insanity.SOURCE_FILE)
    insanity_rows, name_to_slug = insanity.build(insanity_lines, "WFRPCore", registry, today)

    blood_gift_lines = blood_gift.read_lines(sources_dir / blood_gift.SOURCE_FILE)
    blood_gift_rows, blood_gift_name_to_slug = blood_gift.build(blood_gift_lines, "NDM", registry, today)

    random_table_rows = random_table.build_rows(sources_dir, corpus_books, name_to_slug, blood_gift_name_to_slug)
    critical_effect_rows = critical_effect.build_rows(sources_dir)
    permanent_injury_rows = permanent_injury.build(
        permanent_injury.read_lines(sources_dir / permanent_injury.SOURCE_FILE),
        "WFRPCore",
        registry,
        today,
        permanent_injury.load_resolutions(root / permanent_injury.MAPPING_FILE),
    )

    career_lines = career.read_lines(sources_dir / career.SOURCE_FILE)
    race_lines = career.read_lines(sources_dir / career.RACE_SOURCE_FILE)
    career_rows, race_rows = career.build(career_lines, race_lines, "WFRPCore", registry, today)

    creature_career_lines = creature_career.read_lines(sources_dir / creature_career.SOURCE_FILE)
    vampire_rules_lines = creature_career.read_lines(sources_dir / creature_career.VAMPIRE_RULES_SOURCE_FILE)
    creature_career_rows = creature_career.build(
        creature_career_lines, corpus_books, registry, today, vampire_rules_lines=vampire_rules_lines
    )

    skill_lines = skill.read_lines(sources_dir / skill.SOURCE_FILE)
    grouped_skill_slugs = skill.compute_grouped_slugs(career_rows, creature_career_rows)
    skill_rows = skill.build(skill_lines, "WFRPCore", registry, today, grouped_skill_slugs)

    talent_lines = talent.read_lines(sources_dir / talent.SOURCE_FILE)
    talent_rows = talent.build(talent_lines, registry, today)
    _assert_no_unextracted_rules(talent_rows)

    equipment_lines = equipment.read_lines(sources_dir / equipment.SOURCE_FILE)
    weapon_quality_rows, quality_name_to_slug = equipment.build_weapon_qualities(
        equipment_lines, "WFRPCore", registry, today
    )
    weapon_rows = equipment.build_weapons(equipment_lines, "WFRPCore", registry, today, quality_name_to_slug)
    weapon_rows = weapon_rows + equipment.build_hand_authored_weapons(weapon_rows, registry, today)
    armour_rows = equipment.build_armour(equipment_lines, "WFRPCore", registry, today)
    trapping_rows = equipment.build_trappings(equipment_lines, "WFRPCore", registry, today)

    magic_lines = magic.read_lines(sources_dir / magic.SOURCE_FILE)
    magic_vampire_rules_lines = magic.read_lines(sources_dir / magic.VAMPIRE_RULES_SOURCE_FILE)
    lore_rows, spell_rows, magic_dedup_count = magic.build(magic_lines, magic_vampire_rules_lines, registry, today)

    stat_block_bestiary_lines = stat_block.read_lines(sources_dir / stat_block.BESTIARY_SOURCE_FILE)
    stat_block_npcs_lines = stat_block.read_lines(sources_dir / stat_block.COMMON_NPCS_SOURCE_FILE)
    stat_block_animals_lines = stat_block.read_lines(sources_dir / stat_block.COMMON_ANIMALS_SOURCE_FILE)
    stat_block_mounts_lines = stat_block.read_lines(sources_dir / stat_block.MOUNTS_SOURCE_FILE)
    hit_locations = stat_block.load_hit_locations(root / "data" / "mappings" / "hit_locations.json")
    race_name_to_slug = {row["name"]: row["slug"] for row in race_rows}
    career_name_to_slug = {row["name"].lower(): row["slug"] for row in career_rows}
    creature_career_name_to_slug = {row["name"].lower(): row["slug"] for row in creature_career_rows}
    stat_block_rows, special_rule_rows = stat_block.build(
        stat_block_bestiary_lines,
        stat_block_npcs_lines,
        stat_block_animals_lines,
        stat_block_mounts_lines,
        corpus_books,
        registry,
        today,
        race_name_to_slug,
        career_name_to_slug,
        creature_career_name_to_slug,
        hit_locations,
        lore_rows,
        spell_rows,
    )

    docs = {
        source_book.FAMILY: {"family": source_book.FAMILY, "rows": source_book_rows},
        insanity.FAMILY: {"family": insanity.FAMILY, "rows": insanity_rows},
        blood_gift.FAMILY: {"family": blood_gift.FAMILY, "rows": blood_gift_rows},
        random_table.FAMILY: {"family": random_table.FAMILY, "rows": random_table_rows},
        critical_effect.FAMILY: {"family": critical_effect.FAMILY, "rows": critical_effect_rows},
        permanent_injury.FAMILY: {"family": permanent_injury.FAMILY, "rows": permanent_injury_rows},
        career.RACE_FAMILY: {"family": career.RACE_FAMILY, "rows": race_rows},
        career.FAMILY: {"family": career.FAMILY, "rows": career_rows},
        creature_career.FAMILY: {"family": creature_career.FAMILY, "rows": creature_career_rows},
        skill.FAMILY: {"family": skill.FAMILY, "rows": skill_rows},
        talent.FAMILY: {"family": talent.FAMILY, "rows": talent_rows},
        equipment.WEAPON_QUALITY_FAMILY: {"family": equipment.WEAPON_QUALITY_FAMILY, "rows": weapon_quality_rows},
        equipment.WEAPON_FAMILY: {"family": equipment.WEAPON_FAMILY, "rows": weapon_rows},
        equipment.ARMOUR_FAMILY: {"family": equipment.ARMOUR_FAMILY, "rows": armour_rows},
        equipment.TRAPPING_FAMILY: {"family": equipment.TRAPPING_FAMILY, "rows": trapping_rows},
        magic.LORE_FAMILY: {"family": magic.LORE_FAMILY, "rows": lore_rows},
        magic.SPELL_FAMILY: {"family": magic.SPELL_FAMILY, "rows": spell_rows},
        stat_block.FAMILY: {"family": stat_block.FAMILY, "rows": stat_block_rows},
        stat_block.SPECIAL_RULE_FAMILY: {"family": stat_block.SPECIAL_RULE_FAMILY, "rows": special_rule_rows},
    }
    for family, doc in docs.items():
        validate_seed(doc, schema_dir / f"{family}.seed.schema.json", schema_dir)

    insanity_slugs = {row["slug"] for row in insanity_rows}
    blood_gift_slugs = {row["slug"] for row in blood_gift_rows}
    _validate_random_table_rows(random_table_rows, insanity_slugs, blood_gift_slugs)
    _assert_npc_only_lores_resolved(lore_rows)

    source_book_counts: dict[str, int] = {}
    for row in source_book_rows:
        source_book_counts[row["code"]] = source_book_counts.get(row["code"], 0) + 1
    insanity_counts: dict[str, int] = {}
    for row in insanity_rows:
        insanity_counts[row["sourceBook"]] = insanity_counts.get(row["sourceBook"], 0) + 1
    blood_gift_counts: dict[str, int] = {}
    for row in blood_gift_rows:
        blood_gift_counts[row["sourceBook"]] = blood_gift_counts.get(row["sourceBook"], 0) + 1
    random_table_counts: dict[str, int] = {}
    for row in random_table_rows:
        random_table_counts[row["sourceBook"]] = random_table_counts.get(row["sourceBook"], 0) + 1
    critical_effect_counts: dict[str, int] = {}
    for row in critical_effect_rows:
        critical_effect_counts[row["sourceBook"]] = critical_effect_counts.get(row["sourceBook"], 0) + 1
    permanent_injury_counts: dict[str, int] = {}
    for row in permanent_injury_rows:
        permanent_injury_counts[row["sourceBook"]] = permanent_injury_counts.get(row["sourceBook"], 0) + 1
    race_counts: dict[str, int] = {}
    for row in race_rows:
        race_counts[row["sourceBook"]] = race_counts.get(row["sourceBook"], 0) + 1
    career_counts: dict[str, int] = {}
    for row in career_rows:
        career_counts[row["sourceBook"]] = career_counts.get(row["sourceBook"], 0) + 1
    creature_career_counts: dict[str, int] = {}
    for row in creature_career_rows:
        creature_career_counts[row["sourceBook"]] = creature_career_counts.get(row["sourceBook"], 0) + 1
    skill_counts: dict[str, int] = {}
    for row in skill_rows:
        skill_counts[row["sourceBook"]] = skill_counts.get(row["sourceBook"], 0) + 1
    talent_counts: dict[str, int] = {}
    for row in talent_rows:
        talent_counts[row["sourceBook"]] = talent_counts.get(row["sourceBook"], 0) + 1
    weapon_quality_counts: dict[str, int] = {}
    for row in weapon_quality_rows:
        weapon_quality_counts[row["sourceBook"]] = weapon_quality_counts.get(row["sourceBook"], 0) + 1
    weapon_counts: dict[str, int] = {}
    for row in weapon_rows:
        weapon_counts[row["sourceBook"]] = weapon_counts.get(row["sourceBook"], 0) + 1
    armour_counts: dict[str, int] = {}
    for row in armour_rows:
        armour_counts[row["sourceBook"]] = armour_counts.get(row["sourceBook"], 0) + 1
    trapping_counts: dict[str, int] = {}
    for row in trapping_rows:
        trapping_counts[row["sourceBook"]] = trapping_counts.get(row["sourceBook"], 0) + 1
    lore_counts: dict[str, int] = {}
    for row in lore_rows:
        lore_counts[row["sourceBook"]] = lore_counts.get(row["sourceBook"], 0) + 1
    spell_counts: dict[str, int] = {}
    for row in spell_rows:
        spell_counts[row["sourceBook"]] = spell_counts.get(row["sourceBook"], 0) + 1
    stat_block_counts: dict[str, int] = {}
    for row in stat_block_rows:
        stat_block_counts[row["sourceBook"]] = stat_block_counts.get(row["sourceBook"], 0) + 1
    special_rule_counts: dict[str, int] = {}
    for row in special_rule_rows:
        special_rule_counts[row["sourceBook"]] = special_rule_counts.get(row["sourceBook"], 0) + 1

    for book in registry.precedence:
        assert_counts(manifest, book, source_book.FAMILY, live=source_book_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, insanity.FAMILY, live=insanity_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, blood_gift.FAMILY, live=blood_gift_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, random_table.FAMILY, live=random_table_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, critical_effect.FAMILY, live=critical_effect_counts.get(book, 0), retired=0)
        assert_counts(
            manifest, book, permanent_injury.FAMILY, live=permanent_injury_counts.get(book, 0), retired=0
        )
        assert_counts(manifest, book, career.RACE_FAMILY, live=race_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, career.FAMILY, live=career_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, creature_career.FAMILY, live=creature_career_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, skill.FAMILY, live=skill_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, talent.FAMILY, live=talent_counts.get(book, 0), retired=0)
        assert_counts(
            manifest, book, equipment.WEAPON_QUALITY_FAMILY, live=weapon_quality_counts.get(book, 0), retired=0
        )
        assert_counts(manifest, book, equipment.WEAPON_FAMILY, live=weapon_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, equipment.ARMOUR_FAMILY, live=armour_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, equipment.TRAPPING_FAMILY, live=trapping_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, magic.LORE_FAMILY, live=lore_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, magic.SPELL_FAMILY, live=spell_counts.get(book, 0), retired=0)
        assert_counts(manifest, book, stat_block.FAMILY, live=stat_block_counts.get(book, 0), retired=0)
        assert_counts(
            manifest, book, stat_block.SPECIAL_RULE_FAMILY, live=special_rule_counts.get(book, 0), retired=0
        )

    seed_paths = {family: seed_dir / f"{family}.seed.json" for family in docs}
    new_seed_texts = {family: _seed_json(doc) for family, doc in docs.items()}
    old_seed_texts = {
        family: (path.read_text(encoding="utf-8") if path.is_file() else None)
        for family, path in seed_paths.items()
    }

    new_registry_text = registry.dumps()
    old_registry_text = registry_file.read_text(encoding="utf-8")

    would_change = new_registry_text != old_registry_text or any(
        new_seed_texts[family] != old_seed_texts[family] for family in docs
    )

    if check:
        if would_change:
            print("--check: a write would change the working tree", file=sys.stderr)
            return 1
        print("--check: no diff")
        return 0

    seed_dir.mkdir(parents=True, exist_ok=True)
    for family, path in seed_paths.items():
        path.write_text(new_seed_texts[family], encoding="utf-8")
    if new_registry_text != old_registry_text:
        registry.write(registry_file)
    for family, path in seed_paths.items():
        print(f"wrote {path.relative_to(root).as_posix()}: {len(docs[family]['rows'])} row(s)")
    print(
        f"magic: collapsed {magic_dedup_count} duplicate line(s) shared between "
        f"{magic.SOURCE_FILE} and {magic.VAMPIRE_RULES_SOURCE_FILE} (watched metric, story 6 Boundaries)"
    )
    return 0


def main(argv: list[str]) -> int:
    args = argv[1:]
    unrecognized = [a for a in args if a != "--check"]
    if unrecognized:
        print(f"usage: ingest.py [--check] -- unrecognized argument(s): {unrecognized}", file=sys.stderr)
        return 2
    try:
        return run(check="--check" in args)
    except IngestError as exc:
        print(f"ingest failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))

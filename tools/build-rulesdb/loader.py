"""Per-family loaders and the slug-resolution helpers (story 8).

Each ``load_<family>`` function inserts one seed family's rows into the
already-created schema (``schema.py``), registers the family's
slug -> internal-id map on ``Ids`` as it goes, and resolves every forward
reference it carries against maps already built by earlier families.
Nothing here decides *order* -- that is ``build.py``'s job, matching the
dependency order ``stories/8-build-rulesdb.md`` lays out.

**Resolution failures are collected, not raised on the spot.** A miss is
appended to the shared ``errors`` list (family, row, field, missing slug --
the same four things the spec's Boundaries names) and the loader carries on:
a top-level row is only ever dropped when one of *its own* required,
non-nullable references fails (`sourceBook` on every family; `loreSlug` on
`spell`) -- a merely-optional or child-link reference that fails to resolve
just leaves that one link out and keeps the parent row. This is what makes
one real-corpus run name the *whole* ~150-item list DW-22/DEF-4-7 describe,
spanning several families, rather than stopping at the first miss the way a
raise-per-mismatch check would -- the same "collect, then raise once" shape
``assertions.validate_seed`` already uses for schema violations. ``build.py``
raises a single ``IngestError`` from the accumulated list once every family
has had its turn, before anything is written.

Post-load row-count assertions (`assert_family_count`) are collected the
same way, and independently of resolution: a family that resolves every
reference correctly but still drops an unrelated row must also surface here.
"""

from __future__ import annotations

import json

from errors import IngestError  # reused, unedited (tools/ingest)


class Ids:
    """The in-memory ``family -> {slug: internal_id}`` map, plus two maps
    keyed differently because their families are not slug-addressed:
    ``books`` (SourceBook, keyed by its ``Code`` -- every other family's
    ``sourceBook`` field names a book's code, not its slug) and ``tables``
    (RandomTable, keyed by its book-namespaced ``Code``, data-model.md
    §1.7)."""

    def __init__(self) -> None:
        self.books: dict[str, int] = {}
        self.slugs: dict[str, dict[str, int]] = {}
        self.tables: dict[str, int] = {}

    def put(self, family: str, slug: str, id_: int) -> None:
        self.slugs.setdefault(family, {})[slug] = id_

    def get(self, family: str, slug: str) -> int | None:
        return self.slugs.get(family, {}).get(slug)

    def any_slug_known(self, slug: str) -> bool:
        return any(slug in table for table in self.slugs.values())


def resolve(
    ids: Ids, family: str, slug: str, *, errors: list[str], source: str, row: str, field: str,
    fallback_book: str | None = None,
) -> int | None:
    """A bare candidate slug (`DW-14`'s "unvalidated forward reference" --
    every parser emits one without knowing whether it will win or lose its
    own family's AD-4 bare-slug contest) can genuinely lose that contest to
    a *different* family's identity that happened to claim the same bare
    name first (`wight-blade`/`horn`, both already committed to
    `special_rule` before `weapon` ever tried to claim them -- `DEF-8`/
    `DEF-9`). When `fallback_book` is given and the bare slug misses, try
    the book-qualified form (`f"{book.lower()}:{slug}"`) before reporting
    unresolved -- the caller's own `sourceBook` already names the book the
    reference almost certainly belongs to, so this is a targeted retry, not
    a search."""
    found = ids.get(family, slug)
    if found is None and fallback_book is not None:
        found = ids.get(family, f"{fallback_book.lower()}:{slug}")
    if found is None:
        errors.append(f"{source}: row {row!r}: field {field!r}: unresolved {family} slug {slug!r}")
    return found


def resolve_book(ids: Ids, code: str, *, errors: list[str], source: str, row: str) -> int | None:
    found = ids.books.get(code)
    if found is None:
        errors.append(f"{source}: row {row!r}: field 'sourceBook': unresolved source_book code {code!r}")
    return found


def career_or_creature_career_resolves(ids: Ids, slug: str) -> bool:
    """`careerSlug` (data-model.md §1.5) may name a `career` or a
    `creature_career` row -- one field, not two: a second field would be two
    owners of one pointer with nothing to keep them exclusive, per §1.5's
    own note."""
    return ids.get("career", slug) is not None or ids.get("creature_career", slug) is not None


def assert_family_count(conn, table: str, family: str, expected: int, errors: list[str]) -> None:
    """Post-load row-count assertion (Boundaries), independent of and in
    addition to slug resolution: a loader that resolves every reference
    correctly could still silently drop or duplicate an unrelated row."""
    actual = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    if actual != expected:
        errors.append(
            f"{family}: post-load row count mismatch: table {table} has {actual} row(s), "
            f"seed file declares {expected}"
        )


# ---------------------------------------------------------------- §1.1 ----


def load_source_book(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        cur = conn.execute(
            "INSERT INTO SourceBook (Code, Title, Description) VALUES (?,?,?)",
            (r["code"], r["title"], r["description"]),
        )
        ids.books[r["code"]] = cur.lastrowid
    assert_family_count(conn, "SourceBook", "source_book", len(rows), errors)


def load_race(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="race", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Race (Slug, Name, SourceBookId) VALUES (?,?,?)",
            (r["slug"], r["name"], book_id),
        )
        ids.put("race", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Race", "race", len(rows), errors)


def load_skill(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="skill", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Skill (Slug, Name, Characteristic, Type, Description, IsGrouped, SourceBookId) "
            "VALUES (?,?,?,?,?,?,?)",
            (r["slug"], r["name"], r["characteristic"], r["type"], r["description"], int(r["isGrouped"]), book_id),
        )
        ids.put("skill", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Skill", "skill", len(rows), errors)


def _load_test_bonuses(
    conn, ids: Ids, r: dict, errors: list[str], *, source: str,
    talent_id: int | None = None, special_rule_id: int | None = None,
) -> None:
    """A talent's or special rule's authored `testBonuses` -- one TestBonus row each."""
    for b in r["testBonuses"]:
        skill_id = None
        if b["skillSlug"] is not None:
            skill_id = resolve(ids, "skill", b["skillSlug"], errors=errors, source=source, row=r["slug"], field="testBonuses")
            if skill_id is None:
                continue
        conn.execute(
            "INSERT INTO TestBonus (TalentId, SpecialRuleId, SkillId, Specialisations, Characteristic, Bonus, Condition) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                talent_id, special_rule_id, skill_id,
                json.dumps(b["specialisations"]) if b["specialisations"] is not None else None,
                b["characteristic"], b["bonus"], b["condition"],
            ),
        )


def load_talent(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="talent", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Talent (Slug, Name, Description, MaxTimes, IsTrait, HasUnextractedRules, SourceBookId) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                r["slug"],
                r["name"],
                r["description"],
                r["maxTimes"],
                int(r["isTrait"]),
                int(r["hasUnextractedRules"]),
                book_id,
            ),
        )
        ids.put("talent", r["slug"], cur.lastrowid)
        _load_test_bonuses(conn, ids, r, errors, source="talent", talent_id=cur.lastrowid)
        conn.executemany(
            "INSERT INTO TalentProfileBonus (TalentId, Characteristic, Bonus) VALUES (?,?,?)",
            [(cur.lastrowid, b["characteristic"], b["bonus"]) for b in r["startingProfileBonus"]],
        )
    assert_family_count(conn, "Talent", "talent", len(rows), errors)


def load_weapon_quality(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="weapon_quality", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO WeaponQuality (Slug, Name, Description, SourceBookId) VALUES (?,?,?,?)",
            (r["slug"], r["name"], r["description"], book_id),
        )
        ids.put("weapon_quality", r["slug"], cur.lastrowid)
    assert_family_count(conn, "WeaponQuality", "weapon_quality", len(rows), errors)


def load_insanity(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="insanity", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Insanity (Slug, Name, Description, SourceBookId) VALUES (?,?,?,?)",
            (r["slug"], r["name"], r["description"], book_id),
        )
        ids.put("insanity", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Insanity", "insanity", len(rows), errors)


def load_lore(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs `skill` (§1.4's `loreSkill` is a skill link, resolved here).
    `loreSkill` is optional on the row (nullable columns), so a miss here
    logs an error and stores NULL rather than dropping the Lore row."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="lore", row=r["slug"])
        if book_id is None:
            continue
        skill_link = r["loreSkill"]
        skill_id = None
        specialisation = None
        if skill_link is not None:
            skill_id = resolve(
                ids, "skill", skill_link["skillSlug"], errors=errors, source="lore", row=r["slug"],
                field="loreSkill.skillSlug",
            )
            specialisation = skill_link["specialisation"]
        cur = conn.execute(
            "INSERT INTO Lore (Slug, Name, Type, LoreSkillId, LoreSkillSpecialisation, IsNpcOnly, SourceBookId) "
            "VALUES (?,?,?,?,?,?,?)",
            (r["slug"], r["name"], r["type"], skill_id, specialisation, int(r["isNpcOnly"]), book_id),
        )
        ids.put("lore", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Lore", "lore", len(rows), errors)


# ---------------------------------------------------------------- §1.3 ----


def load_weapon(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs `weapon_quality`. A quality that fails to resolve just drops
    that one `WeaponQualityLink` row; the weapon itself still loads."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="weapon", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Weapon (Slug, Name, Class, Cost, Encumbrance, GroupName, DamageFormula, Range, Reload, "
            "Availability, TwoHanded, Natural, Unarmed, SpecialRule, SourceBookId) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                r["slug"],
                r["name"],
                r["class"],
                r["cost"],
                r["encumbrance"],
                r["groupName"],
                r["damageFormula"],
                r["range"],
                r["reload"],
                r["availability"],
                int(r["twoHanded"]),
                int(r["natural"]),
                int(r["unarmed"]),
                r["specialRule"],
                book_id,
            ),
        )
        weapon_id = cur.lastrowid
        ids.put("weapon", r["slug"], weapon_id)
        for quality_slug in r["qualities"]:
            quality_id = resolve(
                ids, "weapon_quality", quality_slug, errors=errors, source="weapon", row=r["slug"], field="qualities"
            )
            if quality_id is None:
                continue
            conn.execute(
                "INSERT INTO WeaponQualityLink (WeaponId, QualityId) VALUES (?,?)",
                (weapon_id, quality_id),
            )
    assert_family_count(conn, "Weapon", "weapon", len(rows), errors)


def load_armour(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="armour", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Armour (Slug, Name, Type, Cost, Encumbrance, LocationsCovered, ArmourPoints, "
            "Availability, SourceBookId) VALUES (?,?,?,?,?,?,?,?,?)",
            (
                r["slug"],
                r["name"],
                r["type"],
                r["cost"],
                r["encumbrance"],
                json.dumps(r["locationsCovered"]),
                r["armourPoints"],
                r["availability"],
                book_id,
            ),
        )
        ids.put("armour", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Armour", "armour", len(rows), errors)


def load_trapping(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="trapping", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Trapping (Slug, Name, Category, Cost, Encumbrance, Availability, SourceBookId) "
            "VALUES (?,?,?,?,?,?,?)",
            (r["slug"], r["name"], r["category"], r["cost"], r["encumbrance"], r["availability"], book_id),
        )
        ids.put("trapping", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Trapping", "trapping", len(rows), errors)


# --------------------------------------------------------- choice groups --


def _insert_skill_options(conn, table: str, parent_col: str, parent_id: int, options, *, ids, errors, source, row) -> None:
    for group_index, group in enumerate(options):
        for opt in group:
            skill_id = resolve(ids, "skill", opt["skillSlug"], errors=errors, source=source, row=row, field="skillOptions")
            if skill_id is None:
                continue
            conn.execute(
                f"INSERT INTO {table} ({parent_col}, GroupIndex, SkillId, Specialisation) VALUES (?,?,?,?)",
                (parent_id, group_index, skill_id, opt["specialisation"]),
            )


def _insert_talent_options(conn, table: str, parent_col: str, parent_id: int, options, *, ids, errors, source, row) -> None:
    """Fix-pass addition: an option is a bare talent slug (string), a
    wildcard choice (`{wildcardFamily, count}`, DEF-5a) or a pick-N-of-an-
    explicit-list construct (`{chooseN, from}`, story 8c) -- the wildcard
    has nothing to slug-resolve (no specific `TalentId` exists for an
    open-ended pick by definition) and is only validated and inserted with
    `TalentId` NULL, `WildcardFamily`/`WildcardCount` set; `chooseN` is
    inserted with `TalentId`/`WildcardFamily`/`WildcardCount` all NULL and
    its own `ChooseN`, then one child row per resolved `from` slug in the
    sibling `{table}From` table."""
    from_table = f"{table}From"
    for group_index, group in enumerate(options):
        for opt in group:
            if isinstance(opt, dict) and "wildcardFamily" in opt:
                conn.execute(
                    f"INSERT INTO {table} ({parent_col}, GroupIndex, TalentId, WildcardFamily, WildcardCount, ChooseN) "
                    "VALUES (?,?,NULL,?,?,NULL)",
                    (parent_id, group_index, opt["wildcardFamily"], opt["count"]),
                )
                continue
            if isinstance(opt, dict) and "chooseN" in opt:
                cur = conn.execute(
                    f"INSERT INTO {table} ({parent_col}, GroupIndex, TalentId, WildcardFamily, WildcardCount, ChooseN) "
                    "VALUES (?,?,NULL,NULL,NULL,?)",
                    (parent_id, group_index, opt["chooseN"]),
                )
                option_id = cur.lastrowid
                for talent_slug in opt["from"]:
                    talent_id = resolve(
                        ids, "talent", talent_slug, errors=errors, source=source, row=row,
                        field="talentOptions.from",
                    )
                    if talent_id is None:
                        continue
                    conn.execute(
                        f"INSERT INTO {from_table} ({table}Id, TalentId) VALUES (?,?)",
                        (option_id, talent_id),
                    )
                continue
            talent_id = resolve(ids, "talent", opt, errors=errors, source=source, row=row, field="talentOptions")
            if talent_id is None:
                continue
            conn.execute(
                f"INSERT INTO {table} ({parent_col}, GroupIndex, TalentId, WildcardFamily, WildcardCount, ChooseN) "
                "VALUES (?,?,?,NULL,NULL,NULL)",
                (parent_id, group_index, talent_id),
            )


_LINK_COLUMN = {"trapping": "TrappingId", "weapon": "WeaponId", "armour": "ArmourId"}


def _insert_trapping_options(conn, table: str, parent_col: str, parent_id: int, options, *, ids, errors, source, row) -> None:
    """Each option row, then one `{table}Item` row per linked trapping/weapon/armour
    (2026-11-17), resolved in its own family. An unresolved link is reported and
    skipped, like every other slug miss."""
    for group_index, group in enumerate(options):
        for opt in group:
            option_id = conn.execute(
                f"INSERT INTO {table} ({parent_col}, GroupIndex, Text, Quantity, Remainder) VALUES (?,?,?,?,?)",
                (parent_id, group_index, opt["text"], opt["quantity"], opt["remainder"]),
            ).lastrowid
            for item in opt["items"]:
                item_id = resolve(ids, item["kind"], item["slug"], errors=errors, source=source, row=row, field="trappingOptions")
                if item_id is None:
                    continue
                conn.execute(
                    f"INSERT INTO {table}Item ({table}Id, Kind, {_LINK_COLUMN[item['kind']]}, Quantity, Craftsmanship) "
                    "VALUES (?,?,?,?,?)",
                    (option_id, item["kind"], item_id, item["quantity"], item["craftsmanship"]),
                )


# ---------------------------------------------------------------- §1.2 ----


def load_career(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs `race`, `skill`, `talent`, `trapping`. Two-pass: rows (plus
    advances/skillOptions/talentOptions/trappingOptions/raceRestriction)
    first, then `exits` -- a career's exit may name a career inserted later
    in the same file."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="career", row=r["slug"])
        if book_id is None:
            continue
        race_restriction = None
        if r["raceRestriction"] is not None:
            resolved = [
                slug
                for slug in r["raceRestriction"]
                if resolve(ids, "race", slug, errors=errors, source="career", row=r["slug"], field="raceRestriction")
                is not None
            ]
            race_restriction = json.dumps(resolved) if resolved else None
        cur = conn.execute(
            "INSERT INTO Career (Slug, Name, Type, Description, Note, RaceRestriction, RequiresInsanity, "
            "SourceBookId) VALUES (?,?,?,?,?,?,?,?)",
            (
                r["slug"],
                r["name"],
                r["type"],
                r["description"],
                r["note"],
                race_restriction,
                int(r["requiresInsanity"]),
                book_id,
            ),
        )
        career_id = cur.lastrowid
        ids.put("career", r["slug"], career_id)
        for adv in r["advances"]:
            conn.execute(
                "INSERT INTO CareerAdvance (CareerId, Stat, Value) VALUES (?,?,?)",
                (career_id, adv["stat"], adv["value"]),
            )
        _insert_skill_options(
            conn, "CareerSkillOption", "CareerId", career_id, r["skillOptions"],
            ids=ids, errors=errors, source="career", row=r["slug"],
        )
        _insert_talent_options(
            conn, "CareerTalentOption", "CareerId", career_id, r["talentOptions"],
            ids=ids, errors=errors, source="career", row=r["slug"],
        )
        _insert_trapping_options(
            conn, "CareerTrappingOption", "CareerId", career_id, r["trappingOptions"],
            ids=ids, errors=errors, source="career", row=r["slug"],
        )
    for r in rows:
        from_id = ids.get("career", r["slug"])
        if from_id is None:
            continue  # this career's own row was skipped (unresolved sourceBook); already reported
        for exit_slug in r["exits"]:
            to_id = resolve(ids, "career", exit_slug, errors=errors, source="career", row=r["slug"], field="exits")
            if to_id is None:
                continue
            conn.execute("INSERT INTO CareerExit (FromCareerId, ToCareerId) VALUES (?,?)", (from_id, to_id))
    assert_family_count(conn, "Career", "career", len(rows), errors)


def load_creature_career(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Same shape as `load_career`, minus race restriction/type/note/
    requiresInsanity (data-model.md §1.6). Two-pass for the same reason."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="creature_career", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO CreatureCareer (Slug, Name, Description, VampireOnly, SourceBookId) VALUES (?,?,?,?,?)",
            (r["slug"], r["name"], r["description"], int(r["vampireOnly"]), book_id),
        )
        cc_id = cur.lastrowid
        ids.put("creature_career", r["slug"], cc_id)
        for adv in r["advances"]:
            conn.execute(
                "INSERT INTO CreatureCareerAdvance (CreatureCareerId, Stat, Value) VALUES (?,?,?)",
                (cc_id, adv["stat"], adv["value"]),
            )
        _insert_skill_options(
            conn, "CreatureCareerSkillOption", "CreatureCareerId", cc_id, r["skillOptions"],
            ids=ids, errors=errors, source="creature_career", row=r["slug"],
        )
        _insert_talent_options(
            conn, "CreatureCareerTalentOption", "CreatureCareerId", cc_id, r["talentOptions"],
            ids=ids, errors=errors, source="creature_career", row=r["slug"],
        )
        _insert_trapping_options(
            conn, "CreatureCareerTrappingOption", "CreatureCareerId", cc_id, r["trappingOptions"],
            ids=ids, errors=errors, source="creature_career", row=r["slug"],
        )
    for r in rows:
        from_id = ids.get("creature_career", r["slug"])
        if from_id is None:
            continue
        for exit_slug in r["exits"]:
            to_id = resolve(
                ids, "creature_career", exit_slug, errors=errors, source="creature_career", row=r["slug"], field="exits"
            )
            if to_id is None:
                continue
            conn.execute(
                "INSERT INTO CreatureCareerExit (FromCreatureCareerId, ToCreatureCareerId) VALUES (?,?)",
                (from_id, to_id),
            )
    assert_family_count(conn, "CreatureCareer", "creature_career", len(rows), errors)


# ---------------------------------------------------------------- §1.4 ----


def load_spell(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs `lore`. `loreSlug` is required and non-nullable (Spell.LoreId
    has no `?` in data-model.md §1.4), so unlike an optional reference, a
    miss here drops the whole spell row rather than storing a NULL FK."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="spell", row=r["slug"])
        lore_id = resolve(ids, "lore", r["loreSlug"], errors=errors, source="spell", row=r["slug"], field="loreSlug")
        if book_id is None or lore_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO Spell (Slug, LoreId, Name, CastingNumber, CastingTime, Range, Target, Duration, "
            "Ingredient, IngredientBonus, Description, SourceBookId) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                r["slug"],
                lore_id,
                r["name"],
                r["castingNumber"],
                r["castingTime"],
                r["range"],
                r["target"],
                r["duration"],
                r["ingredient"],
                r["ingredientBonus"],
                r["description"],
                book_id,
            ),
        )
        ids.put("spell", r["slug"], cur.lastrowid)
    assert_family_count(conn, "Spell", "spell", len(rows), errors)


# ---------------------------------------------------------------- §1.7 ----


def load_random_table(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs `insanity` (Table 9-1's `resultRef`) -- and, generically,
    whatever else has already loaded, since `resultRef` may name a row in
    any content family (data-model.md §1.7-§1.8). `ResultRef` carries no
    real FK (polymorphic, no single target), so an unresolved one is logged
    and the entry still stores the value as printed. Two-pass: rows and
    entries first, then `supersededBy`, which is a real FK (self-
    referencing) and may name a table inserted later in the same file."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="random_table", row=r["code"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO RandomTable (Code, Name, DieExpression, SourceBookId, SupersededBy) "
            "VALUES (?,?,?,?,NULL)",
            (r["code"], r["name"], r["dieExpression"], book_id),
        )
        table_id = cur.lastrowid
        ids.tables[r["code"]] = table_id
        for entry in r["entries"]:
            if entry["resultRef"] is not None and not ids.any_slug_known(entry["resultRef"]):
                errors.append(
                    f"random_table: row {r['code']!r}: field 'entries[].resultRef': "
                    f"unresolved slug {entry['resultRef']!r}"
                )
            conn.execute(
                "INSERT INTO RandomTableEntry (TableId, ColumnKey, RollMin, RollMax, Result, ResultRef) "
                "VALUES (?,?,?,?,?,?)",
                (table_id, entry["columnKey"], entry["rollMin"], entry["rollMax"], entry["result"], entry["resultRef"]),
            )
    for r in rows:
        if r["supersededBy"] is not None:
            target_id = ids.tables.get(r["supersededBy"])
            if target_id is None:
                errors.append(
                    f"random_table: row {r['code']!r}: field 'supersededBy': "
                    f"unresolved table code {r['supersededBy']!r}"
                )
                continue
            conn.execute(
                "UPDATE RandomTable SET SupersededBy = ? WHERE Code = ?",
                (target_id, r["code"]),
            )
    assert_family_count(conn, "RandomTable", "random_table", len(rows), errors)


# ---------------------------------------------------------------- §1.8 ----


def load_special_rule(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="special_rule", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO SpecialRule (Slug, Name, Text, SourceBookId) VALUES (?,?,?,?)",
            (r["slug"], r["name"], r["text"], book_id),
        )
        ids.put("special_rule", r["slug"], cur.lastrowid)
        _load_test_bonuses(conn, ids, r, errors, source="special_rule", special_rule_id=cur.lastrowid)
    assert_family_count(conn, "SpecialRule", "special_rule", len(rows), errors)


def load_blood_gift(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Same shape as `load_special_rule` (`blood_gift.seed.schema.json` is a
    `special_rule.seed.schema.json` copy) -- must load before `random_table`
    so `NDM:7-4`'s `resultRef` (ingest-resolved, story-18-adjacent) has a
    real slug to resolve against (DEF-11: this loader did not exist, so
    every one of `NDM:7-4`'s 60 entries was reported unresolved)."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="blood_gift", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO BloodGift (Slug, Name, Text, SourceBookId) VALUES (?,?,?,?)",
            (r["slug"], r["name"], r["text"], book_id),
        )
        ids.put("blood_gift", r["slug"], cur.lastrowid)
    assert_family_count(conn, "BloodGift", "blood_gift", len(rows), errors)


def load_critical_effect(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Tables 6-4..6-7 plus AP-7 (story 26)."""
    rows = doc["rows"]
    for r in rows:
        row_label = f"{r['location']}-{r['effectNumber']}"
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="critical_effect", row=row_label)
        if book_id is None:
            continue
        conn.execute(
            "INSERT INTO CriticalEffect (Location, EffectNumber, Text, IsPermanent, SourceBookId) "
            "VALUES (?,?,?,?,?)",
            (r["location"], r["effectNumber"], r["text"], int(r["isPermanent"]), book_id),
        )
    assert_family_count(conn, "CriticalEffect", "critical_effect", len(rows), errors)


def load_permanent_injury(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """The five printed injuries (Combat.md Permanent Effects, story 30a)."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="permanent_injury", row=r["slug"])
        if book_id is None:
            continue
        cur = conn.execute(
            "INSERT INTO PermanentInjury (Slug, Name, Description, SourceBookId) VALUES (?,?,?,?)",
            (r["slug"], r["name"], r["description"], book_id),
        )
        ids.put("permanent_injury", r["slug"], cur.lastrowid)
    assert_family_count(conn, "PermanentInjury", "permanent_injury", len(rows), errors)


# ---------------------------------------------------------------- §1.5 ----


def load_stat_block(conn, ids: Ids, doc: dict, errors: list[str]) -> None:
    """Needs nearly everything: `race`, `career` or `creature_career`
    (`careerSlug` tries both), `skill`, `talent`, `weapon`, `trapping`,
    `special_rule`, `random_table` (`hitLocationTableCode`).
    `SlaughterMarginComputed` is always NULL, unconditionally -- baking it
    is story 21's job (Boundaries)."""
    rows = doc["rows"]
    for r in rows:
        book_id = resolve_book(ids, r["sourceBook"], errors=errors, source="stat_block", row=r["slug"])
        if book_id is None:
            continue
        race_id = None
        if r["race"] is not None:
            race_id = resolve(ids, "race", r["race"], errors=errors, source="stat_block", row=r["slug"], field="race")
        career_slug = r["careerSlug"]
        if career_slug is not None and not career_or_creature_career_resolves(ids, career_slug):
            errors.append(
                f"stat_block: row {r['slug']!r}: field 'careerSlug': "
                f"unresolved career/creature_career slug {career_slug!r}"
            )
        if r["hitLocationTableCode"] not in ids.tables:
            errors.append(
                f"stat_block: row {r['slug']!r}: field 'hitLocationTableCode': "
                f"unresolved random_table code {r['hitLocationTableCode']!r}"
            )
        cur = conn.execute(
            "INSERT INTO StatBlock (Slug, Name, Kind, Description, Faction, RaceId, CareerSlug, "
            "SlaughterMarginPrinted, SlaughterMarginComputed, HitLocationTableCode, SourceBookId) "
            "VALUES (?,?,?,?,?,?,?,?,NULL,?,?)",
            (
                r["slug"],
                r["name"],
                r["kind"],
                r["description"],
                r["faction"],
                race_id,
                career_slug,
                r["slaughterMarginPrinted"],
                r["hitLocationTableCode"],
                book_id,
            ),
        )
        stat_block_id = cur.lastrowid
        ids.put("stat_block", r["slug"], stat_block_id)

        c = r["characteristics"]
        conn.execute(
            "INSERT INTO StatBlockCharacteristics "
            "(StatBlockId, WS,BS,S,T,Ag,Int,WP,Fel,A,W,SB,TB,M,Mag,IP,FP) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                stat_block_id,
                c["WS"], c["BS"], c["S"], c["T"], c["Ag"], c["Int"], c["WP"], c["Fel"],
                c["A"], c["W"], c["SB"], c["TB"], c["M"], c["Mag"], c["IP"], c["FP"],
            ),
        )
        for group_index, skill_group in enumerate(r["skills"]):
            for skill in skill_group:
                skill_id = resolve(
                    ids, "skill", skill["skillSlug"], errors=errors, source="stat_block", row=r["slug"],
                    field="skills",
                )
                if skill_id is None:
                    continue
                conn.execute(
                    "INSERT INTO StatBlockSkill (StatBlockId, GroupIndex, SkillId, Specialisation, Mastery) "
                    "VALUES (?,?,?,?,?)",
                    (stat_block_id, group_index, skill_id, skill["specialisation"], skill["mastery"]),
                )
        for group_index, talent_group in enumerate(r["talents"]):
            for talent in talent_group:
                talent_id = resolve(
                    ids, "talent", talent["talentSlug"], errors=errors, source="stat_block", row=r["slug"],
                    field="talents",
                )
                if talent_id is None:
                    continue
                conn.execute(
                    "INSERT INTO StatBlockTalent (StatBlockId, GroupIndex, TalentId, Parameter) VALUES (?,?,?,?)",
                    (stat_block_id, group_index, talent_id, talent["parameter"]),
                )
        for group_index, weapon_group in enumerate(r["weapons"]):
            for weapon in weapon_group:
                weapon_id = resolve(
                    ids, "weapon", weapon["weaponSlug"], errors=errors, source="stat_block", row=r["slug"],
                    field="weapons", fallback_book=r["sourceBook"],
                )
                if weapon_id is None:
                    continue
                conn.execute(
                    "INSERT INTO StatBlockWeapon (StatBlockId, GroupIndex, WeaponId, Quantity, Note, DamageFormula) "
                    "VALUES (?,?,?,?,?,?)",
                    (stat_block_id, group_index, weapon_id, weapon["quantity"], weapon["note"], weapon["damageFormula"]),
                )
        for armour in r["armour"]:
            conn.execute(
                "INSERT INTO StatBlockArmour (StatBlockId, ArmourText, APHead, APArms, APBody, APLegs) "
                "VALUES (?,?,?,?,?,?)",
                (
                    stat_block_id,
                    armour["armourText"],
                    armour["apHead"],
                    armour["apArms"],
                    armour["apBody"],
                    armour["apLegs"],
                ),
            )
        for trapping in r["trappings"]:
            trapping_id = None
            if trapping["trappingSlug"] is not None:
                trapping_id = resolve(
                    ids, "trapping", trapping["trappingSlug"], errors=errors, source="stat_block", row=r["slug"],
                    field="trappings",
                )
            conn.execute(
                "INSERT INTO StatBlockTrapping (StatBlockId, Text, TrappingId, Quantity) VALUES (?,?,?,?)",
                (stat_block_id, trapping["text"], trapping_id, trapping["quantity"]),
            )
        for rule_slug in r["specialRules"]:
            rule_id = resolve(
                ids, "special_rule", rule_slug, errors=errors, source="stat_block", row=r["slug"], field="specialRules"
            )
            if rule_id is None:
                continue
            conn.execute(
                "INSERT INTO StatBlockSpecialRule (StatBlockId, SpecialRuleId) VALUES (?,?)",
                (stat_block_id, rule_id),
            )
        for family, field, table, column in (
            ("lore", "lores", "StatBlockLore", "LoreId"),
            ("spell", "spells", "StatBlockSpell", "SpellId"),
        ):
            for link_slug in r[field]:
                link_id = resolve(ids, family, link_slug, errors=errors, source="stat_block", row=r["slug"], field=field)
                if link_id is not None:
                    conn.execute(f"INSERT INTO {table} (StatBlockId, {column}) VALUES (?,?)", (stat_block_id, link_id))
    assert_family_count(conn, "StatBlock", "stat_block", len(rows), errors)


# Dependency-ordered orchestration table (Boundaries: "load in dependency
# order"). build.py drives this; it is data here so the order is visible in
# one place rather than scattered across imperative code.
REQUIRED_FAMILIES = [
    "source_book",
    "race",
    "skill",
    "talent",
    "weapon_quality",
    "insanity",
    "blood_gift",
    "lore",
    "weapon",
    "armour",
    "trapping",
    "career",
    "creature_career",
    "spell",
    "random_table",
    "special_rule",
    "stat_block",
    "critical_effect",
    "permanent_injury",
]

OPTIONAL_FAMILIES: list[str] = []

LOADERS = {
    "source_book": load_source_book,
    "race": load_race,
    "skill": load_skill,
    "talent": load_talent,
    "weapon_quality": load_weapon_quality,
    "insanity": load_insanity,
    "blood_gift": load_blood_gift,
    "lore": load_lore,
    "weapon": load_weapon,
    "armour": load_armour,
    "trapping": load_trapping,
    "career": load_career,
    "creature_career": load_creature_career,
    "spell": load_spell,
    "random_table": load_random_table,
    "special_rule": load_special_rule,
    "stat_block": load_stat_block,
    "critical_effect": load_critical_effect,
    "permanent_injury": load_permanent_injury,
}

TABLES = {
    "source_book": "SourceBook",
    "race": "Race",
    "skill": "Skill",
    "talent": "Talent",
    "weapon_quality": "WeaponQuality",
    "insanity": "Insanity",
    "blood_gift": "BloodGift",
    "lore": "Lore",
    "weapon": "Weapon",
    "armour": "Armour",
    "trapping": "Trapping",
    "career": "Career",
    "creature_career": "CreatureCareer",
    "spell": "Spell",
    "random_table": "RandomTable",
    "special_rule": "SpecialRule",
    "stat_block": "StatBlock",
    "critical_effect": "CriticalEffect",
    "permanent_injury": "PermanentInjury",
}

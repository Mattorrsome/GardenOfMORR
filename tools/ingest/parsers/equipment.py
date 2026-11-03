"""``Equipment.md`` parser (story 5, data-model.md §1.3): ``weapon``,
``weapon_quality``, ``armour`` and ``trapping`` -- one file, one provenance
scheme, shared cost/encumbrance/availability helpers.

Every table this story ingests (Table 5-4 through 5-19, minus Services)
sits entirely within the file's single ``**Source: (WFRPCore)`` header
block -- both of the file's two inline ``**Source:**`` markers (Chaos
Armour at line 979, Silvered and Blessed Weapons at line ~991) sit AFTER
every table this story reads, so ``provenance.resolve_book`` is never
actually called at row-build time here: every row this story emits is
WFRPCore, the ``book`` parameter each ``build_*`` function takes. The two
marked sections themselves carry no ingestible rows anyway (Chaos Armour is
prose-only, no table row at all; Silvered and Blessed Weapons is a crafting
rule with no field on any family here) -- ``tests/test_equipment.py`` still
proves the marker grammar itself resolves correctly (the Suggested Review
Order's smoke test), matching story 4's verification of a different file,
with zero changes to ``provenance.py``.

**Deferred rows.** A handful of printed cells have no schema shape --
``damageFormula``'s two ``n/a`` rows (Lasso, Net), and, on real direct
read, considerably more than the seven the spec names by encumbrance
(``—``, ``varies``, ``50+``, ``1/30`` -- none of them a plain integer) or
availability (``—``) than a required, non-nullable field can hold. Rather
than a hand-maintained exception list of item names, this module applies
one mechanical rule uniformly: a row whose damage prints ``n/a``, whose
encumbrance cell is not a plain non-negative integer, or whose availability
cell is a literal ``—`` is skipped and never reaches the seed file --
`data/mappings` invents nothing to force it in. See
``docs/implementation-artifacts/deferred-work.md`` for the full
accounting (considerably larger than the spec's named 7-8 rows) and
``tests/test_equipment.py`` for the named-row assertions the spec's
Acceptance Criteria calls for plus a sample of the newly found ones.
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from pipe_tables import extract_pipe_table
from registry import Ask, SlugRegistry

SOURCE_FILE = "Equipment.md"

WEAPON_FAMILY = "weapon"
WEAPON_QUALITY_FAMILY = "weapon_quality"
ARMOUR_FAMILY = "armour"
TRAPPING_FAMILY = "trapping"

_DASH = "\u2014"  # em dash: "no printed value" across every table in this file
_PLAIN_INT = re.compile(r"^\d+$")
_HEADING_ANY = re.compile(r"^(#{1,6})\s")


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def _find_heading_line(lines: list[str], heading: str) -> int:
    for i, line in enumerate(lines):
        if line.strip() == heading:
            return i
    raise IngestError(f"heading {heading!r} not found in {SOURCE_FILE}")


def _find_table_start(lines: list[str], heading: str) -> int:
    idx = _find_heading_line(lines, heading)
    i = idx + 1
    while i < len(lines) and not lines[i].strip().startswith("|"):
        i += 1
    if i >= len(lines):
        raise IngestError(f"no pipe table found after heading {heading!r}")
    return i


def _dash_to_none(cell: str) -> str | None:
    """Nullable string fields (cost, range, reload): a literal em dash means
    the book prints no value -- null, verbatim otherwise."""
    cell = cell.strip()
    return None if cell == _DASH else cell


def _availability(cell: str) -> str | None:
    """``availability`` is a required, non-nullable schema field -- a dash
    here means the row has no schema-legal value at all, so the caller
    treats ``None`` as "defer this row", never as null-on-the-wire."""
    cell = cell.strip()
    return None if (cell == _DASH or not cell) else cell


def _encumbrance(cell: str) -> int | None:
    """``encumbrance`` is a required, non-nullable integer -- only a plain
    printed integer is schema-legal. A dash, ``varies``, ``50+`` or
    ``1/30`` all fail to parse here and the caller defers the row rather
    than choosing a value the book does not unambiguously print."""
    cell = cell.strip()
    return int(cell) if _PLAIN_INT.match(cell) else None


def _parse_int(cell: str, ctx: str) -> int:
    cell = cell.strip()
    if not _PLAIN_INT.match(cell):
        raise IngestError(f"{ctx}: expected a plain integer, got {cell!r}")
    return int(cell)


# --- Weapon Qualities (14-entry catalog, `**Name** — description`) ---------

_WQ_HEADING = "#### Weapon Qualities"
_WQ_END_HEADING = "#### Weapon Statistics \u2014 Column Definitions"
_WQ_ENTRY = re.compile(r"^\*\*([^*]+)\*\*\s*\u2014\s*(.*)$")


def extract_weapon_qualities(lines: list[str]) -> list[tuple[str, str]]:
    start = _find_heading_line(lines, _WQ_HEADING) + 1
    end = _find_heading_line(lines, _WQ_END_HEADING)
    entries: list[tuple[str, str]] = []
    for line in lines[start:end]:
        if not line.strip():
            continue
        m = _WQ_ENTRY.match(line)
        if not m:
            raise IngestError(f"{_WQ_HEADING!r}: unexpected content {line!r}")
        entries.append((m.group(1).strip(), m.group(2).strip()))
    if not entries:
        raise IngestError(f"no weapon quality entries found under {_WQ_HEADING!r}")
    return entries


def build_weapon_qualities(
    lines: list[str], book: str, registry: SlugRegistry, issued: str
) -> tuple[list[dict], dict[str, str]]:
    raw = extract_weapon_qualities(lines)
    asks = [Ask(family=WEAPON_QUALITY_FAMILY, book=book, name=name, candidate_slug=slugify(name)) for name, _ in raw]
    slugs = registry.assign_all(asks, issued)
    rows = [
        {"slug": slug, "name": name, "description": desc, "sourceBook": book}
        for (name, desc), slug in zip(raw, slugs)
    ]
    name_to_slug = {name: slug for (name, _), slug in zip(raw, slugs)}
    return rows, name_to_slug


# --- Weapons (Table 5-4 Melee, Table 5-5 Missile) ---------------------------

_MELEE_HEADING = "#### Table 5-4: Melee Weapons"
_MISSILE_HEADING = "#### Table 5-5: Missile Weapons"
# A trailing `\*` (escaped, the corpus's own markdown escaping of a literal
# asterisk) or a bare `*` marks two-handed -- stripped before the name is
# stored or slugified (Boundaries). The same `\\?\*$` shape already proven
# against footnote markers in `creature_career.py`.
_TWO_HANDED_SUFFIX = re.compile(r"\\?\*$")
_DAMAGE_NA = "n/a"
# Fix-pass addition (post-story-8, DEF-4): a clarifying parenthetical is
# stripped before slugging, exactly like a skill's specialisation
# (career.py/talent.py already do this) -- `name` keeps the parenthetical
# verbatim, only the candidate slug drops it. Two real rows carry one
# (`Demilance (Cavalry Spear)`, `Hand Weapon (sword etc.)`); both are
# printed bare elsewhere in the corpus (a stat block's `Weapons:` line, a
# career's `Trappings:` line), which is the whole reason those bare
# references failed to resolve. Verified no collision: stripped, they
# become `demilance` and `hand-weapon`, neither already taken.
_CLARIFYING_PAREN = re.compile(r"^(.*?)\s*\([^)]*\)\s*$")


def _strip_two_handed(name: str) -> tuple[str, bool]:
    m = _TWO_HANDED_SUFFIX.search(name)
    if m:
        return name[: m.start()].rstrip(), True
    return name, False


def _slug_name(name: str) -> str:
    m = _CLARIFYING_PAREN.match(name)
    return m.group(1).rstrip() if m else name


def _raw_weapon_rows(lines: list[str], heading: str, class_: str) -> list[dict]:
    start = _find_table_start(lines, heading)
    table = extract_pipe_table(lines, start)
    header, data = table[0], table[1:]
    expected_len = 7 if class_ == "Melee" else 9
    if len(header) != expected_len:
        raise IngestError(f"{heading}: expected {expected_len} columns, got {header!r}")

    out = []
    for cells in data:
        name, two_handed = _strip_two_handed(cells[0])
        cost = _dash_to_none(cells[1])
        enc = _encumbrance(cells[2])
        group = cells[3]
        damage = cells[4]
        if class_ == "Melee":
            range_, reload = None, None
            qualities_cell, availability_cell = cells[5], cells[6]
        else:
            range_ = _dash_to_none(cells[5])
            reload = _dash_to_none(cells[6])
            qualities_cell, availability_cell = cells[7], cells[8]
        out.append(
            {
                "name": name,
                "two_handed": two_handed,
                "class": class_,
                "cost": cost,
                "enc": enc,
                "group": group,
                "damage": damage,
                "range": range_,
                "reload": reload,
                "qualities_cell": qualities_cell,
                "availability": _availability(availability_cell),
            }
        )
    return out


def _weapon_defer_reason(w: dict) -> str | None:
    if w["damage"] == _DAMAGE_NA:
        return "damage prints 'n/a' -- no schema shape for 'deals no damage'"
    if w["enc"] is None:
        return "encumbrance is not a plain printed integer"
    if w["availability"] is None:
        return "no printed availability"
    return None


def _resolve_qualities(cell: str, name_to_slug: dict[str, str], weapon_name: str) -> list[str]:
    cell = cell.strip()
    if cell == "None":
        return []
    slugs = []
    for part in cell.split(","):
        part = part.strip()
        slug = name_to_slug.get(part)
        if slug is None:
            raise IngestError(f"{weapon_name}: unknown weapon quality {part!r}")
        slugs.append(slug)
    return slugs


def build_weapons(
    lines: list[str], book: str, registry: SlugRegistry, issued: str, quality_name_to_slug: dict[str, str]
) -> list[dict]:
    all_raw = _raw_weapon_rows(lines, _MELEE_HEADING, "Melee") + _raw_weapon_rows(lines, _MISSILE_HEADING, "Missile")

    name_counts: dict[str, int] = {}
    for w in all_raw:
        name_counts[w["name"]] = name_counts.get(w["name"], 0) + 1

    kept = [w for w in all_raw if _weapon_defer_reason(w) is None]

    def candidate_slug(w: dict) -> str:
        base = slugify(_slug_name(w["name"]))
        if name_counts[w["name"]] > 1:
            return f"{base}-{'melee' if w['class'] == 'Melee' else 'missile'}"
        return base

    def ask_name(w: dict) -> str:
        # A weapon name printed in both tables (Spear, Improvised) needs a
        # distinct registry identity per class, or the second ask would
        # just reuse the first ask's slug (registry identity is keyed on
        # name, not candidate_slug) -- not a slug collision to resolve
        # through AD-4, two genuinely different rows sharing a display name
        # (Boundaries).
        if name_counts[w["name"]] > 1:
            return f"{w['name']} ({w['class']})"
        return w["name"]

    asks = [Ask(family=WEAPON_FAMILY, book=book, name=ask_name(w), candidate_slug=candidate_slug(w)) for w in kept]
    slugs = registry.assign_all(asks, issued)

    rows = []
    for w, slug in zip(kept, slugs):
        rows.append(
            {
                "slug": slug,
                "name": w["name"],
                "class": w["class"],
                "cost": w["cost"],
                "encumbrance": w["enc"],
                "groupName": w["group"],
                "damageFormula": w["damage"],
                "range": w["range"],
                "reload": w["reload"],
                "availability": w["availability"],
                "twoHanded": w["two_handed"],
                "natural": False,
                "unarmed": False,
                "qualities": _resolve_qualities(w["qualities_cell"], quality_name_to_slug, w["name"]),
                "specialRule": None,
                "sourceBook": book,
            }
        )
    return rows


# --- Hand-authored additions (story 8c, DW-26/DEF-8/DEF-9): weapons the real
# Equipment.md catalog never itemises at all -- no Cost/Enc/Availability table
# row exists for any of the five -- but each has enough mechanical text
# elsewhere in the corpus to author a real row from directly, the same
# "hand-authored, through the registry like every other row" posture story
# 8b's six `random_table` AP-x rows already established (Code Map/Intent).
#
# `Wight Blade`/`Horn` each name-collide bare with an already-committed
# `special_rule` slug (their own `*Wight Blade:*`/`*Horn:*` bullets), so
# `registry.assign_all` -- correctly, per AD-4/AD-5 -- gives each `weapon` row
# the book-qualified form (`owb:wight-blade`/`owb:horn`) instead of the bare
# name. This is not a defect to work around here: `build-rulesdb/loader.py`'s
# `resolve()` now retries a `stat_block` weapon reference book-qualified
# (using the stat block's own `sourceBook`) before giving up, which is the
# fix, not a special case in the parser -- any future cross-family bare-slug
# collision resolves the same way, not just this pair.
_HAND_AUTHORED_BASE_NAMES = ("Hochland Long Rifle", "Pistol")

# Natural weapons (2026-11-02, reverses DW-22): a body part printed bare on a
# stat block's `Weapons:` line is its own weapon, never `Hand Weapon`. Each
# deals `SB` (the hand-weapon damage the Natural Weapons talent grants) unless
# the stat block prints its own override, and can never parry -- with or
# without the talent (Character Rules Summary.md:614). `Horn` (Unicorn) and
# `Horns` are both printed, so both exist.
NATURAL_WEAPON_NAMES = (
    "Claws", "Teeth", "Fangs", "Horn", "Horns", "Huge Horns", "Hooves", "Beak", "Tusks",
    "Mandibles", "Wings", "Tail", "Fists", "Mighty Fists", "Decaying Limbs",
    "Various Natural Weapons", "Pincer Hand",
)


def build_hand_authored_weapons(existing_rows: list[dict], registry: SlugRegistry, issued: str) -> list[dict]:
    """`Choppa` (Bestiary Creature Descriptions.md:1356): an Orc's own
    weapon, never a priced catalog item -- `cost`/`encumbrance`/
    `availability` all null. Its round-dependent `SB+1`-then-`SB` damage and
    the non-Orc `Slow` penalty are already fully captured in the
    deduplicated `*Choppas:*` special_rule text a stat block's weapon
    reference resolves to -- this row carries only the steady-state `SB`
    damage every other weapon row's own `damageFormula` holds.

    `Warplock Jezzail`/`Warplock Pistol` (`:1618`): *"Treat the Warplock
    Jezzail as a Hochland Long Rifle with Damage 5. Treat the Warplock
    Pistol as a Pistol with Damage 5 and Range 10/20."* Every other stat
    copied from the named real catalog row, overriding only what the text
    names.

    `Wight Blade` (`:2397-2408`, Wight's own `*Wight Blade:*` bullet):
    unpriced (a Wight's own weapon, never sold), `SB+2` -- the printed,
    unconditional damage value; the double-Critical-Hit-roll and
    counts-as-a-hand-weapon-for-anyone-else nuances stay in the special_rule
    text, the same posture as `Choppa`'s round-dependent bonus.

    `Horn` (`:2042-2052`, Unicorn's own `*Horn:*` bullet): unpriced, `SB` --
    the Unicorn also carries the `Natural Weapons` talent, so `SB` is its
    already-established unarmed baseline; the charge-only `SB+1` and Impact
    Quality bonus stays in the special_rule text, not encoded as a static
    `damageFormula` no other weapon row's shape could hold either.

    `Unarmed` (`Equipment.md:201`, deferred from the table for its missing
    availability): `SB-4`, flagged `unarmed` so the engine takes its unarmed
    path (armour counts double, `Combat.md:185-186`). A stat block's bare
    `Unarmed`/`Fists` resolves here unless it has the Natural Weapons talent.

    Plus one natural row per `NATURAL_WEAPON_NAMES` entry (`Horn` among them).
    All `sourceBook: OWB` (none are `Equipment.md`'s own WFRPCore tables)."""
    by_name = {r["name"]: r for r in existing_rows}
    hochland = by_name[_HAND_AUTHORED_BASE_NAMES[0]]
    pistol = by_name[_HAND_AUTHORED_BASE_NAMES[1]]

    def _derived(base: dict, name: str, **overrides) -> dict:
        row = {k: v for k, v in base.items() if k not in ("slug", "name", "sourceBook")}
        row["name"] = name
        row["sourceBook"] = "OWB"
        row.update(overrides)
        return row

    def _unpriced(name: str, damage_formula: str, natural: bool = False, unarmed: bool = False) -> dict:
        return {
            "name": name, "class": "Melee", "cost": None, "encumbrance": None,
            "groupName": "Ordinary", "damageFormula": damage_formula, "range": None, "reload": None,
            "availability": None, "twoHanded": False, "natural": natural, "unarmed": unarmed,
            "qualities": [], "specialRule": None, "sourceBook": "OWB",
        }

    raw = [
        _unpriced("Choppa", "SB"),
        _derived(hochland, "Warplock Jezzail", damageFormula="5"),
        _derived(pistol, "Warplock Pistol", damageFormula="5", range="10/20"),
        _unpriced("Wight Blade", "SB+2"),
        _unpriced("Unarmed", "SB-4", unarmed=True),
        *(_unpriced(name, "SB", natural=True) for name in NATURAL_WEAPON_NAMES),
    ]

    asks = [Ask(family=WEAPON_FAMILY, book="OWB", name=w["name"], candidate_slug=slugify(w["name"])) for w in raw]
    slugs = registry.assign_all(asks, issued)
    return [{**w, "slug": slug} for w, slug in zip(raw, slugs)]


# --- Armour (Table 5-6 only) -------------------------------------------------

_ARMOUR_HEADING = "##### Table 5-6: Advanced Armour"
_ARMOUR_DIVIDER = re.compile(r"^\*\*(.+)\*\*$")
# Basic Armour's own stated correspondence (Light=leather, Medium=mail/
# chain, Heavy=plate) -- never re-derived from a piece's own AP value.
_ARMOUR_TYPE_MAP = {"Leather": "Light", "Chain": "Medium", "Plate": "Heavy"}
_ARMOUR_LOCATIONS = ["Head", "Arms", "Body", "Legs"]


def build_armour(lines: list[str], book: str, registry: SlugRegistry, issued: str) -> list[dict]:
    start = _find_table_start(lines, _ARMOUR_HEADING)
    table = extract_pipe_table(lines, start)
    header, data = table[0], table[1:]
    if len(header) != 6:
        raise IngestError(f"{_ARMOUR_HEADING}: expected 6 columns, got {header!r}")

    raw = []
    current_type: str | None = None
    for cells in data:
        name_cell = cells[0]
        m = _ARMOUR_DIVIDER.match(name_cell)
        if m and all(not c.strip() for c in cells[1:]):
            label = m.group(1).strip()
            armour_type = _ARMOUR_TYPE_MAP.get(label)
            if armour_type is None:
                raise IngestError(f"{_ARMOUR_HEADING}: unknown armour divider {label!r}")
            current_type = armour_type
            continue
        if current_type is None:
            raise IngestError(f"{_ARMOUR_HEADING}: {name_cell!r} appears before any divider row")

        cost = _dash_to_none(cells[1])
        enc = _encumbrance(cells[2])
        locations_cell = cells[3].strip()
        locations = _ARMOUR_LOCATIONS if locations_cell == "All" else [c.strip() for c in locations_cell.split(",")]
        availability = _availability(cells[5])
        if enc is None or availability is None:
            continue  # deferred -- no schema shape for this printed value (none found in the real table; defensive)
        raw.append(
            {
                "name": name_cell,
                "type": current_type,
                "cost": cost,
                "enc": enc,
                "locations": locations,
                "ap": _parse_int(cells[4], f"{_ARMOUR_HEADING}: {name_cell}"),
                "availability": availability,
            }
        )

    asks = [Ask(family=ARMOUR_FAMILY, book=book, name=a["name"], candidate_slug=slugify(a["name"])) for a in raw]
    slugs = registry.assign_all(asks, issued)

    rows = []
    for a, slug in zip(raw, slugs):
        rows.append(
            {
                "slug": slug,
                "name": a["name"],
                "type": a["type"],
                "cost": a["cost"],
                "encumbrance": a["enc"],
                "locationsCovered": a["locations"],
                "armourPoints": a["ap"],
                "availability": a["availability"],
                "sourceBook": book,
            }
        )
    return rows


# --- Trappings (every remaining `#### Table 5-N: <Heading>`, minus Services) -

# The explicit, hand-verified set of trapping-goods tables (Clothing, Food &
# Drink, Carrying Equipment, Lighting, Miscellanea, Tools, Vehicles, Mounts,
# Livestock, Special Equipment) -- NOT every `#### Table 5-N:` heading in
# the file: Table 5-1 (Income) has no Cost/Enc/Availability shape at all
# (wage ranges), 5-2/5-3 are GM-facing meta tables, 5-4/5-5 are the weapon
# family's own tables, and 5-16/5-17/5-18 (Services) are explicitly out of
# scope (no Enc column on any of the three -- Boundaries).
_TRAPPING_TABLE_NUMBERS = {7, 8, 9, 10, 11, 12, 13, 14, 15, 19}
_TABLE_HEADING = re.compile(r"^#### Table 5-(\d+): (.+)$")


def _pipe_tables_in_section(lines: list[str], start: int, max_heading_level: int = 4) -> list[list[list[str]]]:
    """Every pipe table from ``start`` up to (not including) the next
    heading at or above ``max_heading_level`` hashes -- Table 5-19 alone
    holds four separate pipe tables (Draughts/Poisons/Oddities/Replacements
    and Appendages), each preceded by its own deeper `#####` sub-heading
    that this walk must pass through rather than stop at; every other
    trapping table's single pipe table is found the same way, trivially."""
    tables: list[list[list[str]]] = []
    i = start
    n = len(lines)
    while i < n:
        line = lines[i]
        m = _HEADING_ANY.match(line)
        if m and len(m.group(1)) <= max_heading_level:
            break
        if line.strip().startswith("|"):
            table = extract_pipe_table(lines, i)
            tables.append(table)
            i += len(table) + 1  # header + separator + data rows
        else:
            i += 1
    return tables


def _trapping_table_sections(lines: list[str]) -> list[tuple[int, str, int]]:
    sections = []
    for i, line in enumerate(lines):
        m = _TABLE_HEADING.match(line.strip())
        if m and int(m.group(1)) in _TRAPPING_TABLE_NUMBERS:
            sections.append((int(m.group(1)), m.group(2).strip(), i + 1))
    found = {n for n, _, _ in sections}
    missing = _TRAPPING_TABLE_NUMBERS - found
    if missing:
        raise IngestError(f"expected trapping table heading(s) not found: {sorted(missing)}")
    return sections


def build_trappings(lines: list[str], book: str, registry: SlugRegistry, issued: str) -> list[dict]:
    sections = _trapping_table_sections(lines)
    raw = []
    for number, category, start in sections:
        for table in _pipe_tables_in_section(lines, start):
            header, data = table[0], table[1:]
            if header[1:] != ["Cost", "Enc", "Availability"]:
                # A goods table's own supplementary reference table sharing
                # its section -- Table 5-9's "Capacities" (Container/Holds)
                # is the one real example -- is not itemized equipment and
                # carries no trapping row shape at all; skipped, not an error.
                continue
            for cells in data:
                name = cells[0]
                cost = _dash_to_none(cells[1])
                enc = _encumbrance(cells[2])
                availability = _availability(cells[3])
                if enc is None or availability is None:
                    continue  # deferred -- no schema shape for this printed value (deferred-work.md)
                raw.append({"name": name, "category": category, "cost": cost, "enc": enc, "availability": availability})

    asks = [Ask(family=TRAPPING_FAMILY, book=book, name=t["name"], candidate_slug=slugify(t["name"])) for t in raw]
    slugs = registry.assign_all(asks, issued)

    rows = []
    for t, slug in zip(raw, slugs):
        rows.append(
            {
                "slug": slug,
                "name": t["name"],
                "category": t["category"],
                "cost": t["cost"],
                "encumbrance": t["enc"],
                "availability": t["availability"],
                "sourceBook": book,
            }
        )
    return rows

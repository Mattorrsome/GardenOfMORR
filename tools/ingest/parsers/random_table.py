"""The generic random-table engine's parser side (story 3, data-model.md
§1.7-§1.8). One small builder per confirmed shape, plus the anchor finder
and the one hardcoded stub row.

``RandomTable`` rows are keyed by ``code``, not by slug -- the schema's own
``$comment`` says so -- so this module never touches the slug registry.
"""

from __future__ import annotations

import re
from pathlib import Path

import provenance
from assertions import slugify
from errors import IngestError
from pipe_tables import extract_pipe_table

FAMILY = "random_table"

FEAR_FILE = "Fear, Terror and Insanity.md"
COMBAT_FILE = "Combat.md"
BESTIARY_FILE = "Bestiary Creature Descriptions.md"
HIT_LOCATIONS_FILE = "Monster Optional Hit Location Tables.md"
CHARGEN_FILE = "Character Rules Summary.md"
VAMPIRE_FILE = "Vampire Rules.md"

# Fix-pass addition (post-story-8, DW-13/DW-22's `hitLocationTableCode`
# default): the six `AP-x` hit-location tables `stat_block.py` already
# points every profile at, quoted directly from
# `Monster Optional Hit Location Tables.md` -- the simplest table shape in
# the whole engine (plain percentile, `Roll | Location`), same builder as
# every other plain-percentile table in this module.
_AP_TABLES = [
    ("OWB:AP-1", "## Table AP-1: Biped Hit Locations", "Biped Hit Locations"),
    ("OWB:AP-2", "## Table AP-2: Winged Biped Hit Locations", "Winged Biped Hit Locations"),
    ("OWB:AP-3", "## Table AP-3: Quadruped Hit Locations", "Quadruped Hit Locations"),
    ("OWB:AP-4", "## Table AP-4: Winged Quadruped Hit Locations", "Winged Quadruped Hit Locations"),
    ("OWB:AP-5", "## Table AP-5: Humanoid Quadruped Hit Locations", "Humanoid Quadruped Hit Locations"),
    ("OWB:AP-6", "## Table AP-6: Avian Hit Locations", "Avian Hit Locations"),
]

_HEADING_LEVEL = re.compile(r"^#{1,6}\s")


# --- locating a table in the source text ------------------------------------


def find_heading_less_table(lines: list[str], anchor_text: str) -> int:
    """Find the first pipe-table row following the line containing
    ``anchor_text``. Serves both a genuinely heading-less table (Host of
    Fiends, anchored on its own intro sentence) and a headed one (anchor on
    the heading text itself) -- the operation is identical either way: scan
    forward from a fixed piece of prose to the table it introduces.
    """
    for i, line in enumerate(lines):
        if anchor_text in line:
            for j in range(i, len(lines)):
                if lines[j].strip().startswith("|"):
                    return j
            raise IngestError(f"anchor {anchor_text!r} (line {i + 1}) has no pipe table after it")
    raise IngestError(f"anchor text {anchor_text!r} not found")


# --- roll-range parsing -------------------------------------------------


def _parse_roll(cell: str) -> tuple[int, int]:
    """Percentile dice read 01-00, so '00' means 100 and there is no 0 and
    no 101 (ingestion.md §2.5, §2.11, §2.16)."""
    raw = cell.strip()
    lo_s, _, hi_s = raw.partition("-")
    if not hi_s:
        hi_s = lo_s
    try:
        lo = 100 if lo_s == "00" else int(lo_s)
        hi = 100 if hi_s == "00" else int(hi_s)
    except ValueError as exc:
        raise IngestError(f"{raw!r} is not a valid roll range") from exc
    return lo, hi


def _entry(column_key: str | None, roll_min: int, roll_max: int, result: str, result_ref: str | None) -> dict:
    return {
        "columnKey": column_key,
        "rollMin": roll_min,
        "rollMax": roll_max,
        "result": result,
        "resultRef": result_ref,
    }


# --- one builder per confirmed shape -------------------------------------


def build_percentile(rows: list[list[str]], book: str, code: str) -> list[dict]:
    """`|Roll|Result|` (WFRPCore:9-3, 9-4, Host of Fiends) or
    `|Roll|Mutation|Effect|` (OWB:2-1) -- single implicit column. Extra
    result columns join with an em dash, the book's own "Name — effect"
    convention, rather than dropping the second column on the floor."""
    entries = []
    for row in rows[1:]:
        lo, hi = _parse_roll(row[0])
        result = row[1] if len(row) == 2 else " — ".join(c for c in row[1:] if c)
        entries.append(_entry(None, lo, hi, result, None))
    return entries


def build_paired_percentile(
    rows: list[list[str]], book: str, code: str, *, name_to_slug: dict[str, str] | None = None
) -> list[dict]:
    """`| % Roll | Insanity | % Roll | Insanity |` (WFRPCore:9-1) -- two
    entries per source row, one implicit column shared by both halves.
    ``name_to_slug`` resolves each result to its ``insanity`` row; omitted
    (or a miss) leaves ``resultRef`` null, which is correct for every other
    paired-column table the corpus might ever print."""
    name_to_slug = name_to_slug or {}
    entries = []
    for row in rows[1:]:
        for i in (0, 2):
            lo, hi = _parse_roll(row[i])
            name = row[i + 1]
            entries.append(_entry(None, lo, hi, name, name_to_slug.get(name)))
    return entries


def build_grid(
    rows: list[list[str]], book: str, code: str, *, column_key=lambda h: h, name_to_slug: dict[str, str] | None = None
) -> list[dict]:
    """`|D100 Roll|+1|+2|...|+10|` (WFRPCore:6-3) -- ``columnKey`` is the
    literal header text of each non-roll column by default. ``column_key``
    lets 2-2/2-3 pass ``assertions.slugify`` so ``columnKey`` is the race
    slug instead (matches ``race.seed.json``'s existing slugs). ``name_to_slug``
    resolves each cell's result text to a real row (``NDM:7-4`` -> ``blood_gift``,
    mirroring ``build_paired_percentile``'s ``insanity`` resolution) -- omitted,
    every ``resultRef`` stays null as before. Unlike the paired-percentile case,
    a miss here raises rather than leaving the ref null: every ``build_grid``
    caller that passes a map expects every cell to resolve, so a miss is a real
    defect (a typo in either the table or the description heading) worth naming
    immediately rather than only via the generic post-hoc check."""
    columns = [column_key(h) for h in rows[0][1:]]
    entries = []
    for row in rows[1:]:
        if len(row) - 1 != len(columns):
            raise IngestError(f"{code}: row {row!r} has {len(row) - 1} cell(s), expected {len(columns)}")
        lo, hi = _parse_roll(row[0])
        for col_key, cell in zip(columns, row[1:]):
            ref = None
            if name_to_slug is not None:
                ref = name_to_slug.get(cell)
                if ref is None:
                    raise IngestError(f"{code}: unresolved result {cell!r} (no matching name_to_slug entry)")
            entries.append(_entry(col_key, lo, hi, cell, ref))
    return entries


def build_percentile_grid(rows: list[list[str]], book: str, code: str, *, column_key=lambda h: h) -> list[dict]:
    """`|Talent|Halfling|Human|...|` (WFRPCore:2-4, 2-5) -- like ``build_grid``
    but each cell carries its own roll range (percentile-per-race, not one
    shared roll column shared by every race, the way 6-3's critical table
    is). A `—` cell means the row isn't offered to that race at all: skip
    it entirely, never store an empty or zero-width range."""
    columns = [column_key(h) for h in rows[0][1:]]
    entries = []
    for row in rows[1:]:
        if len(row) - 1 != len(columns):
            raise IngestError(f"{code}: row {row!r} has {len(row) - 1} cell(s), expected {len(columns)}")
        result = row[0]
        for col_key, cell in zip(columns, row[1:]):
            if cell.strip() == "—":
                continue
            lo, hi = _parse_roll(cell)
            entries.append(_entry(col_key, lo, hi, result, None))
    return entries


def build_label_lookup(rows: list[list[str]], book: str, code: str) -> list[dict]:
    """A label-keyed lookup, no die (WFRPCore:9-2 by Heal difficulty, 9-5 by
    difficulty label). ``dieExpression`` is null for these at the row level;
    the range here is the entry's ordinal position, per the schema's own
    description of ``rollMin``/``rollMax`` on a lookup table."""
    entries = []
    for i, row in enumerate(rows[1:], start=1):
        label, result = row[0], row[1]
        entries.append(_entry(label, i, i, result, None))
    return entries


def stub_row(code: str, name: str, die_expression: str, superseded_by: str, book: str) -> dict:
    """The one hardcoded row in the corpus: an entry-less stub exists only
    so a historical citation resolves (ingestion.md §2.12). Not a builder
    call -- there is no source table to read entries from."""
    return {
        "code": code,
        "name": name,
        "dieExpression": die_expression,
        "supersededBy": superseded_by,
        "entries": [],
        "sourceBook": book,
    }


def assert_bloodline_slugs_match(
    type_entries: list[dict], starting_wounds_entries: list[dict], blood_gifts_entries: list[dict]
) -> None:
    """DW-41's named risk made concrete for NDM's `7-x` set: nothing else in
    the schema registers "vampire bloodline" as a first-class slug, so the
    six `NDM:7-1` Type values, slugified, are the only thing to cross-check
    `NDM:7-3`'s and `NDM:7-4`'s grid column headers against. Raises naming
    the mismatched table/header on any divergence."""
    type_slugs = {slugify(e["result"]) for e in type_entries}
    wounds_slugs = {e["columnKey"] for e in starting_wounds_entries}
    gifts_slugs = {e["columnKey"] for e in blood_gifts_entries}
    if not (type_slugs == wounds_slugs == gifts_slugs):
        raise IngestError(
            "NDM vampire bloodline slug mismatch: "
            f"NDM:7-1={sorted(type_slugs)} NDM:7-3={sorted(wounds_slugs)} NDM:7-4={sorted(gifts_slugs)}"
        )


def table_row(
    code: str, name: str, die_expression: str | None, entries: list[dict], book: str, superseded_by: str | None = None
) -> dict:
    return {
        "code": code,
        "name": name,
        "dieExpression": die_expression,
        "supersededBy": superseded_by,
        "entries": entries,
        "sourceBook": book,
    }


# --- orchestration: every table in this story's batch, across three files ---


def _read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def _resolve_book(lines: list[str], line_no: int, known_codes, source_label: str) -> str:
    result = provenance.resolve_book(lines, line_no, known_codes)
    if isinstance(result, provenance.ResolutionFailure):
        raise IngestError(f"{source_label}: {result}")
    return result


def _table_at(lines: list[str], anchor: str, known_codes, file_label: str) -> tuple[list[list[str]], str]:
    """Locate a table by anchor text and resolve its book in one step --
    every table in this batch needs both, in the same place."""
    idx = find_heading_less_table(lines, anchor)
    book = _resolve_book(lines, idx + 1, known_codes, file_label)
    return extract_pipe_table(lines, idx), book


def build_rows(
    sources_dir: Path, known_codes, name_to_slug: dict[str, str], blood_gift_name_to_slug: dict[str, str]
) -> list[dict]:
    """Every ``random_table`` row in this story's batch (story 3's Confirmed
    table shapes list), across the three source files that carry one."""
    rows: list[dict] = []

    fear_lines = _read_lines(sources_dir / FEAR_FILE)

    table, book = _table_at(fear_lines, "#### Table 9-1: Insanities", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-1", "Insanities", "1d100",
        build_paired_percentile(table, book, "WFRPCore:9-1", name_to_slug=name_to_slug), book,
    ))

    table, book = _table_at(fear_lines, "#### Table 9-2: Insanity Surgery", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-2", "Insanity Surgery", None,
        build_label_lookup(table, book, "WFRPCore:9-2"), book,
    ))

    table, book = _table_at(fear_lines, "#### Table 9-3: Botched Surgery", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-3", "Botched Surgery", "1d100",
        build_percentile(table, book, "WFRPCore:9-3"), book,
    ))

    table, book = _table_at(fear_lines, "#### Table 9-4: Quack Medicine", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-4", "Quack Medicine", "1d100",
        build_percentile(table, book, "WFRPCore:9-4"), book,
    ))

    table, book = _table_at(fear_lines, "#### Table 9-5: Encounter Difficulty", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-5", "Encounter Difficulty", None,
        build_label_lookup(table, book, "WFRPCore:9-5"), book,
    ))

    # "9-6" is invented, not printed -- the book never numbers this table
    # (data-model.md §1.8 calls it "unnumbered"). It is schema-safe rather
    # than arbitrary: tableCode's pattern (common.schema.json) admits only
    # `N-M` or `AP-N`, both all-digit, so an alphabetic suffix like "9-HoF"
    # would not even validate. Continuing Chapter IX's own numbering is the
    # only legal shape available without editing the schema (Ask First).
    # Collision risk is low: WFRPCore's Chapter IX is fully extracted here,
    # so a real "Table 9-6" would require re-editing an already-closed file.
    table, book = _table_at(fear_lines, "roll percentile on the table below", known_codes, FEAR_FILE)
    rows.append(table_row(
        "WFRPCore:9-6", "Host of Fiends Daemon Aspect", "1d100",
        build_percentile(table, book, "WFRPCore:9-6"), book,
    ))

    combat_lines = _read_lines(sources_dir / COMBAT_FILE)
    table, book = _table_at(combat_lines, "#### Table 6-3: Critical Hits", known_codes, COMBAT_FILE)
    rows.append(table_row(
        "WFRPCore:6-3", "Critical Hits", "1d100",
        build_grid(table, book, "WFRPCore:6-3"), book,
    ))

    chargen_lines = _read_lines(sources_dir / CHARGEN_FILE)

    table, book = _table_at(chargen_lines, "### Table 2-2: Starting Wounds", known_codes, CHARGEN_FILE)
    rows.append(table_row(
        "WFRPCore:2-2", "Starting Wounds", "1d10",
        build_grid(table, book, "WFRPCore:2-2", column_key=slugify), book,
    ))

    table, book = _table_at(chargen_lines, "### Table 2-3: Starting Fate Points", known_codes, CHARGEN_FILE)
    rows.append(table_row(
        "WFRPCore:2-3", "Starting Fate Points", "1d10",
        build_grid(table, book, "WFRPCore:2-3", column_key=slugify), book,
    ))

    table, book = _table_at(chargen_lines, "### Table 2-4: Random Talents", known_codes, CHARGEN_FILE)
    rows.append(table_row(
        "WFRPCore:2-4", "Random Talents", "1d100",
        build_percentile_grid(table, book, "WFRPCore:2-4", column_key=slugify), book,
    ))

    table, book = _table_at(chargen_lines, "### Table 2-5: Starting Career", known_codes, CHARGEN_FILE)
    rows.append(table_row(
        "WFRPCore:2-5", "Starting Career", "1d100",
        build_percentile_grid(table, book, "WFRPCore:2-5", column_key=slugify), book,
    ))

    bestiary_lines = _read_lines(sources_dir / BESTIARY_FILE)
    table, book = _table_at(
        bestiary_lines, "## Table 2-1: Expanded Chaos Mutations", known_codes, BESTIARY_FILE
    )
    rows.append(table_row(
        "OWB:2-1", "Expanded Chaos Mutations", "1d100",
        build_percentile(table, book, "OWB:2-1"), book,
    ))

    hit_location_lines = _read_lines(sources_dir / HIT_LOCATIONS_FILE)
    for code, anchor, name in _AP_TABLES:
        table, book = _table_at(hit_location_lines, anchor, known_codes, HIT_LOCATIONS_FILE)
        rows.append(table_row(code, name, "1d100", build_percentile(table, book, code), book))

    vampire_lines = _read_lines(sources_dir / VAMPIRE_FILE)

    table, book = _table_at(vampire_lines, "#### Table 7-1: Types of Vampires", known_codes, VAMPIRE_FILE)
    ndm_types = build_percentile(table, book, "NDM:7-1")
    rows.append(table_row("NDM:7-1", "Types of Vampires", "1d100", ndm_types, book))

    table, book = _table_at(vampire_lines, "##### Table 7-3: Starting Wounds", known_codes, VAMPIRE_FILE)
    ndm_wounds = build_grid(table, book, "NDM:7-3", column_key=slugify)
    rows.append(table_row("NDM:7-3", "Starting Wounds", "1d10", ndm_wounds, book))

    table, book = _table_at(vampire_lines, "#### Table 7-4: Blood Gifts", known_codes, VAMPIRE_FILE)
    ndm_gifts = build_grid(table, book, "NDM:7-4", column_key=slugify, name_to_slug=blood_gift_name_to_slug)
    rows.append(table_row("NDM:7-4", "Blood Gifts", "1d10", ndm_gifts, book))

    assert_bloodline_slugs_match(ndm_types, ndm_wounds, ndm_gifts)

    # ingestion.md §2.12: the stub names the book the *original* table
    # belonged to (WFRPCore), not the file its redirect explanation sits in
    # (OWB) -- a hardcoded fact, deliberately not run through the resolver
    # above, which would (correctly, for OWB:2-1 itself) answer OWB here.
    rows.append(stub_row("WFRPCore:11-1", "Chaos Mutations", "1d100", "OWB:2-1", "WFRPCore"))

    return rows

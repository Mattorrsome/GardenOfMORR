"""``StatBlock`` and ``SpecialRule`` parser (story 7, data-model.md §1.5).

Four source files, one shared grammar skeleton: a heading, a name-bearing
anchor line (``**— X Statistics —**`` or, ``Mounts.md``, a bare ``**Main
Profile**``), two characteristic grids, then a variable-order set of
``**Label:**`` lines separated either by a blank line or (``Mounts.md``,
some of ``Common Animals.md``) a trailing double-space line break.

**The generic block-finder.** A stat block exists wherever the anchor line
is found -- never wherever a ``##``/``###`` heading is found. The file is
split into innermost sections at every ``##``/``###`` heading boundary
(regardless of level); a section with no anchor line contributes no row (a
pure wrapper, e.g. ``## Beastmen``, ``## Daemon Types``, ``## Orcs``); a
section with one contributes exactly one. The *name* comes from the anchor
line where the anchor carries one (the ``X Statistics`` line); where it
does not (a bare ``Main Profile``, or the one-off ``Johann Schmidt, Typical
Soldier`` anchor -- see below), the name falls back to the section's own
heading, stripping a trailing `` Statistics`` word if the heading itself
carries one (``Common Animals.md``'s ``### Small Prey Animal Statistics``).

**Two real-corpus grammar shapes beyond what the spec named.** Read
directly, not assumed from the spec's own summary (Boundaries requires
this):

1. ``Bestiary Creature Descriptions.md`` prints one entry, Johann Schmidt
   (``### Johann Schmidt, Well-Trained Imperial Soldier``, the ``Kind:
   Benchmark`` row), with a THIRD anchor grammar -- ``**— Johann Schmidt,
   Typical Soldier —**`` -- neither ``X Statistics`` nor bare ``Main
   Profile``, and a characteristics grid with a leading blank header
   column and three data rows (``Starting``/``Advance``/``Current``)
   instead of one. The grid reader handles this generically: a blank
   leading header cell means "drop the label column, take the LAST data
   row" -- which also transparently handles the standard one-data-row grids
   (whose header cell is never blank).
2. The same file's ``### Were`` entry (a Werecreature's transformation
   deltas) prints a characteristics grid of *modifiers* (``+10%``, ``-10%``,
   a bare ``-`` for "no change") rather than absolute values -- a shape
   ``nullableCharacteristic`` cannot hold at all (it is not a printed value
   the creature possesses, it is a delta applied to a human's own profile).
   No Boundary anticipates this. Detected generically (any characteristic
   cell beginning with a literal ``+`` marks the whole grid as a modifier
   table, never a real absolute profile) and the section is skipped --
   logged as deferred work, not forced into a row that would misrepresent
   it.
3. ``Common Animals.md``'s core-book ``Destrier`` is dropped (batch 6): the
   Old World Bestiary's ``destriers`` Mount is the one kept. Listed in
   ``EXCLUDED_BLOCKS`` (source file + name), skipped before any row or
   special rule is built.

**Real corpus recount.** ``Common Animals.md`` has 14 headings but 13 real
anchors (not 12, as the spec's own summary states) -- ``## Small Raptors``
and ``## Snakes`` each own a real ``**Main Profile**`` block exactly like
the four `Prey Animal`/`Small Raptors` blocks the spec's own Intent already
credits; the spec's count simply missed one. Verified directly against the
file's own anchor lines (`ingestion.md`'s posture: read the corpus, not the
spec's summary of it). Combined with the ``Were`` exclusion above, the real
total is 73 (Bestiary, Were excluded, Johann Schmidt included) + 11 (Common
NPCs) + 12 (Common Animals, 13 minus the dropped core-book Destrier) + 8
(Mounts) = 104.

**Special rule dedup, the harder shape.** A cross-reference (``*Silent as
the Beasts of the Woods:* See Bestigors for rules.``) resolves against the
*target's own section* (matched by that section's own heading text, loosely:
case-insensitively and tolerant of a trailing "s" either side -- the corpus
writes ``Bestigors``/``Common Orc``/``Ghost``/``Blood Dragon Vampire``
against headings ``Bestigors``/``Common Orcs``/``Ghosts``/``Blood Dragon
Vampires``, never identically). But most rule NAMES are not shared rules at
all in the "one canonical text" sense the schema's own prose emphasises --
``Chaos Mutations``, ``Instability``, ``Mindless``, ``Shambling``,
``Animosity``, ``Armoured Torso`` and others are each restated with
genuinely different, creature-specific text under the *same* printed name
by many unrelated creatures, with no cross-reference in sight. Deduping
these by name alone would silently discard every text but the first
creature's. The real rule, derived from the corpus rather than assumed: a
rule name with exactly one distinct real (non-pointer) text across the
whole corpus is a true shared rule (one row, real cross-references
resolve to it); a rule name with more than one distinct real text is
several independent rules that happen to share a display name, and each
distinct text becomes its own row, disambiguated for slug purposes by the
section that first stated it (never by the printed name alone, which would
collide within one book and fail AD-4's same-book collision guard) -- the
same "distinct identity, shared display name" posture ``equipment.py``
already uses for melee/missile ``Spear``.
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from pathlib import Path

import provenance
from assertions import assert_special_rule_references_resolve, slugify
from choice_groups import split_top_level
from errors import IngestError
from parsers import career, equipment
from parsers.bonus_table import TEST_BONUSES
from parsers.career import build_trapping_option
from pipe_tables import extract_pipe_table
from registry import Ask, SlugRegistry

FAMILY = "stat_block"
SPECIAL_RULE_FAMILY = "special_rule"

BESTIARY_SOURCE_FILE = "Bestiary Creature Descriptions.md"
COMMON_NPCS_SOURCE_FILE = "Common NPCs.md"
COMMON_ANIMALS_SOURCE_FILE = "Common Animals.md"
# (source file, derived name) pairs deliberately dropped -- see module docstring.
EXCLUDED_BLOCKS = {(COMMON_ANIMALS_SOURCE_FILE, "Destrier")}
MOUNTS_SOURCE_FILE = "Mounts.md"

# The one profile whose slaughter-margin simulator loads it as the fixed
# opponent (Boundaries) -- named, not phrase-matched, exactly like
# `career.py`'s `REQUIRES_INSANITY`.
BENCHMARK_NAME = "Johann Schmidt, Well-Trained Imperial Soldier"

_DASH_CHARS = {"–", "—", "-"}  # en dash, em dash, ascii hyphen: "not printed"

_HEADING = re.compile(r"^(#{2,3})\s+(.+?)\s*$")
_STATISTICS_ANCHOR = re.compile(r"^\*\*— (.+) Statistics —\*\*$")
_ANY_DASH_ANCHOR = re.compile(r"^\*\*—.+—\*\*$")
_MAIN_PROFILE_ANCHOR = "**Main Profile**"
_FIELD = re.compile(r"^\*\*([A-Za-z /]+):\*\*\s*(.*?)\s*$")

_PRIMARY_COLS = ["WS", "BS", "S", "T", "Ag", "Int", "WP", "Fel"]
_SECONDARY_COLS = ["A", "W", "SB", "TB", "M", "Mag", "IP", "FP"]

_POINTER_PATTERN = re.compile(r"^\s*([Ss]ee|[Aa]s per|[Rr]efer to)\b[^.]*\.?\s*$")
_BULLET_START = re.compile(r"^- \*([^*]+):\*\s*(.*)$")
_POINTER_TARGET = re.compile(r"\bSee\s+(.+?)\s+for rules\.", re.IGNORECASE)

_PAREN_SUFFIX = re.compile(r"^(.*?)\((.*)\)\s*$")
_LEADING_INT = re.compile(r"^(\d+)")
_AP_ITEM = re.compile(r"(Head|Arms|Body|Legs)\s+(\d+)")


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def load_hit_locations(path: Path) -> dict[str, str]:
    """``data/mappings/hit_locations.json`` -- ``{slug: tableCode}``, flattened
    from its own ``entries`` map (each entry also carries a human-readable
    ``_why``/``_note`` justification, not used at ingest time)."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise IngestError(f"{path}: could not read hit-location mapping: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise IngestError(f"{path}: not valid JSON: {exc}") from exc
    return {slug: entry["code"] for slug, entry in doc["entries"].items()}


# --- generic block-finder ----------------------------------------------------


def _sections(lines: list[str]) -> list[tuple[str, int, int]]:
    """(heading_text, start, end) for every innermost ``##``/``###`` section
    -- ``end`` exclusive, ``start`` is the heading line's own index."""
    idx = [i for i, line in enumerate(lines) if _HEADING.match(line)]
    idx.append(len(lines))
    out = []
    for k in range(len(idx) - 1):
        start, end = idx[k], idx[k + 1]
        heading_text = _HEADING.match(lines[start]).group(2).strip()
        out.append((heading_text, start, end))
    return out


def _find_anchor(lines: list[str], start: int, end: int) -> tuple[int | None, str | None]:
    for i in range(start + 1, end):
        line = lines[i].rstrip()
        if line == _MAIN_PROFILE_ANCHOR:
            return i, None
        m = _STATISTICS_ANCHOR.match(line)
        if m:
            return i, m.group(1).strip()
        if _ANY_DASH_ANCHOR.match(line):
            return i, None  # e.g. Johann Schmidt's one-off anchor: no name of its own
    return None, None


def _derive_name(heading_text: str, anchor_name: str | None) -> str:
    if anchor_name is not None:
        return anchor_name
    if heading_text.endswith(" Statistics"):
        return heading_text[: -len(" Statistics")]
    return heading_text


# --- characteristics grids ---------------------------------------------------


def _grid_span(table: list[list[str]], header_idx: int) -> tuple[int, int]:
    return header_idx, header_idx + len(table) + 1  # + separator row + header row


def _find_pipe_row(lines: list[str], start: int, end: int) -> int:
    i = start
    while i < end and not lines[i].strip().startswith("|"):
        i += 1
    if i >= end:
        raise IngestError("no pipe table found in expected range")
    return i


def _grid_values(header: list[str], data: list[list[str]], expected_cols: list[str], ctx: str) -> list[str]:
    if header and header[0] == "":
        cols, row = header[1:], data[-1][1:]
    else:
        cols, row = header, data[-1]
    if cols != expected_cols:
        raise IngestError(f"{ctx}: expected characteristic columns {expected_cols}, got {cols}")
    return row


def _is_modifier_row(row: list[str]) -> bool:
    """A ``Were``-shape delta grid: any cell prints a leading ``+`` (a real
    absolute profile never does -- confirmed across all 105 real rows)."""
    return any(cell.strip().startswith("+") for cell in row)


def _characteristic_value(cell: str, ctx: str) -> int | None:
    cell = cell.strip()
    if cell in _DASH_CHARS:
        return None
    body = cell[:-1] if cell.endswith("%") else cell
    m = _LEADING_INT.match(body)
    if not m:
        raise IngestError(f"{ctx}: unparseable characteristic value {cell!r}")
    # ponytail: a trailing parenthetical (`3(5)` TB, `6(8)` flying Movement)
    # or a range (`1-3` Mag, `1-10` Squig Movement) has no schema field of
    # its own -- the leading printed integer is kept, the annotation is a
    # real, documented, and deliberate loss (deferred-work.md).
    return int(m.group(1))


def _read_characteristics(lines: list[str], anchor_idx: int, end: int, ctx: str) -> dict[str, int | None] | None:
    i = _find_pipe_row(lines, anchor_idx + 1, end)
    table1 = extract_pipe_table(lines, i)
    span1 = _grid_span(table1, i)
    j = _find_pipe_row(lines, span1[1], end)
    table2 = extract_pipe_table(lines, j)
    span2 = _grid_span(table2, j)

    primary_row = _grid_values(table1[0], table1[1:], _PRIMARY_COLS, ctx)
    secondary_row = _grid_values(table2[0], table2[1:], _SECONDARY_COLS, ctx)
    if _is_modifier_row(primary_row) or _is_modifier_row(secondary_row):
        return None  # Were: a modifier grid, not an absolute profile -- no row at all

    values = {}
    for col, cell in zip(_PRIMARY_COLS + _SECONDARY_COLS, primary_row + secondary_row):
        values[col] = _characteristic_value(cell, ctx)
    return values, (span1, span2)


# --- field-line scanner (both blank-line and double-space conventions) ------


def _extract_fields(lines: list[str], start: int, end: int) -> tuple[dict[str, tuple[str, list[str]]], int | None]:
    positions = [i for i in range(start + 1, end) if _FIELD.match(lines[i])]
    if not positions:
        return {}, None
    bounds = positions + [end]
    fields: dict[str, tuple[str, list[str]]] = {}
    for k in range(len(positions)):
        i, nxt = bounds[k], bounds[k + 1]
        m = _FIELD.match(lines[i])
        label = m.group(1).strip()
        inline = m.group(2).strip()
        continuation = [lines[j].rstrip() for j in range(i + 1, nxt)]
        fields[label] = (inline, continuation)
    return fields, positions[0]


def _description(
    lines: list[str], start: int, end: int, anchor_idx: int, grid_spans, first_field_idx: int | None
) -> str | None:
    limit = first_field_idx if first_field_idx is not None else end
    prose = []
    for i in range(start + 1, limit):
        if i == anchor_idx:
            continue
        if any(s <= i < e for (s, e) in grid_spans):
            continue
        stripped = lines[i].strip()
        if not stripped or stripped.startswith(">") or stripped.startswith("|"):
            continue
        if _FIELD.match(lines[i]):
            continue
        prose.append(stripped)
    return "\n\n".join(prose) if prose else None


# --- special-rule bullets ----------------------------------------------------


def _parse_bullets(inline: str, continuation: list[str]) -> list[tuple[str, str]]:
    blob_lines = ([inline] if inline.strip() else []) + continuation
    bullets: list[tuple[str, list[str]]] = []
    current: tuple[str, list[str]] | None = None
    for raw in blob_lines:
        line = raw.rstrip()
        if not line.strip():
            continue
        m = _BULLET_START.match(line)
        if m:
            if current is not None:
                bullets.append(current)
            current = (m.group(1).strip(), [m.group(2).strip()])
        else:
            if current is None:
                raise IngestError(f"special rule continuation text before any bullet: {line!r}")
            current[1].append(line.strip())
    if current is not None:
        bullets.append(current)
    return [(name, " ".join(text_lines).strip()) for name, text_lines in bullets]


def _is_pointer(text: str) -> bool:
    return bool(_POINTER_PATTERN.match(text))


# --- skills, talents, weapons, armour, trappings -----------------------------


def _strip_top_level_mastery(text: str) -> tuple[str, int]:
    matches: list[tuple[int, int, int]] = []
    depth = 0
    i, n = 0, len(text)
    while i < n:
        ch = text[i]
        if ch == "(":
            depth += 1
            i += 1
            continue
        if ch == ")":
            depth -= 1
            i += 1
            continue
        if depth == 0 and ch == "+":
            m = re.match(r"\+(10|20)%", text[i:])
            if m:
                matches.append((i, i + m.end(), int(m.group(1))))
                i += m.end()
                continue
        i += 1
    if not matches:
        return text, 0
    values = {v for (_, _, v) in matches}
    if len(values) > 1:
        raise IngestError(f"inconsistent mastery suffixes in {text!r}")
    mastery = values.pop()
    out = text
    for s, e, _ in sorted(matches, reverse=True):
        if s > 0 and out[s - 1] == " ":
            s -= 1
        out = out[:s] + out[e:]
    return out.strip(), mastery


# Fix-pass point defects (DEF-6), verified directly against source text:
# `Follow Trails` (plural, three Bestiary rows -- e.g. `:885`) -- the real
# skill is singular, `Follow Trail`, everywhere else in the corpus; a bare
# `Dodge` (Warhawk, `:2296`) -- confirmed a genuine printed variant, not a
# stat_block.py extraction bug reading only part of a longer name -- the
# real skill is `Dodge Blow`.
_SKILL_NAME_FIXES = {"Follow Trails": "Follow Trail", "Dodge": "Dodge Blow"}


def build_skill(text: str) -> dict:
    """One skill option -- never splits on a top-level ``or`` itself
    (``build_skills``, the caller, does that one level up, post-8b/8c's
    choice-group addition, DW-28): handed the whole combined string
    ``"Ride +10% or Sail +10%"`` directly, this function still treats it as
    one flat entry, ``ride-or-sail``. The mastery suffix is stripped
    wherever it sits at depth 0 -- including twice, symmetrically, in
    ``Ride +10% or Sail +10%`` -- but left untouched inside a parenthetical
    specialisation list (``Common Knowledge (Dragons +20%, Dwarfs, Elves
    +10%)``), which has no per-specialisation mastery field to hold it and
    is stored verbatim."""
    text = text.strip()
    base, mastery = _strip_top_level_mastery(text)
    m = _PAREN_SUFFIX.match(base)
    if m:
        name, spec = m.group(1).rstrip(), m.group(2).strip()
        name = _SKILL_NAME_FIXES.get(name, name)
        return {"skillSlug": slugify(name), "specialisation": spec or None, "mastery": mastery}
    base = _SKILL_NAME_FIXES.get(base, base)
    return {"skillSlug": slugify(base), "specialisation": None, "mastery": mastery}


def _dedupe(items: list) -> list:
    """Preserve order, drop an exact repeat -- ``uniqueItems`` is schema-
    enforced on every child collection, and the real corpus prints at
    least one literal duplicate (Black Orcs' ``Skills:`` line names `Swim`
    twice) that a plain per-item builder would otherwise carry straight
    into a validation failure."""
    seen = []
    out = []
    for item in items:
        if item not in seen:
            seen.append(item)
            out.append(item)
    return out


# Fix-pass addition (story 8c, DW-24): a Talent-family name printed inside a
# `Skills:` line -- the same content-family mistake DEF-6 already fixed for
# `night-vision` (a bare Talent printed in a `Skills:` line), generalised to
# the parenthetical-variant shape: Elven Corsairs' own `Specialist Weapon
# Group (Crossbow)` (Bestiary Creature Descriptions.md:685) parses as a
# `skill` with `specialisation: "Crossbow"` -- a family this project has no
# `skill.seed.json` row for at all (it is exclusively a `talent` family) --
# moved to `talents` instead, its parenthetical resolved the normal way via
# `career.py`'s own talent-parenthetical-expansion (reused, not
# reimplemented). Keyed by the bare skill slug `build_skill` would otherwise
# produce for each of the six wildcard-family prefixes, mapped back to the
# pretty name `career.py`'s own `_WILDCARD_FAMILIES` keys on.
_SKILL_LINE_TALENT_FAMILIES = {
    "specialist-weapon-group": "Specialist Weapon Group",
    "arcane-lore": "Arcane Lore",
    "dark-lore": "Dark Lore",
    "divine-lore": "Divine Lore",
    "lesser-magic": "Lesser Magic",
    "petty-magic": "Petty Magic",
}


def _move_talent_families_out_of_skills(skill_groups: list[list[dict]]) -> tuple[list[list[dict]], list[list[dict]]]:
    """Splits ``skill_groups`` (``build_skills``' own choice-group output)
    into (kept skill groups, talent groups to fold in) -- a group matches
    only where it is a single bare skill whose slug IS one of the six
    wildcard-family prefixes AND it carries a specialisation (the
    parenthetical `career.py`'s own expansion needs to resolve the real
    variant)."""
    kept, moved = [], []
    for group in skill_groups:
        if (
            len(group) == 1
            and group[0]["specialisation"] is not None
            and group[0]["skillSlug"] in _SKILL_LINE_TALENT_FAMILIES
        ):
            pretty = _SKILL_LINE_TALENT_FAMILIES[group[0]["skillSlug"]]
            raw = f"{pretty} ({group[0]['specialisation']})"
            for talent_group in career.build_talent_group([raw]):
                moved.append(
                    [choice if isinstance(choice, dict) else {"talentSlug": choice, "parameter": None} for choice in talent_group]
                )
            continue
        kept.append(group)
    return kept, moved


def build_skills(text: str) -> list[list[dict]]:
    """The ``Skills:`` line, as choice groups (fix-pass addition, post-8b's
    first pass, DW-28) -- the same top-level comma split as before, each
    item further split on a top-level `` or `` (``choice_groups.
    split_top_level``, reused, exactly the same mechanism ``build_weapons``/
    ``build_talents`` already use): ``Ride or Swim`` becomes one two-option
    group; an item with no `` or `` is its own one-element mandatory group,
    as before. ``build_skill`` itself still never splits on ``or`` -- the
    splitting happens here, one level up, so a single already-combined
    string like ``"Ride +10% or Sail +10%"`` still resolves as its own
    single flat entry when handed to ``build_skill`` directly (unit-level
    behaviour unchanged)."""
    text = text.strip()
    if not text or text == "None":
        return []
    groups = []
    for item in split_top_level(text, ","):
        item = item.strip()
        if not item:
            continue
        alternatives = [a.strip() for a in split_top_level(item, " or ") if a.strip()]
        groups.append([build_skill(alt) for alt in alternatives])
    return groups


# Fix-pass point defect (DEF-6): `Stouthearted` (one word, `Bestiary
# Creature Descriptions.md:200`) -- the real talent is hyphenated,
# `Stout-hearted`, everywhere else in the corpus.
_TALENT_NAME_FIXES = {"Stouthearted": "Stout-hearted"}
_TALENT_PARAM = re.compile(r"^(\d+)$")


def build_talents(text: str) -> list[list[dict]]:
    """The ``Talents:`` line, as choice groups (fix-pass addition, post-
    story-8) -- top-level comma split into printed items, each expanded via
    ``career.py``'s own talent-parenthetical machinery (reused, not
    reimplemented, per Boundaries): a bare item is its own one-element
    mandatory group; `Specialist Weapon Group (Cavalry or Throwing)`
    becomes one two-option group; `Specialist Weapon Group (Cavalry,
    Throwing)` (no `or`) becomes two separate one-element groups, since the
    creature has BOTH, not one or the other. A purely-numeric parenthetical
    (`Scales (3)`) is handled directly, before ``career.py``'s own or/and
    logic ever sees it -- that logic slugifies its string choices
    immediately, which would otherwise lose the printed number the moment
    it turned `Scales (3)` into the bare slug `scales-3` (DEF-7)."""
    text = text.strip()
    if not text or text == "None":
        return []
    groups: list[list[dict]] = []
    for item in split_top_level(text, ","):
        item = item.strip()
        if not item:
            continue
        item = _TALENT_NAME_FIXES.get(item, item)
        pm = _PAREN_SUFFIX.match(item)
        if pm and _TALENT_PARAM.match(pm.group(2).strip()):
            groups.append([{"talentSlug": slugify(pm.group(1).rstrip()), "parameter": int(pm.group(2).strip())}])
            continue
        for group in career.build_talent_group([item]):
            groups.append([choice if isinstance(choice, dict) else {"talentSlug": choice, "parameter": None} for choice in group])
    return groups


def _split_weapon_list(text: str) -> list[str]:
    """Semicolon and comma both separate weapon "slots"; ``and`` also joins
    two carried items (``Claws and Teeth``, ``Rapier and Main Gauche``) --
    verified: neither `;` nor ` and ` ever appears in a `Skills:`/`Talents:`
    line, only in `Weapons:`. Never split on ` or ` (an alternative
    loadout, not two items -- same posture as skills)."""
    items: list[str] = []
    for chunk in split_top_level(text, ";"):
        for piece in split_top_level(chunk, ","):
            piece = piece.strip()
            if piece[:4].lower() == "and ":
                piece = piece[4:].strip()  # the Oxford-comma remainder of ", and X"
            for sub in split_top_level(piece, " and "):
                sub = sub.strip()
                if sub:
                    items.append(sub)
    return items


# DW-22 reversed (2026-11-02, docs/superpowers/specs/2026-11-02-natural-
# weapons-design.md): a body-part weapon (`Claws`, `Horns`) is its own
# natural-weapon catalog row (`equipment.NATURAL_WEAPON_NAMES`), never
# `hand-weapon` + note. A printed `(SB-1 Damage)` parenthetical becomes this
# creature's own `damageFormula` override. `Fists`/`Unarmed` are the plain
# `unarmed` row (SB-4) unless the creature has the Natural Weapons talent,
# then the natural `fists` row. `wight-blade` is a named weapon, not natural.
_NATURAL_WEAPON_SLUGS = {slugify(n) for n in equipment.NATURAL_WEAPON_NAMES} - {"fists"}
_UNARMED_SLUGS = {"fists", "unarmed"}
_DAMAGE_OVERRIDE = re.compile(r"^(SB(?:[+-]\d+)?|\d+) Damage$")


# Beyond the spec's own named list, found chasing every remaining
# unresolved weapon reference this pass could still reach and verified
# directly against `Equipment.md`'s own catalog: the real row is the one
# word `Shortbow` (`weapon.seed.json`'s only row of that shape); two
# Bestiary entries print it as two words, `Short bow`/`Short Bow`
# (Goblin and Night Goblin, Hobgoblin).
#
# Story 8c additions: a leading count stripped into `quantity` (below)
# leaves a bare plural that still needs its own alias to the real singular
# catalog row -- `Hand Weapons` -> `Hand Weapon`, `Throwing Axes` -> the
# real combined row `Throwing Axe/Hammer`, `Javelins` -> `Javelin`,
# `Warplock Pistols` -> this story's own newly-authored `Warplock Pistol`
# row. `Throwing Stars`/`Throwing Star` and `Knuckle-dusters` are naming
# variants of existing catalog rows, not new weapons (DW-26) -- no separate
# mechanical text exists for either, so both alias directly to the real
# combined rows (`Throwing Dagger/Star`, `Gauntlet/Knuckle-duster`).
_WEAPON_NAME_FIXES = {
    "Short bow": "Shortbow",
    "Short Bow": "Shortbow",
    "Hand Weapons": "Hand Weapon",
    "Throwing Axes": "Throwing Axe/Hammer",
    "Javelins": "Javelin",
    "Warplock Pistols": "Warplock Pistol",
    "Throwing Stars": "Throwing Dagger/Star",
    "Throwing Star": "Throwing Dagger/Star",
    "Knuckle-dusters": "Gauntlet/Knuckle-duster",
}

# Story 8c (DW-25): a leading printed count on a `Weapons:` line -- a
# literal digit (`2 Javelins`) or the ordinal word `second` (Hobgoblin's own
# `second Hand Weapon`, meaning a second one carried alongside the first,
# i.e. two total) -- stripped into `quantity` before the base weapon name is
# ever resolved. No count printed at all is `quantity: None`, the same
# null-is-not-1 rule `career.trappingOption.quantity` already uses.
_LEADING_COUNT = re.compile(r"^(\d+|second)\s+(.*)$")
_COUNT_WORDS = {"second": 2}


def _strip_quantity(text: str) -> tuple[str, int | None]:
    m = _LEADING_COUNT.match(text)
    if not m:
        return text, None
    token = m.group(1)
    quantity = int(token) if token.isdigit() else _COUNT_WORDS[token]
    return m.group(2).strip(), quantity


def build_weapon(text: str, has_natural_weapons: bool = False) -> dict:
    text, quantity = _strip_quantity(text.strip())
    m = _PAREN_SUFFIX.match(text)
    if m:
        name, note = m.group(1).rstrip(), m.group(2).strip()
    else:
        name, note = text, None
    name = _WEAPON_NAME_FIXES.get(name, name)
    slug = slugify(name)
    if slug in _UNARMED_SLUGS:
        slug = "fists" if has_natural_weapons else "unarmed"
    if slug in _NATURAL_WEAPON_SLUGS or slug in _UNARMED_SLUGS:
        damage = None
        if note:
            dm = _DAMAGE_OVERRIDE.match(note)
            if not dm:
                raise IngestError(f"natural weapon {text!r}: parenthetical is not a printed damage")
            damage = dm.group(1)
        return {"weaponSlug": slug, "quantity": quantity, "note": None, "damageFormula": damage}
    if slug == "spear":
        # Bare `Spear` (DW-27): every other bare weapon name on a stat
        # block's `Weapons:` line names a wielded weapon, never a thrown
        # one -- a genuinely thrown weapon is always printed with a
        # `Throwing`/`Javelin`-style name, never bare `Spear`. Defaults to
        # the melee catalog row (`spear-melee`) -- a deliberate,
        # spec-confirmed choice (story 8c), not an unresolved ambiguity.
        slug = "spear-melee"
    return {"weaponSlug": slug, "quantity": quantity, "note": note or None, "damageFormula": None}


def build_weapons(text: str, has_natural_weapons: bool = False) -> list[list[dict]]:
    """The ``Weapons:`` line, as choice groups (fix-pass addition, post-
    story-8): the same semicolon/comma/``and`` "slot" splitting as before
    (``_split_weapon_list``, unedited), each slot further split on a
    top-level `` or `` (``choice_groups.split_top_level``, reused, not
    reimplemented) into that slot's own alternatives -- ``Hand Weapon or
    Shield`` becomes one two-option group; a slot with no `` or `` is its
    own one-element mandatory group, as before."""
    text = text.strip()
    if not text or text == "None":
        return []
    groups = []
    for item in _split_weapon_list(text):
        alternatives = [a.strip() for a in split_top_level(item, " or ") if a.strip()]
        groups.append([build_weapon(alt, has_natural_weapons) for alt in alternatives])
    return groups


def _normalise_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip())


def _parse_armour_points(text: str, ctx: str) -> dict[str, int]:
    values = {}
    for m in _AP_ITEM.finditer(text):
        values[m.group(1)] = int(m.group(2))
    missing = {"Head", "Arms", "Body", "Legs"} - values.keys()
    if missing:
        raise IngestError(f"{ctx}: Armour Points line missing {sorted(missing)}: {text!r}")
    return values


def build_armour(armour_text: str | None, ap_text: str | None, ctx: str) -> list[dict]:
    """``Armour: None`` (rule 6) -- and a profile that prints no ``Armour:``
    line at all (`Common Animals.md`'s 9 basic entries) -- both become the
    empty array directly, never a stored ``armourText`` of ``"None"``."""
    if armour_text is None or armour_text.strip() == "None":
        return []
    ap = _parse_armour_points(ap_text, ctx) if ap_text else {"Head": 0, "Arms": 0, "Body": 0, "Legs": 0}
    return [
        {
            "armourText": _normalise_ws(armour_text),
            "apHead": ap["Head"],
            "apArms": ap["Arms"],
            "apBody": ap["Body"],
            "apLegs": ap["Legs"],
        }
    ]


def build_trappings(text: str | None) -> list[dict]:
    if not text or not text.strip() or text.strip() == "None":
        return []
    return [build_trapping_option(item) for item in split_top_level(text, ",") if item.strip()]


# --- per-file raw extraction --------------------------------------------------


def _extract_raw(lines: list[str], source_file: str, corpus_books) -> list[dict]:
    """One dict per real stat block found in ``lines`` (``Were``-shape
    modifier grids silently excluded -- see module docstring). Fields are
    all raw/unresolved; ``build()`` finishes the job once slugs and the
    special-rule dedup pass are available."""
    out = []
    for heading_text, start, end in _sections(lines):
        anchor_idx, anchor_name = _find_anchor(lines, start, end)
        if anchor_idx is None:
            continue
        name = _derive_name(heading_text, anchor_name)
        if (source_file, name) in EXCLUDED_BLOCKS:
            continue  # core-book Destrier: the Old World Bestiary `destriers` Mount replaces it
        ctx = f"{source_file}:{name}"

        chars_result = _read_characteristics(lines, anchor_idx, end, ctx)
        if chars_result is None:
            continue  # Were: modifier-shaped grid, no row (deferred-work.md)
        characteristics, grid_spans = chars_result

        fields, first_field_idx = _extract_fields(lines, start, end)
        description = _description(lines, start, end, anchor_idx, grid_spans, first_field_idx)

        book_result = provenance.resolve_book(lines, end, corpus_books)
        if isinstance(book_result, provenance.ResolutionFailure):
            raise IngestError(f"{ctx}: {book_result}")

        special_rules_field = fields.get("Special Rules") or fields.get("Special Abilities")
        bullets = _parse_bullets(*special_rules_field) if special_rules_field else []

        out.append(
            {
                "name": name,
                "heading": heading_text,
                "description": description,
                "faction": fields.get("Faction", (None, []))[0] or None,
                "race_name": fields.get("Race", (None, []))[0] or None,
                "career_name": fields.get("Career", (None, []))[0] or None,
                "slaughter_margin": _normalise_ws(fields["Slaughter Margin"][0]) if "Slaughter Margin" in fields else None,
                "characteristics": characteristics,
                "skills_raw": fields.get("Skills", ("", []))[0],
                "talents_raw": fields.get("Talents", ("", []))[0],
                "weapons_raw": fields.get("Weapons", ("", []))[0],
                "armour_text": fields["Armour"][0] if "Armour" in fields else None,
                "ap_text": fields["Armour Points"][0] if "Armour Points" in fields else None,
                "trappings_raw": fields.get("Trappings", (None, []))[0],
                "bullets": bullets,
                "book": book_result,
                "source_file": source_file,
            }
        )
    return out


# --- special-rule dedup + cross-reference resolution -------------------------


def _match_heading(heading: str, target: str) -> bool:
    h, t = heading.lower().rstrip("s"), target.lower().rstrip("s")
    return h == t


def _resolve_special_rules(
    raw_records: list[dict], book_for_special_rules: dict[str, str], registry: SlugRegistry, issued: str
) -> tuple[list[dict], dict[int, list[str]]]:
    """Builds the deduplicated ``special_rule`` rows and, for every raw
    record (by index), the list of slugs its own bullets resolve to.

    Most rule names are NOT one shared rule (module docstring) -- grouped
    by (name, exact text) among real (non-pointer) bullets only; a name
    with more than one distinct real text gets one row per distinct text,
    disambiguated by the section that first stated it. A pointer resolves
    against the section its own "See X for rules." names (loosely matched,
    `_match_heading`), never against its own bullet's name directly."""
    all_bullets = []  # each: dict(name, text, heading, book, record_idx)
    for idx, rec in enumerate(raw_records):
        for name, text in rec["bullets"]:
            all_bullets.append(
                {"name": name, "text": text, "heading": rec["heading"], "book": rec["book"], "record_idx": idx}
            )

    real = [b for b in all_bullets if not _is_pointer(b["text"])]
    groups: "OrderedDict[tuple[str, str], dict]" = OrderedDict()
    for b in real:
        key = (b["name"], b["text"])
        if key not in groups:
            groups[key] = {"headings": [], "book": b["book"]}
        groups[key]["headings"].append(b["heading"])

    texts_per_name: dict[str, set] = {}
    for name, text in groups:
        texts_per_name.setdefault(name, set()).add(text)

    asks = []
    for (name, text), info in groups.items():
        multi = len(texts_per_name[name]) > 1
        disambiguator = info["headings"][0]
        ask_name = name if not multi else f"{name} ({disambiguator})"
        candidate = slugify(name) if not multi else slugify(f"{name} {disambiguator}")
        asks.append(Ask(family=SPECIAL_RULE_FAMILY, book=info["book"], name=ask_name, candidate_slug=candidate))
    slugs = registry.assign_all(asks, issued)
    slug_by_group = {key: slug for key, slug in zip(groups.keys(), slugs)}

    special_rule_rows = [
        {"slug": slug_by_group[key], "name": key[0], "text": key[1], "sourceBook": info["book"],
         "testBonuses": TEST_BONUSES.get(slug_by_group[key], [])}
        for key, info in groups.items()
    ]

    # (heading, name) -> slug, for every REAL bullet -- how a pointer's
    # resolved target is turned into the slug it stands for.
    heading_name_to_slug: dict[tuple[str, str], str] = {}
    for b in real:
        heading_name_to_slug[(b["heading"], b["name"])] = slug_by_group[(b["name"], b["text"])]

    all_headings = sorted({rec["heading"] for rec in raw_records})

    def _resolve_pointer(name: str, text: str, source: str) -> str:
        m = _POINTER_TARGET.search(text)
        if not m:
            raise IngestError(f"{source}: special rule {name!r} is a pointer with no 'See X for rules.' target: {text!r}")
        target = m.group(1).strip()
        matched = [h for h in all_headings if _match_heading(h, target)]
        for h in matched:
            slug = heading_name_to_slug.get((h, name))
            if slug is not None:
                return slug
        raise IngestError(f"{source}: unresolved special-rule cross-reference {name!r} -> {target!r}")

    resolved_slugs_by_record: dict[int, list[str]] = {}
    for idx, rec in enumerate(raw_records):
        slugs_for_rec = []
        for name, text in rec["bullets"]:
            if _is_pointer(text):
                slug = _resolve_pointer(name, text, f"{rec['source_file']}:{rec['name']}")
            else:
                slug = heading_name_to_slug[(rec["heading"], name)]
            slugs_for_rec.append(slug)
        resolved_slugs_by_record[idx] = slugs_for_rec

    # Exercise `assert_special_rule_references_resolve` (DW-8, Code Map) over
    # every pointer whose name has exactly one real variant -- the only
    # shape it can validly check without the heading-based disambiguation
    # this story's multi-variant discovery required (module docstring);
    # the multi-variant case (e.g. `Animosity`) is fully covered above by
    # `_resolve_pointer` instead, which already fails the build the same way.
    single_variant_names = {name for name, texts in texts_per_name.items() if len(texts) == 1}
    blob_lines = [
        f"*{b['name']}:* {b['text']}"
        for b in all_bullets
        if _is_pointer(b["text"]) and b["name"] in single_variant_names
    ]
    known_bare_slugs = {slugify(name) for name in single_variant_names}
    assert_special_rule_references_resolve("\n".join(blob_lines), known_bare_slugs, source="stat_block corpus")

    return special_rule_rows, resolved_slugs_by_record


# --- lores and spells from printed magic talents (story 30b) -----------------

# The rules (`Character Rules Summary.md`): `Petty Magic (X)` -> "any spell
# from that talent" (:623), `Dark Lore (X)` -> "any spell from that lore"
# (:515), `Lesser Magic (X, Y)` -> spells X and Y (:575). `Dark Magic` (:518)
# grants no spell. `Arcane Lore (X)` / `Divine Lore (X)` -> The Lore of X of
# that type (decided Matthew 2026-10-14): each Arcane Lore instance is its own
# lore; at most one Divine Lore per stat block.
_NAMED_LORE_PREFIXES = {"arcane-lore": "Arcane", "dark-lore": "Dark", "divine-lore": "Divine"}


def resolve_magic(
    talents: list[list[dict]], lore_rows: list[dict], spell_rows: list[dict], ctx: str
) -> tuple[list[str], list[str]]:
    """Returns (lore slugs, single-spell slugs) granted by a stat block's
    printed magic talents, in printed order. Fail-loud: a magic talent that
    resolves to no lore/spell row is an ``IngestError``."""
    lores: list[str] = []
    spells: list[str] = []
    lore_by_type_and_name = {(r["type"], slugify(r["name"])): r["slug"] for r in lore_rows}
    lesser_spells = {slugify(r["name"]): r["slug"] for r in spell_rows if r["loreSlug"] == "lesser-magic"}
    divine: str | None = None
    for group in talents:
        for option in group:
            talent = option["talentSlug"]
            prefix = next((p for p in _NAMED_LORE_PREFIXES if talent.startswith(p + "-")), None)
            if talent.startswith("petty-magic"):
                found, out = lore_by_type_and_name.get(("Petty", talent)), lores
            elif prefix:
                lore_type, x = _NAMED_LORE_PREFIXES[prefix], talent[len(prefix) + 1 :]
                # "Arcane Lore (Heavens)" is "The Lore of the Heavens".
                found = lore_by_type_and_name.get((lore_type, "the-lore-of-" + x)) or lore_by_type_and_name.get(
                    (lore_type, "the-lore-of-the-" + x)
                )
                out = lores
                if lore_type == "Divine" and found:
                    if divine is not None and divine != found:
                        raise IngestError(f"{ctx}: magic talent {talent!r} is a second divine lore (already {divine!r})")
                    divine = found
            elif talent.startswith("lesser-magic"):
                found, out = lesser_spells.get(talent[len("lesser-magic-"):]), spells
            else:
                continue
            if found is None:
                raise IngestError(f"{ctx}: magic talent {talent!r} resolves to no lore/spell row")
            if len(group) > 1:
                raise IngestError(f"{ctx}: magic talent {talent!r} is one option of a choice group, not a grant")
            if found not in out:
                out.append(found)
    return lores, spells


# --- top-level build ----------------------------------------------------------


def build(
    bestiary_lines: list[str],
    common_npcs_lines: list[str],
    common_animals_lines: list[str],
    mounts_lines: list[str],
    corpus_books,
    registry: SlugRegistry,
    issued: str,
    race_name_to_slug: dict[str, str],
    career_name_to_slug: dict[str, str],
    creature_career_name_to_slug: dict[str, str],
    hit_locations: dict[str, str],
    lore_rows: list[dict],
    spell_rows: list[dict],
) -> tuple[list[dict], list[dict]]:
    bestiary = _extract_raw(bestiary_lines, BESTIARY_SOURCE_FILE, corpus_books)
    common_npcs = _extract_raw(common_npcs_lines, COMMON_NPCS_SOURCE_FILE, corpus_books)
    common_animals = _extract_raw(common_animals_lines, COMMON_ANIMALS_SOURCE_FILE, corpus_books)
    mounts = _extract_raw(mounts_lines, MOUNTS_SOURCE_FILE, corpus_books)

    kind_by_file = {
        BESTIARY_SOURCE_FILE: "Creature",
        COMMON_NPCS_SOURCE_FILE: "NPC",
        COMMON_ANIMALS_SOURCE_FILE: "Animal",
        MOUNTS_SOURCE_FILE: "Mount",
    }
    raw_records = bestiary + common_npcs + common_animals + mounts
    for rec in raw_records:
        rec["kind"] = "Benchmark" if rec["name"] == BENCHMARK_NAME else kind_by_file[rec["source_file"]]

    asks = [
        Ask(family=FAMILY, book=rec["book"], name=rec["name"], candidate_slug=slugify(rec["name"]))
        for rec in raw_records
    ]
    slugs = registry.assign_all(asks, issued)

    special_rule_rows, resolved_specialrule_slugs = _resolve_special_rules(raw_records, {}, registry, issued)

    def _resolve_career(name: str | None, source: str) -> str | None:
        if name is None:
            return None
        slug = career_name_to_slug.get(name.lower()) or creature_career_name_to_slug.get(name.lower())
        if slug is None:
            raise IngestError(f"{source}: careerSlug {name!r} resolves against neither career nor creature_career")
        return slug

    def _resolve_race(name: str | None, source: str) -> str | None:
        if name is None:
            return None
        slug = race_name_to_slug.get(name)
        if slug is None:
            raise IngestError(f"{source}: race {name!r} does not resolve against any race row")
        return slug

    rows = []
    for idx, (rec, slug) in enumerate(zip(raw_records, slugs)):
        ctx = f"{rec['source_file']}:{rec['name']}"
        table_code = hit_locations.get(slug)
        if table_code is None:
            raise IngestError(f"{ctx}: no hit_locations.json entry for slug {slug!r}")

        skills = _dedupe(build_skills(rec["skills_raw"]))
        talents = _dedupe(build_talents(rec["talents_raw"]))
        # Fix-pass point defect (DW-24): a talent-family name printed on a
        # `Skills:` line (Elven Corsairs' own `Specialist Weapon Group
        # (Crossbow)`) -- moved to `talents`, its parenthetical resolved
        # the normal way, before the night-vision move below (an unrelated
        # bare-name swap) runs on what remains.
        skills, moved_talent_groups = _move_talent_families_out_of_skills(skills)
        for group in moved_talent_groups:
            if group not in talents:
                talents.append(group)
        # Fix-pass point defect (DEF-6): `night-vision` printed on
        # Daemonettes of Slaanesh's `Skills:` line (Bestiary Creature
        # Descriptions.md:414) -- it is a Talent (data-model.md §1.1), not
        # a Skill, everywhere else in the corpus. Moved here rather than
        # left in `skills`, where it would resolve against nothing.
        night_vision_skills = [
            g for g in skills if len(g) == 1 and g[0]["skillSlug"] == "night-vision"
        ]
        if night_vision_skills:
            skills = [g for g in skills if not (len(g) == 1 and g[0]["skillSlug"] == "night-vision")]
            already_a_talent = any(
                len(group) == 1 and group[0]["talentSlug"] == "night-vision" for group in talents
            )
            if not already_a_talent:
                talents.append([{"talentSlug": "night-vision", "parameter": None}])
        has_natural_weapons = any(o.get("talentSlug") == "natural-weapons" for g in talents for o in g)
        weapons = _dedupe(build_weapons(rec["weapons_raw"], has_natural_weapons))
        armour = _dedupe(build_armour(rec["armour_text"], rec["ap_text"], ctx))
        trappings = _dedupe(build_trappings(rec["trappings_raw"]))
        lores, spells = resolve_magic(talents, lore_rows, spell_rows, ctx)

        rows.append(
            {
                "slug": slug,
                "name": rec["name"],
                "kind": rec["kind"],
                "description": rec["description"],
                "faction": rec["faction"],
                "race": _resolve_race(rec["race_name"], ctx),
                "careerSlug": _resolve_career(rec["career_name"], ctx),
                "slaughterMarginPrinted": rec["slaughter_margin"],
                "slaughterMarginComputed": None,
                "hitLocationTableCode": table_code,
                "characteristics": rec["characteristics"],
                "skills": skills,
                "talents": talents,
                "weapons": weapons,
                "armour": armour,
                "trappings": trappings,
                "specialRules": _dedupe(resolved_specialrule_slugs[idx]),
                "lores": lores,
                "spells": spells,
                "sourceBook": rec["book"],
            }
        )
    return rows, special_rule_rows

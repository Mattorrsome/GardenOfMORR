"""``Magic.md`` parser (story 6, data-model.md §1.4): ``lore`` and ``spell``.

Every lore and spell in the corpus lives in this one file (`Vampire Rules.md`'s
NDM Chapter VII material is character-creation/combat content already fully
consumed by stories 3/4; its 17-line text overlap with `Magic.md` is a dedup
concern only -- see ``count_shared_lines``).

Lore membership follows heading nesting (ingestion.md §2.6): a ``## <Tier>``
heading either wraps ``### <Lore Name>`` sub-headings (Petty x3, Arcane x8,
Dark x2, Divine x9) or, for ``Lesser Magic`` alone, has no sub-heading at all
-- its spell table sits directly under the ``##``. ``_build_tier`` handles
both shapes uniformly with one heading walk, reused for every tier.

Two real-corpus findings drove the shape of this module:

1. **``IsNpcOnly`` is a nearest-enclosing-marker scan, not a per-lore flag
   lookup.** ``Dark Lores``' ``> **NPC / Monster only.**`` marker sits once,
   at the tier level, before either sub-lore heading -- covering both
   ``Lore of Chaos`` and ``Lore of Necromancy``. ``Lore of Spirits`` and
   ``Lore of Nagash`` each carry their own marker directly under their own
   heading instead. ``_is_npc_only`` scans upward from the lore's own
   mechanical content (its Lore Skill line, or its spell table if it prints
   no Lore Skill line) and stops at the first heading of level <= 2 it
   crosses -- which naturally finds a tier-level marker (never blocked by a
   sibling ``###`` lore heading along the way) while still stopping before
   a *different* tier or standalone lore's own marker (verified against
   ``## Ritual Magic``, which must NOT inherit ``## The Lore of Spirits``'
   marker despite sitting later in the file).
2. **A lore's spell descriptions are not in table order.** ``The Lore of
   Nagash``'s ten ``**Name** — text`` paragraphs are alphabetised, not
   printed in the table's own row order (every other lore in this batch
   happens to match table order, but nothing here relies on that).
   ``_extract_descriptions`` always builds a name -> description dict and
   looks each spell up by its own printed name, never by position.

Ritual Magic (``## Ritual Magic`` WFRPCore + NDM's own ``### Ritual Magic``
subsection) and ``Shadowblood`` (NDM's ``### New Lesser Spell: Shadowblood``)
use a bullet grammar, not a pipe table -- handled by dedicated builders,
reusing the same ``- **Label:** value`` bullet-field parser for both (a
ritual's fields are sometimes packed several to a line with `` · ``
separators; Shadowblood's are one per line, and the same splitter handles
both without caring which).
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from errors import IngestError
from parsers.career import build_skill_option
from pipe_tables import extract_pipe_table
from registry import Ask, SlugRegistry

LORE_FAMILY = "lore"
SPELL_FAMILY = "spell"
SOURCE_FILE = "Magic.md"
VAMPIRE_RULES_SOURCE_FILE = "Vampire Rules.md"

# name -> (## heading text, Lore.type) -- the five tiers `_build_tier` walks
# uniformly. Order matches the file's own order, not that it matters: rows
# are identified by slug, never by position.
TIER_HEADINGS: list[tuple[str, str]] = [
    ("## Petty Magic", "Petty"),
    ("## Lesser Magic", "Lesser"),
    ("## Arcane Lores", "Arcane"),
    ("## Dark Lores", "Dark"),
    ("## Divine Lores", "Divine"),
]

_HEADING = re.compile(r"^(#{1,6})\s")
_LORE_SKILL = re.compile(r"^\*\*Lore Skill:\s*(.+?)\*\*\s*$")
_ENTRY_START = re.compile(r"^\*\*([^*]+)\*\*\s*—\s*(.*)$")
_INGREDIENT = re.compile(r"^(.*)\s\(\+(\d+)\)$")
_BULLET_FIELD = re.compile(r"^\*\*([^*]+):\*\*\s*(.*)$")
_DESCRIPTION_START = re.compile(r"^\*\*Description:\*\*\s*(.*)$")

_NPC_MARKER = "> **NPC / Monster only.**"
_DIVIDER = "---"

_RITUAL_FORMAT_HEADING = "Ritual Format"


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


# --- generic heading/line helpers -------------------------------------------


def _heading_level(line: str) -> int | None:
    m = _HEADING.match(line.strip())
    return len(m.group(1)) if m else None


def _find_heading_line(lines: list[str], heading: str) -> int:
    for i, line in enumerate(lines):
        if line.strip() == heading:
            return i
    raise IngestError(f"heading {heading!r} not found in {SOURCE_FILE}")


def _next_heading_idx(lines: list[str], start: int, max_level: int = 6) -> int:
    """The index of the next heading at or above ``max_level`` hashes (i.e.
    ``len(hashes) <= max_level``), starting the search at ``start``. This is
    what "stopping at the previous heading" means throughout this module --
    the bound a walk should not cross."""
    for i in range(start, len(lines)):
        level = _heading_level(lines[i])
        if level is not None and level <= max_level:
            return i
    return len(lines)


def _sub_headings(lines: list[str], start: int, end: int, level: int) -> list[tuple[int, str]]:
    """Every heading at exactly ``level`` hashes within ``[start, end)``,
    as ``(index, text)``. A heading one level deeper never matches (its
    prefix has one more ``#`` before the required space), so this needs no
    separate "not a level+1 heading" guard."""
    prefix = "#" * level + " "
    return [(i, lines[i].strip()[len(prefix):].strip()) for i in range(start, end) if lines[i].strip().startswith(prefix)]


def _first_pipe_row(lines: list[str], start: int, end: int) -> int:
    for i in range(start, end):
        if lines[i].strip().startswith("|"):
            return i
    raise IngestError(f"no pipe table found between line {start + 1} and {end + 1}")


def _is_npc_only(lines: list[str], anchor_idx: int) -> bool:
    """The nearest enclosing ``> **NPC / Monster only.**`` marker, scanning
    upward from ``anchor_idx`` (the lore's own first mechanical content line
    -- its Lore Skill line, or its table header if it prints no Lore Skill).
    Stops at the first heading of level <= 2 crossed during the scan, which:

    - covers ``Dark Lores``' tier-level marker for both its sub-lores (the
      scan passes straight through a sibling ``###`` heading, which is
      level 3, not a stop);
    - still resolves ``false`` for a lore with no marker anywhere in its own
      enclosing tier (the scan stops at that tier's own ``##`` heading);
    - and does not leak a *different*, earlier standalone lore's own marker
      into a later standalone lore with none of its own (``## Ritual Magic``
      stops at its own heading, never reaching back into
      ``## The Lore of Spirits``'s marker).
    """
    for i in range(anchor_idx - 1, -1, -1):
        stripped = lines[i].strip()
        if stripped.startswith(_NPC_MARKER):
            return True
        level = _heading_level(lines[i])
        if level is not None and level <= 2:
            return False
    return False


def _split_ingredient(cell: str) -> tuple[str, int]:
    m = _INGREDIENT.match(cell.strip())
    if not m:
        raise IngestError(f"ingredient cell {cell!r} does not match the '<text> (+N)' shape")
    return m.group(1).strip(), int(m.group(2))


# --- spell tables + descriptions (shared by every tier/lore) ---------------


def _extract_descriptions(lines: list[str], start: int, end: int) -> dict[str, str]:
    """``**Name** — description`` paragraphs within ``[start, end)``, keyed
    by name -- never by position: ``The Lore of Nagash``'s descriptions are
    alphabetised, not printed in the table's own row order. Any non-blank
    line that isn't itself a new entry (a continuation paragraph, an
    embedded table, a stray errata note) folds into the CURRENT entry,
    verbatim, the same "one rule handles a nested continuation too" shape
    ``talent.py``'s paragraph splitter already proved."""
    entries: dict[str, list[str]] = {}
    current: str | None = None
    for i in range(start, end):
        line = lines[i]
        if not line.strip():
            continue
        if line.strip() == _DIVIDER:
            # A markdown thematic break: this corpus's own convention for
            # "section over" between the last real entry and whatever
            # non-heading text follows in the same [start, end) window (a
            # **Source:** marker, "From Old World Bestiary (OWB):", or the
            # next section's own lead-in prose) -- none of it belongs to
            # the entry just above it.
            break
        m = _ENTRY_START.match(line.strip())
        if m:
            current = m.group(1).strip()
            entries[current] = [m.group(2).strip()]
        elif current is not None:
            entries[current].append(line.strip())
        # else: stray prose before the first entry -- skipped.
    return {name: "\n".join(text) for name, text in entries.items()}


def _rows_from_table(header: list[str], data: list[list[str]], descriptions: dict[str, str], book: str) -> list[dict]:
    if len(header) not in (4, 6):
        raise IngestError(f"expected a 4- or 6-column spell table, got {header!r}")
    rows = []
    for cells in data:
        name = cells[0].strip()
        casting_number = int(cells[1].strip())
        casting_time = cells[2].strip()
        if len(header) == 4:
            duration, range_ = None, None
            ingredient_cell = cells[3]
        else:
            duration, range_ = cells[3].strip(), cells[4].strip()
            ingredient_cell = cells[5]
        ingredient, bonus = _split_ingredient(ingredient_cell)
        description = descriptions.get(name)
        if description is None:
            raise IngestError(f"spell {name!r}: no matching '**{name}** — ...' description paragraph found")
        rows.append(
            {
                "name": name,
                "castingNumber": casting_number,
                "castingTime": casting_time,
                "range": range_,
                "target": None,
                "duration": duration,
                "ingredient": ingredient,
                "ingredientBonus": bonus,
                "description": description,
                "sourceBook": book,
            }
        )
    return rows


def _build_one_lore(lines: list[str], start_idx: int, end_idx: int, name: str, lore_type: str, book: str) -> dict:
    """One lore, ``[start_idx, end_idx)`` bounding its own heading (or, for
    the no-sub-heading ``Lesser Magic`` case, its tier heading) through the
    line before the next heading at any level."""
    lore_skill_idx: int | None = None
    lore_skill_raw: str | None = None
    for i in range(start_idx + 1, end_idx):
        m = _LORE_SKILL.match(lines[i].strip())
        if m:
            lore_skill_idx, lore_skill_raw = i, m.group(1).strip()
            break

    table_start = _first_pipe_row(lines, start_idx + 1, end_idx)
    table = extract_pipe_table(lines, table_start)
    header, data = table[0], table[1:]
    desc_start = table_start + len(table) + 1  # header + separator + data rows

    anchor = lore_skill_idx if lore_skill_idx is not None else table_start
    is_npc_only = _is_npc_only(lines, anchor)

    descriptions = _extract_descriptions(lines, desc_start, end_idx)
    spells = _rows_from_table(header, data, descriptions, book)

    return {
        "name": name,
        "type": lore_type,
        "is_npc_only": is_npc_only,
        "lore_skill_raw": lore_skill_raw,
        "sourceBook": book,
        "spells": spells,
    }


def _build_tier(lines: list[str], tier_heading: str, lore_type: str, book: str) -> list[dict]:
    tier_idx = _find_heading_line(lines, tier_heading)
    tier_end = _next_heading_idx(lines, tier_idx + 1, max_level=2)
    subs = _sub_headings(lines, tier_idx + 1, tier_end, level=3)

    if not subs:
        # Lesser Magic: one lore, no sub-heading -- its table sits directly
        # under the tier heading.
        name = tier_heading.lstrip("#").strip()
        return [_build_one_lore(lines, tier_idx, tier_end, name, lore_type, book)]

    lores = []
    for i, (idx, name) in enumerate(subs):
        end = subs[i + 1][0] if i + 1 < len(subs) else tier_end
        lores.append(_build_one_lore(lines, idx, end, name, lore_type, book))
    return lores


# --- Ritual Magic (bullet grammar, both WFRPCore's 2 and NDM's 5) ----------


def _ritual_bullet_fields(lines: list[str], start: int, end: int) -> tuple[dict[str, str], list[str]]:
    """``- **Label:** value`` bullets within ``[start, end)``. A bullet line
    may pack several fields separated by `` · `` (NDM's compact ritual
    format) -- splitting on it is a no-op for a line with only one field
    (WFRPCore's own format, and Shadowblood's), so one parser covers both."""
    fields: dict[str, str] = {}
    order: list[str] = []
    for i in range(start, end):
        stripped = lines[i].strip()
        if not stripped.startswith("-"):
            continue
        for part in stripped[1:].split("·"):
            m = _BULLET_FIELD.match(part.strip())
            if m:
                label, value = m.group(1).strip(), m.group(2).strip()
                if label not in fields:
                    order.append(label)
                fields[label] = value
    return fields, order


def _find_description_idx(lines: list[str], start: int, end: int) -> int:
    for i in range(start, end):
        if _DESCRIPTION_START.match(lines[i].strip()):
            return i
    raise IngestError(f"no '**Description:**' line found between line {start + 1} and {end + 1}")


def _extract_description_tail(lines: list[str], desc_idx: int, end: int) -> str:
    """The ``**Description:** ...`` paragraph itself, folding any further
    non-blank lines (Rebirth in Blood's two trailing effect-branch bullets)
    into the same text -- "the effect if cast successfully" per Ritual
    Format's own definition covers exactly this. ``desc_idx`` is the
    already-located ``**Description:**`` line, found by
    ``_find_description_idx`` -- ``_ritual_bullet_fields`` must never see
    past it, or a trailing bullet like Rebirth in Blood's would be captured
    twice: once (wrongly) as a ritual-format field, once (correctly) here."""
    m = _DESCRIPTION_START.match(lines[desc_idx].strip())
    tail: list[str] = []
    for j in range(desc_idx + 1, end):
        stripped = lines[j].strip()
        if not stripped:
            continue
        if stripped == _DIVIDER:  # see _extract_descriptions: same "section over" convention
            break
        tail.append(stripped)
    return "\n".join([m.group(1).strip(), *tail]).strip()


def _fold_ritual_description(fields: dict[str, str], order: list[str], effect: str) -> str:
    """Every bullet field the schema has no column for (Type, Arcane
    Language, Magic, XP, Ingredients, Conditions, Consequences) folded into
    one labelled-prose string, verbatim, plus the effect text -- the same
    'one string, not a DSL' posture as career Note / creature-career Special
    Requirement (Boundaries). Casting Number/Casting Time are excluded here:
    they map directly onto their own schema fields."""
    schema_fields = {"Casting Number", "Casting Time"}
    labelled = [f"{label}: {fields[label]}" for label in order if label not in schema_fields]
    labelled.append(f"Description: {effect}")
    return "\n\n".join(labelled)


def _extract_ritual(lines: list[str], heading_idx: int, end_idx: int, book: str) -> dict:
    m = _HEADING.match(lines[heading_idx].strip())
    name = lines[heading_idx].strip()[len(m.group(1)):].strip()

    body_start = heading_idx + 1
    desc_idx = _find_description_idx(lines, body_start, end_idx)
    fields, order = _ritual_bullet_fields(lines, body_start, desc_idx)
    for required in ("Casting Number", "Casting Time"):
        if required not in fields:
            raise IngestError(f"ritual {name!r}: no {required!r} bullet found")

    effect = _extract_description_tail(lines, desc_idx, end_idx)
    description = _fold_ritual_description(fields, order, effect)

    return {
        "name": name,
        "castingNumber": int(fields["Casting Number"]),
        "castingTime": fields["Casting Time"],
        "range": None,
        "target": None,
        "duration": None,
        "ingredient": None,
        "ingredientBonus": None,
        "description": description,
        "sourceBook": book,
    }


def _build_ritual_lore(lines: list[str]) -> dict:
    tier_idx = _find_heading_line(lines, "## Ritual Magic")
    tier_end = _next_heading_idx(lines, tier_idx + 1, max_level=2)
    core_subs = [
        (idx, name) for idx, name in _sub_headings(lines, tier_idx + 1, tier_end, level=3)
        if name != _RITUAL_FORMAT_HEADING
    ]
    if not core_subs:
        raise IngestError("no WFRPCore ritual headings found under '## Ritual Magic'")

    rituals = []
    for i, (idx, name) in enumerate(core_subs):
        end = core_subs[i + 1][0] if i + 1 < len(core_subs) else tier_end
        rituals.append(_extract_ritual(lines, idx, end, "WFRPCore"))

    ndm_idx = _find_heading_line(lines, "### Ritual Magic")
    ndm_end = _next_heading_idx(lines, ndm_idx + 1, max_level=3)
    ndm_subs = _sub_headings(lines, ndm_idx + 1, ndm_end, level=4)
    if not ndm_subs:
        raise IngestError("no NDM ritual headings found under NDM's '### Ritual Magic'")
    for i, (idx, name) in enumerate(ndm_subs):
        end = ndm_subs[i + 1][0] if i + 1 < len(ndm_subs) else ndm_end
        rituals.append(_extract_ritual(lines, idx, end, "NDM"))

    is_npc_only = _is_npc_only(lines, core_subs[0][0])

    return {
        "name": "Ritual Magic",
        "type": "Ritual",
        "is_npc_only": is_npc_only,
        "lore_skill_raw": None,
        "sourceBook": "WFRPCore",
        "spells": rituals,
    }


# --- Shadowblood (bullet-format spell, not a table row) --------------------


def _build_shadowblood(lines: list[str]) -> dict:
    heading = "### New Lesser Spell: Shadowblood"
    idx = _find_heading_line(lines, heading)
    end = _next_heading_idx(lines, idx + 1, max_level=6)

    desc_idx = _find_description_idx(lines, idx + 1, end)
    fields, _order = _ritual_bullet_fields(lines, idx + 1, desc_idx)
    for required in ("Casting Number", "Casting Time", "Duration", "Ingredient"):
        if required not in fields:
            raise IngestError(f"Shadowblood: no {required!r} bullet found")

    ingredient, bonus = _split_ingredient(fields["Ingredient"])
    description = _extract_description_tail(lines, desc_idx, end)

    return {
        "name": "Shadowblood",
        "castingNumber": int(fields["Casting Number"]),
        "castingTime": fields["Casting Time"],
        "range": None,
        "target": None,
        "duration": fields["Duration"],
        "ingredient": ingredient,
        "ingredientBonus": bonus,
        "description": description,
        "sourceBook": "NDM",
    }


# --- cross-file dedup: Magic.md <-> Vampire Rules.md's shared 17 lines -----


def _normalise(line: str) -> str:
    return " ".join(line.split())


def _section_body(lines: list[str], heading_predicate) -> list[str]:
    """Non-blank, normalised content lines of the first heading matching
    ``heading_predicate``, up to (not including) the next heading at any
    level. The heading line itself is never part of the comparison -- the
    two files' own titles for the Duration/Range block differ
    (``(NDM spell entry format)`` vs ``(spell entry format)``), matched by
    heading *text*, not by assumed depth (`Magic.md`'s copy sits one level
    shallower, promoted per ingestion.md §2.6)."""
    for i, line in enumerate(lines):
        level = _heading_level(line)
        if level is not None and heading_predicate(line.strip()[level + 1:].strip()):
            end = _next_heading_idx(lines, i + 1, max_level=level)
            return [_normalise(l) for l in lines[i + 1:end] if l.strip()]
    return []


def count_shared_lines(magic_lines: list[str], vampire_lines: list[str]) -> int:
    """The Duration-and-Range block plus the Speak Arcane Language (High
    Nehekharan) paragraph are printed twice -- once in `Magic.md`'s NDM
    tail, once in `Vampire Rules.md`'s "The Black Art" section. Neither
    copy is itself a `lore`/`spell` row (both sit as descriptive prose next
    to the Lore of Nagash), so there is nothing to merge at the data level
    -- this is a reportable, watched metric only (Boundaries)."""
    total = 0
    for predicate in (
        lambda text: text.startswith("Duration and Range"),
        lambda text: text == "Speak Arcane Language (High Nehekharan)",
    ):
        magic_body = _section_body(magic_lines, predicate)
        vampire_body = _section_body(vampire_lines, predicate)
        total += sum(1 for a, b in zip(magic_body, vampire_body) if a == b)
    return total


# --- top-level build --------------------------------------------------------


def build(
    magic_lines: list[str], vampire_lines: list[str], registry: SlugRegistry, issued: str
) -> tuple[list[dict], list[dict], int]:
    lore_raw: list[dict] = []
    for heading, lore_type in TIER_HEADINGS:
        lore_raw.extend(_build_tier(magic_lines, heading, lore_type, "WFRPCore"))

    spirits_idx = _find_heading_line(magic_lines, "## The Lore of Spirits")
    spirits_end = _next_heading_idx(magic_lines, spirits_idx + 1, max_level=2)
    lore_raw.append(_build_one_lore(magic_lines, spirits_idx, spirits_end, "The Lore of Spirits", "Divine", "OWB"))

    lore_raw.append(_build_ritual_lore(magic_lines))

    nagash_idx = _find_heading_line(magic_lines, "### The Lore of Nagash")
    nagash_end = _next_heading_idx(magic_lines, nagash_idx + 1, max_level=6)
    lore_raw.append(_build_one_lore(magic_lines, nagash_idx, nagash_end, "The Lore of Nagash", "Dark", "NDM"))

    shadowblood = _build_shadowblood(magic_lines)
    lesser_magic = next(l for l in lore_raw if l["name"] == "Lesser Magic")
    lesser_magic["spells"].append(shadowblood)

    lore_asks = [
        Ask(family=LORE_FAMILY, book=l["sourceBook"], name=l["name"], candidate_slug=slugify(l["name"]))
        for l in lore_raw
    ]
    lore_slugs = registry.assign_all(lore_asks, issued)

    lore_rows = []
    spell_raw: list[tuple[dict, str]] = []
    for lore, slug in zip(lore_raw, lore_slugs):
        lore_skill = build_skill_option(lore["lore_skill_raw"]) if lore["lore_skill_raw"] is not None else None
        lore_rows.append(
            {
                "slug": slug,
                "name": lore["name"],
                "type": lore["type"],
                "loreSkill": lore_skill,
                "isNpcOnly": lore["is_npc_only"],
                "sourceBook": lore["sourceBook"],
            }
        )
        for spell in lore["spells"]:
            spell_raw.append((spell, slug))

    spell_asks = [
        Ask(family=SPELL_FAMILY, book=sp["sourceBook"], name=sp["name"], candidate_slug=slugify(sp["name"]))
        for sp, _lore_slug in spell_raw
    ]
    spell_slugs = registry.assign_all(spell_asks, issued)

    spell_rows = []
    for (sp, lore_slug), slug in zip(spell_raw, spell_slugs):
        spell_rows.append(
            {
                "slug": slug,
                "loreSlug": lore_slug,
                "name": sp["name"],
                "castingNumber": sp["castingNumber"],
                "castingTime": sp["castingTime"],
                "range": sp["range"],
                "target": sp["target"],
                "duration": sp["duration"],
                "ingredient": sp["ingredient"],
                "ingredientBonus": sp["ingredientBonus"],
                "description": sp["description"],
                "sourceBook": sp["sourceBook"],
            }
        )

    dedup_count = count_shared_lines(magic_lines, vampire_lines)
    return lore_rows, spell_rows, dedup_count

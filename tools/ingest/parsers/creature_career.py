"""``Creature Careers.md`` parser (story 4, data-model.md §1.6).

Nine entries across three inline book sections -- WFRPCore (Brute, Sneak,
Chief), OWB (Apprentice Shaman, Shaman, Shaman Lord), NDM (Thrall, Vampire
Count, Vampire Lord) -- resolved via ``provenance.resolve_book``'s existing
nearest-enclosing-marker scan against the two ``**Source:**`` lines already
inserted in the source file, with zero changes to ``provenance.py``.

Reuses ``parsers.career``'s skill/talent/trapping option builders rather
than duplicating them (Code Map) -- the two families' choice-group shapes
are identical, and ``choice_groups.split_choice_groups`` is the one
splitter both call.
"""

from __future__ import annotations

import re
from pathlib import Path

import provenance
from assertions import slugify
from choice_groups import split_choice_groups
from errors import IngestError
from parsers.career import build_skill_option, build_talent_group, career_trapping_option
from pipe_tables import extract_pipe_table
from registry import Ask, SlugRegistry

FAMILY = "creature_career"
SOURCE_FILE = "Creature Careers.md"

_HEADING = re.compile(r"^### (.+?)(?:\s*\((?:Basic|Advanced)\))?\s*$")
_FIELD = re.compile(r"^\*\*([A-Za-z ]+):\*\*\s*(.*)$")
_QUOTE = re.compile(r'^>\s*"?(.*?)"?\s*$')
_MISSING = "—"  # em dash: this stat is not advanced at all


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def _find_pipe_row(lines: list[str], start: int, end: int) -> int | None:
    for i in range(start, end):
        if lines[i].strip().startswith("|"):
            return i
    return None


def _parse_advance_value(raw: str) -> int | None:
    """The printed value, `%` stripped from a primary exactly like a
    bare-integer secondary -- `Career.Advance.Value` and
    `CreatureCareer.Advance.Value` both strip the same way (Boundaries); a
    `—` means the stat is absent from `advances` entirely, not a zero."""
    s = raw.strip()
    if s == _MISSING:
        return None
    s = s.lstrip("+")
    if s.endswith("%"):
        s = s[:-1]
    try:
        return int(s)
    except ValueError as exc:
        raise IngestError(f"{raw!r} is not a valid creature-career advance value") from exc


def _advances_from_grid(primary: list[list[str]], secondary: list[list[str]]) -> list[dict]:
    advances = []
    for stat, raw in zip(primary[0], primary[1]):
        value = _parse_advance_value(raw)
        if value is not None:
            advances.append({"stat": stat, "value": value})
    for stat, raw in zip(secondary[0], secondary[1]):
        value = _parse_advance_value(raw)
        if value is not None:
            advances.append({"stat": stat, "value": value})
    return advances


def extract_creature_careers(lines: list[str]) -> list[dict]:
    """One dict per entry, in source order. A section the source prints as
    `None` and one it omits entirely both surface here as ``None`` (the
    Python value) for that raw field, so the caller can treat both the
    same way: an empty collection, never a missing-field error."""
    heading_idx = [i for i, line in enumerate(lines) if _HEADING.match(line)]
    heading_idx.append(len(lines))

    entries = []
    for k in range(len(heading_idx) - 1):
        start, end = heading_idx[k], heading_idx[k + 1]
        name = _HEADING.match(lines[start]).group(1).strip()

        quote_line = None
        fields: dict[str, str] = {}
        for line in lines[start + 1 : end]:
            if quote_line is None and line.strip().startswith(">"):
                quote_line = line
                continue
            m = _FIELD.match(line)
            if m:
                fields[m.group(1)] = m.group(2).strip()

        description = fields.get("Description")
        if description is not None:
            # The corpus wraps an explicit **Description:** line in quote
            # marks too (`**Description:** "Chiefs are powerful..."`) --
            # typographic decoration, stripped the same way the blockquote
            # case below strips its own surrounding quotes.
            description = description.strip('"')
        else:
            if quote_line is None:
                raise IngestError(f"{name}: no **Description:** line and no quoted flavour paragraph")
            qm = _QUOTE.match(quote_line.strip())
            description = qm.group(1) if qm else quote_line.strip().lstrip(">").strip().strip('"')

        special_requirement = fields.get("Special Requirement")
        if special_requirement is not None:
            # Thrall: no schema field for this line, so it is folded into
            # description as a trailing sentence rather than dropped
            # (Boundaries) -- unlike **Note:**, which creature_career's row
            # shape deliberately has no field for at all (data-model.md
            # §1.6) and which is therefore simply not carried anywhere.
            description = f"{description}\n\n{special_requirement}"

        # A grid is absent only for the three NDM entries, whose mechanical
        # data (advances included) now lives entirely in Vampire Rules.md's
        # "Vampire Careers" section and overrides this file's contribution
        # in `build` -- same "absent section -> empty" treatment already
        # applied to Skills/Talents/Trappings/Career Entries/Career Exits.
        idx1 = _find_pipe_row(lines, start, end)
        advances: list[dict] = []
        if idx1 is not None:
            primary = extract_pipe_table(lines, idx1)
            idx2 = _find_pipe_row(lines, idx1 + 3, end)
            if idx2 is None:
                raise IngestError(f"{name}: no secondary advance-scheme grid found after the primary one")
            secondary = extract_pipe_table(lines, idx2)
            advances = _advances_from_grid(primary, secondary)

        exits_raw = fields.get("Career Exits")
        exits_names = [] if exits_raw is None or exits_raw.strip() == "None" else [
            token.strip() for token in exits_raw.split(",") if token.strip()
        ]

        entries.append(
            {
                "name": name,
                "description": description,
                "advances": advances,
                "skills_raw": fields.get("Skills", ""),
                "talents_raw": fields.get("Talents", ""),
                "trappings_raw": fields.get("Trappings", ""),
                "exits_names": exits_names,
                "line_no": start + 1,  # 1-indexed, for provenance resolution
            }
        )
    return entries


VAMPIRE_RULES_SOURCE_FILE = "Vampire Rules.md"
_VAMPIRE_CAREERS_HEADING = "### Vampire Careers"
_VAMPIRE_SUB_HEADING = re.compile(r"^#### (.+?)(?:\s*\([^)]*\))?\s*$")
_VAMPIRE_FIELD = re.compile(r"^-\s*\*\*([A-Za-z ]+):\*\*\s*(.*)$")
# The whole sentence is bolded as one span here -- `**Special Requirement:
# You must be a Vampire to enter this career.**` -- unlike Creature
# Careers.md's original `**Special Requirement:**` (label bolded alone,
# text trailing outside the bold); `_FIELD`-style matching would miss this
# file's shape, so this pattern is deliberately its own.
_VAMPIRE_SPECIAL_REQUIREMENT = re.compile(r"^\*\*Special Requirement:\s*(.*?)\*\*\s*$")
# Vampire Rules.md writes the choice-group alternator italic (`*or*`) where
# Careers List Core.md/Creature Careers.md write it plain (` or `) -- both
# mean the same top-level alternation, so this file's raw text is normalised
# to the plain spelling before it ever reaches `split_choice_groups`.
_ITALIC_OR = re.compile(r"\s\*or\*\s")
_BLOODLINE_CUTOFF = re.compile(r"\s*[—-]\s*\*\*plus by bloodline:?\*\*\s*$")
# Neither a real career name nor a list of them -- Thrall's "Any" (any
# career may lead here) and Vampire Lord's wholly italicised flavour phrase
# "*Infamy Across The Ages*" (no further career). No printed career name in
# this corpus is ever italicised or the bare word "Any".
_NON_CAREER_TOKEN = re.compile(r"^\*.*\*$")


def _normalise_or(text: str) -> str:
    return _ITALIC_OR.sub(" or ", text)


def extract_vampire_careers(lines: list[str]) -> dict[str, dict]:
    """Thrall/Vampire Count/Vampire Lord's real mechanical data, keyed by
    name -- ``Vampire Rules.md``'s ``### Vampire Careers`` section, which
    now supersedes ``Creature Careers.md``'s incomplete original extraction
    of the same three careers (Intent)."""
    start = None
    for i, line in enumerate(lines):
        if line.strip() == _VAMPIRE_CAREERS_HEADING:
            start = i + 1
            break
    if start is None:
        raise IngestError(f"heading {_VAMPIRE_CAREERS_HEADING!r} not found in {VAMPIRE_RULES_SOURCE_FILE}")

    end = len(lines)
    for i in range(start, len(lines)):
        if lines[i].startswith("### ") and lines[i].strip() != _VAMPIRE_CAREERS_HEADING:
            end = i
            break

    sub_idx = [i for i in range(start, end) if _VAMPIRE_SUB_HEADING.match(lines[i])]
    sub_idx.append(end)

    careers: dict[str, dict] = {}
    for k in range(len(sub_idx) - 1):
        s, e = sub_idx[k], sub_idx[k + 1]
        name = _VAMPIRE_SUB_HEADING.match(lines[s]).group(1).strip()

        special_requirement = None
        fields: dict[str, str] = {}
        for line in lines[s + 1 : e]:
            stripped = line.strip()
            srm = _VAMPIRE_SPECIAL_REQUIREMENT.match(stripped)
            if srm:
                special_requirement = srm.group(1).strip()
                continue
            fm = _VAMPIRE_FIELD.match(line)
            if fm:
                fields[fm.group(1)] = fm.group(2).strip()

        idx1 = _find_pipe_row(lines, s, e)
        if idx1 is None:
            raise IngestError(f"{name}: no advance-scheme grid found in {VAMPIRE_RULES_SOURCE_FILE}")
        primary = extract_pipe_table(lines, idx1)
        idx2 = _find_pipe_row(lines, idx1 + 3, e)
        if idx2 is None:
            raise IngestError(f"{name}: no secondary advance-scheme grid found after the primary one")
        secondary = extract_pipe_table(lines, idx2)

        skills_raw = fields.get("Skills", "")
        skills_raw = _BLOODLINE_CUTOFF.split(skills_raw)[0]  # Thrall: base list only (Boundaries)

        talents_raw = fields.get("Talents", "")
        if talents_raw.startswith("By bloodline"):
            # Thrall: "By bloodline. Independent Vampires gain no talents
            # from the Thrall career." names no talent at all -- the
            # bloodline-conditional grants themselves are out of scope
            # (Boundaries), and this sentence is not a base list to keep
            # any part of, unlike Skills' "... -- plus by bloodline:".
            talents_raw = ""

        trappings_raw = fields.get("Trappings", "")

        # Same "None means no list" convention Career Exits/Entries already
        # use elsewhere in the corpus, extended here since Vampire Rules.md
        # is the first place a Skills/Talents/Trappings field is ever
        # printed as the literal word None (Thrall's Trappings).
        if skills_raw == "None":
            skills_raw = ""
        if talents_raw == "None":
            talents_raw = ""
        if trappings_raw == "None":
            trappings_raw = ""

        exits_raw = fields.get("Career Exits", "")
        exits_names = []
        for token in exits_raw.split(","):
            token = token.strip()
            if not token or token == "None" or _NON_CAREER_TOKEN.match(token):
                continue  # "None", or a wholly italicised flavour phrase like "*Infamy Across The Ages*"
            # A trailing `\*`/`*` is a footnote marker, not part of the name
            # -- the source escapes it (`Vampire Count\*`) since Markdown
            # would otherwise read a lone `*` as opening italics.
            token = re.sub(r"\\?\*$", "", token).strip()
            if token:
                exits_names.append(token)

        careers[name] = {
            "advances": _advances_from_grid(primary, secondary),
            "skills_raw": _normalise_or(skills_raw),
            "talents_raw": _normalise_or(talents_raw),
            "trappings_raw": _normalise_or(trappings_raw),
            "exits_names": exits_names,
            "special_requirement": special_requirement,
        }
    return careers


def build(
    lines: list[str], known_codes, registry: SlugRegistry, issued: str, vampire_rules_lines: list[str] | None = None
) -> list[dict]:
    raw_entries = extract_creature_careers(lines)
    vampire_overrides = extract_vampire_careers(vampire_rules_lines) if vampire_rules_lines is not None else {}
    for e in raw_entries:
        override = vampire_overrides.get(e["name"])
        if override is None:
            continue
        if override["special_requirement"] is not None:
            # Same fold-in as Creature Careers.md's own Special Requirement
            # line (Boundaries) -- this file's copy of it was removed along
            # with the rest of Thrall's superseded data, so the description
            # built above from Creature Careers.md's quote has not already
            # picked it up.
            e["description"] = f"{e['description']}\n\n{override['special_requirement']}"
        e["advances"] = override["advances"]
        e["skills_raw"] = override["skills_raw"]
        e["talents_raw"] = override["talents_raw"]
        e["trappings_raw"] = override["trappings_raw"]
        e["exits_names"] = override["exits_names"]
    known = {e["name"].lower(): e["name"] for e in raw_entries}

    books = []
    for e in raw_entries:
        result = provenance.resolve_book(lines, e["line_no"], known_codes)
        if isinstance(result, provenance.ResolutionFailure):
            raise IngestError(f"{SOURCE_FILE}: {e['name']}: {result}")
        books.append(result)

    asks = [
        Ask(family=FAMILY, book=book, name=e["name"], candidate_slug=slugify(e["name"]))
        for e, book in zip(raw_entries, books)
    ]
    slugs = registry.assign_all(asks, issued)
    name_to_slug = {e["name"]: slug for e, slug in zip(raw_entries, slugs)}

    rows = []
    for e, book, slug in zip(raw_entries, books, slugs):
        skill_options = [
            [build_skill_option(option) for option in group] for group in split_choice_groups(e["skills_raw"])
        ]
        talent_options = [
            resolved_group
            for group in split_choice_groups(e["talents_raw"])
            for resolved_group in build_talent_group(group)
        ]
        trapping_options = [
            [career_trapping_option(option) for option in group]
            for group in split_choice_groups(e["trappings_raw"])
        ]
        exits = [name_to_slug[known[name.lower()]] for name in e["exits_names"] if name.lower() in known]
        rows.append(
            {
                "slug": slug,
                "name": e["name"],
                "description": e["description"],
                # The three NDM vampire careers ("You must be a Vampire to enter this career.").
                "vampireOnly": e["name"] in vampire_overrides,
                "advances": e["advances"],
                "skillOptions": skill_options,
                "talentOptions": talent_options,
                "trappingOptions": trapping_options,
                "exits": exits,
                "sourceBook": book,
            }
        )
    return rows

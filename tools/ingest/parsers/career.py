"""``Careers List Core.md`` parser (story 4, data-model.md §1.2).

113 careers -- 60 Basic before the `## Advanced Careers` heading, 53
Advanced after, both counts asserted here (a heading regression must fail
loudly rather than silently emit zero Advanced careers) before
``ingest.py``'s manifest-count loop asserts them again against
``data/manifest/manifest.json``.

Also builds ``race.seed.json`` and the per-career ``RaceRestriction`` map
from Table 2-5 (`Character Rules Summary.md`) -- the same table names the
four races in their final corpus-consistent form and is the only place
either fact comes from. Table 2-5 only ever lists the 60 Basic careers (a
character's *starting* career), so ``RaceRestriction`` is null for every
Advanced career -- never derived from a Note's prose, which the corpus
prints for 17 careers of either type but which is stored verbatim and
never parsed.
"""

from __future__ import annotations

import re
from pathlib import Path

from assertions import slugify
from choice_groups import split_choice_groups, split_top_level
from errors import IngestError
from pipe_tables import extract_pipe_table
from registry import Ask, SlugRegistry

FAMILY = "career"
SOURCE_FILE = "Careers List Core.md"
RACE_SOURCE_FILE = "Character Rules Summary.md"

EXPECTED_BASIC_COUNT = 60
EXPECTED_ADVANCED_COUNT = 53

# The one career with a real mechanical entry gate (Careers List Core.md:778)
# -- no requirement DSL for the other 16 Note strings, per the spec.
REQUIRES_INSANITY = "Flagellant"

_ADVANCED_HEADING = "## Advanced Careers"
_HEADING = re.compile(r"^### (.+)$")
_FIELD = re.compile(r"^\*\*([A-Za-z ]+):\*\*\s*(.*)$")
_ADVANCE_LINE = re.compile(r"^Main:\s*(.*?)\s*\|\s*Secondary:\s*(.*)$")
_ADVANCE_TERM = re.compile(r"^([A-Za-z]+)\s*\+(\d+)%?$")
_PAREN = re.compile(r"^(.*?)\((.*)\)\s*$")
_LEADING_INT = re.compile(r"^(\d[\d,]*)\s+(.*)$")

_RACE_TABLE_HEADING = "### Table 2-5: Starting Career"
# Table 2-5's own four column headers, already in the corpus-consistent
# final form (ingestion.md §2.5) -- nothing later re-derives these names.
RACE_NAMES = ["Dwarf", "Wood Elf", "Halfling", "Human"]

_MINOR_WORDS = {"of", "the", "a", "an", "and", "or", "in"}
_MISSING = "—"  # em dash: "no restriction" / "not advanced" / "not a career"


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise IngestError(f"{path}: could not read source file: {exc}") from exc


def _display_name(all_caps: str) -> str:
    """``Careers List Core.md`` prints every heading in full capitals
    (`KNIGHT OF THE INNER CIRCLE`), but every other reference to a career in
    the same document -- Table 2-5, Career Entries/Exits -- uses ordinary
    title case with minor words (`of`, `the`, ...) lowercase unless they
    open or close the name (`Knight of the Inner Circle`). Verified against
    every one of the 113 headings: converting this way and then matching
    case-insensitively against the document's own Career Entries/Exits
    text produces zero mismatches, so this is the name the slug and the
    cross-reference checks both key on."""
    words = all_caps.split(" ")
    out_words = []
    for i, word in enumerate(words):
        parts = word.split("-")
        cased = []
        for j, part in enumerate(parts):
            lower = part.lower()
            is_edge = (i == 0 and j == 0) or (i == len(words) - 1 and j == len(parts) - 1)
            cased.append(lower.capitalize() if (is_edge or lower not in _MINOR_WORDS) else lower)
        out_words.append("-".join(cased))
    return " ".join(out_words)


# --- skill / talent / trapping option builders (shared with creature_career.py) --

# Fix-pass point defects (DEF-6): two once-off transcription slips in
# `Careers List Core.md` itself -- `Pubic Speaking` (Minstrel, line 959,
# missing an "l") and `Animal Trainer` (Rat Catcher, line 385, the printed
# skill name everywhere else in the corpus is `Animal Training`) -- neither
# is a real distinct name (`talent`/`skill.seed.json` has no row for
# either), so both are corrected here, before slugging, rather than by
# hand-patching `career.seed.json`'s own output. Verified: each string
# appears exactly once in the whole corpus.
# Beyond the spec's own named list, verified directly against source text
# while chasing every remaining unresolved talent reference this pass could
# still reach: the same class of defect (the book prints a slightly
# different word-form of a talent that only has ONE real row), each a
# single, narrowly-scoped point fix rather than a general heuristic --
# `Street Fighter` (Careers List Core.md:560, real talent `Street
# Fighting`) and `Armoured Caster` (:1029, real talent `Armoured Casting`).
_NAME_TYPO_FIXES = {
    "Pubic Speaking": "Public Speaking",
    "Animal Trainer": "Animal Training",
    "Street Fighter": "Street Fighting",
    "Armoured Caster": "Armoured Casting",
}


def _fix_typo(name: str) -> str:
    return _NAME_TYPO_FIXES.get(name, name)


# Same rationale, for the one talent family whose printed parenthetical
# itself is inconsistently worded across the corpus: `Specialist Weapon
# (Fencing)` / `Specialist Weapon (Crossbow or Longbow)` (missing "Group")
# and `Specialist Weapons Group (Gunpowder)` (an extra "s") both name the
# same real `specialist-weapon-group` family printed correctly everywhere
# else -- normalized to the one real prefix before any further parsing.
def _normalize_specialist_weapon_prefix(option: str) -> str:
    for wrong in ("Specialist Weapons Group (", "Specialist Weapon ("):
        if option.startswith(wrong) and not option.startswith("Specialist Weapon Group ("):
            return "Specialist Weapon Group (" + option[len(wrong):]
    return option


# `Specialist Weapon Group (... or Two-handed Weapon)` prints the variant
# with a trailing "Weapon" nowhere else in the corpus -- the real row is
# `Specialist Weapon Group (Two-handed)` -- normalized once, here, for
# every variant string this module ever produces.
#
# `Mummy`'s own `Specialist Weapon Group (Flail, Great Weapon)` (Bestiary
# Creature Descriptions.md:1215, DEF-10, story 8c) names "Great Weapon" as
# if it were a real Specialist Weapon Group variant -- it is not (no such
# variant exists among the twelve real ones; "Great Weapon" is itself a
# `weapon` row and an `Equipment.md` weapon-group label). The real intent is
# `Two-handed`, the weapon group Great Weapons themselves belong to -- a
# source typo, fixed here exactly like every prior corpus-typo fix this
# project has made (never in `Sources/` itself).
_VARIANT_TYPO_FIXES = {"Two-handed Weapon": "Two-handed", "Great Weapon": "Two-handed"}


def _fix_variant_typo(variant: str) -> str:
    return _VARIANT_TYPO_FIXES.get(variant, variant)


def build_skill_option(option: str) -> dict:
    """`Name (Spec)` -> one skill option, the parenthetical preserved whole
    as the specialisation -- `Speak Language (Breton or Tilean)` stays one
    skill, `specialisation: "Breton or Tilean"` verbatim, because
    `skillOption` has a dedicated field to hold it (Boundaries)."""
    option = _fix_typo(option)
    m = _PAREN.match(option)
    if m:
        return {"skillSlug": slugify(m.group(1).rstrip()), "specialisation": m.group(2).strip()}
    return {"skillSlug": slugify(option), "specialisation": None}


# Fix-pass point fix (story 8c, DW-23): `Entertainer`'s own `... Speak
# Language (Reikspiel), plus choice of one: (Animal Training, Blather, ...,
# Ventriloquism)` (Careers List Core.md:130) needs NO schema change at all
# -- "choice of one" from 8 named skills is exactly what an ordinary choice
# group already means. The original bogus `plus-choice-of-one` slug was a
# text-parsing failure (the intro phrase was never stripped before the
# parenthetical list), not a missing shape -- stripped here, the
# parenthetical becomes a normal comma-separated list of skill options,
# fanned out into this group's own alternatives.
_SKILL_CHOICE_OF_ONE = re.compile(r"^plus choice of one:\s*\((.+)\)$")


def build_skill_option_group(option: str) -> list[dict]:
    """One raw skill-option string -> the resulting option(s) it expands
    to -- almost always exactly one, EXCEPT the `plus choice of one: (...)`
    intro phrase, which fans out into every named option in its own
    parenthetical list."""
    m = _SKILL_CHOICE_OF_ONE.match(option.strip())
    if m is not None:
        return [build_skill_option(name.strip()) for name in split_top_level(m.group(1), ",") if name.strip()]
    return [build_skill_option(option)]


# Fix-pass addition (post-story-8, DEF-5a): the six multi-variant talent
# bases story 5 established, each mapped to its own slug prefix -- the same
# prefix every real named variant already starts with (`arcane-lore-fire`,
# `specialist-weapon-group-flail`, ...).
_WILDCARD_FAMILIES = {
    "Arcane Lore": "arcane-lore",
    "Dark Lore": "dark-lore",
    "Divine Lore": "divine-lore",
    "Lesser Magic": "lesser-magic",
    "Petty Magic": "petty-magic",
    "Specialist Weapon Group": "specialist-weapon-group",
}
_ANY_COUNT = re.compile(r"^any(?:\s+(\w+))?$", re.IGNORECASE)
_WORD_TO_NUM = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
}

# Apprentice Shaman's own printed `Divine Lore (Spirits)` (Creature
# Careers.md:96) names no real Divine Lore variant at all (Greenskin
# shamans worship no WFRP god) -- deferred-work.md's DEF-5 evidence traces
# this one occurrence's real, human-decided root cause: it means the same
# open-ended pick `Divine Lore (any one)` would, not a specific named lore.
# A single, narrowly-scoped point fix, not a general "unknown variant name
# means wildcard" heuristic.
_KNOWN_MISPRINTED_WILDCARDS = {("Divine Lore", "Spirits"): 1}

# Fix-pass addition (story 8c, DW-23/explicitChoiceOfN): `Entertainer`'s own
# `Choice of any two: (Contortionist, Lightning Reflexes, ..., Wrestling)`
# (Careers List Core.md:131) names a count AND an explicit list of real
# talents -- genuinely different from both an ordinary choice group (always
# "pick exactly one") and `wildcardTalent` (an open-ended family, no named
# options at all). The one occurrence in the corpus; the ten named options
# are slugified normally, no wildcard, no further expansion.
_EXPLICIT_CHOICE_OF_N = re.compile(r"^Choice of any (\w+):\s*\((.+)\)$")


def _split_or_list(inner: str) -> list[str] | None:
    """A parenthetical's inner text, split into its variant names, where a
    literal top-level ` or ` marks a real choice -- Oxford-comma style
    included: `Cavalry or Throwing` and `Cavalry, Flail, or Two-handed`
    both split into `["Cavalry", ...]`-shaped lists. Returns None where no
    ` or ` occurs at all -- not a choice in this grammar (see
    `_expand_talent_option`'s AND-list handling for that case)."""
    if " or " not in inner:
        return None
    parts = []
    for comma_part in split_top_level(inner, ","):
        for or_part in split_top_level(comma_part, " or "):
            part = or_part.strip()
            if part:
                parts.append(part)
    return parts


def _expand_talent_option(option: str) -> list[list[str | dict]]:
    """One printed talent option -> the resulting choice group(s) it
    expands to, almost always exactly one:

    - A wildcard parenthetical (`Lesser Magic (any two)`, `Dark Lore
      (any)`) -> one group holding a single `{wildcardFamily, count}`
      dict (DEF-5a) -- no single slug is the right answer for an open-
      ended pick, unlike every other option shape here.
    - A real top-level `or` inside the parenthetical (`Specialist Weapon
      Group (Flail or Two-handed Weapon)`, or the Oxford-comma 3-way
      `(Cavalry, Flail, or Two-handed)`) -> one group, N full-name
      alternatives (Boundaries, Design Notes: the load-bearing subtlety
      story 4 already established for the 2-way case; the fix pass
      extends the same rule to the Oxford-comma phrasing, a genuinely
      new pattern this file's own real text prints).
    - A comma-only parenthetical with no `or` at all, on one of the six
      wildcard-family prefixes (`Specialist Weapon Group (Cavalry,
      Throwing)`, `Lesser Magic (Dispel, Magic Lock)`) is not a choice --
      the printed subject has BOTH named variants, not one or the other --
      so it becomes N separate one-element (mandatory) groups instead of
      one N-option group (a stat_block.py-only real pattern, reused here
      unedited since career.py/creature_career.py's own real text never
      prints it). Scoped to those six prefixes only -- an unrelated
      talent's own comma-separated parenthetical (`Entertainer`'s ad hoc
      "Choice of any two: (...)" list of ten named talents) is a
      genuinely different, unscoped "pick N of M" shape and is left
      whole, unchanged, rather than guessed at.
    - No parenthetical, or a bare named variant (`Petty Magic (Arcane)`,
      `Dark Lore (Necromancy)`) -> one group, the option unchanged.
    - `Choice of any N: (A, B, C, ...)` (story 8c, DW-23) -> one group
      holding a single `{chooseN, from}` dict (`#/$defs/explicitChoiceOfN`)
      -- N named real talents to pick N of, never a wildcard (the options
      are explicit, not an open-ended family) and never expanded into N
      separate mandatory picks (the printed choice is genuinely "pick N of
      these," not "has all of these").
    """
    explicit = _EXPLICIT_CHOICE_OF_N.match(option.strip())
    if explicit is not None:
        count = _WORD_TO_NUM[explicit.group(1).lower()]
        names = [n.strip() for n in split_top_level(explicit.group(2), ",") if n.strip()]
        return [[{"chooseN": count, "from": [slugify(n) for n in names]}]]

    option = _normalize_specialist_weapon_prefix(_fix_typo(option))
    m = _PAREN.match(option)
    if not m:
        return [[option]]
    prefix, inner = m.group(1).rstrip(), m.group(2)
    inner_stripped = inner.strip()

    family_slug = _WILDCARD_FAMILIES.get(prefix)
    if family_slug is not None:
        misprint_count = _KNOWN_MISPRINTED_WILDCARDS.get((prefix, inner_stripped))
        if misprint_count is not None:
            return [[{"wildcardFamily": family_slug, "count": misprint_count}]]
        am = _ANY_COUNT.match(inner_stripped)
        if am:
            count = _WORD_TO_NUM[am.group(1).lower()] if am.group(1) else 1
            return [[{"wildcardFamily": family_slug, "count": count}]]

    or_variants = _split_or_list(inner)
    if or_variants is not None:
        if len(or_variants) == 1:
            return [[option]]
        return [[f"{prefix} ({_fix_variant_typo(v)})" for v in or_variants]]

    # The AND-list split (below) is scoped to the six wildcard-family
    # prefixes only -- the one real shape this fix pass verified (a
    # stat_block creature possessing BOTH named variants of the same
    # multi-variant base, e.g. `Specialist Weapon Group (Cavalry,
    # Throwing)`, `Lesser Magic (Dispel, Magic Lock)`). A comma inside an
    # unrelated talent's own parenthetical (`Entertainer`'s ad hoc "Choice
    # of any two: (...)" list of ten unrelated named talents, a genuinely
    # different, unscoped "pick N of M" shape no def here represents) is
    # left unchanged, matching this option's pre-fix-pass behaviour rather
    # than guessing a new wrong shape for it (logged as a new finding,
    # deferred-work.md).
    if family_slug is not None:
        and_variants = [v.strip() for v in split_top_level(inner, ",") if v.strip()]
        if len(and_variants) > 1:
            return [[f"{prefix} ({_fix_variant_typo(v)})"] for v in and_variants]
    return [[option]]


def _slugify_choice(item: str | dict) -> str | dict:
    return item if isinstance(item, dict) else slugify(item)


def build_talent_group(raw_options: list[str]) -> list[list[str | dict]]:
    """One printed talent choice group's raw options -> the resulting
    group(s) -- almost always exactly one group, matching `raw_options`'
    own count-as-a-single-choice-group shape, EXCEPT where a lone option's
    own parenthetical is an AND-list (`_expand_talent_option`'s comma-only
    case), which fans out into several separate mandatory groups instead
    (never combined, in the real corpus, with a real top-level `or` at
    this same level -- so that combination is not specially handled)."""
    if len(raw_options) == 1:
        groups = _expand_talent_option(raw_options[0])
        return [[_slugify_choice(item) for item in group] for group in groups]
    choices: list[str | dict] = []
    for option in raw_options:
        for group in _expand_talent_option(option):
            choices.extend(group)
    return [[_slugify_choice(item) for item in choices]]


# Beyond the spec's own named list, found chasing every remaining
# unresolved talent reference this pass could still reach, and directly
# analogous to DEF-6's own `night-vision` skill/talent swap (there, a
# `stat_block`'s own printed line; here, a career's): Scout's Talents line
# (Careers List Core.md:1059) names `Charm Animal`, a real `skill`, not a
# talent -- moved to `skillOptions` rather than left as a dangling talent
# reference. `"charm-animal"` is not a real talent slug anywhere in the
# corpus, so this is unambiguous.
_TALENT_SLUGS_THAT_ARE_ACTUALLY_SKILLS = {"charm-animal"}


def _move_misclassified_talents_to_skills(talent_options: list[list]) -> tuple[list[list], list[list[dict]]]:
    kept, moved_as_skills = [], []
    for group in talent_options:
        if len(group) == 1 and isinstance(group[0], str) and group[0] in _TALENT_SLUGS_THAT_ARE_ACTUALLY_SKILLS:
            moved_as_skills.append([{"skillSlug": group[0], "specialisation": None}])
            continue
        kept.append(group)
    return kept, moved_as_skills


def build_trapping_option(text: str) -> dict:
    """`text` verbatim; `quantity` only from a leading literal digit
    immediately followed by whitespace -- `3 Torches` -> 3, `One set of
    Good Craftsmanship Clothes` -> null (spelled out, no leading digit),
    `2d10 leaflets` -> null (the digit is not followed by whitespace, so
    the dice notation never matches). Never defaulted to 1 (Boundaries).

    Three trappings print a leading count outside the schema's own 1-100
    quantity bound -- `1,000 gc in coin and trade goods` (Explorer,
    Merchant) and `500 gc` (Noble Lord), all currency sums, not physical
    item counts. The schema is frozen (Ask First), so an out-of-range
    printed count is treated the same as a spelled-out one: `text` still
    carries it verbatim, `quantity` stays null rather than failing schema
    validation or inventing a wider bound."""
    text = text.strip()
    m = _LEADING_INT.match(text)
    quantity = None
    if m:
        value = int(m.group(1).replace(",", ""))
        if 1 <= value <= 100:
            quantity = value
    return {"text": text, "trappingSlug": None, "quantity": quantity}


# --- Table 2-5: the four races plus the per-career restriction map ----------


RACE_FAMILY = "race"


def build_race_rows(book: str, registry: SlugRegistry, issued: str) -> tuple[list[dict], dict[str, str]]:
    """The four `race` rows, Table 2-5's own column order (data-model.md
    §2.2), through the registry exactly like `insanity`'s rows were (Code
    Map's Reuse note) -- not a bare `slugify` shortcut, so a future
    collision still resolves through AD-4's precedence rule rather than
    silently taking the bare candidate. Also returns the name -> slug map
    `build_race_restrictions`'s names are resolved through."""
    asks = [Ask(family=RACE_FAMILY, book=book, name=name, candidate_slug=slugify(name)) for name in RACE_NAMES]
    slugs = registry.assign_all(asks, issued)
    rows = [{"slug": slug, "name": name, "sourceBook": book} for name, slug in zip(RACE_NAMES, slugs)]
    name_to_slug = dict(zip(RACE_NAMES, slugs))
    return rows, name_to_slug


def build_race_restrictions(lines: list[str]) -> dict[str, list[str] | None]:
    """Career (display) name -> the race *names* Table 2-5 allows (resolved
    to slugs by the caller, once `build_race_rows` has actually assigned
    them), or None where every column carries a value (no restriction). A
    career absent from this map (every Advanced career -- Table 2-5 only
    ever lists a *starting* career) is not the same as an explicit None;
    the caller treats a missing key the same as an unrestricted career."""
    start = None
    for i, line in enumerate(lines):
        if line.strip() == _RACE_TABLE_HEADING:
            start = i
            break
    if start is None:
        raise IngestError(f"heading {_RACE_TABLE_HEADING!r} not found in {RACE_SOURCE_FILE}")

    idx = start
    while idx < len(lines) and not lines[idx].strip().startswith("|"):
        idx += 1
    rows = extract_pipe_table(lines, idx)
    header = rows[0]
    if header[1:] != RACE_NAMES:
        raise IngestError(
            f"Table 2-5 header {header!r} does not match the expected race columns {RACE_NAMES!r}"
        )

    restrictions: dict[str, list[str] | None] = {}
    for row in rows[1:]:
        name = row[0]
        allowed = [RACE_NAMES[i] for i, cell in enumerate(row[1:]) if cell.strip() != _MISSING]
        if not allowed:
            raise IngestError(f"Table 2-5: {name!r} has no race column with a value at all")
        restrictions[name] = allowed if len(allowed) < len(RACE_NAMES) else None
    return restrictions


# --- Careers List Core.md extraction ----------------------------------------


def _resolved_names(raw: str, known: dict[str, str]) -> list[str]:
    """Comma-separated career names -> the ones that actually resolve
    against ``known`` (case-insensitive). A handful of real printed
    entries are deliberately not a career list at all -- `None (Starting
    Career Only)`, `(Wide range of basic warrior careers)`, Daemon
    Slayer's flavour exit `Glorious death` -- and are silently dropped
    rather than forced through the symmetry check or stored as a bogus
    career-graph edge; anything else that fails to resolve is a genuine
    corpus defect, fixed at the source (Boundaries), not special-cased
    here."""
    names = []
    for token in raw.split(","):
        token = token.strip()
        if not token:
            continue
        real = known.get(token.lower())
        if real is not None:
            names.append(real)
    return names


def _parse_advance_line(line: str, name: str) -> list[dict]:
    m = _ADVANCE_LINE.match(line.strip())
    if not m:
        raise IngestError(f"{name}: Advance Scheme line does not match 'Main: ... | Secondary: ...': {line!r}")
    advances = []
    for half in (m.group(1), m.group(2)):
        if not half.strip():
            continue
        for term in split_top_level(half, ","):
            term = term.strip()
            tm = _ADVANCE_TERM.match(term)
            if not tm:
                raise IngestError(f"{name}: advance term {term!r} does not match 'STAT +N[%]'")
            advances.append({"stat": tm.group(1), "value": int(tm.group(2))})
    return advances


def extract_careers(lines: list[str]) -> list[dict]:
    """One dict per career, in source order, with the Basic/Advanced split
    asserted here against a literal 60/53 -- a heading regression must
    fail the ingest rather than silently emit zero Advanced careers."""
    split_idx = None
    for i, line in enumerate(lines):
        if line.strip() == _ADVANCED_HEADING:
            split_idx = i
            break
    if split_idx is None:
        raise IngestError(f"heading {_ADVANCED_HEADING!r} not found")

    heading_idx = [i for i, line in enumerate(lines) if _HEADING.match(line)]
    heading_idx.append(len(lines))

    careers = []
    for k in range(len(heading_idx) - 1):
        start, end = heading_idx[k], heading_idx[k + 1]
        block = lines[start:end]
        name = _display_name(block[0][4:].strip())
        career_type = "Basic" if start < split_idx else "Advanced"

        fields: dict[str, str] = {}
        advance_line = None
        for line in block[1:]:
            if line.startswith("Main:"):
                advance_line = line
                continue
            m = _FIELD.match(line)
            if m:
                fields[m.group(1)] = m.group(2).strip()

        if "Description" not in fields:
            raise IngestError(f"{name}: no **Description:** line")
        if advance_line is None:
            raise IngestError(f"{name}: no Advance Scheme line")

        careers.append(
            {
                "name": name,
                "type": career_type,
                "description": fields["Description"],
                "note": fields.get("Note"),
                "advances": _parse_advance_line(advance_line, name),
                "skills_raw": fields.get("Skills", ""),
                "talents_raw": fields.get("Talents", ""),
                "trappings_raw": fields.get("Trappings", ""),
                "entries_raw": fields.get("Career Entries", ""),
                "exits_raw": fields.get("Career Exits", ""),
            }
        )

    basic_count = sum(1 for c in careers if c["type"] == "Basic")
    advanced_count = sum(1 for c in careers if c["type"] == "Advanced")
    if basic_count != EXPECTED_BASIC_COUNT or advanced_count != EXPECTED_ADVANCED_COUNT:
        raise IngestError(
            f"expected {EXPECTED_BASIC_COUNT} Basic and {EXPECTED_ADVANCED_COUNT} Advanced careers, "
            f"got {basic_count} Basic and {advanced_count} Advanced -- the {_ADVANCED_HEADING!r} "
            "heading split point may have moved"
        )
    return careers


def assert_entries_exits_symmetry(raw_careers: list[dict], known: dict[str, str]) -> None:
    """For every career A whose text lists `Career Entries: B`, B's `Career
    Exits` must include A (Boundaries) -- checked here on the resolved
    career-name lists only; informal entries/exits text that never names a
    real career (see `_resolved_names`) carries nothing to check."""
    exits_by_name = {c["name"]: set(_resolved_names(c["exits_raw"], known)) for c in raw_careers}
    for c in raw_careers:
        for entry_name in _resolved_names(c["entries_raw"], known):
            if c["name"] not in exits_by_name.get(entry_name, set()):
                raise IngestError(
                    f"{c['name']}: Career Entries names {entry_name!r}, but {entry_name}'s "
                    f"Career Exits does not include {c['name']!r}"
                )


def build(
    career_lines: list[str], race_lines: list[str], book: str, registry: SlugRegistry, issued: str
) -> tuple[list[dict], list[dict]]:
    raw_careers = extract_careers(career_lines)
    known = {c["name"].lower(): c["name"] for c in raw_careers}
    assert_entries_exits_symmetry(raw_careers, known)

    race_rows, race_name_to_slug = build_race_rows(book, registry, issued)
    restriction_names = build_race_restrictions(race_lines)

    asks = [Ask(family=FAMILY, book=book, name=c["name"], candidate_slug=slugify(c["name"])) for c in raw_careers]
    slugs = registry.assign_all(asks, issued)
    career_name_to_slug = {c["name"]: slug for c, slug in zip(raw_careers, slugs)}

    rows = []
    for c, slug in zip(raw_careers, slugs):
        allowed_names = restriction_names.get(c["name"]) if c["type"] == "Basic" else None
        race_restriction = [race_name_to_slug[n] for n in allowed_names] if allowed_names is not None else None
        skill_options = [
            [opt for option in group for opt in build_skill_option_group(option)]
            for group in split_choice_groups(c["skills_raw"])
        ]
        talent_options = [
            resolved_group
            for group in split_choice_groups(c["talents_raw"])
            for resolved_group in build_talent_group(group)
        ]
        talent_options, extra_skill_options = _move_misclassified_talents_to_skills(talent_options)
        skill_options = skill_options + extra_skill_options
        trapping_options = [
            [build_trapping_option(option) for option in group]
            for group in split_choice_groups(c["trappings_raw"])
        ]
        exits = [career_name_to_slug[name] for name in _resolved_names(c["exits_raw"], known)]
        rows.append(
            {
                "slug": slug,
                "name": c["name"],
                "type": c["type"],
                "description": c["description"],
                "note": c["note"],
                "raceRestriction": race_restriction,
                "requiresInsanity": c["name"] == REQUIRES_INSANITY,
                "advances": c["advances"],
                "skillOptions": skill_options,
                "talentOptions": talent_options,
                "trappingOptions": trapping_options,
                "exits": exits,
                "sourceBook": book,
            }
        )
    return rows, race_rows

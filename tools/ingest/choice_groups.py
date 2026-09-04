"""The shared choice-group splitter (story 4, data-model.md §1.2/§1.6).

A career's (or creature career's) printed skill/talent/trapping list reads
`Academic Knowledge (History) or Gossip, Concealment` -- split on the
top-level comma first, then on a top-level ` or ` within each resulting
item, where "top-level" means outside any parenthetical. That one example
is one two-option group (`Academic Knowledge (History)` or `Gossip`) plus
one mandatory single (`Concealment`).

This is the raw-string splitter only -- it returns option strings, not
slugs. What a caller does with an option once split (a skill preserves its
whole parenthetical as a specialisation; a talent explodes an inner
parenthetical `or` into multiple full names) is a per-family decision made
downstream in ``parsers/career.py``, reused unedited by
``parsers/creature_career.py``.
"""

from __future__ import annotations


def _is_thousands_comma(text: str, i: int, sep: str) -> bool:
    """A real list separator in this corpus is always `, ` (comma then
    space); the only bare `,` with a digit on both sides is a thousands
    grouping (`1,000 gc in coin and trade goods`, `Careers List Core.md`
    lines 755/950) -- not a list boundary. Guards the comma split only;
    ` or ` has no analogous numeric-literal collision."""
    return sep == "," and i > 0 and text[i - 1].isdigit() and i + 1 < len(text) and text[i + 1].isdigit()


def split_top_level(text: str, sep: str) -> list[str]:
    """Split ``text`` on ``sep`` wherever it occurs outside any ``(...)`` --
    shared by the comma split and the ` or ` split below, and by the
    talent-option parenthetical-expansion in ``parsers/career.py``."""
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    i = 0
    n = len(text)
    sep_len = len(sep)
    while i < n:
        ch = text[i]
        if ch == "(":
            depth += 1
            buf.append(ch)
            i += 1
        elif ch == ")":
            depth -= 1
            buf.append(ch)
            i += 1
        elif depth == 0 and text[i : i + sep_len] == sep and not _is_thousands_comma(text, i, sep):
            parts.append("".join(buf))
            buf = []
            i += sep_len
        else:
            buf.append(ch)
            i += 1
    parts.append("".join(buf))
    return parts


def split_choice_groups(text: str) -> list[list[str]]:
    """Top-level `,` first, then top-level ` or ` within each item. Returns
    raw option strings (before slug resolution), trimmed. Empty (or
    whitespace-only) input is no groups at all -- a career section the
    source prints as absent, not as an empty list of one blank group."""
    if not text.strip():
        return []
    groups = []
    for item in split_top_level(text, ","):
        item = item.strip()
        if not item:
            continue
        options = [o.strip() for o in split_top_level(item, " or ")]
        groups.append(options)
    return groups

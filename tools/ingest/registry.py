"""``data/slugs/registry.json``: load, assign, and write back (AD-4, AD-5,
ingestion.md §2.17).

The registry outranks precedence: once a bare slug has been committed to a
book, it is never reassigned, no matter what a later book's precedence would
otherwise say. Precedence is consulted **only** to settle a collision between
two candidates that are both new in the same batch -- which is why
``assign_all`` takes every request at once rather than one row at a time: a
per-row API would let an earlier low-precedence winner lock in a bare slug
before a later, higher-precedence contender for the same slug is even seen.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from errors import IngestError

BARE_SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


@dataclass(frozen=True)
class Ask:
    """One request to assign a slug: an entity's identity plus its candidate
    bare slug (the book's own term, already reduced to the shape it should
    take if nothing else claims it)."""

    family: str
    book: str
    name: str
    candidate_slug: str


class SlugRegistry:
    def __init__(self, doc: dict):
        missing = {"precedence", "assignments", "tombstones"} - doc.keys()
        if missing:
            raise IngestError(f"slug registry document missing key(s): {sorted(missing)}")
        self._schema_ref = doc.get("$schema")
        self.precedence: dict[str, int] = dict(doc["precedence"])
        self.assignments: list[dict] = [dict(a) for a in doc["assignments"]]
        self.tombstones: list[dict] = [dict(t) for t in doc["tombstones"]]

        self._by_ident: dict[tuple[str, str, str], dict] = {
            (a["family"], a["name"], a["book"]): a for a in self.assignments
        }
        # Bare-slug ownership as it stood when the file was loaded -- frozen,
        # because a slug the registry has already seen is never reassigned
        # regardless of precedence (AD-5).
        self._bare_owner: dict[str, dict] = {
            a["slug"]: a for a in self.assignments if ":" not in a["slug"]
        }

    @classmethod
    def load(cls, path: Path) -> "SlugRegistry":
        try:
            text = path.read_text(encoding="utf-8")
        except OSError as exc:
            raise IngestError(f"{path}: could not read slug registry: {exc}") from exc
        try:
            doc = json.loads(text)
        except json.JSONDecodeError as exc:
            raise IngestError(f"{path}: not valid JSON: {exc}") from exc
        return cls(doc)

    def require_books_present(self, corpus_books) -> None:
        """A corpus missing a book the registry already holds assignments for
        fails outright -- precedence over a partial corpus could reassign a
        slug the registry already owns (AD-5)."""
        corpus_books = set(corpus_books)
        registered = {a["book"] for a in self.assignments}
        missing = sorted(registered - corpus_books)
        if missing:
            raise IngestError(
                f"registry holds assignment(s) for book(s) {missing} absent from this "
                f"corpus run -- a partial corpus cannot produce a shippable artifact (AD-5)"
            )

    def assign_all(self, asks: list[Ask], issued: str) -> list[str]:
        """Resolve every ask at once. Returns one slug per ask, same order.

        Three passes: reuse an existing identity's slug; a candidate already
        owned (bare) by a *different*, previously-registered identity always
        loses, precedence or not; only candidates neither of those apply to
        are genuinely new, and precedence settles collisions among them.

        An exact duplicate ask (same family+book+name+candidate_slug, e.g. an
        accidental duplicate row in a hand-maintained mapping) is rejected up
        front with its own message -- left to fall into the collision
        grouping below, it would produce a misleading "collision between X
        and X" naming only one book.
        """
        seen: dict[tuple[str, str, str, str], int] = {}
        for ask in asks:
            key = (ask.family, ask.book, ask.name, ask.candidate_slug)
            if key in seen:
                raise IngestError(
                    f"duplicate row: {ask.family}/{ask.name} ({ask.book}) -> "
                    f"{ask.candidate_slug!r} appears more than once in this run's input"
                )
            seen[key] = 1

        results: list[str | None] = [None] * len(asks)
        pending: list[int] = []

        for i, ask in enumerate(asks):
            if ask.book not in self.precedence:
                raise IngestError(
                    f"book {ask.book!r} has no declared precedence rank -- cannot assign a "
                    f"slug for {ask.family}/{ask.name}"
                )
            existing = self._by_ident.get((ask.family, ask.name, ask.book))
            if existing is not None:
                results[i] = existing["slug"]
                continue
            if not BARE_SLUG.match(ask.candidate_slug):
                raise IngestError(
                    f"candidate slug {ask.candidate_slug!r} for {ask.family}/{ask.name} "
                    f"({ask.book}) is not a legal bare slug"
                )
            holder = self._bare_owner.get(ask.candidate_slug)
            if holder is not None:
                # A brand-new identity whose candidate slug collides bare
                # with a DIFFERENT identity already registered (story 5:
                # weapon_quality's "Snare" vs. trapping's "Snare", first
                # real cross-family collision the corpus produces) still
                # needs its own persisted assignment row, exactly like a
                # same-batch collision loser gets below -- otherwise this
                # identity is resolved consistently on every rerun (the
                # collision is deterministic) but never actually recorded,
                # which desyncs the registry's assignment count from the
                # seed row count AD-7's manifest reconciliation checks.
                qualified = f"{ask.book.lower()}:{ask.candidate_slug}"
                results[i] = qualified
                row = {"slug": qualified, "family": ask.family, "name": ask.name, "book": ask.book, "issued": issued}
                self.assignments.append(row)
                self._by_ident[(ask.family, ask.name, ask.book)] = row
                continue
            pending.append(i)

        groups: dict[str, list[int]] = defaultdict(list)
        for i in pending:
            groups[asks[i].candidate_slug].append(i)

        for slug, idxs in groups.items():
            ranked = sorted(idxs, key=lambda i: self.precedence[asks[i].book])
            best_rank = self.precedence[asks[ranked[0]].book]
            tied = [i for i in ranked if self.precedence[asks[i].book] == best_rank]
            if len(tied) > 1:
                books = sorted({asks[i].book for i in tied})
                raise IngestError(
                    f"slug {slug!r} is a new collision between {', '.join(books)}, both at "
                    f"precedence {best_rank} -- no natural winner (AD-4)"
                )
            winner = ranked[0]
            results[winner] = slug
            for i in ranked[1:]:
                results[i] = f"{asks[i].book.lower()}:{slug}"

        for i in pending:
            ask = asks[i]
            row = {
                "slug": results[i],
                "family": ask.family,
                "name": ask.name,
                "book": ask.book,
                "issued": issued,
            }
            self.assignments.append(row)
            self._by_ident[(ask.family, ask.name, ask.book)] = row
            if ":" not in results[i]:
                self._bare_owner[results[i]] = row

        return results  # type: ignore[return-value]

    def to_dict(self) -> dict:
        doc = {"precedence": self.precedence, "assignments": self.assignments, "tombstones": self.tombstones}
        if self._schema_ref is not None:
            doc = {"$schema": self._schema_ref, **doc}
        return doc

    def dumps(self) -> str:
        return json.dumps(self.to_dict(), indent=2) + "\n"

    def write(self, path: Path) -> None:
        path.write_text(self.dumps(), encoding="utf-8")

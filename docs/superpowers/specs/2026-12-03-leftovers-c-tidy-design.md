# Leftovers batch C — tidiness (2026-12-03)

Items 11-13 from the UX-audit leftovers list. Short design, approach for 13 chosen by the user (A).

## Decisions

11. **BookCode failure test** (`src/WFRP.Web/src/features/shared/BookCode.test.tsx`, "keeps the code
    when the request fails"): drop the `setTimeout(0)` tick. Use the `queryClient` that
    `renderWithProviders` already returns and wait until the `['books']` query's state is `error`, then
    assert "OWB" still shows. No timers. Component unchanged.
12. **Long JSX line** (`src/WFRP.Web/src/features/bestiary/BestiaryDetail.tsx:44`, 283 chars): move the
    StatBlock `actions` fragment (ExportDialog + "Make NPC from this") into a named const above the
    returned JSX. No behaviour or markup change; existing BestiaryDetail tests stay green unchanged.
13. **Core-book Destrier** (user: option A): delete the `"destrier"` key from
    `data/mappings/hit_locations.json` and make ingest (`tools/ingest/parsers/stat_block.py`) skip the
    core-book Destrier (Common Animals file, slug `destrier`) so a re-ingest agrees with the hand-edited
    seed (batch 6 removed it; Old World Bestiary `destriers` stays). Same spirit as the existing `Were`
    exclusion: documented in the module docstring, no row emitted.
    Ingest tests: total 105 → 104, Animal 13 → 12, plus a test that no row has slug `destrier` while
    `destriers` (Mount) remains. The special-rule count (110) changes only if the core Destrier owned
    special rules — builder measures and updates with a comment saying why.
    **Never re-run ingest over `data/seed/` (CLAUDE.md).** Seed and `rules.sqlite` untouched.

## Approaches (item 13)

A (chosen): delete the entry + ingest skip — seed and ingest agree with "Old World Bestiary Destriers
only" even on a future re-ingest. B: keep the entry with a `_why` note — no code change, but a
re-ingest would bring the core Destrier back. Deleting the entry alone was rejected: ingest raises
`no hit_locations.json entry` and the real-corpus tests fail.

## Constraints

Web tests: `npx vitest run` from `src/WFRP.Web` (baseline 743). Python: ingest tests via
`uv run --with pytest ... pytest tools/ingest/tests` (whatever the repo's usual invocation is). AXE
and layout unaffected.

## Left to the builder

Where in the ingest flow the skip sits (record level vs row level), test names.

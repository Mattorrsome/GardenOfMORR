# UX audit batch 4 — NPC Maker start (NS1, BD1) (2026-12-02)

Web only. Audit findings NS1 (High) and BD1 (Medium, "Make NPC from this" part only).
Mockup approved by the user in the visual companion (`.superpowers/brainstorm/…/batch4-design.html`).

## Intent

A GM at the table finds the creature or template they want in seconds and can start an NPC straight
from a bestiary page.

## Decisions (user)

- **NS2 dropped:** only Creatures (and NPC templates via the template path) start an NPC. Animal,
  Mount and Benchmark stay out of the NPC Maker. The bestiary picker keeps `kind=Creature`.
- **NS1 search:** both stat-block pickers in `NpcMakerStart.tsx` (`StatBlockPicker`, used by "From an
  NPC Template" and "From a Bestiary Entry") get a Search box above the cards. Filters by name
  (case-insensitive substring), client-side, on the list already loaded — no new request.
- **No-match warning:** when the filter leaves nothing, "No stat blocks match." shows on the right of
  the Search label row (same style as the Careers search warning from batch 1), with no card list —
  nothing below the input moves or appears.
- **BD1 button:** `BestiaryDetail` gets a "Make NPC from this" button beside Export, shown only when
  the stat block's kind is `Creature` or `NPC`; hidden for Animal, Mount, Benchmark. It opens
  `/npcs/new` already seeded from that stat block — the same draft as picking it in the picker
  (`fromStatBlockDetail`). The batch-2 unsaved guard then covers the seeded draft.

## Approaches

1. Client-side filter in `StatBlockPicker` + router `state` carrying the slug to `/npcs/new`
   (chosen — data already loaded; no URL/API change).
2. Server search (`?q=`) per keystroke as on the Bestiary page — rejected: extra requests for a list
   already in memory.
3. `/npcs/new?from=<slug>` query param — rejected: router state also survives reload/history, so
   either way the seed must be cleared after use; we clear it (`replace`, same pathname) instead
   of adding a query param.

## Constraints

AXE-clean, WCAG AA; Search input has a visible label; warning text never colour-only (it's words);
every button in a `Tooltip` (tooltip for the new button e.g. "Start an NPC from Clanrat");
batch-1 sizing (`.btn`, `control-h`, no bare `min-h-11` in `src/features`); no hex outside
`tokens.css`; AD-12 untouched (no stat-block renderer change; button is outside `StatBlock` or in its
`actions` slot, `print:hidden`).

## Non-goals

BD1's other parts (centred gold h1, back link keeping filters) — batch 6. Faction/kind facets in the
picker.

## Left to the builder

Exact reuse of the Careers warning markup/classes; whether seeding from state reuses
`StatBlockPicker`'s load + error path (preferred: one load function, same InlineError on a 404);
test shapes (RTL by role/label: typing filters cards, no-match warning, button visible per kind,
click lands on `/npcs/new` with the builder seeded).

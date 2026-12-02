# UX audit batch 5 — Encounters (E2, ER2) (2026-12-02)

API + web. Audit findings E2 (Medium) and ER2 (Medium). Mockup approved by the user in the visual
companion (`.superpowers/brainstorm/…/batch5-design.html`).

## Intent

The encounters list should look and behave like the NPC/Character lists and never fail silently; the
manual damage form should only accept a hit location that exists for that combatant, so damage always
meets the right armour.

## Decisions (user)

### E2 — encounters list (`features/encounters/EncounterList.tsx`)

- **Blank name:** submitting with an empty/whitespace name shows "Name the encounter first." with the
  shared `NoMatchStatus`-style warning (⚠ + words, `role="status"`) on the right of the "Encounter name"
  label row, and focuses the field. Nothing below moves (the status line is always mounted). The
  warning clears when the user types.
- **Create row:** label row above; under it the name input (`flex-1`, `min-w-0`) and the "New
  encounter" button on one row at every width (no wrap under the field, no `ml-2` indent).
- **List:** a table like `library/SavedList.tsx`: columns Name (link to `/encounters/{id}`), Round,
  Combatants, and an actions cell with the existing `EditIcon` link (`aria-label` "Edit {name}", opens
  the runner) and `DeleteIcon` button (`aria-label` "Delete {name}") inside the existing
  `ConfirmDialog` (copy as SavedList: title "Delete {name}? This can't be undone.", confirm "Delete").
  Reuse SavedList's table/cell classes and its phone behaviour for narrow widths (builder's call:
  hide the Combatants column below `sm` if needed so nothing scrolls sideways). "No encounters yet."
  stays for an empty list.

### ER2 — hit location (`features/encounters/EncounterRunner.tsx` apply-damage form)

- **Approach A (chosen):** each combatant's own hit-location table. The server adds
  `hitLocations: string[] | null` to `CombatantResolutionDto` — the `Result` strings of that
  combatant's hit-location table (`profile.HitLocationTableCode`, characters use
  `CombatantResolver.CharacterHitLocationTable`), in table order, via `MechanicsTables.EntriesAsync`
  (the same source the roll endpoint uses). `null` for unresolved combatants.
- **Select:** the free-text input becomes a `<select>` labelled "Hit location" with a first option
  "Pick a location…" (empty value) then the combatant's locations. Disabled while "Ignore armour" is
  ticked. Submitting with no location and Ignore armour unticked does not send; it shows "Pick a hit
  location, or tick Ignore armour." in the same ⚠ status style and focuses the select.
- **Server check (trust boundary):** apply-damage rejects a location not in that combatant's table
  with 400 `unknown_location` ("{location} is not a hit location for {label}.", field `location`),
  alongside the existing `location_required`.
- Damage maths, armour lookup, criticals: unchanged (AD-13).

## Approaches

- ER2 A (chosen): per-combatant table from the server — correct for creatures with Wings etc.
- ER2 B (rejected): fixed six humanoid locations client-side — wrong armour for non-humanoid tables.
- E2: one sensible way (mirror SavedList). Auto-named "New encounter" with rename in the runner was
  not considered needed — the runner has no rename today.

## Constraints

AXE-clean, WCAG AA; warnings are words (⚠ + text), never colour alone; every button/icon in a
`Tooltip`; `.btn`/`.icon-button`/`control-h` sizing, no bare `min-h-11` in `src/features`; no hex
outside `tokens.css`; API: Minimal API conventions, `TypedResults`, error envelope (AD-3); xUnit for
the API change; Zod schema updated for `hitLocations`.

## Left to the builder

Exact status-line reuse (`NoMatchStatus` or a sibling), test shapes (RTL by role/label; API tests for
`hitLocations` on a character and a stat-block combatant, and `unknown_location`), the narrow-width
column choice.

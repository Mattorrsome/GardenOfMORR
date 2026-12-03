# Leftovers batch B — layout fixes (2026-12-03)

Web only. Items 6-10 from the UX-audit leftovers list. Short design, approved by the user.

## Decisions

6. **Desktop header (user: option A):** the inline section links appear from `xl` (1280px) instead of
   `lg`. From 1024 to 1279 the header is "☰ THE GARDEN OF MORR" (☰ menu holds the links, as below
   `lg` today) and the breadcrumb section crumb shows again below `xl`. From `xl` the current
   layout is unchanged. The `lg`-only link tightening from batch 6 goes (links only exist at `xl`).
   Files: `features/shared/SiteHeader.tsx` (+ its tests). No horizontal scroll at 390/1024/1280/1400.
7. **Phone Advancement headings at 320px** (`features/advancement/ProfileTable.tsx`, phone-only
   table): no mid-word breaks — drop `[overflow-wrap:anywhere]` on the phone header cells and use a
   smaller header font below `sm` so "Char."/"Start"/"Adv."/"Taken"/"Curr." each fit whole; sr-only
   full words unchanged. No overflow at 320/390.
8. **Damage form controls** (`features/encounters/EncounterRunner.tsx` apply-damage form): amount
   input, hit-location select and the Ignore-armour label use `control-h` (compact under a mouse,
   44px on touch) like the site's other controls.
9. **Grant ▶ tap area** (`features/npc-maker/StepRow.tsx`, the fixed-grant rule-text disclosure):
   extend the hit area to at least 44px wide on touch with an invisible pseudo-element (e.g.
   `relative after:absolute after:-inset-x-[…] after:inset-y-0`, or `pointer-coarse:` variant) so the
   visible layout, comma hug and spacing do not change.
10. **Phone step rows** (`StepRow.tsx` grid below `sm`): the value row starts under the step's label
    column, not under the step number (e.g. `col-start-2` / matching indent below `sm`; `sm:` layout
    unchanged).

## Approaches

Item 6: A (chosen: menu only until 1280) vs B (drop "The" at lg) vs C (leave). Others: one sensible way
each; rejected widening the ▶ visibly (would undo the comma-hug spacing fixed in batch 3).

## Constraints

AXE-clean, WCAG AA (2.5.8 target size); never remove icons; no hex outside `tokens.css`; no bare
`min-h-11` in `src/features`; verify with headless captures (no horizontal scroll at 320, 390, 1024,
1280, 1400).

## Left to the builder

Exact font size for phone headings, the ▶ hit-area technique, test shapes (class assertions where
jsdom has no layout, plus captures).

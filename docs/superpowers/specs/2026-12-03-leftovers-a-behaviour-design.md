# Leftovers batch A — behaviour fixes (2026-12-03)

Web only. Items 1-5 from the UX-audit leftovers list. Short design, approved by the user.

## Intent

Close the behaviour gaps left after batches 1-6: keyboard users keep their place after a delete, the
encounter runner never applies a stale roll or fails silently, and a creature-seeded NPC can be saved.

## Decisions

1. **Focus after a confirmed delete** (`library/SavedList.tsx`, `encounters/EncounterList.tsx`): after
   the delete succeeds and the list refreshes, focus moves to the next row's name link; if the deleted
   row was last, the previous row's; if the list is now empty, the page h1 (already `tabIndex={-1}`
   via `usePageHeading`).
2. **Attack-roll race** (`encounters/RollPanel.tsx` ~L94): a roll response that arrives after the
   target changed is ignored (compare the target at request time with the current one, e.g. a ref);
   only a roll for the current target can be applied.
3. **Invalid damage amount** (`encounters/EncounterRunner.tsx` damage form): an amount that is not a
   whole number ≥ 0 shows "Enter raw damage as a whole number, 0 or more." on the form's existing
   `NoMatchStatus` warning line and focuses the amount input; nothing is sent.
4. **Damage errors visible** (`EncounterRunner.tsx` ~L93): a refused damage request shows the server
   error message on the same warning line (and still announces it).
5. **Creature-seeded NPC** (`npc-maker/NpcMakerBuilder.tsx` ~L343): `draftIsEmpty` also requires
   `draft.statBlockSlug === null`, so a stat-block seed is not "blank" — the hint hides and Save is
   enabled. Check `CharacterBuilder.tsx`'s equivalent for the same pattern.

## Approaches

One sensible way each. Rejected: always focusing the h1 after delete (loses place in a long list);
aborting the roll request (more code than ignoring a late answer).

## Constraints

AXE-clean, WCAG AA; warnings are ⚠ + words, `role="status"`, always mounted; every button in a
`Tooltip`; never remove icons; no hex outside `tokens.css`.

## Left to the builder

Focus timing after refetch (e.g. effect keyed on the list after a delete), test shapes (RTL by
role/label).

# 2026-12-20 feedback — design

Source: `2026-12-20_Feedback.md` (repo root). Small-change batch: nine independent UI/rules
fixes. Mockup for item 4: `2026-12-20-profile-taken-mockup.html` (tight variant, approved).

## Intent

Polish pass after the 2026-12-18 batch: stop the builder leaving or saving invalid state, tidy
the advancement profile and Add item dialog, recolour success, keep creature weapons off PCs,
fix a blank loader and a mis-placed encounter dice button.

## Items

1. **Race change clears Random talents.** Changing race in the PC builder (and NPC maker, same
   code) marks `randomTalents` stale with "Choice Invalid due to Changes Re-roll or Reselect".
   Instead, clear the random talents on a race change; characteristics, wounds/fate and career
   stay stale as today. Where: `CharacterGenerationEndpoints.cs:161`,
   `NpcGenerationEndpoints.cs:274` (remove `randomTalents` from `MarkStale`, empty the draft's
   random talents).
2. **No save with invalid choices.** Save in `CharacterBuilder.tsx:314` is disabled while any
   step is stale or any characteristic is unrolled (the case that today ends in an error toast).
   Tooltip on the disabled button says why: "Re-roll or reselect the invalid steps first" /
   "Roll the characteristics first". A disabled button keeps its tooltip (wrapper pattern already
   used). Server-side save validation stays as the backstop.
3. **Success toast.** New token `--success: #043826` in `tokens.css` (no literals elsewhere). Success
   toast border/accent uses it; error toast unchanged. Close × sits inside the top-right corner of
   the toast box (adjust `Toast.tsx` padding/position, keep `CornerClose`).
4. **Advancement profile, Taken row** (`ProfileTable.tsx`), per mockup:
   - Every row's values centred in the column.
   - Taken cell = 3×3 grid, value in the middle; `+` top-right, `−` bottom-left, 18×18 px,
     overhanging so the row stays the height of the others (diagonal spacing satisfies WCAG 2.2
     2.5.8).
   - `+`/`−` glyphs `--blood-dark`; ceiling `✓` `--success` (number stays ink).
   - Phone layout keeps the same cell component.
5. **No creature weapons for PCs.** Natural weapons (beak, claws, horns, hooves, tail…, seed
   `"natural": true`) are hidden from Add item. Add `bool Natural` to `WeaponDto`, the web Zod
   schema, and filter `!natural` in `TrappingsSection` `AddBody`. Catalogue pages still list them.
6. **Add item dialog and every `ListDialog` body** (`TrappingsSection`, `SpecialTraining`):
   - Move `pr-[.3em]` from the Add button to its `span.relative.inline-block` wrapper.
   - Search box and Quantity on one row (search flexes, Quantity fixed width).
   - List fills the dialog: dialog `max-h-[90vh] flex flex-col`, list `flex-1 min-h-0
     overflow-y-auto` replacing `max-h-[55vh]`. Same for Special Training (no Quantity: search
     alone on its row).
7. **Choose a starting career dialog goes white on scroll.** Root cause not yet traced; debug first
   (likely the loading state not covering the scrolled region or the dialog background missing).
   Fix so the parchment background and loader show at any scroll position.
8. **Encounter runner header.** One row: Back button, dice (random name) button, name. Move
   `RandomNameButton` before the h1 in `EncounterNameHeading` (`EncounterRunner.tsx:108`).

## Approaches

Each item has one sensible path; alternatives dropped:
- Item 1: keep stale but auto-clear on re-roll — rejected, user asked to clear.
- Item 2: keep enabled and show the toast — rejected, the toast is the complaint.
- Item 5: server query param `?natural=false` — rejected, adds an endpoint variant and cache key;
  a DTO flag is one field and the catalogue can show it later.
- Item 6: bigger fixed `max-h` — rejected, flex fill uses whatever space the screen has.

## Non-goals

- No server-side refusal of natural weapons on character documents (NPCs share the path and
  legitimately carry them). Add when PCs and NPCs get distinct write validation.
- No change to the error toast or other stale steps.

## Left to the builder

- Exact tooltip wording within the meaning above.
- Item 7 cause and fix.
- Test updates: `CharacterBuilder.test.tsx:546` (stale text), `StepRow.test.tsx`,
  `ProfileTable.test.tsx` (three-slot grid), `ListDialog.test.tsx:121` (`max-h-[55vh]`),
  encounter header order, API generation tests for race change.

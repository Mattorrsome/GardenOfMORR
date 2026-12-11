# Advancement feedback batch — design (2026-12-11)

Source: `2026-12-10_Feedback.md`, "For Character and NPC Advancement". Mockups approved in the
browser session (stepper A, red ✕ A, dialogs with the full list on open). Everything here lives in
`src/WFRP.Web/src/features/advancement/` (shared by Character Builder and NPC Maker), plus the
button scheme in `tailwind.css` and one encounter file.

## Why

The Advancement tab is cramped and drops long lists inline. The user wants a compact stepper,
dialogs instead of drop-down panels (the new AGENTS.md rule: no search or picker drops a long
inline list), and one consistent "remove" mark.

## Goals

1. **Taken stepper on one line**: `− 10 +` in every Taken cell (wide table and phone rows).
   Bare glyphs, no boxes. A hidden − or + keeps its slot so values line up. ✓ at the ceiling stays
   next to the value. Unusable + keeps today's `aria-disabled` + tooltip reason, shown faded.
2. **Red ✕ for every remove/undo**: trappings Remove, career chip undo (`GroupChips`), Special
   Training undo, encounter remove-condition (`CombatantPanel`). Bare blood-red ✕, blood-dark on
   hover. Accessible names and tooltips unchanged ("Remove Hand Weapon", "Undo Dodge Blow").
3. **Special Training… dialog**: search, type pills (All / Skills / Talents), live match count,
   full list A–Z on open under sticky type headings, scrolls inside the dialog (about 55vh),
   each row name + characteristic (skills) + "200 XP" + Buy. Grouped ("any") skills keep the
   in-row `SpecPrompt`. Stays open for several buys; a polite status line shows the result. Close.
4. **Add item… dialog**: quantity, search, pills (All / Weapons / Armour / Trappings), count,
   same full scrolling list, Add per row; "Text trapping" free text + Add at the bottom. Closes
   after any add. Cancel.
5. **Add {Career} trappings… dialog**: today's panel contents (PickGroups, nothing preselected,
   AD-16) in a modal; Cancel / Add trappings; closes after adding.

## Non-goals

- No rule or API change; the server still judges every buy (AD-13).
- No paging/virtualised list (largest list is about 175 rows).
- The stat-block/career `ProfileTable` (read-only) is untouched.

## Anti-goals

- Any button not in the button scheme (the guard test must stay green).
- A target under 24px, a disabled control that loses focus or its tooltip, or a state shown by
  colour alone.

## Approaches

1. **One shared list dialog (picked).** A `ListDialog` in `features/advancement/` owns the
   `<dialog>`, search, radio pills, count, scrolling grouped list and status line; callers pass the
   kinds, items and a row renderer. Two real callers from day one.
2. Two hand-built dialogs: less upfront, duplicated search/pill/scroll code that drifts.
3. Reuse encounter `AddCombatantsDialog`: wrong shape (server search, tabs, basket).

## Decided

- Glyph buttons are two new scheme classes in `tailwind.css`: one for − / + (ink), one for ✕
  (blood). Each has a 24px minimum target and a visible focus ring; `button-scheme.test.ts` accepts
  them. `ActionButton` gains these as variants (it already takes `variant`).
- The dialogs follow the repo's existing native `<dialog>` + `showModal()` pattern
  (`CareerDialogs.tsx`, `ConfirmDialog.tsx`): `aria-labelledby`, Escape closes, focus returns to
  the opener, search focused on open, body mounted only while open so each opening starts clean.
  `html:has(dialog:modal)` already stops the page scrolling behind.
- The 20-result cap and its `ponytail:` comments go; type-before-results goes.
- Rules queries keep `staleTime: Infinity`; Special Training's queries run only once the dialog
  opens (as today with the panel).

## Builder's calls (mine; check while reading)

- **Special Training's bought list** moves out of the panel onto the page, next to the
  "Special Training…" button, so it's visible without opening anything; each chip has the red ✕.
  The dialog list keeps today's filter (already-known skills and maxed talents are hidden).
- Pills are a `role="radiogroup"` of `.pill` buttons (`aria-checked`), like other pick-one pills.
- The count reads "N matches", in an `aria-live="polite"` region.
- Special Training Buy keeps today's behaviour: no client-side "can't afford" (the projection has
  no flag for it, AD-13); the server refuses and the status line shows its message. The faded look
  applies where the server already says unusable (characteristic `+`).
- Loading and error states inside the dialog reuse `LocalLoader` / `InlineError`.

## Left to the plan

File split, test list (RTL + vitest-axe per component; guard test; stepper one-line layout),
order of tasks.

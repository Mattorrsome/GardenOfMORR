# 2026-12-14 feedback — design

Source: `2026-12-14_Feedback.md`, the brainstorm of 2026-12-14.
Approved mockup: `docs/superpowers/specs/2026-12-14-feedback-mockup.html` (sections A–D), with the
user's corrections below (no caret in the encounter view; dice modifier; Roll damage clarified).
Builds on, and where they differ overrides, `2026-12-11-encounter-run-screen-design.md` and
`2026-12-11-advancement-feedback-design.md`.

## Intent

The encounter screen still doesn't match the approved 12-11 mockup: button blocks everywhere,
cramped vertical spacing, a turn order that scrolls away, and roll results that disappear
before the GM can act on them. Character editing has a handful of rough edges. The user wants
the site to read as one consistent design, and a written pattern guide so later work stays
consistent without re-stating the same feedback.

## Goals

### Group 1 — Roll dialogs (site-wide) and damage

1. **One roll-dialog shell** (extend `encounters/RollDialog.tsx`). Every roll dialog (Skill test,
   Attack, Roll dice incl. Fear/Terror) uses it:
   - Round ⊗ close button hanging on the **top-right** corner (as `CareerPicker`'s), plus Cancel.
   - Closes only on ⊗, Cancel, Escape, or press-and-release on the backdrop (reuse
     `onBackdrop` from `careers/CareerPicker.tsx`). A successful roll does **not** close it.
   - After Roll: a small spinner for 0.5 s, then the result in a fixed-min-height result area
     (no layout jump). The result is the existing working text (`describeRoll`), plus the
     expression and total for dice rolls.
   - The Roll button becomes **Roll again** after the first roll; the dialog's inputs stay
     editable between rolls.
   - A refusal (AD-3) still shows in the dialog, as today.
2. **Attack hits: Apply damage in the dialog.** When the result is a hit on a resolved target,
   the result area shows **Apply damage to <target>** (today's Last roll button and behaviour,
   via the runner's `applyDamage`). After applying, it reads "Damage applied." and the button
   goes; the dialog stays open.
2a. **Fortune re-roll in the dialog** (user decision, questions mockup Q2 option a). Skill test
   and Attack dialogs show **Spend Fortune: re-roll (N left)** next to the result only when the
   shown roll failed and the roller has Fortune left. It re-sends the same choices; a point is
   spent only if the server accepts (today's `reroll` + `onSpend` rule); the log notes the
   Fortune re-roll. **Roll again** is a free fresh roll, logged. Apply damage and the Fortune
   re-roll always act on the **result currently shown**; a new roll replaces it. Result state is
   dialog-local — closing the dialog ends it (the runner's `LastRollState` goes). The column's
   Fortune block keeps Extra parry or dodge, Extra 1d10 on Initiative, Extra half action and
   Restore; "Re-roll a failed test" leaves it.
3. **Last roll panel removed** from the combatant column. Roll results live in the dialog, the
   log, and the log's latest line only.
4. **Roll dice dialog**: Fear test, Terror test, then dice as a d10/d100 switch; d10 takes a
   count 1–10 (− / + stepper); a ± modifier number box (−99..+99, blank = 0). The expression
   sent is `Nd10±M` or `1d100±M` — the server's `DieExpression` already parses this; no free
   text box. Result reads e.g. `2d10-3 · 7 + 4 − 3 = 8`.
5. **Roll damage dialog** (`RawDamageDialog`): heading just "Roll damage" (target shown as a
   muted line under it); Raw damage, Hit location, Ignore armour each on their own line; the
   location options show the location's armour points (`Right Arm 1`, from the resolution's
   armour — no client maths beyond reading the value, AD-13); **Apply damage** bottom-left on
   the same line as Cancel (right). Closing on Apply stays as today (user confirmed).
6. **End combat dialog**: only "End combat?" is a heading; the explanation is body text;
   buttons End combat (red) and Cancel on one line.

### Group 2 — Encounter layout (mockup A and B)

7. **Header**: back button and encounter name on one line, vertically centred; Edit, Run and
   End combat together, right-aligned on that line.
8. **Edit mode: the heading is the name field** — an input styled as the `h1` (dashed underline,
   focus ring), Enter or blur saves. The separate "Encounter name" box goes.
9. **Turn order**: a sticky column, full viewport height (below the site header, above the
   log), scrolling internally when long. Rows show the initiative as a plain number (no input
   boxes; initiative is still set where it is set today — the initiative dialog / Run flow), the
   name, and a wounds bar **with** `current/max` text (e.g. `8/12`). Manual entries have no bar.
9a. **Initiative entry without row boxes** (user decision, questions mockup Q1 option a):
   - Unset initiative shows a red `–`.
   - In setup, **Start round 1** is always enabled; with any non-manual combatant unset it opens
     today's `InitiativeDialog` for exactly those combatants ("Set and start"), which sets them
     and starts round 1. Manual entries without initiative never block (goal 10).
   - In Run, clicking a row's initiative number (dotted blue, a real button: "Change <name>'s
     initiative") swaps it for a number box; Enter saves via today's `onInitiative` (server
     re-sorts), Esc cancels — the same pattern as the wounds editor. Below tablet (the select
     list), the same click-to-edit number sits on the combatant card in place of today's
     `InitiativeField`.
10. **Edit mode turn order**: each row has a red ✕ (`.remove-button`) that opens today's remove
    confirm (`ConfirmDialog`, "Remove <name>?"). The "Drop <name>" button at the foot of the card
    goes. **+ Add entry** is blue bold text in a `p-2` box with a blue (button-colour) border,
    not a `.btn`. Its inline row keeps ✓/✕ but **initiative is optional**: blank adds the entry
    at the bottom of the order.
11. **Card name line**: name bigger (display font, ~1.9rem); Roll dice, Hit locations and
    Describe-all icon buttons together, right-aligned on the name line.
12. **Text, not button blocks**: in the compact card's encounter mode, skills, talents, special
    rules, weapons and Unarmed are **bold blue text buttons** (new named class in the button
    scheme, e.g. `.text-button`; no border/background; hover underline; focus ring). **No caret**
    in the encounter view.
13. **Talents heading bug**: the `Talents:` / `Special Rules:` label always renders; opened
    entries sit on their own lines under the label as `Name: description`.
14. **Wounds**: `Wounds 8 / 12` — the value itself is the button that opens the inline editor
    (keeps `data-wounds-edit` for the `w` shortcut); the ✎ button goes. **Roll damage** icon
    button sits where ✎ was. Wound state text (`♥ Wounded`) and Critical follow.
15. **Conditions**: `[+ Add condition]` first, then the `Conditions:` label, then the chips with
    their red ✕. Add condition opens a small dialog (text box + Add), per the site's
    pickers-in-dialogs rule.
16. **Labels**: "Wounds", "Conditions:", "Notes", "Fortune" use the card's label style (bold
    small-caps, as `Skills:`), not plain body text. "Notes for <name>" becomes "Notes" (the
    accessible name keeps the combatant name).
17. **Vertical spacing**: consistent gaps between the card and each block under it (mockup's
    `gap ≈ 10px`), and between header, round line and grid.
18. **Log**: pinned to the bottom of the viewport at all times (fixed/sticky to the viewport,
    not to the page end), with page padding so it never covers content.

### Group 3 — PC / NPC editing

19. **Caret left of the name** everywhere a name expands (`stat-block/Disclosure.tsx`,
    `npc-maker/StepRow.tsx`, `shared/PreviewToggle.tsx`, `careers/CareerPicker.tsx`'s `▾`
    becomes `.caret`), like the Dragonbane NPC page. Not in the encounter view.
20. **"+" add glyph**: the add button for skills/talents (`advancement/GroupChips.tsx`) becomes a
    bare blue `+` glyph in the same scheme as the red ✕ (`.remove-button`) — a new
    `.add-button` sibling class (button-blue, hover darker), not `btn btn-sm min-w-8`.
21. **Special Training dialog**: Buy has left spacing from the "200 XP" text; every
    `ListDialog` closes on backdrop press-and-release.
22. **Finish career…** is disabled (`aria-disabled` + tooltip "Career already finished") when
    `advancement.completed`.
23. **Starting trappings dialog**: Add trappings and Close on one line (Close left of the primary,
    as the mockup). `ListDialog` takes an optional actions slot so bodies can join its footer.
24. **Change career dialog**: career choices are bold red text buttons (blood colour; refused
    ones muted, `aria-disabled`, tooltip = refusal); the confirm view has Back (left), Cancel and
    Enter (right) on **one** line (no nested `mt-4`).
25. **Image export (PNG)**: talent names and weapon names bold in the compact card when printed
    (`/print` routes). Opt-in on the shared `Entries`, so Special Rules, Spells, Insanities,
    Injuries and Trappings are unchanged.

### Group 4 — UI/UX pattern guide

26. Write the patterns the user has asked for over the last two weeks into the existing
    `.claude/skills/gardenofmorr-parchment-style/SKILL.md` (new "Interaction patterns" section),
    so any agent styling UI loads them. Sources: this design, `2026-12-02_Feedback.md` (git
    history), `2026-12-01-ui-feedback-batch-design.md`, `2026-12-11-advancement-feedback-design.md`,
    `2026-12-11-encounter-run-screen-design.md`. At least: dialogs (no dialog scrollbar on
    desktop — only inner lists scroll; controls always visible; backdrop closes; ⊗ top-right;
    roll dialogs stay open), pickers in dialogs, text buttons vs `.btn` (when each), glyph
    buttons (+ blue, ✕ red), caret left of name (not in encounter), label style, keep icons,
    tooltips on every button, focus/aria rules. Mirror the one-line rules into `AGENTS.md`'s
    WFRP.Web section.

## Non-goals

- Changing any rule maths, roll outcomes, Fortune or critical logic.
- New roll types; table rolls; a d6 or other dice.
- Changing the PDF export.

## Anti-goals

- A second stat-block renderer (AD-12). The compact card gains/changes opt-in props only; the
  PNG output changes **only** by the bold names in goal 25.
- Client-side rule maths (AD-13): armour per location and wound figures are read from the server
  resolution, never computed.
- Hand-written button looks outside the button scheme (`tests/design-system/button-scheme.test.ts`):
  every new look is a named class in `tailwind.css`.
- Hex/rgb literals outside `tokens.css`.

## Constraints

- AD-1/AD-3/AD-10/AD-11/AD-12/AD-13 per `AGENTS.md`; AXE-clean; WCAG AA contrast (blood text
  and button-blue text on parchment must pass 4.5:1 — check with the token values); every icon
  or glyph button has an accessible name and a Tooltip; disclosures are buttons with
  `aria-expanded`.
- Keyboard shortcuts from the 12-11 design keep working (`n`, `r`, `d`, `w`, `/`).
- No dialog scrollbar on desktop (≥ 64rem); inner lists scroll (fix of 2026-12-14 morning).
- **Server change (Group 2, goal 10)**: a manual entry may be added with no initiative
  (`EncounterEndpoints.cs:309` refuses today). A manual entry without initiative sorts last and
  is exempt from `initiative_required` (`EncounterInitiative.Unset`) — it never blocks Run.

## Approaches

- Roll dialogs: **extend the shared `RollDialog` shell** (chosen) — one roll behaviour site-wide,
  one place to fix; vs a new dialog per roll type (simpler each, but they drift — the
  inconsistency the feedback is about).
- Delivery: **one design and one plan in four task groups** (chosen), Group 1 first because
  removing Last roll depends on the dialog result area; vs three separate design/plan cycles
  (smaller reviews, same order, three approvals).

## Decided by the user

- Mockup approved as drawn, except: **no caret in the encounter view**; Roll dice takes a
  **± modifier** (`1d10+5`, `2d10-3`); Roll damage closing on Apply is fine — the problem is
  skill and weapon rolls closing before damage can be applied.
- Approaches above (1 and 1).
- Initiative: Start round 1 opens the initiative dialog for unset combatants; click a number to
  fix it mid-combat (Q1a, `2026-12-14-feedback-questions-mockup.html`).
- Fortune re-roll lives in the roll dialog beside a failed result; Roll again is free; Apply and
  re-roll act on the shown result (Q2a).

## My calls (correct if wrong)

- ⊗ top-right (reference site and `CareerPicker`), not top-left.
- 0.5 s spinner always, even when the server answers faster.
- Add condition opens a small dialog.
- "Drop <name>" at the card foot is removed in favour of the row ✕.
- Turn-order row in Run has no ✕; removing is Edit-only (manual entries too — they can be
  removed in Edit).
- Guide goes into the existing parchment-style skill rather than a new skill, because that skill
  already loads for any UI work.
- d10 count capped at 10; modifier −99..+99.

## Left to the builder

- Exact spinner markup (reuse `LocalLoader` if it fits) and how the shell exposes the result
  slot to Attack/Skill/Dice dialogs.
- How Fortune state and the spend callback reach the roll-dialog shell.
- Sticky/fixed CSS for turn order and log, and the page padding that keeps the log off content.
- Where the armour-per-location value comes from on the combatant resolution (add it to the DTO
  if absent).
- Test updates where tests assert today's classes, order or Last roll.

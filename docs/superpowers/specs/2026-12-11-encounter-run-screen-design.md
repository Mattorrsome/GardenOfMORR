# Encounter run screen — design (2026-12-11)

Source: `2026-12-10_Feedback.md` § Encounters, plus the brainstorm on 2026-12-11.
Approved mockup: `docs/superpowers/specs/2026-12-11-encounter-run-screen-mockup.html`
(raw-damage icon: `2026-12-11-encounter-damage-icons.html`, option B).

## Intent

Make the encounter screen read like a combat tracker at the table: one header line, a clear
turn-order bar, a compact profile you can still roll from, every picker or form in a dialog,
and a small dark log. The GM should find what matters mid-fight without scrolling past
panels, and nothing on the page should open as a long inline list (the site rule from the
same feedback: options and searches open in dialogs).

## Goals

1. **Header line**: encounter name, Edit, Run, and **End combat** right-aligned on the same
   line. The **Keys** line is removed.
2. **Round line** on its own line, formatted: `Round 2 · Active turn: Bandit A` with
   **Next turn** at its end (setup shows the existing setup text and Start round 1).
3. **Turn-order bar**: its own shaded panel (`slab` background, `table-rule` border,
   `table-header-bg` heading "Turn order"). Clicking **anywhere on a row** selects it.
   The ✎ manual-entry toggle in the list goes (it is what opened a form where the add panel
   sits — the bug the user saw).
4. **Edit mode**: the bar ends with a full-width **+ Add entry** button. Clicking it puts an
   input row into the list laid out like a turn row (initiative box left, name box right,
   ✓ and ✕). Focus starts in the initiative box; ✓/Enter adds through the existing
   `addManual`; ✕/Esc cancels. Under the bar, **Add combatants…** opens the slice-4 dialog.
5. **Add combatants dialog**: exactly as planned in
   `docs/superpowers/plans/2026-12-08-encounter-redesign-slice4.md` (batch endpoint, basket,
   tabs, copy counts, duplicate-PC refusal, continued copy letters, all its copy and a11y
   rules), except its trigger sits under the turn-order bar in Edit mode, and its preview
   uses the compact card.
6. **Profile = compact card** (the `StatBlock variant="compact"` built for the PNG export),
   with, in the encounter only:
   - **Click-to-roll kept**: skill names and weapon entries are buttons that open the existing
     Skill test / Attack dialogs.
   - **Unarmed** appended to Weapons — `Unarmed (WS 41, Dmg -1)` — when the profile has no
     natural weapon. Clicking it opens the Attack dialog as today's Unarmed button does. The
     button goes.
   - **Talent and special-rule descriptions on demand**: each name is a button (no expand
     icon). Clicking it moves that entry out of the comma list onto its own line under the
     list as `**Name**: description`; clicking the name again closes it. An icon button on
     the identity line, using the bestiary's `ExpandScrollIcon` / `CollapseScrollIcon`, opens
     or closes every talent and special rule ("Describe all talents and special rules" /
     "Hide all descriptions"). Open state resets when another combatant is selected.
     Special rules show as names until opened (the PNG export still prints them in full).
   - **Hit locations**: an icon button (anatomical-figure glyph) on the card's name line,
     right-aligned. Its dialog heading is just **Hit locations**.
7. **Wounds**: `Wounds 8 / 12` with a ✎ icon button to edit current wounds (replaces the
   always-visible input).
8. **Roll dice** icon button (existing `DiceIcon`) opens a dialog holding today's Other rolls:
   Fear test, Terror test, dice expression.
9. **Roll damage** icon button (new icon: blood drop with a white minus, mockup option B)
   opens a dialog holding today's Raw damage form (amount, hit location / Ignore armour,
   Apply). Both icon buttons sit together under Wounds, left-aligned.
10. **Log**: dark band (`band` background, `band-ink` text), no heading, small text
    (`--fs-micro`). Top-right, always: an **Add to log** toggle (`aria-pressed`) that shows or
    hides a full-width entry box (hidden by default; Enter adds), and **Show history** as a
    bare expand icon (no button background).
11. **End combat** (enabled only in Run with `phase === 'combat'`): confirm dialog
    "End combat? Wounds, initiative and conditions reset for everyone." [End combat] [Cancel].
    On confirm the server: sets mode Edit, round 1 and phase setup (the state a new encounter starts in; the schema requires round >= 1); for every combatant clears
    initiative (`null`), sets `wounds.current = wounds.max`, clears `conditions` and sets
    `criticalValue = 0`; keeps labels, notes, refs and the log; appends the log line
    `Combat ended after round N. Combatants reset.` Fortune and Insanity already written to
    saved characters are not touched. The next Run rolls initiative afresh.

## Non-goals

- Advancement UI changes (separate design, next).
- Changing what rolls, damage, Fortune or criticals compute.
- An encounter "finished" status or archive.
- Undoing character-side writes (Fortune spent, Insanity accepted) on End combat.

## Anti-goals

- A second stat-block renderer (AD-12). The compact card gains optional props; the PNG export
  output must not change.
- Client-side rule maths (AD-13): the Unarmed damage figure and natural-weapon detection come
  from the server; End combat's reset runs on the server.
- Inline long lists or inline forms for pickers/rolls (the new site rule).

## Constraints

- AD-1/AD-10/AD-11/AD-12/AD-13 as in `AGENTS.md`; tokens only (no hex outside `tokens.css`);
  AXE-clean, WCAG AA; every disclosure a real button with `aria-expanded`; every icon button
  has an accessible name and a Tooltip; `.btn`/`.icon-button` scheme.
- The slice-4 plan's Global Constraints carry over verbatim except the one that limits
  `EncounterRunner.tsx` changes (this design owns that file's layout).
- The new site rule goes into `.claude/skills/gardenofmorr-parchment-style/SKILL.md`
  (and `AGENTS.md` WFRP.Web section): "No search or picker drops a long inline list of
  options — open a dialog."
- End combat is a server endpoint (`POST /api/encounters/{id}/end`, anti-forgery,
  owner-only), alongside `/mode` and `/start`.

## Approaches considered

1. Run slice 4 as planned, then a separate layout plan — two smaller reviews, but the add
   trigger is placed twice.
2. **One plan folding slice 4 in as its first tasks** — chosen: slice 4's server and dialog
   work carries over unchanged; nothing is built twice.
3. Layout first, then slice 4 — slice 4's plan would need rewriting against the new screen.

## Keyboard shortcuts (user decision)

The Keys line goes, but the shortcuts stay, rewired to the new controls, and each shows in
its button's tooltip, e.g. "Next turn (n)", "Roll damage (d)":
`n` next turn (the existing `g n` guard stays); `r` focuses the first roll target in the
card; `d` opens the Roll damage dialog; `w` opens the wounds ✎ edit; `/` opens the log add
box and focuses it. Shortcuts stay inactive while typing or with a dialog open, as today.

## Decided by the user

Click-to-roll kept on the compact profile; End combat = reset for a rematch (option 3);
talent/special-rule descriptions = per-name click plus describe-all (scroll icons), format
`Name: description`, no per-name icon; Unarmed lives in the weapon list when no natural
weapon; Hit locations top-right on the name line; Roll dice = dice icon; Roll damage = blood
drop with minus; Add entry as an inline turn-row; Add combatants as the slice-4 dialog.

## My calls (correct if wrong)

- Open descriptions reset per selected combatant.
- Roll dice and Roll damage are dialogs (site rule), not inline forms.
- Both icon buttons sit under Wounds, left-aligned; Hit locations on the name line.
- The log's add box is hidden by default.
- End combat confirm text as in Goal 11.
- Unarmed damage shown as the resolved figure (`Dmg -1`), like other weapons.
- **Rest of the combatant column** stays, in today's order, below the card and the Wounds /
  icon row: Last roll, Fortune, conditions, notes, Critical offer, Remove (Edit). The Skill
  test, Attack and Hit-location dialogs are unchanged apart from their triggers (and the
  Hit-location heading).
- **Build order**: slice 4's server work and dialog first, unchanged (its tests and copy
  verbatim, trigger under the turn-order bar), then the layout. The dialog's preview is
  plain `variant="compact"` with no click handlers.
- **End combat server rules**: owner-only, anti-forgery, same version/ETag check as `/mode`
  and `/start`; outside Run with `phase === 'combat'` it refuses with 400 `not_in_combat` (the `ErrorEnvelope` shape `/start` uses for `already_started`).
  It resets exactly what Goal 11 lists plus whatever `/mode` and `/start` already reset
  (active turn). `criticalValue` is the only critical state the encounter holds. Every
  combatant returns to full wounds, including those at or below 0.
- **Unarmed rule**: Unarmed is listed when no weapon on the profile has `Natural == true`
  (a creature with a bite and a sword gets no Unarmed). Applies to bestiary, saved NPC and
  PC combatants. The resolution DTO gains `unarmedDamage` (server, `AttackDamage.UnarmedDamage`)
  and the natural flag; Zod updated.
- **Descriptions in Run** are a separate open-set passed by the encounter, not the export's
  description ticks. The compact card already lists skills, so click-to-roll has its targets.
- **Wounds ✎** swaps to an inline number input (Enter saves, Esc cancels); a single number is
  not a picker, so no dialog. It sets the absolute current value, as today.
- **Add entry** exists in Edit only; the initiative box takes a whole number 0–`MaxInitiative`
  (the server's existing check); row-click selection still works while the add row is open.

## Left to the builder

- How the compact card receives click handlers and description state (optional props on
  `StatBlock`/`CompactCard`), keeping the PNG render byte-identical when they're absent.
- How the server exposes the Unarmed figure and the natural-weapon flag on the combatant
  resolution (natural weapons are identifiable by the ingest's natural-weapon slugs).
- Whole-row selection markup (a row-spanning button is fine) and keyboard behaviour.
- Exact icon geometry for the anatomical figure.

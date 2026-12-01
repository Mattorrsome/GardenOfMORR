# UX audit batch 1 — quick fixes + compact look (2026-12-01)

Small change, web only. Approved 2026-12-01. Source of findings: the 2026-12-01 UX friendliness
audit (IDs below). Batches 2–6 (unsaved guard SH1; builder layout B1/B3–B7/B9; NPC Maker start
NS1/NS2 + "Make NPC from this"; encounters E2/ER2; nav/data SH4/SH6/L2/BL2) are separate designs.
S2 dropped (audit: nothing needed).

## Intent

Remove friction a GM hits at the table and in prep: bulky controls, dead ends, confusing wording,
one-click destructive deletes, layout that jumps or overflows on a phone.

## Approach (look)

Chosen by the user: **compact with a mouse, finger-sized on touch.** Under `(pointer: fine)`,
buttons / icon buttons / search inputs ~32 px tall (`min-h-8`), pills ~28 px (`min-h-7`); under
`(pointer: coarse)` everything keeps 44 px (`min-h-11`). Set once in `src/styles/tailwind.css`
component classes (`.btn`, `.icon-button`, `.pill`, plus the search/select field class or a shared
field rule); replace stray `min-h-11` literals in components with the shared classes where they
style a control. Others considered: 32 px everywhere (fiddly taps on phones at the table); 36 px
everywhere (still bulky with a mouse). WCAG 2.5.8 AA (24 px) holds in all cases.

## Changes

Look
- **Compact controls** — as above.
- **D10 icon** — `DiceIcon` (`shared/icons.tsx`) becomes a line-art isometric d10 SVG in
  `currentColor` (hover red keeps working), `aria-hidden`, replacing the ⚄ glyph everywhere.
- **Choice chips** (`npc-maker/StepRow.tsx` `ChoiceOption` / `ChoiceGroupPicker`) — the ▶ disclosure
  hugs its pill (no 44 px-wide hit box pushing it away; target still ≥24 px), and "or" gets equal
  spacing either side.

Errors / dead ends
- **SH3** `shared/ErrorPanel.tsx` — remove the dashed placeholder box; render an image only when one exists.
- **B2** `PcSteps.tsx` / `NpcMakerBuilder.tsx` — Career choices value is blank while there are no groups.
- **B8** — the "Unresolved choices never block…" note shows only when unresolved > 0, as "You can save with choices still open."
- **BL4** `shared/RulesListPage.tsx` — "No books are switched on. Choose books" with a link to `/settings`.
- **CG1** `careers/CareerGraphPanel.tsx` — its "Exit graph" h2 becomes `sr-only`.

Lists
- **L1** `library/SavedList.tsx` — zero matches shows the same ⚠ status line beside the Search label used on Careers (always-mounted `role=status`), not an extra table row.
- **L3** — the New link comes before the search in the row.
- **BL1** — rules-list columns get an optional `wide` flag; Book is `hidden sm:table-cell` on Bestiary and Careers.
- **BL3** — sticky table header (`th` sticky top-0, below any sticky bar) and a "{n} shown" count in the Search row.

Wording
- **H1** home Bestiary blurb: "Creature and NPC stat blocks from the books".
- **NS3** NPC Maker start: "From Scratch (as a PC)", "From an NPC Template"; drop the repeated lead line.
- **CD2** career detail: "Academic Knowledge (History) ▶" — specialisation inside the label.
- **SH5** stat block: ✻ icon becomes text buttons "Expand all" / "Collapse all".
- **S1** settings: one line "Only switched-on books appear in the Bestiary, Careers and the builders. Changes save as you tick." plus a polite live "Saved" after each successful change.

Encounters
- **E1 + ER3** — one shared confirm dialog lifted from `SavedList`'s delete `<dialog>` (into `shared/`), used for deleting an encounter and removing a combatant.
- **ER1** — in an encounter with no combatants, `AddCombatantPanel` renders right after the round line.
- **ER4** — "All encounters" link becomes `<BackButton label="Back to Encounters" …>`.

Detail pages / header
- **BD1 (heading only)** — bestiary detail shows a visible centred h1 like `CareerDetail`.
- **CD1** — career detail: "See in exit graph" link to `/careers?tab=graph&career={slug}`; Entries and Exits side by side at `sm`+.
- **SH2** — on phones the header wordmark fits one line (smaller), keeping the name.

## Constraints

AXE-clean, WCAG AA (targets ≥24 px; contrast ≥4.5:1), never colour alone; every button in a
`Tooltip`; no hex outside `tokens.css`; reuse shared parts; don't regenerate seeds.

## Left to the builder

Exact px values within the stated targets; d10 drawing; tooltip/aria copy for new controls; sticky
header offset; test shape (RTL by role/label; class assertions where jsdom has no layout).

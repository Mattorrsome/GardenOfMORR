# UX audit batch 3 — builders, scroll, icons, spinner (2026-12-01)

Web only. Findings from the 2026-12-01 UX audit (B-IDs) plus the user's follow-up requests after
batch 1. Batch 2 (unsaved-work guard SH1) is still to come and separate.

## Intent

The Character Builder and NPC Maker should read as one page: one vertical scroll, never a sideways
scroll, a phone layout where Save is predictable, career choices where the real picks stand out,
and icons/loader that look like this game.

## Decisions (user)

- **Scrolling:** remove the two `lg:max-h-[80vh] lg:overflow-y-auto` boxes (steps column and
  preview column) in `CharacterBuilder.tsx` and `NpcMakerBuilder.tsx`. The page scrolls once; the
  preview scrolls with the page (not sticky). Considered: sticky preview (rejected by user).
- **No horizontal scroll:** Advancement `ProfileTable` "Taken" row puts each buy (+) button under
  its number instead of beside it, so the table fits its half-width column. Nothing in either
  builder (Creation or Advancement tab) scrolls sideways at `lg` widths.
- **D10:** the existing `DiceIcon` drawing rotated ~15° (sits on a corner like a rolled die), still
  line art in `currentColor`.
- **Expand all / Collapse all:** back to icon buttons (`.icon-button`, Tooltip, `aria-label`
  "Expand all" / "Collapse all", `print:hidden`). New line-art icon: a small parchment scroll with
  two arrows on its right — Expand: top arrow up, bottom arrow down (outward); Collapse: top arrow
  down, bottom arrow up (inward). Reference: `expand_Icon.png` (list bars + right-side arrows);
  the bars become a scroll.
- **Loader:** replace the hourglass art (`shared/Hourglass.tsx`, used by `PageLoader` and
  `LocalLoader`) with a Chaos star (eight arrows) with a skull in the centre. The star spins while
  loading; the skull stays still. Under `prefers-reduced-motion: reduce` the star does not spin
  (builder's call, a11y). Token colours (blood/gold/band), sized for both page and local loaders.
  The old Chaos-star helper deleted in batch 1 (`icons.tsx` `ChaosStar`/`ROTATIONS`, in git history
  before `0a0884c`) can be reused.
- **B5 career choices** (`npc-maker/StepRow.tsx` `ChoiceGroupPicker`, used by both builders):
  groups with one option are fixed grants — shown as plain comma text (each keeps its ▶ rule-text
  disclosure) under the kind heading; groups with more than one option are real choices — a
  "Pick one:" line with the pills and "or", as now.
- **B6 Print View:** removed from the builder bar; the shared `ExportDialog` gains an "Open print
  view" link (new tab) to `/characters/{id}/print` for saved characters **and** NPCs (that route
  already renders any kind — the PDF export uses it).

## Builder's calls (audit fixes, no open choice)

- **B3 phone bar:** below `sm`, the name field is full width on its own row; the actions sit on one
  row in a fixed order: Preview · Export · Save (Randomise beside the name). Back stays first.
- **B4 phone step rows:** below `sm`, a step's value spans its own grid row under the label and
  buttons (`StepRow.tsx` grid), so characteristics and labels stop squeezing.
- **B7 empty draft hint:** on a blank draft, one muted line under the bar: "Roll or pick Sex and
  Race to begin — or roll everything with the d10." (disabled buttons can't show tooltips).
- **B9 visible title:** none beyond B3/B7 (the audit's own call).

## Constraints

AXE-clean, WCAG AA, never colour alone; every button in a `Tooltip`; targets ≥24px (touch 44px per
batch 1's sizing rules — use `.btn`/`.icon-button`/`control-h`, no bare `min-h-11`); no hex outside
`tokens.css`; AD-12 one stat-block renderer — print/export output unchanged (icon buttons stay
`print:hidden`).

## Left to the builder

Exact icon drawings (within the descriptions), tilt angle (~15°), spin speed, hint copy wording if a
shorter version reads better, test shapes (RTL by role/label; a jsdom check that no builder element
has `overflow-x` auto/scroll with content wider than itself is a reasonable guard; layout asserted by
class where jsdom has no layout).

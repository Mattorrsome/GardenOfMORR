---
name: gardenofmorr-parchment-style
description: The GardenOfMORR web UI look — a parchment scroll on a dark brown page, gold-and-blood titles, EB Garamond body. Use when styling or adding any page, component, card, chip, table or form in src/WFRP.Web, or when the user mentions the site's style, parchment, scroll, fonts or colours.
---

# GardenOfMORR parchment style

Adapted from the Dragonbane parchment-scroll skill (`C:\Projects\Dragonbane\.claude\skills\dragonbane-parchment-style`), minus its green bands and Colus/Cinzel fonts.

## Sources of truth

- `src/WFRP.Web/src/styles/tokens.css` — every colour and type token. The only file allowed a hex value.
- `src/WFRP.Web/src/styles/tailwind.css` — token → Tailwind colour mapping, fonts, h1–h3, and the `.page-scroll` class.
- `src/WFRP.Web/public/images/scroll-{top,tile,bottom}.webp` — the scroll texture (Esther Sanz, CC BY 3.0; the footer credit must stay).

## The look

- **Page**: dark brown (`bg-page`) with dark header/footer bands (`bg-band`, `text-band-ink`, blood rule under the header). Every route renders inside `<main className="page-scroll">` in `App.tsx` — never give a page its own full background; it would hide the scroll.
- **One palette for both OS themes**: the scroll is an image, so no dark-mode token overrides.
- **Type**: body EB Garamond (self-hosted, OFL). Display (`font-display`) is IM Fell English SC (OFL, self-hosted) — stands in for Dominican, whose licence forbids serving the file. Never Cinzel Decorative.
- **Titles (h1)**: gold `--gold` fill, blood outline, uppercase, centred, woodcut rule with a short blood bar. Gold is display-only (fails AA); `tests/design-system/gold-usage.test.ts` keeps it in the h1 rule.
- **Headers (h2)**: blood with a thin ink outline, uppercase. **Sub-headers (h3)**: ink, small caps.
- **Heading sizes**: `--fs-display`, `--fs-h2`, `--fs-h3` (about a quarter smaller since the 2026-11-15 feedback; `tests/design-system/type-scale.test.ts` pins them). The stat-block name and the site header use `--fs-label` instead, so print, PDF, PNG and the header keep their size — never move them onto the heading scale.
- **Cards / entry buttons**: `border border-woodcut bg-parchment-light p-4 hover:bg-parchment-mid`, title `font-display uppercase`; card text is capitalised ("9 Steps", "Pick a Template").
- **Buttons** (`@layer components` in `tailwind.css`): `.btn` is the plain slab (parchment-mid, woodcut border, 44px tall); red `.btn-primary` is the one main action of a dialog or bar (save, confirm, accept, delete-confirm; `blood-dark` fill, parchment text) and every other `.btn` and `.icon-button` is blue; `.btn-danger` deletion (blood-dark outline, fills on hover); `.btn-sm` compact; `.icon-button` a square icon (`icons.tsx`: `EditIcon`, `ExportIcon`, `DeleteIcon`, `BackIcon`, `DiceIcon`). Disabled is a dashed border and faint text. Focus is a 2px `blood` outline at 2px offset. **One look per control**: pick one = `.pill` (`role="radio"` + `aria-checked`, via `PickPills`; the chosen one is emboldened with a text stroke, never `font-weight`, which would nudge its neighbours); on/off = `.btn` with `aria-pressed` (On: ink fill, blood left edge, a ✓ the stylesheet adds); open/close = a caret with `aria-expanded`; anything else = plain `.btn`. `tests/design-system/button-scheme.test.ts` fails any `<button>` outside the scheme; its `EXEMPT` list counts the deliberate exceptions (whole-card targets on the NPC start page, the site header's menu).
- **Tables**: header band `table-header-bg`, rules `table-rule`, cells `table-cell-bg` / `table-cell-alt`. Saved characters and NPCs are tables (`SavedList.tsx`): Name links to edit, row actions are icon buttons (Edit, Export, Delete); below `sm` Race and Edited hide and Career moves under the Name (three 44px icons leave no room for it at 375px).
- **Create/edit pages** share one top bar (`features/shared/BuilderBar.tsx`): Back icon, Name, then the page's actions, Save last; sticky from `lg` up. `BackButton` asks "Discard unsaved changes?" only when the page is dirty.
- **Tooltips** (`Tooltip.tsx`) are `position: fixed`, flip above when there is no room below, clamp 8px inside the viewport and never change layout. The export dialog picks a format with pills, then Copy / Download; Copy stays in place but disabled for PDF.
- **Darker sections**: `parchment-mid` / `parchment-shade` (`slab*` are the same family).
- Square corners (pills are the one round shape), no gradients beyond the h1 bar. Shadows only on overlays (the header dropdown).

## Copy and shared pieces

Capitalise statements, statuses and notifications (`Applied — Human`, `Resolved`); game names take the book's capitalisation; wire values stay lowercase and never reach the screen raw. Every button gets a tooltip: use `features/shared/Tooltip.tsx` (`announce` for text buttons, visual-only for icon buttons and pills) and `features/shared/pickers.tsx` (`PickPills`, `PickSelect`) for pick lists.

## Interaction patterns

- **Pickers and searches open a dialog.** Never an inline long list of options.
- **Dialogs**: no dialog scrollbar on desktop. The dialog is a flex column and only the inner list scrolls (`min-h-0` on it), so the controls stay visible. Dialogs with a `CornerClose` use the `dialog-frame` utility: they scroll below lg (so the footer stays reachable on short screens) and are `overflow-visible` from lg. `CornerClose` (`features/shared/CornerClose.tsx`) sits top-right, hanging off the corner from lg and inside the box below it. A backdrop press-and-release closes it (`useBackdropClose`, `features/shared/dialogBackdrop.ts`). Footer actions share one line: confirm on the side the existing dialog family uses, Cancel/Close opposite. `ListDialog` renders its own footer when `ownFooter` is set.
- **Roll dialogs stay open** (`RollDialog`): a spinner shows for at least `MIN_SPIN_MS` (500 ms), the result lands in `RollResultArea` (`features/encounters/rollResult.tsx`), and Roll again re-rolls. Apply and Fortune act on the shown result. Footer: Roll / Roll again on the left, Cancel on the right.
- **Button looks**: `.btn` for actions. `.text-button` (bold blue) for a name you can click inside text (skill, talent, rule, weapon). `.choice-button` (bold red) for pick-one lists in dialogs. `.add-button` is the blue `+` glyph, `.remove-button` the red ✕. `.add-box` is the "+ Add ..." at the foot of a list. No button blocks inside sentences.
- **Caret**: `.caret` sits left of an expandable name, never in the encounter card.
- **Labels** use `.stat-label` (bold, body size, ink, no small caps; it matches the card's "Skills:" label), never plain body text.
- **Edit in place**: click a value to edit it (wounds, initiative). Enter saves, Esc cancels.
- **Keep every icon** unless asked. Every button has a Tooltip and an accessible name; disclosures carry `aria-expanded`.

Sources: `docs/superpowers/specs/2026-12-01-ui-feedback-batch-design.md`, `2026-12-11-advancement-feedback-design.md`, `2026-12-11-encounter-run-screen-design.md`, `2026-12-14-feedback-design.md`.

## Rules that stay

Ordinary buttons (`.btn`, `.icon-button`) are blue `--button` (hover `--button-hover`, edge `--button-edge`) with `parchment-light` text; primary and danger stay blood.

WCAG AA 4.5:1 for every text pair — add new pairs to `tests/design-system/contrast.test.ts`. Disclosures are buttons with `aria-expanded`. No search or picker drops a long inline list of options — open a dialog. Print strips the scroll and the colours (`@media print` in `tailwind.css`).

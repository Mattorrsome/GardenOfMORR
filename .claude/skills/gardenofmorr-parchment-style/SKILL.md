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
- **Cards / entry buttons**: `border border-woodcut bg-parchment-light p-4 hover:bg-parchment-mid`, title `font-display uppercase`. Pressed toggles: `aria-pressed`, `bg-ink text-parchment border-l-4 border-l-blood`, plus a non-colour cue (✓, `aria-hidden`).
- **Tables**: header band `table-header-bg`, rules `table-rule`, cells `table-cell-bg` / `table-cell-alt`.
- **Darker sections**: `parchment-mid` / `parchment-shade` (`slab*` are the same family).
- Square corners, no rounded pills on cards, no gradients beyond the h1 bar. Shadows only on overlays (the header dropdown).

## Copy and shared pieces

Capitalise statements, statuses and notifications (`Applied — Human`, `Resolved`); game names take the book's capitalisation; wire values stay lowercase and never reach the screen raw. Every button gets a tooltip: use `features/shared/Tooltip.tsx` (`announce` for text buttons, visual-only for icon buttons and pills) and `features/shared/pickers.tsx` (`PickPills`, `PickSelect`) for pick lists.

## Rules that stay

WCAG AA 4.5:1 for every text pair — add new pairs to `tests/design-system/contrast.test.ts`. Disclosures are buttons with `aria-expanded`. Print strips the scroll and the colours (`@media print` in `tailwind.css`).

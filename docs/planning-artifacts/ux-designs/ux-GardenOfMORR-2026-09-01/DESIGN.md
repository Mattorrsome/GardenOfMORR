---
name: WFRP 2e Toolkit
description: The Warhammer Fantasy Roleplay 2nd Edition page, rebuilt as a screen — parchment ground, red structural headings, small-caps hierarchy, and the book's own black-bar stat block used verbatim.
status: final
sources:
  - ../../../../Sources/Style.md
  - ../../../specs/spec-wfrp2e-toolkit/SPEC.md
  - ../../../specs/spec-wfrp2e-toolkit/frontend.md
updated: 2026-09-01
colors:
  parchment: '#E9DCB7'
  parchment-light: '#F1E6C6'
  parchment-mid: '#EAE1BC'
  parchment-shade: '#D5C9A7'
  ink: '#1C1814'
  ink-muted: '#5A5347'
  ink-faint: '#8A8272'
  blood: '#C6232A'
  blood-hover: '#8E1A20'
  gold: '#F4E253'
  terracotta: '#8D4C34'
  terracotta-light: '#F6875A'
  woodcut: '#371914'
  slab: '#DAD6C8'
  slab-light: '#E7E3D8'
  slab-shade: '#D2CEBD'
  table-header-bg: '#000000'
  table-header-fg: '#FDFDFD'
  table-cell-bg: '#E6E7E8'
  table-cell-alt: '#DDDEDF'
  table-rule: '#252525'
  parchment-dark: '#221C15'
  parchment-light-dark: '#2E2619'
  parchment-mid-dark: '#292117'
  parchment-shade-dark: '#171208'
  ink-dark: '#E5D9BC'
  ink-muted-dark: '#A99B7C'
  ink-faint-dark: '#6E644E'
  blood-dark: '#E4565C'
  blood-hover-dark: '#C6232A'
  gold-dark: '#F4E253'
  terracotta-dark: '#D98A66'
  slab-dark: '#2C2A25'
  slab-light-dark: '#383530'
  slab-shade-dark: '#201E1A'
  table-header-bg-dark: '#E5D9BC'
  table-header-fg-dark: '#1A1610'
  table-cell-bg-dark: '#26241F'
  table-cell-alt-dark: '#2C2A24'
  table-rule-dark: '#4A463D'
typography:
  display:
    fontFamily: 'Cinzel Decorative, Libre Caslon Display, Libre Caslon Text, Georgia, serif'
    fontSize: 'clamp(1.3rem, 4.5vw, 3rem)'
    fontWeight: '700'
    lineHeight: '1.05'
    letterSpacing: '0.01em'
  h2:
    fontFamily: 'Libre Caslon Text, EB Garamond, Georgia, serif'
    fontSize: 'clamp(1.2rem, 0.9rem + 0.9vw, 1.55rem)'
    lineHeight: '1.2'
  h3:
    fontFamily: 'Libre Caslon Text, EB Garamond, Georgia, serif'
    fontSize: '1.1rem'
    lineHeight: '1.2'
  label:
    fontFamily: 'Libre Caslon Text, EB Garamond, Georgia, serif'
    fontSize: '1.3rem'
    lineHeight: '1.2'
  body:
    fontFamily: 'Libre Caslon Text, EB Garamond, Georgia, Times New Roman, serif'
    fontSize: '1rem'
    lineHeight: '1.55'
  small:
    fontFamily: 'Libre Caslon Text, EB Garamond, Georgia, serif'
    fontSize: '0.875rem'
    lineHeight: '1.4'
  micro:
    fontFamily: 'Libre Caslon Text, Georgia, serif'
    fontSize: '0.75rem'
    lineHeight: '1.35'
  ui:
    fontFamily: 'Libre Caslon Text, Georgia, serif'
    fontSize: '0.875rem'
    lineHeight: '1.4'
rounded:
  DEFAULT: '0'
  sm: '0'
  md: '0'
  lg: '0'
  full: '9999px'
spacing:
  '1': '0.25rem'
  '2': '0.5rem'
  '3': '0.75rem'
  '4': '1rem'
  '6': '1.5rem'
  '8': '2rem'
  '12': '3rem'
  measure: '68ch'
  hanging-indent: '1.5rem'
  frame-rule-outer: '3px'
  frame-rule-inner: '1px'
  frame-rule-gap: '3px'
components:
  stat-block:
    headerBackground: '{colors.table-header-bg}'
    headerColor: '{colors.table-header-fg}'
    cellBackground: '{colors.table-cell-bg}'
    cellBackgroundAlt: '{colors.table-cell-alt}'
    gridColor: '{colors.table-rule}'
    gridWidth: '1px'
    radius: '{rounded.DEFAULT}'
    numerics: 'lining-nums tabular-nums'
    absentValue: 'en dash'
  disclosure:
    markerColor: '{colors.blood}'
    marker: 'triangle-down mask, rotated -90deg when closed'
    triggerColor: '{colors.terracotta}'
    triggerColorOpen: '{colors.ink}'
    triggerSize: '0.9rem'
    panelBackground: '{colors.parchment-mid}'
    panelBorderLeft: '{colors.parchment-shade}'
    panelIndent: '0'
    panelSize: '0.75rem'
  callout-rules:
    background: '{colors.slab}'
    borderColor: '{colors.ink-faint}'
    titleColor: '{colors.ink}'
    edge: 'clip-path, deckled'
  callout-flavour:
    background: '{colors.slab}'
    innerShadow: '{colors.slab-shade}'
    borderColor: '{colors.ink-faint}'
    titleColor: '{colors.ink}'
  callout-warning:
    background: '{colors.slab}'
    borderColor: '{colors.blood}'
    titleColor: '{colors.blood}'
  step-row:
    background: '{colors.parchment}'
    backgroundAlt: '{colors.parchment-mid}'
    resolvedMarker: '{colors.ink-muted}'
    unresolvedMarker: '{colors.blood}'
    diceControl: '{colors.terracotta}'
    ruleColor: '{colors.parchment-shade}'
  entry-card:
    background: '{colors.parchment-light}'
    borderColor: '{colors.woodcut}'
    titleType: '{typography.h3}'
    bodyType: '{typography.small}'
    hoverBackground: '{colors.parchment-mid}'
    radius: '{rounded.DEFAULT}'
  button-primary:
    background: '{colors.blood-hover}'
    color: '{colors.parchment-light}'
    borderColor: '{colors.woodcut}'
    radius: '{rounded.DEFAULT}'
  button-secondary:
    background: '{colors.parchment-mid}'
    color: '{colors.ink}'
    borderColor: '{colors.woodcut}'
    radius: '{rounded.DEFAULT}'
  button-destructive:
    background: '{colors.parchment}'
    color: '{colors.blood-hover}'
    borderColor: '{colors.blood-hover}'
  link:
    color: '{colors.terracotta}'
    colorHover: '{colors.blood}'
    underlineOffset: '0.15em'
  focus-ring:
    color: '{colors.blood}'
    width: '2px'
    offset: '2px'
  page-frame:
    ruleColor: '{colors.woodcut}'
    cornerMark: '{colors.terracotta}'
    cornerInset: '{colors.parchment-light}'
    runningHeadBackground: '{colors.parchment-mid}'
---

# WFRP 2e Toolkit — Design Spine

> Visual identity. Behaviour, states and flows live in `EXPERIENCE.md`. Measured palette, typography and component specs are inherited from `Sources/Style.md`, which stays the upstream authority — **when this file and `Style.md` disagree, `Style.md` wins and this file is updated.** Where this file goes beyond `Style.md` — the `disclosure`, `step-row` and `entry-card` components — it is the authority, because those components do not exist in the source book.
>
> This spine wins on conflict with any mock, wireframe, or import.

## Brand & Style

An out-of-print book, made usable. Not a fantasy-themed app and not a virtual tabletop — the *page*, rebuilt so that every name on it answers for itself.

The posture is **reverent to the source, ruthless about its failures.** The book's visual grammar carries over wholesale because a GM already reads it fluently: parchment ground, blood-red structural headings, small-caps hierarchy, and the black-bar stat block reproduced verbatim. Nothing is modernised for its own sake. No rounded corners, no cards floating on the ground, no white surfaces, no gradients standing in for depth.

What does *not* carry over is the book's central failure. Every skill, talent, weapon and spell in a printed stat block is a bare name pointing somewhere else, and a GM's real work is dereferencing them by hand. This design exists to end that. The aesthetic law follows from it:

> **No name is ever a dead end.**

Every name is a control that answers in place. That single rule is why the disclosure component — the one piece of vocabulary the book cannot supply — carries as much design weight as the stat block itself.

The register is a reference book at a table, not a product: quiet, dense, legible under bad light, unbothered by whitespace fashion. Ornament is structural — rules, corner marks, small caps — never decorative.

## Colors

The palette is measured, not chosen: sampled from rendered pages of the source book. Every value traces to `Style.md` §1.1.

**Ground.** `{colors.parchment}` is the page itself, not a decoration. The book contains no white anywhere except reversed table-header text, so **nothing white ever floats on parchment**. `{colors.parchment-light}` raises a panel or marks hover; `{colors.parchment-mid}` carries alternating rows and disclosure panels; `{colors.parchment-shade}` is gutters, insets and disabled state.

**Ink.** `{colors.ink}` is body text, softened from the book's near-black for screen. `{colors.ink-muted}` carries metadata and provenance; `{colors.ink-faint}` is placeholders and minor dividers.

**Blood.** `{colors.blood}` is *structural, never decorative*. In the source it appears only as section headings and horizontal rules. Here it extends to exactly one more thing: genuinely destructive actions. Not a general accent, not a highlight, not a brand splash. `{colors.blood-hover}` is its hover and its destructive fill.

**Gold.** `{colors.gold}` is display-only at ~1.4:1 on parchment. Legal solely as a wordmark carrying a dark text stroke with `paint-order: stroke fill`. Never as text, never as a fill behind text. Its absence from every non-`h1` rule is asserted by test — that exemption is the one place the contrast floor is deliberately broken, so it gets a guard rather than a comment.

**Terracotta.** `{colors.terracotta}` is the interactive colour — links, disclosure triggers, dice controls — lifted from the book's woodcut border linework, the closest thing the source has to "something you act on". `{colors.terracotta-light}` is the focus ring, and the one value that contrasts adequately on parchment *and* slab *and* the grey stat-block cell.

**Data greys.** `{colors.table-header-bg}`, `{colors.table-header-fg}` and `{colors.table-cell-bg}` are the stat block, and they are *not* parchment. The book deliberately breaks its own ground for data, and that break is the strongest "this is data, not prose" signal in the source. Reproducing it is not nostalgia; it is the fastest available cue at a table.

**Dark mode is a separate palette, not an inversion.** Inverted parchment is a muddy olive. The `-dark` tokens preserve token *roles*: aged leather becomes the ground, parchment becomes the ink, the black header bar inverts to parchment. `{colors.gold-dark}` is unchanged, because on a dark ground it finally works as text. Light is the default — the source book has no dark ground anywhere.

Every foreground/background pair meets WCAG AA (4.5:1) in both themes, `{colors.gold}` excepted. Measured against `{colors.parchment}`: ink 12.9:1, ink-muted 6.7:1, blood 6.3:1, terracotta 4.8:1, table header pair 20:1.

## Typography

One family carries almost everything: **Libre Caslon Text** (SIL OFL), a Caslon revival standing in for the book's licensed Adobe Caslon Pro. **Cinzel Decorative** (SIL OFL) carries display wordmarks only. Two families maximum, both self-hosted as subset WOFF2, no third-party font CDN.

**Small caps carry the hierarchy.** This is the book's signature move: every heading level is caps-and-small-caps rather than a weight or family change. Reproduce it via `font-variant-caps: all-small-caps` or the pages stop reading as WFRP.

| Role | Token | Treatment |
|---|---|---|
| Display wordmark | `{typography.display}` | `{colors.gold}` fill, 2px `{colors.woodcut}` stroke, `paint-order: stroke fill`, small caps |
| Section heading | `{typography.h2}` | `{colors.blood}`, small caps, centred between em-dash ornaments |
| Sub-heading | `{typography.h3}` | `{colors.ink}`, small caps |
| Stat-block name, site header | `{typography.label}` | Off the heading scale, so print, PDF, PNG and the header keep their size |
| Body | `{typography.body}` | `{colors.ink}`, left-aligned, capped at `{spacing.measure}` |
| Stat cells, disclosure panels | `{typography.small}` | `lining-nums tabular-nums` in cells |
| Provenance, credits | `{typography.micro}` | `{colors.ink-muted}` |

**Headings run about a quarter smaller than first drawn** (2026-11-15 feedback): at desktop width the title is ~60px, a section heading ~31px, a sub-heading ~22px, each scaling down on narrower screens. `{typography.label}` keeps the old sub-heading size for the stat-block name and the site header; `tests/design-system/type-scale.test.ts` pins all four.

`paint-order: stroke fill` is what makes the gold-with-keyline wordmark work; without it the stroke eats the letterforms from the inside.

**Copy ratios, not point sizes.** The book is a two-column A4 print page; this is a scrolling screen. Body sits at a 16px floor because Caslon's small x-height reads smaller than it measures, and line-height runs looser than the book's ~1.26 because screens need air.

**Single column, left-aligned, capped at `{spacing.measure}` (68ch).** The book's two-column justified setting is an A4 artefact: on a scrolling screen it forces scroll-jumping, and justification without a hyphenation engine produces rivers.

`{typography.ui}` may swap to a neutral sans if Caslon proves too fragile in small chrome. `{typography.body}` may not.

## Layout & Spacing

A 4px base scale, `{spacing.1}` through `{spacing.12}`. Three named tokens carry product-specific structure:

- `{spacing.measure}` — the 68ch prose cap. Stat blocks and tables are exempt; they take their natural width and scroll inside their own container.
- `{spacing.hanging-indent}` — the wrapped-line indent under a bold run-in label that has no list (`Armour Points:`, `Money:`).

**Density is table-forward for data, prose-forward for disclosed text.** A GM comparing six goblins wants rows, not a card grid — tables always. But the text that appears when a name is opened is prose, and takes prose leading and prose measure. The two densities sit inside one another, and that is deliberate: the compact block is what you scan, the opened panel is what you read.

**Any table wider than its container scrolls inside its own `overflow-x: auto`. The page body never scrolls sideways.**

Responsive down to tablet — this gets used at the table, not only at a desk. Below tablet the encounter runner degrades to a single-combatant focus view rather than a squeezed table.

## Elevation & Depth

**There is no shadow language.** The source is printed paper: depth is carried by tonal layering and rules, never by drop shadows or blur.

Three tonal layers, and no more:

1. **Ground** — `{colors.parchment}`. The page.
2. **Raised** — `{colors.parchment-light}`, or `{colors.slab}` for a callout. A panel sitting on the page.
3. **Data** — `{colors.table-cell-bg}` behind a `{colors.table-header-bg}` bar. Not a layer above the page so much as a hole cut through it.

Separation between blocks is a **rule**, not a shadow: 2px `{colors.blood}` for a major section break, 1px `{colors.parchment-shade}` for a minor one. Never both in one view.

The one permitted inner shadow is `{colors.slab-shade}` on the flavour-fiction callout, reproducing the book's stone-slab underside.

## Shapes

**Everything is square.** `{rounded.DEFAULT}` is `0`, and so are `sm`, `md` and `lg` — they exist as scale names only so a component library expecting them resolves to the right answer. The source is set in ruled boxes and woodcut linework; a rounded corner anywhere reads instantly as "web app pasted over a book".

`{rounded.full}` survives for the one legitimate case: a circular count or status pip.

Edges are where the character lives instead:

- **Page frame** — a thin double rule in `{colors.woodcut}` at the content edge (`{spacing.frame-rule-outer}` outer, `{spacing.frame-rule-gap}` gap, `{spacing.frame-rule-inner}` inner), with small `{colors.terracotta}` corner marks carrying a `{colors.parchment-light}` inset. This evokes the book's ornamental border structurally. **No Games Workshop art ships** — the woodcut creatures are not reproduced.
- **Callouts** — a deckled edge via `clip-path` with a handful of irregular vertices, not a raster texture.
- **Texture** — a subtle CSS gradient or one self-authored tileable noise layer at no more than ~4% luminance variance. The book's parchment mottle is low-amplitude; heavy texture reads as a skin.

## Components

### stat-block

The most important component, and the one reused across every surface in the product. Copied from the book directly.

**Anatomy.** A full-width `{colors.table-header-bg}` bar with reversed bold sentence-case text, left-aligned ("Main Profile"), over a row of `{colors.table-cell-bg}` cells with bold caps labels and `tabular-nums` data. Repeated for the Secondary Profile. Below the table, the bold-label list — `Skills:`, `Talents:`, `Special Rules:`, `Armour:`, `Armour Points:`, `Weapons:` — label and entries all at 0.9rem. `Skills:`, `Talents:` and `Special Rules:` sit on their own line with the comma-separated names beneath; `Weapons:` sits on its own line with one weapon per line beneath; `Armour:` and `Armour Points:` run in, content on the label's line. Special Rules names are italic run-ins (`*Mindless:*`, `*Shambling:*`). A row of more than three names gets an `Expand all` / `Collapse all` control carrying the same caret as a disclosure.

**Skills and test totals.** A skill's disclosure (or, without rule text, its inline brackets) reads `Char + bonus = **total**` — `S + 20% = **61%**` — where the bonus is mastery plus every always-on talent and special-rule bonus, one combined number, and the total is a real `<strong>`. A 0% bonus is not printed (`Ag = **37%**`); a penalty reads `−` (`WS − 10% = **17%**`). A conditional bonus never touches the skill: it is a result line in the granting talent's or special rule's own entry — `Concealment (rural): Ag + 20% = **57%**`, `WS (vs Dwarfs) + 5% = **30%**` — and so is an always-on bonus for a skill the creature lacks: a basic skill reads `½ Ag + …` (half the characteristic, rounded up), an advanced one gets no line. A talent with result lines is a disclosure even without rule text. Every number comes from the server (AD-13); the source table is `tools/ingest/parsers/bonus_table.py`.

**Weapons.** Each weapon is its own line, reading `Name → WS 41% (Dmg 1d10+X · Range · Reload)`: a melee weapon shows the WS it attacks on and a missile weapon its BS, both read straight off the profile (`–` where the profile has none). Damage: the book prints only the added part (`SB`, `3`, `SB-2`), and the row always shows the full roll (`1d10+SB`, `1d10+3`). A generic weapon whose stat-block line names the actual item takes that item as its parenthetical — `Hand Weapon (sword etc.)` with note `Sword` reads `Hand Weapon (Sword)`, and with no note reads plain `Hand Weapon` — the catalog's example list never shows. A bare body part (`Claws`, `Horns`) is a natural weapon in its own right, never `Hand Weapon (…)`; a creature's printed damage (`Horns (SB-1 Damage)`) replaces the catalog damage for that creature. A weapon is a disclosure only when it has qualities to show; otherwise it is a plain name with its damage inline.

**An absent characteristic renders as an en dash — never `0`, never blank.** This is a rules detail wearing styling clothes. A Skeleton has `–` for Int/WP/Fel while a Zombie has `0%` BS and `–` Int: "cannot ever test" versus "tests at zero, and always fails". A renderer that coalesces the two silently changes what the game says.

**One component, four contexts** — NPC Maker preview, Character Builder preview, bestiary detail, and the encounter runner's combatant block. The encounter runner reuses the *presentation* only; its state model is its own.

→ [`mockups/key-stat-block.html`](mockups/key-stat-block.html) — compact, partly disclosed, fully disclosed and print, plus the Skeleton/Zombie en-dash pair. This spine wins on conflict.

### disclosure

The component the book cannot supply, and the one carrying the product's reason to exist.

**Anatomy.** Every skill, talent, spell and special-rule name in a stat block (and every weapon with qualities) is an inline trigger in `{colors.terracotta}` at 0.9rem, followed by a `{colors.blood}` triangle caret (`--triangle-down`, the global `.caret` class) pointing right when closed. Activating it opens a `{colors.parchment-mid}` panel *in place*, flush under the name behind a 2px `{colors.parchment-shade}` left border, its text at 0.75rem, pushing subsequent content down. The caret turns to point down and the name recolours to `{colors.ink}`. An open name ends its line, so no list comma follows it. Triggers sit inline in running text, so they take the line's height rather than a 44px box — the WCAG 2.5.8 inline-target exception.

**Closed is the default state. Nothing opens on its own.** The compact block is the reading state; disclosure is the answering state.

**On print and export, every disclosure is forced open regardless of screen state.** A printed compact block is exactly the book being escaped: names, no descriptions, nothing usable as is. Behavioural rules, keyboard operation and announcement live in `EXPERIENCE.md`.

### callout-rules · callout-flavour · callout-warning

Three variants of the book's stone slab, which the source uses for two different purposes under one look. Separated here: **rules aside** (mechanics interrupting prose), **flavour fiction** (in-world quotes, read-aloud text), and **warning** — `{colors.blood}` border, for corruption, insanity and permanent effects. All three take a centred small-caps title and a deckled `clip-path` edge.

### step-row

One row of the NPC Maker's step stack. A step number and label in `{typography.ui}`, the current resolved value, and a `{colors.terracotta}` dice control at the right edge. Rows alternate `{colors.parchment}` / `{colors.parchment-mid}`, separated by a 1px `{colors.parchment-shade}` rule.

An unresolved step marks in `{colors.blood}` ("2 Unresolved"); a resolved one in `{colors.ink-muted}`. Nothing is ever gated or greyed out — every step is live at all times.

### entry-card

One of the four NPC Maker entry paths on the start screen. `{colors.parchment-light}` panel, 1px `{colors.woodcut}` border, square, with a `{typography.h3}` small-caps title and a `{typography.small}` line naming what the path costs you ("9 Steps", "Pick a Template", "Pick a Creature"); card text is capitalised. Hover fills `{colors.parchment-mid}`. Four cards on one ground, no visual hierarchy between them — none is the recommended path.

### button-primary · button-secondary · button-destructive · link · focus-ring

The book has no interactive vocabulary, so these are invention constrained by the measured palette. Since the 2026-11-15 feedback ("some buttons look like buttons, others like links") there is one button look, the **slab**: `.btn` and `.icon-button` in `tailwind.css`. Secondary is the plain slab, `{colors.parchment-mid}` with `{colors.ink}` and a `{colors.woodcut}` border, 44px tall. Primary, for a page's main action, is a `{colors.blood-hover}` fill (`--blood-dark` in `tokens.css`) with parchment text. Destructive, reserved for actual deletion, is a `{colors.blood-hover}` outline that fills on hover. Disabled is a dashed border with faint text, still showing what it does. Links are `{colors.terracotta}`, underlined at `0.15em` offset, going `{colors.blood}` on hover. The focus ring is 2px `{colors.blood}` at 2px offset.

**One look per kind of control.** Pick one of a few is a **pill** (round, `role="radio"` + `aria-checked`, the chosen one blood-filled and emboldened by a text stroke, never a heavier weight, which would widen it and nudge its neighbours): export format, sex, race, career choices; a select serves longer lists. On/off is a **slab with an On state** (`aria-pressed`: `{colors.ink}` fill, a blood left edge and a tick). Open/close is a **caret** with `aria-expanded`. Anything else is a plain slab. Row actions and Back are **icon buttons** (Edit, Export, Delete, Back). `tests/design-system/button-scheme.test.ts` fails any `<button>` outside the scheme; its exemptions are the whole-card targets on the NPC start page and the site header's menu. Every button carries a tooltip; icon buttons are visual-only (no visible label).

## Do's and Don'ts

**Do**

- Treat parchment as the page. Panels are tonal shifts of it, never cards floating on it.
- Break the parchment ground for data. Black bar, grey cells, every time.
- Carry the hierarchy in small caps, not in weight or family.
- Keep red structural — headings, rules, destructive actions, nothing else.
- Render an absent characteristic as an en dash, in the DOM and in the serialised value.
- Define every colour in `tokens.css` and consume it through the Tailwind theme.
- Define the light palette on bare `:root`; redefine under `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`, and again under `:root[data-theme="dark"]` so an explicit toggle wins both ways.
- Let wide tables scroll inside their own container.

**Don't**

- Don't hard-code a hex value in a component. Tailwind's default colour palette is disabled, so an unnamed colour has nowhere to come from — enforced by a build lint, not by review.
- Don't give a colour its only definition inside a media query.
- Don't round a corner. `{rounded.DEFAULT}` is `0` and means it. Pills are the one exception: round is how a pick-one control reads apart from a slab.
- Don't use `{colors.gold}` as text, or as a fill behind text. Wordmark with a stroke, or not at all.
- Don't float white on parchment. There is no white in this system except reversed header text.
- Don't reach for a drop shadow. Depth is tonal layering and rules.
- Don't ship Games Workshop art. The frame is evoked structurally; the reference PDF is neither ingested nor shipped.
- Don't invert the light palette to make the dark one. Preserve roles, not values.
- Don't convey wound or critical state by colour alone — always a number or an icon too.

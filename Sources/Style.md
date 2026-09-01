# WFRP 2e Toolkit — Preliminary Visual Style

**Status:** Preliminary. Derived, not decreed. Revise once real screens exist.

**Derived from:** `WFRP 2nd Edition - Core Rulebook extract.pdf` — 3 pages: Table of Contents (p.2), Chapter I: Introduction (p.9), Chapter XI: The Bestiary (p.231).

**Method:** The PDF has **zero embedded fonts** — every page is a composited raster (51 DCTDecode JPEG layers, Adobe Acrobat 8.0 "Combine Files", XMP CreateDate 2009-06-11). Colours below are **measured**: pages rendered at 1.5x via pdf.js, then dominant-colour histograms run over tight crops. Typefaces are **identified visually** from magnified letterform crops, not read from font metadata — treat font names as high-confidence inference, not fact.

> **Legal note:** Adobe Caslon Pro and the book's display face are licensed commercial fonts; the ornamental woodcut borders and creature art are Games Workshop IP. Every recommendation below uses a free, self-hostable substitute. Do not lift raster art out of the PDF into a shipped product.

---

## 1. Colour Palette

### 1.1 Measured values

| Role | Hex | Where measured |
|---|---|---|
| Parchment, page base | `#E9DCB7` | dominant colour of every text region, all 3 pages (43–52% of pixels) |
| Parchment, highlight mottle | `#EBE4C5` | second-dominant across all pages (10–19%) |
| Parchment, warm mid | `#EAE1BC` | third-dominant (10–14%) |
| Parchment, lightest fleck | `#F1E6C6` | scattered highlights |
| Parchment, shadow / margin | `#D5C9A7` | column gutters, inner margin |
| Ink (body text) | `#060505` — effectively `#000` | glyph cores, p.9 body block |
| Blood red (headings, rules) | `#C6232A` | "What is Roleplaying?" heading, TOC chapter heads, horizontal rules |
| Blood red, shadowed edge | `#B72127` | anti-aliased heading edges |
| Display gold (title fill) | `#F4E253` | "WELCOME!" / "TABLE OF CONTENTS" letter fill (16% of title crop) |
| Display outline | `#020101` | black keyline around gold titles |
| Table header bar | `#000000` | "Main Profile" / "Secondary Profile" bars, p.231 (93% of bar) |
| Table header text | `#FDFDFD` | reversed-out text on the black bar |
| Table cell fill | `#E6E7E8` | stat cells, p.231 — **neutral grey, deliberately not parchment** |
| Table rule / grid | `#252525` | cell dividers |
| Sidebar "stone slab" fill | `#DAD6C8` | "Reading the Dice" / "Save Me a Leg" boxes |
| Sidebar highlight | `#E7E3D8` | slab top-light |
| Sidebar shadow | `#D2CEBD` | slab underside |
| Border ornament, dark | `#8D4C34` | left border strip, woodcut linework |
| Border ornament, bright | `#F6875A` | terracotta fills in border creatures |
| Border ornament, outline | `#371914` | woodcut key lines |

### 1.2 Derived design tokens

```css
:root {
  /* Ground */
  --parchment:        #E9DCB7;  /* page base */
  --parchment-light:  #F1E6C6;  /* raised panels, hover */
  --parchment-mid:    #EAE1BC;  /* alternating rows, subtle fills */
  --parchment-shade:  #D5C9A7;  /* gutters, inset shadow, disabled */

  /* Ink */
  --ink:              #1C1814;  /* body text — softened from pure #000 for screen */
  --ink-muted:        #5A5347;  /* captions, metadata, page numbers */
  --ink-faint:        #8A8272;  /* placeholder, dividers */

  /* Accents */
  --blood:            #C6232A;  /* section headings, rules, destructive actions */
  --blood-dark:       #8E1A20;  /* hover / active on blood */
  --gold:             #F4E253;  /* display titles only — always with a dark stroke */
  --terracotta:       #8D4C34;  /* ornament, secondary accent, links */
  --terracotta-light: #F6875A;  /* ornament fill, badges, focus ring */
  --woodcut:          #371914;  /* ornament keyline, heavy borders */

  /* Surfaces */
  --slab:             #DAD6C8;  /* sidebars, callouts, "stone" panels */
  --slab-light:       #E7E3D8;
  --slab-shade:       #D2CEBD;

  /* Data / tables */
  --table-header-bg:  #000000;
  --table-header-fg:  #FDFDFD;
  --table-cell-bg:    #E6E7E8;
  --table-cell-alt:   #DDDEDF;
  --table-rule:       #252525;
}
```

### 1.3 Rules for use

- **Parchment is the page, not a decoration.** The book contains no white anywhere except reversed table-header text. Do not float a white card on parchment.
- **Grey is not parchment, for data.** The book deliberately breaks the parchment ground for stat blocks: black bar, neutral grey cells. Keep that. It is the strongest single signal that "this is data, not prose", and it is exactly what a stat block on screen needs.
- **Red is structural, never decorative.** In the source, `--blood` appears only as headings and horizontal rules. Reserve it for section headings and genuinely destructive actions.
- **Gold is display-only.** `#F4E253` on parchment is ~1.4:1 contrast — unreadable as text. It works in the book only because every gold letter carries a black keyline plus a red inner shadow. Use it for page or section wordmarks with a text stroke, or not at all.

### 1.4 Contrast check (against `--parchment` `#E9DCB7`)

| Pair | Ratio | Verdict |
|---|---|---|
| `--ink` `#1C1814` | ~12.9:1 | AAA |
| `--blood` `#C6232A` | ~6.3:1 | AA normal text, AAA large |
| `--ink-muted` `#5A5347` | ~6.7:1 | AA |
| `--terracotta` `#8D4C34` | ~4.8:1 | AA normal text |
| `--gold` `#F4E253` | ~1.4:1 | **Fails.** Display only, with stroke |
| `--table-header-fg` on `--table-header-bg` | ~20:1 | AAA |

---

## 2. Typography

### 2.1 What the book actually uses

| Role | Observed | Evidence |
|---|---|---|
| Body text | **Adobe Caslon Pro**, roughly 9.5/12pt, two columns, justified | Old-style serif; visible `Th` ligature; small x-height; bracketed serifs; old-style figures in TOC page refs |
| Body emphasis | Caslon *Italic* for game-term references | "*WFRP* is a roleplaying game"; italic rule names inside Special Rules |
| Body strong | Caslon **Bold** for cross-references and stat-block labels | "**Chapter 9: the Game Master**", "**Skills:**", "**Talents:**" |
| Section heading (H2) | Caslon caps + small caps, red `#C6232A`, flanked by em-dash ornaments | "— What is Roleplaying? —" |
| Sub-heading (H3) | Caslon caps + small caps, black, larger than body | "Skeleton", "Wight", "Zombie" |
| Display title (H1) | Heavy Tuscan/Victorian serif caps + small caps; gold fill, black keyline, dark-red inner shadow | "Welcome!", "Table of Contents" |
| Running head | Caslon caps + small caps, black, centred in the ornamental band | "Chapter XI: The Bestiary" |
| Table header | Caslon Bold, sentence case, white on black, left-aligned | "Main Profile", "Secondary Profile" |
| Table cells | Caslon caps for column labels, lining figures for data | "WS BS S T Ag Int WP Fel" / "40% 35% 45%" |
| Sidebar title | Caslon caps + small caps, black, centred on the slab | "Reading the Dice", "Save Me a Leg" |
| Credits block | Caslon ~6.5pt, justified, full page width | p.2 footer |

**The signature move is small caps.** Every heading level in the book is caps-and-small-caps rather than a weight or family change. Reproduce that or the pages stop reading as WFRP.

### 2.2 Free substitutes to ship

| Role | Substitute | Why |
|---|---|---|
| Body, emphasis, strong | **Libre Caslon Text** (SIL OFL) | A direct Caslon revival, hinted for screen at text sizes. Closest honest match. |
| Headings, running heads, sidebar titles | **Libre Caslon Text** + `font-variant-caps: all-small-caps` | Keeps one family; small caps carry the hierarchy, as in the book. |
| Display titles | **Cinzel Decorative** 700/900, or **Libre Caslon Display** | Cinzel Decorative is heavier and more ornamental — nearer the book's Tuscan display face. |
| Stat blocks, tables, numerics | **Libre Caslon Text** + `font-variant-numeric: lining-nums tabular-nums` | The book uses lining figures in tables and old-style in prose. |
| UI chrome (buttons, inputs, toasts) | **Libre Caslon Text** small, or a neutral sans if legibility fails | Test before committing. Caslon at 12px on a low-DPI display is rough. |

```css
--font-body:    "Libre Caslon Text", "EB Garamond", Georgia, "Times New Roman", serif;
--font-display: "Cinzel Decorative", "Libre Caslon Display", "Libre Caslon Text", Georgia, serif;
--font-ui:      "Libre Caslon Text", Georgia, serif;
```

If Libre Caslon Text proves too fragile in small UI, keep it for prose and stat blocks and swap `--font-ui` to a neutral sans. Two families maximum.

### 2.3 Scale

The book is a two-column A4 print page; the toolkit is a scrolling screen. Do not copy point sizes — copy ratios.

```css
--fs-display: clamp(2.25rem, 5vw, 3.5rem);  /* H1: gold, small caps, tight leading */
--fs-h2:      1.75rem;   /* red, small caps */
--fs-h3:      1.25rem;   /* black, small caps */
--fs-body:    1rem;      /* 16px floor — Caslon's small x-height reads smaller than it measures */
--fs-small:   0.875rem;  /* stat cells, captions */
--fs-micro:   0.75rem;   /* credits, provenance footers */

--lh-display: 1.05;
--lh-heading: 1.2;
--lh-body:    1.55;      /* looser than the book's ~1.26 — screens need air */
--measure:    68ch;      /* single column; the book's two columns are ~48ch each */
```

**Single column on screen.** The book's two-column justified setting exists because of A4 paper; on a screen it forces scroll-jumping. Use one column capped at `--measure`, left-aligned — justified text without a hyphenation engine produces rivers.

---

## 3. Component Styles

### 3.1 Page frame

The ornamental woodcut border (rust `#8D4C34` / `#F6875A` creatures on a rule-bounded band) is GW art and cannot be reproduced. Evoke it structurally:

- Thin double rule in `--woodcut` at the content edge: ~3px outer, 1px inner, 3px gap.
- Corner marks — a small square of `--terracotta` with a `--parchment-light` inset — echoing the chaos-star corner blocks.
- Parchment texture as a **subtle** CSS gradient or one self-authored tileable noise layer, at most ~4% luminance variance. The book's mottle is low-amplitude; heavy texture reads as a cheap skin.
- A running-head band across the top: `--parchment-mid`, bounded by `--woodcut` rules, holding the current section in small caps.

### 3.2 Stat block — the most important component

Copy the book directly. This is the strongest pattern in the source and it already matches the shape of the data.

```
┌────┬────┬────┬────┬────┬─────┬────┬─────┐
│ Main Profile                             │   black bar, white bold, left-aligned
├────┼────┼────┼────┼────┼─────┼────┼─────┤
│ WS │ BS │ S  │ T  │ Ag │ Int │ WP │ Fel │   grey cells, caps labels
│40% │35% │45% │45% │30% │ 25% │35% │ 20% │   grey cells, tabular lining figures
├────┴────┴────┴────┴────┴─────┴────┴─────┤
│ Secondary Profile                        │   black bar
├────┬────┬────┬────┬────┬─────┬────┬─────┤
│ A  │ W  │ SB │ TB │ M  │ Mag │ IP │ FP  │
│ 1  │ 15 │ 4  │ 4  │ 4  │  0  │ 0  │  0  │
└────┴────┴────┴────┴────┴─────┴────┴─────┘
```

- Header bars: `--table-header-bg` / `--table-header-fg`, bold, sentence case, left-aligned, full table width.
- Cells: `--table-cell-bg`, centred, `tabular-nums`, 1px `--table-rule` grid.
- Absent characteristics render as `–` (en dash), never `0` and never blank. The book's distinction is mechanically load-bearing: Skeleton has `–` for Int/WP/Fel, while Zombie has `0%` BS but `–` Int — "cannot ever test" versus "tests at zero".
- Below the table: the label list — `**Skills:**`, `**Talents:**`, `**Special Rules:**`, `**Armour:**`, `**Armour Points:**`, `**Weapons:**` — bold Caslon label with a hanging indent on wrapped lines. Named rules inside Special Rules are italic: "*Mindless:*", "*Shambling:*", "*Wight Blade:*".
- Wide tables scroll inside their own `overflow-x: auto` container. The page body never scrolls sideways.

### 3.3 Sidebar / callout ("stone slab")

The book uses one slab treatment for two different things — flavour fiction and rules asides. Split them:

| Variant | Fill | Border | Title | Use |
|---|---|---|---|---|
| Rules aside | `--slab` `#DAD6C8` | 2px `--ink-faint`, irregular edge | Centred small caps, black | "Reading the Dice" — mechanics interrupting prose |
| Flavour fiction | `--slab` + `--slab-shade` inner shadow | as above | Centred small caps, black | "Save Me a Leg" — in-world quotes, read-aloud text |
| Warning / danger | `--slab` | 2px `--blood` | Centred small caps, `--blood` | Corruption, insanity, permanent consequences |

The book's slab has a torn, deckled edge. A `clip-path` with a handful of irregular vertices gets most of the effect in a few lines; a raster edge texture is not worth the weight.

### 3.4 Headings

```css
h1 {
  font-family: var(--font-display);
  font-size: var(--fs-display);
  line-height: var(--lh-display);
  color: var(--gold);
  -webkit-text-stroke: 2px var(--woodcut);
  paint-order: stroke fill;
  text-shadow: 0 2px 0 var(--blood-dark);
  font-variant-caps: all-small-caps;
  letter-spacing: 0.01em;
}

h2 {
  font-family: var(--font-body);
  font-size: var(--fs-h2);
  color: var(--blood);
  font-variant-caps: all-small-caps;
  text-align: center;
}
h2::before, h2::after { content: "—"; margin: 0 0.5em; }

h3 {
  font-family: var(--font-body);
  font-size: var(--fs-h3);
  color: var(--ink);
  font-variant-caps: all-small-caps;
}
```

`paint-order: stroke fill` is what makes the gold-with-keyline title work; without it the stroke eats the letterforms from the inside.

### 3.5 Rules and dividers

The book separates major blocks with a single hand-drawn red rule (`--blood`, ~2px, slightly irregular, full column width) — see p.2 above the credits. Use a 2px `--blood` rule for major section breaks, a 1px `--parchment-shade` rule for minor ones. Never both in one view.

### 3.6 Links and interactive states

The book has no interactive vocabulary, so this is invention constrained by the measured palette:

- Link: `--terracotta`, underlined, `text-underline-offset: 0.15em`.
- Link hover: `--blood`, thicker underline.
- Primary button: `--blood` fill, `--parchment-light` text, 1px `--woodcut` border.
- Secondary button: `--parchment-mid` fill, `--ink` text, 1px `--woodcut` border.
- Focus ring: 2px `--terracotta-light` at 2px offset — contrasts adequately on both parchment and slab.
- Destructive: `--blood-dark` fill. Reserve for actual deletion.

---

## 4. Dark Mode

The source has no dark mode, and naive inversion destroys it — inverted parchment is a muddy olive. Build a separate "candlelit" palette that keeps the same *roles*.

```css
/* light palette lives on bare :root (§1.2) */

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --parchment:       #221C15;  /* aged leather, not black */
    --parchment-light: #2E2619;
    --parchment-mid:   #292117;
    --parchment-shade: #171208;
    --ink:             #E5D9BC;  /* parchment becomes the ink */
    --ink-muted:       #A99B7C;
    --ink-faint:       #6E644E;
    --blood:           #E4565C;  /* lifted for contrast on dark */
    --blood-dark:      #C6232A;
    --gold:            #F4E253;  /* unchanged — it finally works as text here */
    --terracotta:      #D98A66;
    --slab:            #2C2A25;
    --slab-light:      #383530;
    --slab-shade:      #201E1A;
    --table-header-bg: #E5D9BC;  /* the black bar inverts to parchment */
    --table-header-fg: #1A1610;
    --table-cell-bg:   #26241F;
    --table-cell-alt:  #2C2A24;
    --table-rule:      #4A463D;
  }
}

:root[data-theme="dark"] { /* repeat the block above so an explicit toggle wins both ways */ }
```

Define the light palette on bare `:root`; redefine under `prefers-color-scheme: dark` guarded by `:root:not([data-theme="light"])`; redefine again under `:root[data-theme="dark"]`. Never give a colour its only definition inside a media query.

---

## 5. Carry Over / Drop

**Carry over**
- Parchment ground, red structural headings, small-caps hierarchy.
- The black-bar / grey-cell stat block, verbatim.
- The stone-slab callout for asides and flavour text.
- Bold-label hanging-indent lists (`**Skills:**`, `**Talents:**`, …).
- `–` versus `0` in characteristic cells.

**Drop**
- Two-column justified body. Print-only, and it fights scrolling.
- Ornamental creature borders. GW IP, and heavy raster on every page.
- 6.5pt credits type.
- Gold as anything other than a display wordmark.

---

## 6. Open Questions

1. **Font licensing** — is shipping Libre Caslon Text + Cinzel Decorative (both SIL OFL) acceptable, or should this stay on system serifs?
2. **Texture** — CSS-generated parchment noise, or one self-authored tileable asset? Affects the weight budget.
3. **Density** — is the toolkit prose-forward (book-like) or table-forward (VTT-like)? Table-forward wants tighter spacing than §2.3.
4. **Source-book theming** — `Spec.md` §5.6 filters content by source book. Should NDM / OWB content carry a visual tint, or stay identical to Core?

---

## Appendix: Reproducing the measurements

The PDF renders to images only; no text or font layer exists. To re-derive:

```bash
npm install pdf-to-img          # bundles pdf.js + @napi-rs/canvas, no native build
# render at 1.5x, then run a quantised dominant-colour histogram over crops
```

Sampled regions used above: display title p.9 `[300,95]-[720,150]`; red heading p.9 `[290,412]-[700,438]`; body block p.9 `[110,285]-[420,390]`; slab p.9 `[70,815]-[840,860]`; table header bar p.231 `[455,86]-[795,102]`; table data cells p.231 `[470,130]-[790,145]`; border strip p.2 `[8,150]-[45,700]` — all at 1.5x scale (904x1174 px pages).

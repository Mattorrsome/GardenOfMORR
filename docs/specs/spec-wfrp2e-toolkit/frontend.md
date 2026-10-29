# Frontend — Routes, Screens, and Design Bindings

React 19 + Vite + TypeScript. See `stack.md` for the data layer.

`../../../Sources/Style.md` is the **authority** for measured palette, typography and component specs. This file records only what binds implementation. `Style.md` is preliminary and expected to change once real screens exist; **when the two disagree, `Style.md` wins** and this file gets updated.

**Ratification status.** §5 is split into two tiers, and the tier decides who may change a binding:

| Tier | Bindings | Who may change it |
|---|---|---|
| **Ratified — locked** | en dash versus `0` rendering · no hex outside `tokens.css` · the WCAG AA floor with `--gold` display-only · the stat-block black header bar and neutral grey cells · the print stylesheet as a first-class deliverable · keyboard operation and live-region announcements · no Games Workshop art shipped | A spec update. These are rules or accessibility obligations wearing visual clothing; `Style.md` does not get to move them. |
| **Provisional** | exact token hex values · the small-caps heading treatment · the callout deckled edge · the texture approach · the 68ch measure · the Libre Caslon Text / Cinzel Decorative choice | A `Style.md` revision, once real screens exist. Build against them, expect them to move. |

---

## 1. Routes

```
/                       dashboard — recent characters, quick actions
/npcs/new               NPC maker
/npcs/:id
/characters/new         character builder
/characters/:id
/careers                career viewer (list + graph)
/careers/:slug
/bestiary               stat block browser
/bestiary/:slug
/encounters/:id         encounter runner
/settings               active source books, account
```

## 2. NPC Maker

Four entry paths on one screen: **from scratch** (same flow as a PC), **from a Common NPC template**, **from a bestiary stat block**, **from a creature stat block plus a creature career**. A **vampire toggle** switches the whole flow to the NDM path.

Left pane: the build steps. Right pane: a live, fully enriched stat block preview that is **also exactly what prints and exports**. A "randomise" control at every step, and "randomise all" at the top.

## 3. Encounter Runner

**The GM runs combat; the app tracks it.** A scope decision, not a limitation: no automated turn resolution, no enforced action economy, no rules engine vetoing what the GM decides. The app is a tracker with a very well-informed dice roller attached.

A row per combatant: name, wounds bar, conditions, and quick-roll buttons for each weapon and each trained skill. Clicking an attack rolls WS/BS, reverses the digits for hit location on that creature's table, rolls damage including Ulric's Fury, and shows the result before and after TB + AP — **as a suggestion**. The GM applies it, edits it, or ignores it. **Wounds are directly editable at all times; nothing is computed behind the GM's back.**

When damage **strictly exceeds** a combatant's remaining Wounds the app **offers** a critical roll (full effect, or Sudden Death) and, on a critical, offers the resulting Insanity Point. Offers, not applies. Damage exactly equal to remaining Wounds is **not** a critical - the combatant sits at 0 with nothing offered. Wounds floor at 0, never negative; leftover damage becomes `CriticalValue`, capped 1-10. Once at 0, any further damage exceeds 0 and always crits. See `rules-engine.md` step 6.


**A combatant whose character was deleted is a state, not a crash.** Deletion is never blocked by an open encounter, and nothing is snapshotted, so the reference simply stops resolving. The row survives: wounds, conditions and `criticalValue` live in the encounter document and are untouched by the deletion — only the stat block is gone. Render the row with its state and an unresolved marker, keep wounds directly editable, and let the GM drop it. The quick-roll buttons, which need the stat block, disable with the reason shown rather than failing on click. One dead reference never takes down the encounter.

A running log of everything rolled, with manual entries allowed. Keyboard-first: next turn, roll, apply damage without touching the mouse.

## 4. Career Viewer

A filterable list and a directed graph built from `CareerExit` edges — `/api/careers/graph` returns nodes and edges directly, so the client only lays out. Selecting a career highlights its entries and exits and offers "path from X to Y" (shortest path over the exit edges), which is the question a player actually asks.

---

## 4a. Book selection

`/settings` toggles active source books, and **deselecting every book is honoured, not reinterpreted**. An empty selection returns nothing from every rules endpoint, which is correct and must not be silently upgraded to "all" — that would be the content filter failing open. The API flags an empty selection distinguishably, so every list renders **"No books selected"** with a link back to settings, never the ordinary "no results" empty state. The two look nothing alike on purpose: one is a filter the GM set, the other is a search that found nothing.

Saved characters are exempt from the filter entirely, so an empty selection never blanks or corrupts an existing sheet.

---

## 5. Design system

### Tokens

All colour, type and spacing values are CSS custom properties defined once in `src/WFRP.Web/src/styles/tokens.css` and consumed through the Tailwind theme. **No component may hard-code a hex value.** Tailwind's default palette is disabled for colour so this is enforced by the build rather than by review. Token names and values are `Style.md` §1.2 and §2.2–2.3 verbatim.

Light palette is defined on bare `:root`. The dark palette is redefined under `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`, and again under `:root[data-theme="dark"]` so an explicit toggle wins in both directions. **No colour gets its only definition inside a media query.**

**Default theme is light parchment, not dark.** The source book has no dark ground anywhere, and naive inversion of parchment produces a muddy olive. A separate "candlelit" dark palette (`Style.md` §4) preserves the same token *roles* rather than inverting values. Both themes ship; light is the default.

### Bindings that are not negotiable

- **Stat blocks copy the book verbatim.** Black header bar (`--table-header-bg`) with reversed bold text, neutral grey cells (`--table-cell-bg` `#E6E7E8`) — *not* parchment. The book deliberately breaks its own ground for data, and that break is the strongest "this is data, not prose" signal in the source. `tabular-nums` on every numeric cell.
- **`–` versus `0` is load-bearing, not cosmetic.** An absent characteristic renders as an en dash, never `0` and never blank. Skeleton has `–` for Int/WP/Fel while Zombie has `0%` BS but `–` Int: "cannot ever test" versus "tests at zero". The data model carries this as a nullable value, not a zero default, and the renderer must not coalesce it.
- **Small caps carry the heading hierarchy.** Every heading level in the book is caps-and-small-caps rather than a weight or family change (`font-variant-caps: all-small-caps`). H2 is `--blood` and centred between em-dash ornaments; H3 is `--ink`.
- **Red is structural.** `--blood` `#C6232A` appears only as section headings, horizontal rules, and destructive actions. Not a general accent.
- **Gold is display-only.** `--gold` `#F4E253` is ~1.4:1 on parchment. Legal only as a wordmark with `-webkit-text-stroke` plus `paint-order: stroke fill`. Never as text, never as a fill behind text.
- **Single column, left-aligned, capped at `--measure` (68ch).** The book's two-column justified setting is an A4 artefact; on a scrolling screen it forces scroll-jumping, and justification without a hyphenation engine produces rivers.
- **Bold-label hanging indent** for the `**Skills:** / **Talents:** / **Special Rules:** / **Armour:** / **Armour Points:** / **Weapons:**` list under every stat block, with italic run-in names inside Special Rules (`*Mindless:*`, `*Shambling:*`). This is the book's grammar and the parser already produces it.

### Fonts

Body, headings and stat blocks: **Libre Caslon Text** (SIL OFL) — a Caslon revival standing in for the book's Adobe Caslon Pro, which is licensed and cannot ship. Display wordmarks: **Cinzel Decorative** (SIL OFL). Both self-hosted as subset WOFF2, **no third-party font CDN**. Two families maximum. If Caslon proves too fragile in small UI chrome, `--font-ui` may swap to a neutral sans; `--font-body` may not.

### Callouts

Three variants of the book's "stone slab" (`--slab` `#DAD6C8`), which the source uses for two different purposes under one look — the app separates them: **rules aside** (mechanics interrupting prose), **flavour fiction** (in-world quotes, read-aloud text), and **warning** (`--blood` border — corruption, insanity, permanent effects). Deckled edge via `clip-path`, not a raster texture.

### Density, print, responsive

- **Density:** tables over cards. A GM comparing six goblins wants rows, not a card grid.
- **Print stylesheet is a first-class deliverable.** GMs print stat blocks. `@media print` gives clean black-on-white — parchment and slab fills drop out, the stat-block black bar becomes a 1px rule with black-on-white text — no chrome, and a page break **between** stat blocks. **Every disclosure is forced open on print and export**, regardless of screen state: a printed compact block is exactly the book being escaped. A fully expanded NPC runs two to three sheets, which is accepted because printing is a prep-time activity, not a mid-session one. `EXPERIENCE.md` owns the behaviour.
- **Responsive down to tablet** — this gets used at the table, not only at a desk. Below tablet, the encounter runner degrades to a **single-combatant focus view** rather than a squeezed table. Any table wider than its container scrolls inside its own `overflow-x: auto`; the page body never scrolls sideways.
- **Texture** is a subtle CSS gradient or one self-authored tileable noise layer at no more than ~4% luminance variance. The book's parchment mottle is low-amplitude; heavy texture reads as a skin. The ornamental woodcut borders are **not** reproduced (GW IP) — the frame is evoked structurally with `--woodcut` double rules and `--terracotta` corner marks.

### Accessibility floor

- Wound and critical state **never** conveyed by colour alone — always a number or an icon too.
- Every roll result announced to screen readers via a **live region**.
- **Full keyboard operation** of the encounter runner.
- Every foreground/background token pair meets **WCAG AA (4.5:1)**. Measured against `--parchment`: `--ink` 12.9:1, `--ink-muted` 6.7:1, `--blood` 6.3:1, `--terracotta` 4.8:1, table header pair 20:1. `--gold` fails at 1.4:1 and is therefore display-only.
- Focus ring: 2px `--terracotta-light` at 2px offset — the one value that contrasts adequately on parchment *and* slab *and* the grey stat-block cell.

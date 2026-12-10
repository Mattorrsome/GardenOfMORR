# Exports: compact card, description ticks, character-sheet PDF (2026-12-10)

Source: `2026-12-10_Feedback.md`, "Export" section. Reference project: `C:\Projects\Dragonbane`
(export menu, `character-card`, `character/pdf/sheet-fields.ts`, `scripts/calibrate-sheet.mjs`).
Mockups: `.superpowers/brainstorm/1808-1796902871/content/` (`compact-card.html` option B,
`export-dialog.html`, `sheet-fill-v3.html`).

## Intent

Exports should be usable at the table without hand edits: a short image card to paste into notes or
a VTT, text/Markdown that match it, and a PDF that is the real WFRP2e character sheet filled in,
ready to print. The compact card is also the future encounter profile (encounter work is a later,
separate design).

## Goals

### 1. Compact card (image export) — layout B

A `compact` variant of the existing `StatBlock` (AD-12: one component, no second renderer). Order:

1. Name (display font, blood), identity line in italics: `Race, Career (ex-Previous Career), Sex`.
   Bestiary/NPC entries without a career show what they have.
2. Profile table, two header rows: `WS BS S T Ag Int WP Fel` / `A W SB TB M Mag IP FP`. **Values
   not bold.**
3. Prose rows, each `Label:` bold then values, only when non-empty: Skills (`Name **total**`, comma
   separated, never a description), Talents, Special Rules (bestiary), Weapons, Armour, Spells,
   Insanities, Injuries, Trappings, Money.
   Special Rules: always full text (no tick). Spells: `Name (CN n)`; description under a tick.
   Insanities, Injuries, Trappings: names only (trappings with count), never described.
4. Talents, Weapons and Spells: with their description tick on, one entry per line with the description
   under it (small, muted); off, one comma-joined line.
5. Weapon entry: `Name (WS **41**, Dmg **4**[, range, reload])`, qualities after (`; Impact`), and
   with the tick on, each quality's description under the weapon.
6. Armour: piece names, then `Head n · Arms n · Body n · Legs n`.

The PNG export screenshots this variant. Existing print routes keep serving `export.png`; the
`StatBlock` interactive layout is unchanged.

### 2. Export dialog

- Formats: Image (PNG), Markdown, Plain text, and **PDF (character sheet) for saved PCs only**. NPC
  saved documents and bestiary entries: no PDF.
- Fieldset "Include descriptions": `Talents`, `Weapon qualities`, `Spells` (Spells shown only
  when the entry has spells). Remembered between exports
  (per browser; storage blocked -> dialog-only). Hidden while PDF is selected (the PDF follows the
  sheet, decided).
- The bestiary `Skills` option goes: **skills are never described** in any export.
- "Open print view" link removed (`printHref` prop and its uses). The `/print` routes stay: the
  PNG renderer uses them.
- Copy/Download behaviour unchanged (PDF download only).

### 3. Markdown and plain text

Same content and order as the compact card (Goal 1), with the same two description options, for
characters, NPCs and bestiary. Markdown bolds what the card bolds (skill totals, weapon WS/BS and
Dmg); profile values plain. Plain text cannot bold.

### 4. Character-sheet PDF

`GET /api/characters/{id}/export.pdf` (PC only) returns `Sources/MI_WFRPCharSheet133.pdf` (US
Letter, 612×792 pt, flat, no form fields) with the character written on it in a handwriting font
(Caveat, OFL, bundled), navy ink.

- **Pages:** page 1 and 2 always; page 3 (Spell Grimoire) only when the character has spells; page
  4 (Personality/Background) never.
- **Page 1:** Name, Race, Career Path (history in order, `→` joined), Experience (total, spent,
  unspent). Gender from `sex`. Age, birthplace, height, etc. are not stored: left blank. Profile
  table: Starting (base), Advance (career advance scheme of the current career, `+n`/`—`), Current
  (current values); the small advance boxes under each column ticked for advances taken **in the
  current career only**; advances beyond the boxes go unticked. Talents
  table: name and short description (the sheet has the column; not tied to the dialog tick).
  Skills: Taken tick, Total %, +10/+20 ticks from mastery, Related Talents; skills not printed on
  the sheet (specialisations, Speak Language, Academic Knowledge…) written into the blank rows of
  the matching basic/advanced block with their characteristic.
- **Page 2:** Trappings (item, location blank, enc), Total Enc and Max Enc Capacity; Weapons (name,
  group, damage, range, reload, quality names only); Armour table (type, locations, enc, AP) and
  armour points per location on the figure (head, both arms, body, both legs); Dodge Blow; Movement
  row; Wounds (current/max); Combat Scores (WS BS Ag / SB TB FP); Money (gc, s, p).
- **Page 3:** spell name, casting number, casting time, ingredients, description. Henchmen blank.
- Positions: take them from the sheet's own vector geometry (label words and box/line rects, e.g.
  PyMuPDF `get_text('words')` / `get_drawings()`), not by eye. `sheet-fill-v4.html` holds the
  measured set the user reviewed (talent rows from y 517 step 13.5, name col 27–126, description
  col 126–292; weapon column centres group 171, damage 224, range 254, reload 281; armour-point,
  dodge-blow, movement, max/total enc and combat-score boxes at their rect centres).
- Wounds: total only, written at the top-left of the Wounds box (mockup v7: x 318, y 554). Range and reload in a smaller font. Long text (talent names, skill names
  like Speak Language) shrinks to fit its column; talent descriptions wrap onto the following
  row(s) inside the description column, never past it.

## Non-goals

- Encounter profile using the compact card (later encounter design).
- Advancement feedback items (dialogs, steppers) — separate design.
- Personal details not in the document (age, height, eyes…); no new document fields.
- PDF for NPCs or bestiary entries.

## Anti-goals

- No second stat-block implementation (AD-12).
- No rule math in the PDF writer, the card or the client (AD-13): every number comes from
  `WFRP.Rules` through the existing projections. If a value the sheet needs (movement row
  multiples, encumbrance totals/capacity) has no `WFRP.Rules` function yet, add it there.
- No client-side PDF generation.
- No raw colours outside `tokens.css`; no AXE regressions in the dialog.

## Approaches (PDF)

1. **Server stamps text onto the original sheet with PDFsharp (MIT NuGet). Chosen.** Loads the
   sheet, keeps pages 1–2 (+3), draws text at point positions from one field map
   (`SheetFields.cs`), embeds Caveat via a font resolver (Render is Linux; no system fonts).
   Vector sheet, small file, positions testable by reading text back out in xUnit. A calibration
   command draws a labelled 10-pt grid plus every field box with sample text, like Dragonbane's
   `calibrate-sheet.mjs`.
2. Playwright over a print route with the sheet as PNG backgrounds. Rejected: raster sheet (blurry
   or several MB of images), CSS positioning harder to test.
3. Client pdf-lib (Dragonbane's way). Rejected: exports are server-side (AD-12/13).

Approach 1 replaces the current Playwright `export.pdf` path for characters; `IPdfRenderer` and
the PDF half of `PdfRenderer` go if nothing else uses them. The Playwright image path stays.

## Decided with the user

- Card layout B; profile values not bold.
- PDF follows the sheet's layout; the description ticks do not apply to it.
- Drop page 3 when no spells; always drop page 4.
- Special Rules always full text; Spells name + CN with description under a tick; Insanities,
  Injuries, Trappings names only.
- Profile advance boxes: current career only; overflow unticked.
- Long names (Speak Language, Specialist Weapon Group …) shrink to fit their box (mockup v6:
  ~6 pt and ~5.5 pt).
- Approach 1 (PDFsharp).

## My calls (correct if wrong)

- Compact card is a `StatBlock` variant, not a new component (AD-12).
- Description ticks remembered per browser, hidden when PDF is selected.
- Spell descriptions get their own third tick (`Spells`) rather than riding on `Talents`.
- Handwriting font Caveat, navy ink.
- Sheet asset copied to `src/WFRP.Api/Export/Sheet/` (the `Sources/` folder is not deployed).
- Skills not on the printed sheet go into the blank rows of their block; if there are more than
  the blank rows hold, the rest are dropped and the export logs a warning (no overflow page).
- Talents beyond the table's rows: same rule.
- Weapon `WS`/`BS` value is the plain characteristic, exactly as `StatBlock`'s `WeaponRows` shows
  today (no craftsmanship/specialist adjustment; no new rule function).
- Talent "short description" on the sheet is the seed `description` (already shortened
  2026-12-09), shrink-to-fit then truncate; no new seed field.
- Identity line names only the immediately previous career (`ex-…`); the PDF's Career Path has the
  full history.

## Left to the builder

- Exact field coordinates (calibrate against the grid), font sizes per box, text fitting (shrink to
  fit before truncating).
- Where the `compact` variant's prop lives and how the PNG route selects it.
- Which existing projection(s) feed the PDF (`CharacterStatBlockDto`, `ProfileTable`, document
  fields) and any small DTO additions needed.

## Done when

`dotnet test`, Vitest, AXE and the build pass; a sample PDF for a caster and a non-caster has been
looked at against the sheet; `AGENTS.md`/spine notes updated where the PDF path changes.

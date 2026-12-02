# UX audit batch 6 — navigation and data (SH4, SH6, BL2) (2026-12-02)

Web + seed data. Audit findings SH4, SH6, BL2 (all Low). L2 (drop the ✎ icon) is **out**: the
user keeps the icon, and icons are never removed unless the user names that removal.

## Intent

Move between sections in one click on a desktop, read book names instead of codes, and stop the
bestiary's Faction column repeating Kind or carrying import slips.

## Decisions (user)

### BL2 — hand edits to `data/seed/stat_block.seed.json` (never re-ingest from `Sources/`)

- `faction` "Common, Animal" → "Common" (13 entries); "Common, NPC" → "Common" (11 entries).
- "Monsters" → "Monster" (1 entry); "Beastman, Chaos" → "Beastmen, Chaos" (1 entry).
- Delete the core-book entry `slug: "destrier"` (kind Animal, sourceBook WFRPCore). Keep the Old
  World Bestiary entry `slug: "destriers"` (kind Mount). No seed/code references `destrier`; a saved
  NPC/encounter that used it shows as unresolved (existing handled state).
- Remove the leaked heading "Secondary Profile" from the 12 descriptions that carry it: strip a
  trailing "\n\nSecondary Profile"; the 2 descriptions that are exactly "Secondary Profile" become
  `null`.
- Rebuild `rules.sqlite` from the seed with the normal build step (`tools/build-rulesdb`), and keep the
  seed valid against `tools/contracts` schemas.

### SH4 — desktop navigation (`features/shared/SiteHeader.tsx`)

- From `lg` up, the six `NAV_LINKS` render inline in the header band beside the wordmark; the current
  section's link carries `aria-current="page"` and an underline (not colour alone).
- Below `lg`, unchanged: ☰ menu with the links. The ☰ button stays at every width because it also
  holds sign in / sign out (desktop menu then lists only the account items — builder's call whether
  the links are also repeated there).
- Keyboard order and the existing menu behaviour (Escape, focus-out close) unchanged.

### SH6 — book names (`features/shared/BookCode.tsx`, list Book columns)

- Show the book's title (from `/api/books`, as Settings does) instead of the code; falls back to the
  code until the list loads. The Book column stays hidden on phones as today.

## Approaches

- Each item has one sensible way; considered and dropped: a separate desktop nav component (the
  header already owns the links), a client-side book-name map (the API already serves titles).

## Constraints

AXE-clean, WCAG AA (current page never colour-only); every button in a `Tooltip`; `control-h`
sizing; no hex outside `tokens.css`; seed edits by hand only; tests updated for changed seed values
(API/rules tests referencing `destrier`, "Common, Animal", descriptions).

## Left to the builder

Exact header layout at `lg`; whether to rename `BookCode` (e.g. `BookName`); test shapes.

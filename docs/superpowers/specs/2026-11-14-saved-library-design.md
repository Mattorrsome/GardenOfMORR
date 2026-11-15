# Saved library — list, open, edit and export saved PCs and NPCs (2026-11-13 feedback, part 2 of 4)

Source: `2026-11-13_Feedback.md` ("where saved npc stored? how view?"; "character should be saveable
and loadable. options to create, load and edit characters. as well as export as image, pdf, markdown
text and plain text"). Part 1 (consistency polish) is merged. Part 3 (advancement + saved-page
restyle) and part 4 (EU accessibility audit) follow, each with its own spec.

## Intent

Saved PCs and NPCs already live in Postgres (`Characters` table, one row per document, owner-scoped),
but no page lists them: the only way back to one is its URL, and the PC page cannot re-edit what was
built. The user wants a library: see what's saved, open it, change it, delete it, start a new one, and
export it in four formats — for a handful of characters per campaign.

## Decided by the user

- **Scale: a handful per campaign.** Search only; no grouping, tags or campaigns.
- **Edit a saved PC = re-pick / re-roll creation steps, plus add advancement and careers.** The
  creation-step part is this spec; advancement and careers are part 3.
- **Changes that invalidate later choices show "Choice Invalid due to Changes"** for the user to fix
  (same pattern as creation steps today) — never silently kept or dropped. Applies to advances once
  part 3 exists.
- **PC/NPC kind becomes a real column** on `Characters` (approach 2 below), not a JSON-only marker.
- NPC and PC builders stay separate (part 1 decision).

## Current state (survey, 2026-11-14)

- Entity `src/WFRP.Api/Data/CharacterDocument.cs:12-23`: `Id, OwnerId, SchemaVersion, Name, Document
  (jsonb), CreatedUtc, UpdatedUtc, Version (xmin)`. Kind lives only in the JSON (`document.kind`,
  `"pc"|"npc"`, required by `data/schema/character.v3.schema.json:44-50`).
- `GET /api/characters` (`Endpoints/Characters/CharacterEndpoints.cs:158-183`): all rows of the caller,
  full documents, ordered by name, no parameters. One unreadable row fails the whole list (409/400).
  Used by `features/encounters/AddCombatantPanel.tsx` (name + Add).
- PUT/DELETE are owner-scoped; `If-Match` (xmin) is optional — absent = last write wins
  (`Endpoints/DocumentGuards.cs:30-52`).
- NPC builder (`/npcs/:id`) reopens the full step wizard and PUTs with If-Match. PC page
  (`/characters/:id`) post-save shows only `AdvancementPanel` + preview; the PC wizard is pre-save only
  and only POSTs. Neither page checks `kind`: `/characters/:id` opens an NPC in advancement mode;
  `/npcs/:id` re-saves a PC as `kind: "npc"`.
- Exports: `/api/characters/{id}/export.md` (`CharacterMarkdownWriter`), `export.pdf` (Playwright on
  `/characters/{id}/print`, `Export/PdfRenderer.cs`), `statblock`. Buttons only on the PC post-save page,
  as links. Bestiary already has `features/bestiary/ExportDialog.tsx` (Markdown + PNG, copy + download)
  and a server PNG screenshot path (`PdfRenderer.cs:90-109`). No plain-text writer exists.
- Nav (`features/shared/SiteHeader.tsx:10-17`): "New NPC" → `/npcs/new`, "New Character" →
  `/characters/new`. No `/npcs` or `/characters` list routes (`App.tsx:116-120`).
- Migrations: EF Core migrations in `src/WFRP.Api/Migrations`, run as an explicit deploy step, never on
  startup (AD-15); `docs/runbook-deploy.md` "expand, then contract".

## Goals

1. **Kind column.** `CharacterDocument.Kind` (`"pc"` | `"npc"`), written by the API from
   `document.kind` on every POST/PUT. Expand-phase migration: add the column nullable, backfill existing
   rows from `Document->>'kind'` in the same migration. A later contract migration (not in this spec)
   makes it NOT NULL.
2. **List endpoint filter.** `GET /api/characters?kind=pc|npc` filters on the column; no `kind` keeps
   today's behaviour (all rows — AddCombatantPanel). Unknown kind value → 400 envelope (AD-3). Rows with
   a null Kind (written by an older image during a deploy window) are matched by falling back to the
   JSON kind, so nothing disappears before the contract step.
3. **List pages `/npcs` and `/characters`.** Heading, a New button (→ `/npcs/new` / `/characters/new`),
   a search box (name, client-side), and one row per saved character: name (link to open), race and
   current career as display text, last edited date, and row actions Open, Export, Delete. Delete asks for
   confirmation, sends If-Match, and handles 409 (`ConflictBanner`) and 404 (row already gone → drop it).
   Empty state: one line + the New button. Same parchment styles as `EncounterList.tsx` / list pages;
   every button has a tooltip (part 1 rule); capitalised text (part 1 rule).
4. **Navigation.** Menu entries become "NPCs" → `/npcs` and "Characters" → `/characters` (breadcrumb
   section names follow). `/npcs/new` and `/characters/new` stay as routes, reached from the lists' New
   buttons.
5. **Open the right kind.** `/characters/:id` loading an NPC document redirects (replace) to
   `/npcs/:id`, and `/npcs/:id` loading a PC redirects to `/characters/:id`. A PC can never be re-saved
   as an NPC by the NPC page or vice versa.
6. **Edit a saved PC's creation steps.** `/characters/:id` shows the same nine-step PC builder used at
   creation, rehydrated from the saved document (sex, race, characteristics, wounds/fate, random talents,
   career, career choices, free advance), with a Save that PUTs with If-Match (409 → `ConflictBanner`,
   same as the NPC page). Re-roll / re-pick behave exactly as before save (server `/api/characters/generate`,
   stale rows show "Choice Invalid due to Changes"). The existing `AdvancementPanel` stays on the page
   below the steps until part 3 replaces it. Editing is limited by goal 7.
7. **Creation steps lock once advancement starts (user decision, option 1 after the builder check).**
   The saved document cannot tell creation picks from later purchases (a bought skill and a career-choice
   skill both carry `source: "career:<slug>"`; characteristic advances are one total; `SetSkillMastery` /
   `AddOrIncrementTalent` rewrite sources). So:
   - While the PC has **no** post-creation purchase — `xp.spent == 0` and `careerHistory` has exactly one
     entry and nothing was bought through `POST /{id}/advance` — every creation step can be re-rolled /
     re-picked and saved (PUT replaces the creation-built document, keeping `name`, `xp.total`, and any
     notes).
   - Once any purchase or career entry exists, the nine steps render read-only (values shown, no Pick /
     Randomise controls, a one-line note: "Creation steps are locked once advancement has started.") and
     only the advancement panel changes the character.
   - Part 3 adds a creation snapshot + advance log to the document, after which creation steps reopen
     after advances and anything that no longer fits shows "Choice Invalid due to Changes" (user decision).
   - NPCs are unaffected: the NPC builder already re-edits and has no purchase flow.

## Calls made after the builder check (mine — check these)

- **Wounds / Fate re-roll** on a saved, still-editable PC resets current wounds and fate in `state` to
  the new values.
- **Books:** re-rolls use the user's current book settings; Save rewrites the document's `books` to the
  enabled set, exactly as at creation.
- **Unreadable rows:** the `kind`-filtered list call skips a row that is from a newer schema version or
  fails migration and returns it flagged (id, name, a reason) so the list shows "Can't open — saved by a
  newer version" (or "Can't open — this save couldn't be read" when migration failed); the unfiltered
  call (AddCombatantPanel) keeps today's behaviour.
- **Steps vs advancement panel on one page:** advancement controls are disabled while the steps have
  unsaved changes; after any purchase the page refetches so the step form's If-Match version is current.
- **Draft-only fields** (`characteristicRolls`, `rolledCareerSlug` / "Restore roll", pending Shallya's
  Mercy offer) are not in the document and are not restored on reopen — same as NPCs today.
8. **Four exports, one dialog.** `features/bestiary/ExportDialog.tsx` is generalised into a shared
   component (`features/shared/`) used by the bestiary, both list pages (row Export) and both character
   pages. Character formats:
   - Markdown — existing `export.md`.
   - Plain text — new `GET /api/characters/{id}/export.txt` (`text/plain`), generated server-side from
     the same content as the Markdown writer with markup removed (headings as plain lines, no `**`,
     `_`, table pipes rendered as aligned text or "Label: value" lines).
   - PDF — existing `export.pdf`.
   - Image — new `GET /api/characters/{id}/export.png`, a Playwright screenshot of the existing
     `/characters/{id}/print` view (AD-12: the one stat block), via the same renderer path as the
     bestiary PNG; same 503 `pdf_unavailable`-style refusal on renderer failure.
   Copy (where the format is text or an image the clipboard accepts) and Download, filename from
   Content-Disposition, as the bestiary dialog does today. All four work for NPCs too (id-based).
9. **Export from the character pages.** Both `/characters/:id` and `/npcs/:id` show an Export button
   (opens the dialog) once saved; the old link row on the PC page goes.

## Non-goals

- Grouping, tags, campaigns, sorting options, pagination (handful scale).
- Sharing between users, public characters, roles — characters stay strictly per-owner.
- Advancement UI, career path, finishing careers, Starting/Advance/Current table (part 3).
- Converting an NPC to a PC or back.
- Bulk delete / bulk export; import.
- The contract migration that makes `Kind` NOT NULL (next release).

## Anti-goals

- A second stat-block layout for the image (AD-12: screenshot the existing print view).
- Client-side PNG generation or any new npm/NuGet dependency.
- Migrations run on app startup (AD-15).
- A PC Save that silently drops advances or other data the builder doesn't show.

## Constraints

- AD-1/AD-3/AD-12/AD-13/AD-15 (spine); owner scoping on every query; If-Match on edits and deletes from
  these new pages.
- Expand/contract migrations (runbook); the old image must keep working against the new schema.
- WCAG AA, axe-clean; every button has a tooltip; capitalised display text; no colour literals outside
  `tokens.css`.
- TDD; API tests and web tests run separately (never concurrently).

## Approaches

- **Chosen (user): Kind column + server-side filter, server exports, shared dialog.** Proper column,
  filled by a backfilling expand migration; exports reuse the bestiary's server PNG path and a new
  plain-text writer.
- Considered: filter on the JSON kind in the existing endpoint without a column — no migration, fine at
  this scale; the user preferred a real column.
- Rejected: client-side filtering/exporting — client PNG needs a new library; splits export logic from
  the server writers.

## Left to the builder

- Exact list row layout and how race/career display text is derived from the document (display mapping
  only — race label, career name already in the document).
- Plain-text formatting details beyond "no markup, readable in a plain editor".
- Whether the list endpoint gains a lighter summary shape or keeps returning full documents (handful
  scale — either is fine; must not break AddCombatantPanel).
- Image size/viewport for the PNG (match the bestiary PNG unless it clips the character print view).
- Grouping into plan tasks.

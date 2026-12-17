# Saved Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/npcs` and `/characters` list pages to open, edit, delete and export saved PCs/NPCs; a real `Kind` column; PC creation steps re-editable until advancement starts; Markdown, plain-text, PDF and PNG exports from one shared dialog.

**Architecture:** API adds a `Kind` column (expand migration + backfill), a `?kind=` summary list, `export.txt` and `export.png` beside the existing exports. Web adds two list pages over one shared list component, generalises the bestiary ExportDialog, and reopens a saved PC in its step builder (PUT + If-Match) with a creation lock once advancement has started.

**Tech Stack:** ASP.NET Core 10 Minimal APIs, EF Core 10 + Npgsql (jsonb), Playwright .NET; React 19, TanStack Query, Zod, Tailwind 4; xUnit, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-11-14-saved-library-design.md`

## Global Constraints

- Owner-scoped every query; edits/deletes from new pages send `If-Match` (row `Version`).
- AD-15 + runbook "expand, then contract": the migration only adds a nullable column and backfills; never runs on startup; the old image must keep working.
- AD-12: the PNG is a screenshot of the existing `/characters/{id}/print` view; AD-13: client computes no rule values; AD-3: refusals are `ErrorEnvelope` 400s.
- Part 1 rules: every button has a tooltip (`expectEveryButtonHasTooltip`), capitalised display text, `Choice Invalid due to Changes` for stale steps.
- WCAG AA, axe-clean; no colour literals outside `tokens.css`; no new npm/NuGet dependency; never regenerate `data/seed/*.seed.json`.
- Lock note copy, exactly: `Creation steps are locked once advancement has started.`
- Unreadable-row copy, exactly: `Can't open — saved by a newer version`
- Web tests per directory (`cd src/WFRP.Web && npx vitest run <dir>`); API `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~<Class>"` with the Testing API stopped; never run both at once.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A saved PC with any XP spent reopens with every creation step read-only and no Pick/Randomise controls — test in Task 8.
2. A row saved by a newer schema version doesn't break `/characters`; it shows `Can't open — saved by a newer version` — tests in Task 2 and Task 6.
3. Deleting a row that changed elsewhere (409) shows the conflict banner and keeps the row; a 404 drops the row — test in Task 6.
4. An NPC id opened at `/characters/:id` (and a PC at `/npcs/:id`) redirects to the right page without saving anything — test in Task 7.
5. PNG renderer failure → the dialog shows the server's message, the page keeps working — tests in Task 4 and Task 5.

---

### Task 1: `Kind` column, migration, written on POST/PUT

**Files:**
- Modify: `src/WFRP.Api/Data/CharacterDocument.cs`, `src/WFRP.Api/Data/AppDbContext.cs` (index `(OwnerId, Kind)`), `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` (POST ~:105-135, PUT ~:185-224)
- Create: `src/WFRP.Api/Migrations/<timestamp>_CharacterKind.cs` via `dotnet ef migrations add CharacterKind --project src/WFRP.Api`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs`

**Interfaces:**
- Produces: `CharacterDocument.Kind : string?` (`"pc"` | `"npc"`), set from `document.kind` on every POST and PUT. Migration `Up`: add nullable `Kind` text column, then `UPDATE "Characters" SET "Kind" = "Document"->>'kind' WHERE "Kind" IS NULL;`. `Down`: drop column.

- [x] **Step 1: Failing tests:** `Post_StoresKindFromDocument` (POST a pc doc → row `Kind == "pc"` read via `AppDbContext`); `Put_UpdatesKind` (PUT the doc with kind npc → row `Kind == "npc"`).
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterEndpointsTests"` — FAIL (no property).
- [x] **Step 3: Implement** property, mapping, migration (hand-add the backfill SQL), writes.
- [x] **Step 4: Run** same + `FullyQualifiedName~DocumentGuardsTests` — PASS.
- [x] **Step 5: Commit** `feat(api): Kind column on Characters (expand migration + backfill)`

### Task 2: `GET /api/characters?kind=` summary list

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` (GET `/` ~:158-183)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs`

**Interfaces:**
- Consumes: `CharacterDocument.Kind` (Task 1).
- Produces: with `?kind=pc|npc` → 200 `List<CharacterSummaryDto>`, ordered by name:
  `public record CharacterSummaryDto(Guid Id, string Name, string Kind, string? Race, string? CareerName, DateTime UpdatedUtc, uint Version, string? Unreadable);`
  `Race` = `document.race` slug; `CareerName` = name of the last `careerHistory[].careerSlug` (looked up in `RulesDbContext` with `IgnoreQueryFilters()`, careers then creature careers; null if none); `Unreadable` = null, or `"newer_version"` for a row whose `SchemaVersion` is newer than the app knows / `"migration_failed"` when migration fails (those rows still listed with Id/Name/Kind/UpdatedUtc/Version, other fields null). Matching: `Kind == kind || (Kind == null && Document->>'kind' == kind)`. Unknown kind → 400 `ErrorEnvelope("unknown_kind", "'<x>' is not pc or npc.", "kind")`. No `kind` → unchanged behaviour (full `CharacterResponseDto` list, whole-list 409/400 on a bad row).

- [x] **Step 1: Failing tests:** `List_KindPc_ReturnsOnlyPcSummaries` (one pc + one npc saved → one item, Kind "pc", Race, CareerName set); `List_KindNpc_IncludesNullKindRowsByDocument` (set a row's Kind to null directly → still listed); `List_UnknownKind_400`; `List_Kind_FlagsNewerVersionRow_InsteadOfFailing` (Review Focus 2: bump one row's SchemaVersion past current → 200, item `Unreadable == "newer_version"`); `List_NoKind_UnchangedShape` (existing AddCombatantPanel contract).
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(api): kind-filtered character summary list`

### Task 3: Plain-text export

**Files:**
- Create: `src/WFRP.Api/Characters/CharacterTextWriter.cs`
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterExportEndpoints.cs` (beside `export.md`)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`

**Interfaces:**
- Produces: `public static class CharacterTextWriter { public static string Write(CharacterStatBlockDto d); }` — same content and order as `CharacterMarkdownWriter.Write`, no markup: headings as plain lines (name uppercased, section titles followed by a blank line), no `**`/`_`/`#`, profile tables as aligned columns (header row, value row, space-padded), lists as `Label: a, b, c`. `GET /api/characters/{id}/export.txt` → `text/plain; charset=utf-8`, filename via existing `FileName(name, "txt")`; misses as `export.md`.

- [x] **Step 1: Failing tests:** `ExportTxt_ReturnsPlainTextWithoutMarkup` (saved PC → 200, content type text/plain, body contains the character name and "WS", contains none of `**`, `#`, `|`); `ExportTxt_OtherUsersId_404`.
- [x] **Step 2: Run** `--filter FullyQualifiedName~CharacterExportEndpointsTests` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(api): plain-text character export`

### Task 4: PNG export

**Files:**
- Modify: `src/WFRP.Api/Export/PdfRenderer.cs` (new interface + method), DI registration where `IStatBlockImageRenderer` is registered, `src/WFRP.Api/Endpoints/Characters/CharacterExportEndpoints.cs`; if `/characters/{id}/print` lacks it, add `data-export-root` to the wrapper in `src/WFRP.Web/src/features/character-builder/CharacterPrint.tsx`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs` (fake renderer, as the PDF tests do), `tests/WFRP.Api.Tests/Characters/PdfRendererTests.cs` only if it already exercises real Chromium for the bestiary PNG

**Interfaces:**
- Produces: `public interface ICharacterImageRenderer { Task<ImageOutcome> RenderAsync(Guid characterId, KeyValuePair<string, string>? sessionCookie, CancellationToken ct); }` implemented by `PdfRenderer` on path `/characters/{id}/print`, same viewport/scale/screenshot options as the bestiary PNG. `GET /api/characters/{id}/export.png` → `image/png`, `FileName(name, "png")`; renderer failure → 503 `ErrorEnvelope("image_unavailable", "Image export is unavailable right now; the Markdown export still works.", null)`; misses like `export.pdf`.

- [x] **Step 1: Failing tests:** `ExportPng_ReturnsPng` (fake returns bytes → 200 image/png); `ExportPng_RendererFails_503ImageUnavailable` (Review Focus 5); `ExportPng_OtherUsersId_404`.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(api): character PNG export`

### Task 5: Shared ExportDialog

**Files:**
- Create: `src/WFRP.Web/src/features/shared/ExportDialog.tsx` (moved and generalised from `features/bestiary/ExportDialog.tsx`, which is deleted), `src/WFRP.Web/src/features/shared/ExportDialog.test.tsx` (move the bestiary dialog tests)
- Modify: `src/WFRP.Web/src/features/bestiary/BestiaryDetail.tsx` (use the shared dialog)

**Interfaces:**
- Produces: `export type ExportFormat = { key: string; label: string; ext: 'md' | 'txt' | 'pdf' | 'png' };` and `ExportDialog({ name, formats, urlFor, options }: { name: string; formats: ExportFormat[]; urlFor: (ext: ExportFormat['ext'], opts: Record<string, boolean>) => string; options?: { key: string; label: string }[] })`. Copy is offered for `md`, `txt` (writeText) and `png` (ClipboardItem when supported); `pdf` is Download only. Behaviour otherwise identical to today (busy guard, envelope message on failure, filename from Content-Disposition).
- Character formats constant `CHARACTER_EXPORT_FORMATS` exported from the same file: Markdown (`md`), Plain text (`txt`), PDF (`pdf`), Image (PNG) (`png`); character `urlFor = (ext) => `/api/characters/${id}/export.${ext}``.
- Bestiary keeps its two formats and its skills/talents options.

- [x] **Step 1: Failing tests:** existing bestiary dialog tests now import the shared component and pass formats; new: `character formats list four choices and PDF offers Download only`; `a 503 shows the server message` (Review Focus 5); axe clean with the dialog open.
- [x] **Step 2: Run** `npx vitest run src/features/shared src/features/bestiary` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `refactor(web): shared ExportDialog with character formats`

### Task 6: List pages `/npcs` and `/characters` + navigation

**Files:**
- Create: `src/WFRP.Web/src/features/library/SavedList.tsx`, `src/WFRP.Web/src/features/library/SavedList.test.tsx`
- Modify: `src/WFRP.Web/src/App.tsx` (routes `/npcs`, `/characters` before `/:id` routes), `src/WFRP.Web/src/features/shared/SiteHeader.tsx` (`NAV_LINKS`), `src/WFRP.Web/src/lib/schemas.ts` (`characterSummarySchema`)

**Interfaces:**
- Consumes: Task 2 endpoint; Task 5 `ExportDialog` + `CHARACTER_EXPORT_FORMATS`; `raceLabel` (`npc-maker/npcDraftAdapter.ts`); `ConflictBanner`; `Tooltip`.
- Produces: `SavedList({ kind }: { kind: 'pc' | 'npc' })` page. Headings `Characters` / `NPCs`; New button → `/characters/new` / `/npcs/new`; search input (label `Search by name`, client-side, case-insensitive); rows: name (link to `/characters/:id` / `/npcs/:id`), `raceLabel(race)` · `CareerName`, `Edited <d MMM yyyy>` from UpdatedUtc; Export (dialog) and Delete. Delete: native `<dialog>` confirm (`Delete <name>? This can't be undone.` with Delete / Cancel), `apiDelete` with `ifMatch: version`; 409 → `ConflictBanner`, row kept; 404 → row removed. Unreadable rows: name + `Can't open — saved by a newer version`, no link/Export. Empty: `No saved characters yet.` / `No saved NPCs yet.` + New. `characterSummarySchema = z.object({ id: z.string(), name: z.string(), kind: z.enum(['pc','npc']), race: z.string().nullable(), careerName: z.string().nullable(), updatedUtc: z.string(), version: z.number(), unreadable: z.string().nullable() })`. Query key `['characters', 'list', kind]`.
- `NAV_LINKS`: `{ to: '/npcs', label: 'NPCs' }`, `{ to: '/characters', label: 'Characters' }` replacing the two "New" entries; breadcrumb sections follow.

- [x] **Step 1: Failing tests:** renders rows from a stubbed list (name, `Wood Elf · Rat Catcher`); search filters by name; Delete → confirm → DELETE with If-Match → row gone; Delete 409 → conflict banner, row kept (Review Focus 3); 404 → row gone; unreadable row shows the exact copy and no link (Review Focus 2); empty state; `expectEveryButtonHasTooltip`; axe clean. SiteHeader test: menu has `NPCs` → `/npcs` and `Characters` → `/characters`.
- [x] **Step 2: Run** `npx vitest run src/features/library src/features/shared tests/app` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(web): saved NPC and character lists`

### Task 7: Open the right kind

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` (load path ~:211-216), `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (load path ~:162-201)
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Behaviour: after the GET resolves, if `document.kind` is `'npc'` on the PC page → `navigate('/npcs/' + id, { replace: true })`; `'pc'` on the NPC page → `/characters/:id`. No PUT/POST fires before the redirect.

- [x] **Step 1: Failing tests (Review Focus 4):** each page given the other kind's document navigates to the other route and makes no write request.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/character-builder tests/npc-maker` — PASS.
- [x] **Step 5: Commit** `fix(web): saved characters open on the page for their kind`

### Task 8: Re-edit a saved PC's creation steps (with the lock)

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts`, `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx`
- Test: `tests/character-builder/characterDraftAdapter.test.ts`, `tests/character-builder/CharacterBuilder.test.tsx`

**Interfaces:**
- Produces in `characterDraftAdapter.ts`:
  - `export function fromCharacterDocument(doc: Record<string, unknown>): CharacterDraft` — inverse of `toCharacterDocument` for the creation fields (mirror `npcDraftAdapter.fromCharacterDocument`); draft-only fields (`characteristicRolls`, `rolledCareerSlug`, Shallya offer) start empty.
  - `export function isCreationLocked(doc: Record<string, unknown>): boolean` — true when `xp.spent > 0`, or `careerHistory.length > 1`, or `careerHistory[0].advancesTaken` holds more entries than `toCharacterDocument` writes at creation (check the existing `toCharacterDocument` test fixture for what creation writes and compare against that count).
  - `export function mergeForSave(loaded: Record<string, unknown>, built: Record<string, unknown>): Record<string, unknown>` — `built` (from `toCharacterDocument`) with `name` from the form and `xp.total` and any notes field kept from `loaded`.
- `/characters/:id` (saved PC): renders the nine-step builder from `fromCharacterDocument`, posting re-rolls/picks to `/api/characters/generate` exactly as pre-save; Save → `apiPut('/api/characters/' + id, mergeForSave(loaded, built), { ifMatch: version })`, 409 → `ConflictBanner`, success → refetch. Locked: steps rendered read-only (no `onRoll`, no `picker`, no stale actions), Randomise all hidden, note `Creation steps are locked once advancement has started.` Below the steps the existing `AdvancementPanel`; its controls disabled while the step draft has unsaved changes; after a purchase, refetch (fresh version).
- Wounds/Fate re-roll resets `state` current wounds/fate (falls out of `toCharacterDocument` writing state from the draft — assert it).

- [x] **Step 1: Failing adapter tests:** round-trip `fromCharacterDocument(toCharacterDocument(d))` keeps sex, race, characteristics, wounds/fate, random talents, career, career-choice selections, free advance; `isCreationLocked` false for a fresh creation doc, true with `xp.spent: 100`, true with two careerHistory entries; `mergeForSave` keeps `xp.total` and name, takes `state` from built.
- [x] **Step 2: Failing page tests:** saved unlocked PC shows Pick/Randomise on steps and Save PUTs with If-Match; saved PC with `xp.spent: 100` shows the exact lock note and no `Randomise Sex` / `Pick Sex` buttons (Review Focus 1); PUT 409 → conflict banner; advancement controls disabled after a step change until saved; `expectEveryButtonHasTooltip`; axe clean.
- [x] **Step 3: Run** `npx vitest run tests/character-builder` — FAIL. **Step 4: Implement.** **Step 5: Run** — PASS.
- [x] **Step 6: Commit** `feat(web): saved PCs reopen in their step builder until advancement starts`

### Task 9: Export from the character pages

**Files:**
- Modify: `CharacterBuilder.tsx` (replace the `nav aria-label="Export"` link row), `NpcMakerBuilder.tsx` (saved NPC header)
- Test: both builder test files

**Interfaces:** Consumes Task 5 `ExportDialog` + `CHARACTER_EXPORT_FORMATS`. Shown only when saved (id present). Print view link stays as a link.

- [x] **Step 1: Failing tests:** saved PC and saved NPC pages show an `Export` button opening the dialog with four formats; unsaved drafts show none; old `Export Markdown`/`Export PDF` links gone.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/character-builder tests/npc-maker` — PASS.
- [x] **Step 5: Commit** `feat(web): Export dialog on saved PC and NPC pages`

### Task 10: Full verification and Chrome check (controller)

- [x] **Step 1:** web per directory green, `npx tsc -b --noEmit`, `node scripts/lint-tokens.mjs`, `npm run build`.
- [x] **Step 2:** Testing API stopped; `dotnet test` — all green.
- [x] **Step 3:** `dotnet ef database update --project src/WFRP.Api` against the dev DB (expand migration), start the Testing API, sign in via `/__test/simulate-login/Google/gm1`.
- [x] **Step 4:** Chrome at desktop and 375px: create + save a PC and an NPC; `/characters` and `/npcs` list them; search; Export each format (PNG downloads, text copies); reopen PC, re-roll a step, Save; buy one advance → steps lock with the note; delete from the list (confirm). No horizontal overflow; tooltips on all buttons.
- [x] **Step 5:** fix anything found (test-first where behaviour), commit `fix(web): saved library issues from Chrome check`.

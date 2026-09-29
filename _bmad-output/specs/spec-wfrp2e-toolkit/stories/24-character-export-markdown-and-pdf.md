---
title: 'Story 24 — Character export: Markdown and PDF'
type: 'feature'
created: '2026-09-29'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/23-character-builder-ui.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'eaf626864e3f8d9a0130c619a4b07d4fc0aa6a5e'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-11 has no implementation. `GET /api/characters/{id}/export.md` and `export.pdf` (`api-surface.md:45-46`) do not exist, and two gaps sit underneath them that the story description does not mention. (1) **No enrichment for a saved character.** `GET /api/characters/{id}` returns the raw `character.v2` document (`CharacterEndpoints.cs:134`); the builder's post-save preview is `documentToStatBlockData` (`characterDraftAdapter.ts:183`), which admits in its own doc comment that skills and talents render with a title-cased slug, `characteristic: ''`, no descriptions, and `weapons: []` / `armour: []`. An export built on that is the "bare names" pain the toolkit exists to fix, and fails CAP-11's success signal ("the full enriched stat block matching the on-screen preview"). (2) **No print view and no SPA hosting.** The print stylesheet is `print:` Tailwind variants on `StatBlock`/`Disclosure`, but there is no print route, and `Program.cs` has no `UseStaticFiles` or SPA fallback, so nothing serves the React app for Playwright to point at.

**Approach:** Build the missing pieces in dependency order, all consuming one renderer (AD-12). (1) `GET /api/characters/{id}/statblock`: an enriched projection of the saved document, assembled from `RulesDbContext` rows and `WFRP.Rules.Derived` values, never calculated in the handler (AD-13). (2) A chrome-free `/characters/:id/print` route rendering the unmodified `StatBlock` from that projection; the builder's post-save preview switches to the same projection, so preview, print and export cannot differ. `StatBlock` gains optional spells, trappings, money and insanities sections so a caster's printout carries its spell list. (3) `export.md`, a server-side Markdown writer over the same projection. (4) `export.pdf`, Playwright (.NET) rendering the print route in one shared Chromium. (5) Static hosting of the built SPA by `WFRP.Api`, which the spine already assumes.

## Boundaries & Constraints

**Always:**
- **One projection feeds everything.** `GET /api/characters/{id}/statblock` returns the same field shapes `StatBlockDetailDto` (`StatBlockDtos.cs`) uses for corpus stat blocks wherever a field means the same thing (skill `{slug,name,specialisation,characteristic,mastery,effectiveValue,description}`, talent, weapon with `damageFormula` + `qualities[]`, armour). Print view, `export.md` and the builder preview all read it. `documentToStatBlockData` is deleted, not kept as a fallback, because a second mapping is the drift AD-12 exists to prevent.
- **AD-13: the API projects, it never calculates.** Current characteristics call `Characteristics.CurrentCharacteristic`, SB/TB call `StrengthBonus`/`ToughnessBonus`, skill values call `EffectiveSkillValue` (`WFRP.Rules/Derived/Characteristics.cs:22-34`). No arithmetic in the projection file. A characteristic that is `null` on the document stays `null` (AD-14) and is never coalesced to `0`; an effective value for a skill whose governing characteristic is `null` is `null`.
- **AD-10: the saved-character resolver ignores the book filter.** The projection reads rules rows through one centralised `IgnoreQueryFilters()` seam beside `CharacterReferenceValidator.cs` (the only existing user of it), never from the handler and never through `IBookFilter`. A character holding content from a book the caller has since disabled still exports that content, with `disabledBookCode` set so the stat block's existing inline "from a disabled book" flag renders. Nothing is silently dropped from an export.
- **Ownership.** All three new routes use the identical predicate `GET /api/characters/{id}` uses today (`OwnerId == caller`, same `NotFound` on a miss, same `Unauthorized` when unauthenticated). They live in the existing `app.MapGroup("/api/characters").RequireAuthorization()`.
- **Extra sections (Matthew, 2026-09-29): spells, trappings, money, insanities are exported with the character.** They are added to the shared `StatBlockData`/`StatBlock` as OPTIONAL fields (`spells?`, `trappings?`, `money?`, `insanities?`) so bestiary and combatant callers compile and render unchanged; the builder preview, print route and both exports all show them because they share the component. Spells: disclosable rows (`LabelRow`), name in the row, body = CN, casting time, range, target, duration, ingredient (+bonus) and description from the Spell row. Insanities: disclosable rows, body = the Insanity row's description plus `gainedFrom` when non-null. Trappings: one plain row `Name ×qty` (the Trapping row carries no description, so no disclosure). Money: one line `Money: N gc, N s, N p`, printed as stored in the three denominations, no carry or conversion (the schema forbids inventing one). Empty sections render nothing, as `LabelRow` already does. Values come from the same filter-ignoring resolver; the `state.insanity` counter stays out (it is not a section).
- **Both exports force every disclosure open**, regardless of screen state. PDF: Chromium's `page.pdf()` emulates print media, so the existing `print:block` / `print:hidden` variants on `Disclosure.tsx:54` and the `expand all` button do the forcing. Do NOT add JS that clicks disclosures open, and do not add a print-only prop or a second render path. Markdown: every disclosure body is written inline.
- **`export.pdf` is Playwright over the SAME print route the browser prints** (`/characters/:id/print`), with `Microsoft.Playwright` added to `WFRP.Api.csproj`. There is no second PDF layout. The route carries a page-level `Print` button that is `print:hidden`, calling `window.print()`, so "the view the browser prints" is a real, reachable thing.
- **Wait for data, not for time.** The print route exposes `data-print-ready="true"` on its root only after the projection loaded and Zod-validated. The renderer waits on that selector (bounded timeout), and a load or validation failure renders `data-print-ready="false"` plus a visible error, on which the renderer fails rather than returning a PDF of an error page. Never `WaitForTimeout`.
- **One browser, reused.** A single lazily launched Chromium held by a singleton, a new `BrowserContext` per request (disposed after), relaunched if `browser.Disconnected` fires, disposed on host shutdown. Concurrency bounded by a `SemaphoreSlim` with a short wait: past the wait the request fails fast rather than queueing unbounded.
- **Failure is a value.** Launch failure, timeout, `data-print-ready="false"`, or the semaphore wait expiring returns `503` with the AD-3 `ErrorEnvelope` (code `pdf_unavailable`, text telling the caller `export.md` still works). Never a 500, never an empty or partial PDF.
- **Security of the render hop (AD-11 spirit).** The base URL comes from configuration (`Export:PrintBaseUrl`), NEVER from `Request.Host` or a request header. The caller's session cookie is copied into the fresh context, scoped to that origin only. Route interception aborts every request whose origin differs from the base URL, so a document's text can never make Chromium fetch anything external. The character id in the navigated URL comes from the already-authorised route value, re-formatted from a `Guid`, never from raw request text.
- **`export.md` never touches the browser.** It is a C# writer over the projection, so it keeps working when Chromium cannot (`stack.md`/spine name it the OOM fallback). Response `Content-Type: text/markdown; charset=utf-8`; PDF is `application/pdf`; both `Content-Disposition: attachment` with a filename derived from the character name, sanitised to `[a-z0-9-]` with a fixed fallback (`character`) when nothing survives.
- **Static hosting.** `UseDefaultFiles` + `UseStaticFiles` from a configured SPA directory plus an SPA fallback to `index.html` for non-`/api` paths, so `/characters/:id/print` deep-links. The fallback must not turn an unknown `/api/*` path into `index.html`. Sits after auth/endpoints so it changes no existing route.
- Reuse `apiGet` and the Zod boundary (`lib/api-client.ts`, `lib/schemas.ts`) for the projection. The builder and print route share one hook/query for it.

**Ask First:**
- The paid-instance / paid-tier-only-PDF escape hatches for the 512MB container. Spec, stack and `stories.yaml` all flag this as an open question. This story ships the reuse-one-browser mitigation and the 503 failure path, and does NOT pick a hatch.
- Extending `StatBlockData`/`StatBlock` beyond the four sections named under "Extra sections" (e.g. injuries, `careerHistory`, `xp`, `notes`).

**Never:**
- No DOM-to-Markdown through Chromium, no headless-browser dependency on `export.md`.
- No second stat-block component, no print-only component, no export-specific CSS beyond consuming the existing `print:` variants. Any missing print rule is added to the shared component, where it fixes screen print and PDF together.
- No new persisted fields; `character.v1/v2.schema.json` stay frozen. Nothing in the projection is written back to the document.
- Not surfaced (no section, not requested): **injuries, `careerHistory`, `xp`, `notes`.** Permanent injuries share insanities' shape and are the obvious next addition; left out per the 2026-09-29 decision naming only the four extra sections.
- No `export.pdf` cache or stored file. It renders on demand.
- No API versioning, no new auth scheme, no anonymous or token-based print URL; the cookie hop above is the only way in.
- No changes to `AdvancementEngine`, generation endpoints, or the `/advance` route.
- No rate-limiter middleware work; the semaphore is the only throttle this story adds. (`Program.cs` has no `AddRateLimiter` today; that is a wider gap than this story.)

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Projection of an owned PC | saved PC with skills, talents, a weapon, armour | 200; each skill has `characteristic`, `effectiveValue`, non-empty `description`; weapon has `damageFormula` and `qualities[]`; armour resolved; profile = base + advance | N/A |
| Null characteristic | base `Int` is `null` (creature-derived NPC) | `int: null` in profile; every Int-governed skill has `effectiveValue: null`, not `0` | N/A |
| Slug from a now-disabled book | character lists a talent whose book the caller disabled | Still returned, with `disabledBookCode` set | N/A |
| Caster PC | two spells, one insanity with `gainedFrom`, two trappings, money `{gc:3,s:5,p:0}` | Statblock has spells (with full text), insanity (with description and source), `Name ×2` trappings, `Money: 3 gc, 5 s, 0 p`; identical in preview, print, md, pdf | N/A |
| No spells / insanities / trappings | empty arrays | Section absent, no empty heading; money line still printed (`0 gc, 0 s, 0 p`) | N/A |
| Slug that no longer resolves | rules row retired after a redeploy | Entry kept with title-cased slug name and empty description; warning logged; never a 500 and never dropped | N/A |
| `export.md`, owned character | any `kind` (pc / npc / vampire) | 200 `text/markdown`, every skill/talent/weapon/quality description present inline, no "expand" affordances | N/A |
| `export.pdf`, owned character | closed disclosures on screen (fresh context) | 200 `application/pdf`, starts `%PDF`; extracted text contains the disclosure bodies | N/A |
| Someone else's character | id owned by another user | 404, same as `GET /{id}` | N/A |
| Unauthenticated | no session cookie | 401, same as `GET /{id}` | N/A |
| Unknown id / malformed guid | random guid / `abc` | 404 / 404 (route constraint) | N/A |
| Name with hostile characters | `../../x"; \r\n` | Filename sanitised to `[a-z0-9-]`, no header injection | N/A |
| Chromium cannot launch | browser install missing | 503 `pdf_unavailable`; `export.md` for the same id still 200 | AD-3 envelope |
| Print route fails to load data | projection 500s or fails Zod | `data-print-ready="false"`, renderer returns 503, not a PDF of the error | AD-3 envelope |
| Concurrent PDF requests | more than the bound | Excess waits briefly then 503 `pdf_unavailable`; no unbounded queue | AD-3 envelope |
| Document text tries an external fetch | notes/name contain a URL or `<img src=http://…>` | Request aborted by interception; render still completes | N/A |
| Long character | expanded block spans 2-3 sheets | Renders to multiple pages, no clipped content, black on white, no chrome | N/A |
| Deep link | GET `/characters/<id>/print` with no auth to SPA | `index.html` served; data call then 401 shows the error state | N/A |
| Unknown `/api/nope` | any | 404 JSON as today, NOT `index.html` | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:100,134,255` — the `MapGroup`, the ownership-scoped `GET /{id}` and `TryGetUserId`/`TryProject` idiom the three new routes copy
- `src/WFRP.Api/Characters/CharacterReferenceValidator.cs:11-66` — the existing `IgnoreQueryFilters()` slug-resolution precedent; the new saved-character resolver sits beside it
- `src/WFRP.Api/Endpoints/Rules/Dtos/CatalogDtos.cs:29-40` (`TrappingDto`, `SpellDto`), `Data/Rules/Entities/Core.cs:67` (`Insanity`: slug, name, description) — row shapes for the new sections; `character.v2` `spells[]`, `insanities[]` (`insanitySlug`,`gainedFrom`), `equipment.trappings[]` (`trappingSlug`,`quantity`), `equipment.money` (`gc`,`s`,`p`)
- `src/WFRP.Api/Filtering/RulesEnrichment.cs`, `Endpoints/Rules/Dtos/StatBlockDtos.cs` — skill/talent/weapon/quality DTO shapes and `ToDto()` idiom to reuse; `StatBlocksEndpoints.cs:45-74` shows the `Include` graph a weapon-with-qualities needs
- `src/WFRP.Rules/Derived/Characteristics.cs:22-34` — `CurrentCharacteristic`, `StrengthBonus`, `ToughnessBonus`, `EffectiveSkillValue`; the only arithmetic allowed, called not reimplemented
- `src/WFRP.Api/Program.cs:143-149` — endpoint registration (`MapCharacterEndpoints`); add SPA static files/fallback after these, and register the browser singleton
- `src/WFRP.Api/WFRP.Api.csproj` — add `Microsoft.Playwright`
- `src/WFRP.Web/src/features/stat-block/{StatBlock,Disclosure,types}.tsx` — the one renderer, read-only. `Disclosure.tsx:54` is where `print:block` forces panels open
- `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx:251` and `characterDraftAdapter.ts:183` — post-save preview to repoint at the projection; `documentToStatBlockData` deleted. `features/bestiary/StatBlockAdapter.ts` is the precedent for DTO -> `StatBlockData`
- `src/WFRP.Web/src/App.tsx:106-114` — add `/characters/:id/print`
- `src/WFRP.Web/src/lib/{api-client,schemas}.ts` — Zod schema for the projection
- `tests/WFRP.Api.Tests/Characters/` — `CharacterEndpointsTests.cs` for the auth/ownership harness; new export suite goes beside it
- `src/WFRP.Web/tests/character-builder/` — Vitest+RTL precedent

## Tasks & Acceptance

**Execution:**
- [ ] `src/WFRP.Api/Characters/SavedCharacterResolver.cs` (name free) — centralised filter-ignoring rules lookup for a saved document
- [ ] `src/WFRP.Api/Endpoints/Characters/CharacterExportEndpoints.cs` — `GET /{id}/statblock`, `/export.md`, `/export.pdf`; projection DTOs; Markdown writer
- [ ] `src/WFRP.Api/Export/PdfRenderer.cs` (singleton browser, semaphore, interception, cookie hop, ready-selector wait) and `Export:PrintBaseUrl` / SPA-directory config
- [ ] `src/WFRP.Api/Program.cs`, `WFRP.Api.csproj` — Playwright package, singleton + shutdown disposal, static files + SPA fallback
- [ ] `src/WFRP.Web/src/features/character-builder/CharacterPrint.tsx` + route; shared projection query hook; builder preview repointed; `documentToStatBlockData` removed with its tests migrated
- [ ] `StatBlock.tsx`/`types.ts`: optional `spells`, `trappings`, `money`, `insanities`; reuse `LabelRow`/`Disclosure`; existing bestiary/combatant tests unchanged and green; a11y (aria-expanded, AXE) covered for the new rows
- [ ] `Export`/`Print` links in the builder's post-save mode
- [ ] Tests: `CharacterExportEndpointsTests.cs` (full matrix, fake renderer for auth/ownership/503 paths), one Chromium-backed PDF test skipped with a clear reason when browsers are not installed, `MarkdownParity` test, Vitest for `CharacterPrint` (ready marker both values, no interactive chrome) and the repointed preview
- [ ] Docs: the Chromium install step and `Export:*` config documented next to where the deploy image will be built (no Dockerfile exists in the repo yet; do not invent one)

**Acceptance Criteria:**
- Given an owned character with closed disclosures, when `export.pdf` is requested, then the response is a PDF whose extracted text contains every disclosure body, produced by rendering `/characters/:id/print` with no PDF-specific layout.
- Given the same character, when `export.md` is requested, then every name and description in the projection appears in the Markdown, and no Chromium process was started.
- Given the builder's post-save preview, the print route and `export.md`, then all three are produced from the same `/statblock` response (one query key, one adapter).
- Given a caster with insanities, trappings and money, then all four appear in the builder preview, print view, `export.md` and PDF text, with spell and insanity bodies open in print/export.
- Given a bestiary stat block, then its rendering is unchanged (new fields absent).
- Given a null characteristic, then no export renders it as `0`.
- Given Chromium unavailable, then `export.pdf` is 503 `pdf_unavailable` and `export.md` still succeeds.
- Given another user's id, then all three routes return 404; unauthenticated returns 401.
- Given an unknown `/api/*` path, then it is still a JSON 404, not `index.html`.
- Given content that would trigger an external request, then Chromium never issues it.
- `dotnet test`, `npx vitest run` and the existing token lint (`scripts/lint-tokens.mjs`) all pass.

## Design Notes

**Why Markdown is a second writer, not a shared renderer (assumption, open to override).** AD-12 says export.md "derives from that same component". A React component cannot run in the .NET process, and rendering it through Chromium would make `export.md` die exactly when PDF OOMs, which is the one situation the spine says `export.md` exists to cover. So the "single source" is the projection, not the JSX: both renderers consume one DTO, and the parity test is the drift guard. If you would rather have DOM-to-Markdown and accept that `export.md` shares PDF's failure mode, say so; it deletes the C# writer.

**Why the cookie hop and not a signed print URL (assumption).** A copied session cookie into a fresh context reuses the allowlist and ownership checks unchanged: the print route's own data call is authorised exactly like a normal browser's. A signed token URL would add a second auth path to review. The cost is that `Secure` cookies must be accepted for the configured base URL; Chromium treats `localhost` as trustworthy, but verify with the Chromium-backed test rather than assuming.

**A4, no background graphics (assumption).** The print stylesheet is black-on-white by design (`tokens.css:50-51`), so backgrounds are irrelevant. Page size is a one-line config if Letter is wanted.

**`break-inside-avoid` on `StatBlock.tsx:185`.** A 2-3 sheet block cannot honour it; browsers ignore it when the box exceeds a page. Expect the block to flow across pages. If the PDF test shows a wholly blank first page from it, fix it in the shared component.

**Open questions (record, do not resolve here):** (1) 512MB ceiling and the paid-instance / paid-PDF-only hatch. (2) Permanent injuries are not exported (shape matches insanities; add on request). (3) Whether `Playwright` needs `--no-sandbox` in the Render container.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — clean; `ProjectStructureTests.cs` still passes (`Microsoft.Playwright` lands in `WFRP.Api` only, never `WFRP.Rules`)
- `dotnet test tests/WFRP.Rules.Tests` — unchanged, all pass
- `dotnet test tests/WFRP.Api.Tests` — all pass; the Chromium-backed test either passes or reports a skip naming the missing browser install
- `npx vitest run` in `src/WFRP.Web` — all pass
- `pwsh` `playwright.ps1 install chromium` (from the built `WFRP.Api` output) — once locally, to run the PDF test for real

## Suggested Review Order

**Projection (the load-bearing new piece)**
- `SavedCharacterResolver` against `CharacterReferenceValidator.cs`: the single filter-ignoring seam, no `IgnoreQueryFilters` in the handler.
- The statblock projection file: confirm zero arithmetic, `null` survives, disabled-book flag set.

**Render hop (security-relevant)**
- `PdfRenderer`: base URL from config only, cookie scoped, off-origin requests aborted, browser reused, ready-selector wait, every failure mapped to 503.
- `Program.cs` static-files/fallback ordering: `/api/*` still 404s as JSON.

**Frontend**
- `CharacterPrint.tsx`: no interactive chrome outside `print:hidden`, `data-print-ready` both states.
- Builder preview repointed; `documentToStatBlockData` gone, no second mapping.

**Tests**
- Markdown parity test and the Chromium-backed PDF text assertion: together they are the anti-drift guarantee for CAP-11.

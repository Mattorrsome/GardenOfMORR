---
title: 'Browse UI - bestiary, careers and book settings'
type: 'feature'
created: '2026-09-18'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '63f55160cedf3bf4c6c9c13f67241642c8a56cbe'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The story-13 rules API (bestiary, careers, books) has no client, and there is no way for a user to choose which source books are active — `UserBookPreference` exists in `AppDbContext` but has zero HTTP surface, so `IBookFilter`'s fallback chain can never be driven by a real user.

**Approach:** Add three routed screens — bestiary list/detail, career list/detail, settings — over the existing rules API, introducing React Router, TanStack Query and Zod for the first time in `WFRP.Web`, and add the `UserBookPreference` read/write endpoint the settings screen needs.

## Boundaries & Constraints

**Always:**
- Book filtering is server-side (AD-10); the client only sends `?books=` or omits it, never re-implements filtering.
- `RulesList<T>.BooksExplicitlyEmpty` renders "no books selected" — never "no results" (EXPERIENCE.md Empty states).
- Rules queries use TanStack Query `staleTime: Infinity`; every API response is Zod-validated at the boundary (AD-13).
- Lists are tables, not cards, per EXPERIENCE.md IA; a table wider than its container scrolls in its own `overflow-x:auto`.
- No hex/rgb/hsl outside `src/styles/tokens.css`; the existing build lint enforces this.
- Bestiary detail reuses the story-11 `StatBlock` component unchanged (AD-12) — no second renderer.
- The settings `PUT` requires authorization + anti-forgery, following the `AuthEndpoints.cs`/`AdminEndpoints.cs` pattern; it sits outside the anonymous, output-cached `/api` rules group.

**Ask First:**
- Exact settings endpoint route/shape (`GET/PUT /api/settings/books`) — no prior convention fixes this; confirm before locking it in.
- Router package choice (`react-router`) — nothing installed yet, no existing decision to defer to.

**Never:**
- Career exit graph / shortest-path UI — story 25.
- Computed slaughter margin display — story 21 (printed value only).
- Dashboard, NPC Maker, Character Builder, encounter runner content — later stories; `/` may stub just enough to link out.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| All books deselected | Settings saved with every book off | Bestiary/career lists show "no books selected" | N/A |
| Search/facet, no matches | `?q=` or facet matches nothing | "No stat blocks match." + removable facet chips | N/A |
| Toggle a book off | Settings `PUT` succeeds | Bestiary/career queries invalidate and refetch under the new filter | N/A |
| API response fails Zod parse | Seed regression or contract drift | Named validation error shown | Never a blank screen |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Endpoints/Rules/StatBlocksEndpoints.cs:15,45` -- `GET /api/statblocks?kind=&faction=&q=` (list), `GET /api/statblocks/{slug}` (detail)
- `src/WFRP.Api/Dtos/StatBlockDtos.cs:34,39` -- `StatBlockSummaryDto`, `StatBlockDetailDto` (nullable characteristics, AD-14)
- `src/WFRP.Api/Endpoints/Rules/CareersEndpoints.cs:15,53` -- `GET /api/careers?type=&q=` (list), `GET /api/careers/{slug}` (detail)
- `src/WFRP.Api/Dtos/CareerDtos.cs:3,29` -- `CareerSummaryDto`, `CareerDetailDto`
- `src/WFRP.Api/Endpoints/Rules/BooksEndpoints.cs:16` -- `GET /api/books` -> `RulesList<BookDto>`; `Dtos/CatalogDtos.cs:3` `BookDto(Code,Title,Description?)`, catalog only, no enabled flag
- `src/WFRP.Api/Endpoints/Rules/RulesEndpoints.cs:19-36` -- `MapGroup("/api")`, `.AsList(books)` envelope, `RulesCacheHeadersFilter` pattern
- `src/WFRP.Api/Filtering/BookFilter.cs`, `Data/UserBookPreference.cs:6-9` -- `?books=` -> `UserBookPreference` -> all; entity comment: "the settings screen that writes it is story 12"
- `src/WFRP.Api/Endpoints/Auth/AuthEndpoints.cs:41-96`, `Endpoints/Admin/AdminEndpoints.cs:70` -- auth + anti-forgery pattern to copy for the new settings write endpoint
- `src/WFRP.Api/Program.cs:132,135-137` -- `UseBookFilter()`, `MapAuthEndpoints/MapAdminEndpoints/MapRulesEndpoints` wiring order
- `src/WFRP.Web/src/App.tsx:1-15` -- current placeholder ("routing... arrive in later stories (12+)"), renders `<StatBlock>` against a local fixture only
- `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`, `types.ts:84` -- renderer + `StatBlockData` prop shape (camelCase, nested `mainProfile`/`secondaryProfile`) — does not match `StatBlockDetailDto` 1:1
- `src/WFRP.Web/src/styles/tokens.css`, `styles/tailwind.css:10-39` -- token-only `@theme`, default palette disabled
- `src/WFRP.Web/vite.config.ts` -- Vitest + jsdom config, no dev proxy configured yet
- `src/WFRP.Web/package.json` -- no react-router / @tanstack/react-query / zod installed

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Api/Endpoints/Settings/SettingsEndpoints.cs` -- new: `GET /api/settings/books` (catalog merged with the caller's enabled flags, default true), `PUT /api/settings/books` (upsert `UserBookPreference` rows) -- gives the filter's fallback chain the HTTP surface its own doc comment says is missing
- [x] `src/WFRP.Api/Program.cs` -- wire `MapSettingsEndpoints()` beside `MapAdminEndpoints()`, `RequireAuthorization()` -- keeps the write path outside the anonymous cached rules group
- [x] `tests/.../SettingsEndpointsTests.cs` -- new: GET defaults to enabled=true for unset books, PUT persists and is reflected on next GET, unauthenticated PUT is rejected
- [x] `src/WFRP.Web/package.json` -- add `react-router`, `@tanstack/react-query`, `zod`
- [x] `src/WFRP.Web/src/lib/api-client.ts` -- new: fetch wrapper, `credentials: 'include'`, base URL from `VITE_API_URL`
- [x] `src/WFRP.Web/src/lib/schemas.ts` -- new: Zod schemas for `RulesList<T>`, stat block/career summary+detail, `Book`
- [x] `src/WFRP.Web/vite.config.ts` -- add dev proxy `/api` -> API port
- [x] `src/WFRP.Web/src/App.tsx` -- replace placeholder with `QueryClientProvider` (`staleTime: Infinity` default) + router; routes for `/bestiary`, `/bestiary/:slug`, `/careers`, `/careers/:slug`, `/settings`
- [x] `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts` -- new: maps `StatBlockDetailDto` -> `StatBlockData`
- [x] `src/WFRP.Web/src/features/bestiary/BestiaryList.tsx`, `BestiaryDetail.tsx` (+ tests) -- new: table, kind/faction facet chips, search; detail renders `<StatBlock>` via the adapter
- [x] `src/WFRP.Web/src/features/careers/CareerList.tsx`, `CareerDetail.tsx` (+ tests) -- new: table, type facet, search; detail shows scheme/choice groups/exits as text
- [x] `src/WFRP.Web/src/features/settings/BookSettings.tsx` (+ test) -- new: checkbox list from `/api/settings/books`, `PUT` on change, invalidates rules queries

**Acceptance Criteria:**
- Given every book is deselected in settings, when the bestiary list is viewed, then it shows "no books selected", not "no results" -- verified: `BestiaryList.test.tsx:66`, `CareerList.test.tsx:50`
- Given an API response Zod rejects, when a list loads, then a named validation error renders instead of a blank screen -- verified: `BestiaryList.test.tsx:78`, `CareerDetail.test.tsx:59` (`ResponseShapeError` via `RulesQueryBoundary`)
- Given a book is toggled off in settings, when the bestiary or career list is next viewed, then it reflects the new active-book set without a manual page refresh -- verified: `BookSettings.test.tsx:45` (`queryClient.invalidateQueries()` on PUT success)
- Given no search/facet matches, when the bestiary list is filtered, then "No stat blocks match." renders with removable facet chips -- verified: `BestiaryList.test.tsx:52`

Note: facet filtering is client-side over the already-fetched list (no server facet-distinct-values endpoint exists); server-side book filtering (AD-10) is untouched. Dev proxy target port corrected to `5109` (confirmed against `src/WFRP.Api/Properties/launchSettings.json:8`) — the implementer had guessed `5000`.

## Design Notes

`StatBlockDetailDto` (server, nullable characteristics per AD-14) and `StatBlockData` (story-11 renderer prop, camelCase nested profiles) are different shapes by design — the adapter is a pure mapping function, not a second source of truth; it must preserve the en-dash/null distinction end to end rather than coalescing null to a default.

## Verification

**Commands:**
- `dotnet test` (WFRP.Api) -- expected: new `SettingsEndpointsTests` pass alongside existing suite
- `npm test` (WFRP.Web) -- expected: new feature component tests pass, including `vitest-axe` checks
- `npm run build` (WFRP.Web) -- expected: token lint and typecheck pass

## Suggested Review Order

**Book-preference semantics (the settings endpoint)**

- Entry point: GET mirrors `BookFilter`'s real fallback exactly, so this screen can never claim a book is active when the rules endpoints would actually exclude it.
  [`SettingsEndpoints.cs:30`](../../../../src/WFRP.Api/Endpoints/Settings/SettingsEndpoints.cs#L30)

- PUT dedupes incoming codes before writing (`GroupBy(...).Last()`) and guards null body/null code — closes a duplicate-code unique-constraint crash.
  [`SettingsEndpoints.cs:54`](../../../../src/WFRP.Api/Endpoints/Settings/SettingsEndpoints.cs#L54)

- `TryGetUserId` replaces a force-unwrapping `Guid.Parse`, matching the existing `BookFilter` pattern instead of risking an unhandled 500.
  [`SettingsEndpoints.cs:105`](../../../../src/WFRP.Api/Endpoints/Settings/SettingsEndpoints.cs#L105)

**Client data layer**

- Every response is Zod-validated at the boundary, including the antiforgery-token fetch PUT depends on (AD-13).
  [`api-client.ts:52`](../../../../src/WFRP.Web/src/lib/api-client.ts#L52)

- The Zod schema set every feature screen validates against — `RulesList<T>`, stat block/career summary+detail, book settings.
  [`schemas.ts:1`](../../../../src/WFRP.Web/src/lib/schemas.ts#L1)

**Routing & shell**

- First routes ever added to `WFRP.Web`: `QueryClientProvider` (`staleTime: Infinity`), router, and a real catch-all so no path renders blank.
  [`App.tsx:49`](../../../../src/WFRP.Web/src/App.tsx#L49)

**Shared list UI**

- Facet chips are derived client-side from the fetched result and self-clear when their value drops out, so the table can't get stuck at zero rows with no way back.
  [`RulesListPage.tsx:65`](../../../../src/WFRP.Web/src/features/shared/RulesListPage.tsx#L65)

- Table/search/facet shell reused by both bestiary and career lists — the "no books selected" vs. "no results" distinction lives here.
  [`RulesListPage.tsx:31`](../../../../src/WFRP.Web/src/features/shared/RulesListPage.tsx#L31)

**Bestiary and career features**

- Pure `StatBlockDetail -> StatBlockData` mapping — the seam between the story-13 DTO and the story-11 renderer; preserves the null/en-dash distinction rather than coalescing it.
  [`StatBlockAdapter.ts:17`](../../../../src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts#L17)

- Talent-choice rendering now has an explicit `'Unknown'` fallback instead of silently going blank when talent, wildcard family, and options are all empty.
  [`CareerDetail.tsx:42`](../../../../src/WFRP.Web/src/features/careers/CareerDetail.tsx#L42)

**Settings screen**

- `toggle` now reads the query cache at click time instead of closing over stale render props, closing a race where two fast toggles could silently revert each other.
  [`BookSettings.tsx:36`](../../../../src/WFRP.Web/src/features/settings/BookSettings.tsx#L36)

**Peripherals**

- New backend test coverage for the settings endpoint's edge cases (duplicate codes, null body, unknown codes, auth failures) and its cross-check against `/api/statblocks`.
  [`SettingsEndpointsTests.cs:1`](../../../../tests/WFRP.Api.Tests/Settings/SettingsEndpointsTests.cs#L1)

- Cross-screen test proving a settings save actually propagates to a rendered bestiary list without a manual refresh.
  [`BookSettings.test.tsx:1`](../../../../src/WFRP.Web/src/features/settings/BookSettings.test.tsx#L1)

- First-time deps (`react-router`, `@tanstack/react-query`, `zod`) and the dev proxy to the API's actual Kestrel port (`5109`).
  [`vite.config.ts:1`](../../../../src/WFRP.Web/vite.config.ts#L1)

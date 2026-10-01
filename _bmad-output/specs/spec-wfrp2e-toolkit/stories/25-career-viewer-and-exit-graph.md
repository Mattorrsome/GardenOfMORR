---
title: 'Story 25 — Career Viewer and exit graph'
type: 'feature'
created: '2026-10-01'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/12-browse-ui-bestiary-careers-and-book-settings.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/13-rules-api-with-book-filtering-and-enrichment.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'eb629c918816a6b21ca05508de4df386131d199f'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-12's success signal ("`GET /api/careers/graph` returns nodes and edges the client only lays out; selecting a career highlights its entries and exits; 'path from X to Y' returns a shortest path over the exit edges or reports none exists", `SPEC.md:77`) is one third built. Story 13 already ships the graph endpoint (`CareersEndpoints.cs:34-51`, book-filtered, an edge survives only when both ends are visible, tested in `CareersTests.cs:81,100,140`) and story 12 ships the list (`CareerList.tsx`) and a text-only detail page (`CareerDetail.tsx`), but: (1) **nothing consumes the graph** — no client code references `/api/careers/graph` and story 12 deferred the graph and shortest-path UI to this story (`12-browse-ui….md:35`); (2) **no shortest path exists anywhere** — not in `WFRP.Rules`, not in the API (`api-surface.md:9-11` lists no path route); (3) **career detail shows no entries** (EXPERIENCE.md:67 promises "entries and exits") and renders each exit's **slug as its link text** (`CareerDetail.tsx:113`, `soldier` not `Soldier`) because `CareerDetailDto.Exits` is `CareerRef(Slug, Kind)` with no name (`CareerDtos.cs:36`, `Common.cs:23`).

**Corpus facts this story is built against (queried from `rules.sqlite` at baseline):** 113 careers, all `WFRPCore` (60 Basic, 53 Advanced); 567 `CareerExit` edges; no duplicates, no self-loops, no dangling ids, **no cross-book edges today** (so the partial-filter case is code-correct but corpus-untestable, exactly as `CareersTests.cs:160-163` already accepts). One career has no exits (`daemon-slayer`); five have no entries (`estalian-diestro`, `hedge-wizard`, `kislevite-kossar`, `norse-berserker`, `peasant`); none is isolated. Longest shortest path is 9 hops; 878 of 12 769 ordered pairs have no path; **5 649 pairs have more than one shortest path** (Rat Catcher → Witch Hunter: 4 hops, 5 distinct shortest routes), so the tie-break is load-bearing for determinism. Creature careers (9 rows, own `CreatureCareerExit` table) are a separate graph and are out of scope (CAP-12 names "basic and advanced careers").

**The stories.yaml example is factually wrong.** "No path from Rat Catcher to Witch Hunter." (`stories.yaml:823-824`) — there IS a path (4 hops). The wording pattern stands; the example pair must not be used as a test. Real no-path pairs: anything → `peasant`, `daemon-slayer` → anything.

**Approach:** (1) A pure `WFRP.Rules` shortest-path function over `(from, to)` slug edges — BFS, neighbours visited in ordinal slug order so the returned path is deterministic. (2) `GET /api/careers/path?from=&to=` in the existing anonymous, cached, book-filtered rules group, loading the same visible edge set the graph endpoint returns and calling the core. (3) `CareerDetailDto` gains named entries and exits. (4) The `/careers` page gains an **exit-graph panel**: pick a career, see its entries and exits highlighted around it, pick a destination, see the path or the plain "No path from X to Y." — laid out with plain CSS, no graph library (see Ask First).

## Boundaries & Constraints

**Always:**
- **The graph is served, never derived, on the client.** The panel reads `GET /api/careers/graph` (one query, `staleTime: Infinity` — the app default, `App.tsx:20`) and only *looks up* edges by slug to decide what to highlight. Entries of X = edges whose `to` is X; exits = edges whose `from` is X. That lookup is the whole of the client's graph logic.
- **Shortest path is a server round-trip (AD-13).** It is not on the client whitelist (SB/TB, encumbrance, AP), so it lives in `WFRP.Rules` and is reached through the API — never BFS in TypeScript, even though the client holds the edges.
- **The core function is pure.** `WFRP.Rules` takes an edge list and two slugs and returns the path (ordered slugs, both endpoints included) or "none". No EF, no DTOs, no ASP.NET (AD-1; `ProjectStructureTests.cs` keeps enforcing it). `from == to` returns the one-element path `[from]`.
- **Deterministic tie-break.** BFS that expands neighbours in `StringComparer.Ordinal` slug order and records the first parent found. Same inputs → same path, every run, every host. Pinned by a test on a tied pair.
- **"No path" is a value, not an error.** `200` with `path: null`. The UI renders "No path from {From name} to {To name}." as an ordinary result in the result region (EXPERIENCE.md:141), never as an alert, never red.
- **The path endpoint honours the book filter exactly like the graph.** It searches the same visible-edge set (`CareersEndpoints.cs:43-48` logic, lifted to one shared query helper both routes call — not copied). A `from`/`to` slug that is not visible under the current filter, or does not exist, is `404` with the AD-3 envelope (`career_not_found`, field `from` or `to`). An explicitly-empty book selection returns `booksExplicitlyEmpty: true` and the UI shows the existing "No books selected" state, never "No path".
- **The path response is already shaped for display:** `{ from: {slug,name}, to: {slug,name}, path: [{slug,name,type}] | null, booksExplicitlyEmpty }`. The client maps nothing.
- **Route ordering.** `/path` is a literal segment mapped ahead of `/{slug}`, alongside the existing `/graph` comment (`CareersEndpoints.cs:32-33`).
- **Career detail entries and exits carry names.** `CareerDetailDto` gains `Entries` and its `Exits` change to a named shape `{slug, name}` (new record; `CareerRef` stays untouched because stat blocks use it, `StatBlockDtos.cs:36,41`). Entries are the reverse `CareerExit` edges. Both resolve through the existing `RulesQuery.ResolveAsync` filter-ignoring graph read (`CareersEndpoints.cs:56-66`), the same convention every other embedded reference follows (`RulesQuery.cs:8-17`). Ordered by name, then slug.
- **Accessibility is the graph's primary form, not an extra.** Entries, the selected career and exits render as three labelled lists of real links/buttons (no canvas, no SVG-only information). The selected career is announced (`aria-current` on its list entry / a heading naming it). Path results land in a `role="status"` live region. Every control is a native `<select>`/`<button>`/`<a>`, fully keyboard-operable. AXE-clean, WCAG AA in both themes, no meaning by colour alone — highlighted entries/exits are distinguished by their list heading, not only tint.
- **Selection lives in the URL.** `/careers?career=outlaw&to=witch-hunter` — shareable, back-button-correct, no `useEffect` syncing state. Unknown `career` param → the panel shows its empty "pick a career" state, not an error.
- Every colour from `tokens.css`; `scripts/lint-tokens.mjs` stays green. Zod schemas for the graph, path and changed detail responses in `lib/schemas.ts`; `apiGet` from `lib/api-client.ts`.

**Ask First:**
- **DECIDED (Matthew, 2026-10-01): CSS neighbourhood view, no layout dependency.** Adding any graph-layout or visualisation dependency (elkjs, dagre, cytoscape, react-flow, d3-force, …). None is installed (`package.json`). This spec ships a focused **entries → career → exits** layout in CSS grid, which is a directed-graph view of one node's neighbourhood plus the path as an ordered chain. A whole-corpus diagram of 113 nodes / 567 edges needs a layout library and a separate accessibility answer.
- Showing XP cost per hop (100 xp per exit, `Advancement.cs:40`) or the 200 xp / GM-approval route into a Basic career that is not an exit (`Advancement.cs:41,134-135`). The path is over exit edges only, per CAP-12; cost annotation is not requested.
- Returning all tied shortest paths, or letting the user pick among them.
- Including creature careers (`CreatureCareerExit`) in the viewer.
- Flagging exits/entries that point at a career from a currently-disabled book on the detail page (no rules DTO carries `disabledBookCode` today; zero cross-book edges exist, so it is invisible in the current corpus).

**Never:**
- No shortest-path, reachability or graph construction code in `WFRP.Web`.
- No second copy of the visible-edge query; graph and path call one helper.
- No new tables, no migration, no change to `CareerExit` or the ingest pipeline; no write path.
- No authentication on the new route — rules content is anonymous (`RulesEndpoints.cs:14-15`); it inherits the group's cache policy and ETag filter by being mapped in it.
- No rate limiter (path is a cached, pure read; `api-surface.md` §5 names only generation/simulation/roll).
- No change to `CareerRef`, stat-block DTOs, `AdvancementEngine`, or the character builder.
- No spinner over parchment for the graph's first load — reuse `RulesQueryBoundary`'s existing loading state.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Path exists, unique | two careers one exit apart | `path` = `[from, to]` with names and types | N/A |
| Path exists, tied | `rat-catcher` → `witch-hunter` (4 hops, 5 routes) | `path` length 5; identical on every call; equals the ordinal-BFS route pinned in the test | N/A |
| No path | `daemon-slayer` → `soldier`; any → `peasant` | `200`, `path: null`; UI: "No path from Daemon Slayer to Soldier." in the status region | N/A |
| Same career | `from == to` | `path` = `[from]`; UI says it is already that career, not "No path" | N/A |
| Unknown slug | `from=nope` | `404` `career_not_found`, field `from` | AD-3 envelope |
| Missing param | no `to` | `400` naming the missing field | AD-3 envelope |
| Career hidden by filter | `from` in a disabled book | `404` `career_not_found` (it is not in this GM's graph) | AD-3 envelope |
| Path would route through a hidden career | only route crosses a disabled book | `path: null` (or a longer visible route) — hidden careers are not stepping stones | N/A |
| Books explicitly empty | `?books=` | `booksExplicitlyEmpty: true`; UI shows "No books selected" with settings link | N/A |
| Select a career in the panel | `?career=outlaw` | Entries list, Outlaw, Exits list; Outlaw marked current; each entry/exit is a control that re-selects | N/A |
| Career with no entries | `peasant` | Entries list states "None." — not hidden, not an error | N/A |
| Career with no exits | `daemon-slayer` | Exits list states "None." | N/A |
| Unknown `career` param | `?career=zzz` | Panel in its pick-a-career state | N/A |
| Career detail | `/careers/outlaw` | Entries and Exits sections with career **names** as link text, ordered by name | N/A |
| Keyboard only | Tab/Enter/arrow through panel | Select career, select destination, read result without the mouse; result announced | N/A |
| Response shape drift | path response fails Zod | Named `ResponseShapeError` alert, never a blank panel | `RulesQueryBoundary` |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Endpoints/Rules/CareersEndpoints.cs:34-51` — graph route; lift lines 43-48 (visible-edge query) into one helper both `/graph` and new `/path` call. `:53-72` — detail route's `RulesQuery.ResolveAsync` graph read; add `.Include` of the reverse-edge navigation for entries.
- `src/WFRP.Api/Endpoints/Rules/Dtos/CareerDtos.cs:29-45` — `CareerDetailDto` (add `Entries`, change `Exits` element type), `CareerGraph*Dto`; add the path response DTO here.
- `src/WFRP.Api/Filtering/RulesEnrichment.cs:58-76` — `ToDetail()`, where `Exits` is projected (`:74`).
- `src/WFRP.Api/Data/Rules/Entities/` + `RulesDbContext` — confirm a reverse navigation (`Career.Entries` / `CareerExit.ToCareer` inverse) exists; add the navigation property only (no schema change) if it does not.
- `src/WFRP.Api/Endpoints/ErrorEnvelope.cs` — the AD-3 envelope for `404`/`400`.
- `src/WFRP.Rules/` — new `Careers/CareerPaths.cs` (name free); `Results.cs` for `Result<T>` if a refusal shape is needed (it should not be: "no path" is a successful `null`).
- `tests/WFRP.Rules.Tests/` — new `CareerPathTests.cs` beside `AdvancementTests.cs`.
- `tests/WFRP.Api.Tests/Rules/CareersTests.cs:81-175` — graph tests and `ApiFactory`/fixture harness; path and detail-entries tests go here.
- `src/WFRP.Web/src/features/careers/CareerList.tsx` — host page for the exit-graph panel; `CareerDetail.tsx:106-117` — exits section to rename and gain entries; `CareerDetail.test.tsx:44-53` — currently asserts `link name 'soldier'`, update to the name.
- `src/WFRP.Web/src/features/shared/RulesListPage.tsx`, `RulesQueryBoundary.tsx` — list shell and loading/error/"No books selected" boundary to reuse.
- `src/WFRP.Web/src/lib/schemas.ts:20,131-180` — `careerRefSchema`, career detail schema; add graph + path schemas.
- `src/WFRP.Web/src/test/renderWithProviders.tsx` — test harness.

## Tasks & Acceptance

**Execution:**
- [ ] `WFRP.Rules` shortest-path function + `CareerPathTests.cs` (TDD): unique path, tied path pinned, no path, `from == to`, unknown node, cycle safety.
- [ ] `CareersEndpoints.cs`: shared visible-edge helper; `GET /careers/path` ahead of `/{slug}`; detail entries + named exits; DTOs.
- [ ] `CareersTests.cs`: path matrix rows (unique, tied-deterministic, none, same, unknown, missing param, `?books=` empty), graph tests still green, detail returns entries with names (`peasant` has none, `daemon-slayer` has no exits).
- [ ] `features/careers/CareerGraphPanel.tsx` (name free) on `/careers`: career picker, entries/current/exits lists, destination picker, path result in `role="status"`; URL search params for state.
- [ ] `CareerDetail.tsx`: Entries section; exit/entry link text = name.
- [ ] Zod schemas; Vitest + RTL tests by role/label: highlight lists for a selected career, "None." states, path chain rendered from the response, "No path from X to Y." text, books-empty state, keyboard flow, AXE clean.

**Acceptance Criteria:**
- Given two careers joined by exits, when the path is requested, then the response lists the careers in order from `from` to `to`, and the UI renders them as an ordered chain of links.
- Given a tied pair, when the path is requested twice (and in two test runs), then both responses are identical.
- Given `daemon-slayer` → `soldier`, then the response is `200` with `path: null` and the UI reads "No path from Daemon Slayer to Soldier." in a status region, not an alert.
- Given a career is selected in the panel, then its entries and exits are listed under labelled headings, each one selectable, and the current career is marked.
- Given `/careers/outlaw`, then exits and entries show career names, not slugs.
- Given `?books=`, then the panel and path show "No books selected", not "No path".
- Given the web bundle, then it contains no BFS/shortest-path code (the client calls `/api/careers/path`).
- `dotnet test`, `npx vitest run` and `scripts/lint-tokens.mjs` all pass; `ProjectStructureTests.cs` still green.

## Design Notes

**Why an ego view and not the whole graph (decided, Matthew 2026-10-01).** 113 nodes and 567 edges average five exits each; drawn at once that is a hairball no player reads, and an SVG of it is opaque to a screen reader. The question CAP-12 names — "path from X to Y" — and the two highlights it asks for — entries and exits of a selected career — are both answered by one node's neighbourhood plus a chain. That needs no layout engine. If a whole-graph picture is wanted, it is an added dependency and its own a11y design, and this view stays as its text alternative.

**Why the path is server-side when the client already holds the edges.** AD-13's whitelist is closed; shortest path is not on it, and "the client only lays out" (CAP-12) is the same rule stated for this surface. The cost is one cached GET per pair.

**Why `404` for a filtered-out endpoint, not `path: null`.** A hidden career is not in this GM's graph at all; answering "No path" would state a false fact about the game. `404` matches `/api/careers/{slug}`'s behaviour for the same slug. Note the asymmetry kept from story 13: detail embeds (exits/entries) ignore the filter, the graph and path respect it — the list decides what exists, an existing row's embeds are never gutted.

**Open questions (record, do not resolve here):** (1) Whole-graph visualisation + library — decided against for now. (2) XP cost per hop / non-exit Basic entries. (3) All tied paths vs one. (4) Disabled-book flag on detail entries/exits. (5) Creature-career graph.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — clean
- `dotnet test tests/WFRP.Rules.Tests` — all pass, new path tests included
- `dotnet test tests/WFRP.Api.Tests` — all pass, including the existing three graph tests unchanged
- `npx vitest run` in `src/WFRP.Web` — all pass
- `node scripts/lint-tokens.mjs` in `src/WFRP.Web` — clean

## Suggested Review Order

**Core**
- The `WFRP.Rules` path function: pure, ordinal neighbour order, `from == to`, null on no path.

**API**
- Shared visible-edge helper: graph and path use it, the `&&` two-sided check intact.
- `/path` mapped before `/{slug}`; `404`/`400` envelopes; filter-hidden endpoint is `404`.
- Detail: entries added through `RulesQuery.ResolveAsync`, `CareerRef` untouched.

**Frontend**
- Panel: no graph logic beyond edge lookup; URL-param state; live region; "None." and "No books selected" states.
- Detail: names, not slugs.

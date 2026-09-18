---
title: 'Story 13 — Rules API with book filtering and enrichment'
type: 'feature'
created: '2026-09-17'
status: 'done'
baseline_commit: 'bc1c93f04ef7b10e7afedddc848925eb3271476a'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/verification.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/AGENTS.md'
  - '{project-root}/tools/build-rulesdb/schema.py'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `WFRP.Api` currently has no `RulesDbContext` and no rules endpoint — story 10 built auth/allowlist over `AppDbContext` (Postgres) only, and `rules.sqlite` (story 8's build artifact) has never been read at runtime. Nothing downstream — the frontend's Browse UI (story 12, deliberately sequenced *after* this story despite its lower number — see Design Notes), the NPC Maker, the Character Builder, the encounter runner — can show real content until this story exists. This is CAP-2 and CAP-3: every rules-content endpoint, book-filtered once and enriched once, so nothing downstream re-solves either problem.

**Approach:** Add `Microsoft.EntityFrameworkCore.Sqlite` to `WFRP.Api`, a `ProjectReference` to `WFRP.Rules` (its first real caller — story 9's `Characteristics.EffectiveSkillValue` exists for exactly this), and a new `RulesDbContext` mapped by Fluent API against the exact DDL in `tools/build-rulesdb/schema.py` (not a re-derivation of `data-model.md`'s prose, which has drifted from the real schema in small ways — e.g. `StatBlock.RaceId` is a real FK to `Race`, not the bare `Race` string `data-model.md` §1.5 shows). The database is opened read-only (`Mode=ReadOnly`) per AD-9, and `RulesDbContext` overrides `SaveChanges`/`SaveChangesAsync` to throw — this context never writes, by construction, not by convention.

Book filtering (AD-10) is one EF Core global query filter, driven by a request-scoped `IBookFilter` built once per request from `?books=`, with a fallback chain to a new `UserBookPreference` table (Postgres, `AppDbContext`) and then to "all books." Every rules list endpoint gets the filter automatically; no endpoint can forget it because none of them touch `SourceBookId` directly. Enrichment (AD-13) is assembled in a projection layer that shapes `WFRP.Rules` output and raw rows into the DTOs `api-surface.md` §1 already fixes — it computes nothing itself, including `effectiveValue`, which calls `WFRP.Rules.Derived.Characteristics.EffectiveSkillValue`.

This story ships **every endpoint in `api-surface.md` §1** (rules endpoints only): `/api/books`, `/api/careers`, `/api/careers/{slug}`, `/api/careers/graph`, `/api/skills`, `/api/talents`, `/api/weapons|armour|trappings`, `/api/lores`, `/api/spells`, `/api/statblocks`, `/api/statblocks/{slug}`, `/api/tables/{code}`. It does **not** ship `/api/characters*`, `/api/encounters*`, `/api/generate/*`, `/api/roll*`, or `/api/slaughter-margin` (§2/§3/§4 — stories 14, 16, 19/26, 20/27) and does not build the Browse UI that consumes this API (story 12).

## Boundaries & Constraints

**Always:**
- **`RulesDbContext` is mapped against `tools/build-rulesdb/schema.py`'s actual DDL, verified table-by-table, not against `data-model.md`'s prose summary.** Where they disagree (confirmed: `StatBlock.RaceId`/`Race` table exists, not a bare string; `StatBlockSkill`/`StatBlockWeapon`/`StatBlockTalent` carry `GroupIndex`; `CareerTalentOption`/`CreatureCareerTalentOption` carry the wildcard/`ChooseN` `CHECK` columns; `Weapon.Encumbrance`/`Availability` are nullable), the schema file wins — it is the thing the loader actually built and the thing `rules.sqlite` actually contains.
- **The connection is opened `Mode=ReadOnly` and `RulesDbContext` overrides `SaveChanges`/`SaveChangesAsync` to throw `InvalidOperationException`.** AD-9's "no runtime code writes to it" is enforced twice — once at the SQLite connection level, once at the DbContext level — and a test asserts the override actually throws.
- **`RulesDbContext` has no EF Core migrations.** The schema is owned entirely by `tools/build-rulesdb/schema.py`; a `DbContext` with no migration history and `Mode=ReadOnly` cannot drift into thinking otherwise. Local/CI test setup builds a real `rules.sqlite` by invoking `tools/build-rulesdb/build.py` against the committed seed, exactly as `verification.md` §3 specifies ("Integration tests... with the real `rules.sqlite`").
- **Book filtering is a single EF Core global query filter** on every entity carrying `SourceBookId`, added once in `RulesDbContext.OnModelCreating`, comparing against a request-scoped `IBookFilter` injected into the context's constructor (the context is already request-scoped via DI, so this needs no ambient/static state — AD-10's "never per-endpoint" is structural, not a discipline). No handler ever reads `SourceBookId` or constructs its own filter predicate.
- **`IBookFilter` resolves, in order: `?books=` if present (comma-separated `SourceBook.Code` values) → the caller's `UserBookPreference` rows if authenticated → all books.** An explicit `?books=` — including `?books=` with no value, an explicit empty set — is honoured as written and never falls through to "all"; the response carries a `booksExplicitlyEmpty: true` (or equivalent) flag so the client renders "no books selected" rather than "no results" (`data-model.md` §2.6, `verification.md` §3).
- **`UserBookPreference(UserId, SourceBookCode, Enabled)` is added to `AppDbContext` with a migration in this story** — it is the middle tier of `IBookFilter`'s fallback chain and the chain is not real without it. No write endpoint for it ships here (no route for it exists in `api-surface.md`); story 12's settings screen adds the write path when it needs one. See Ask First.
- **Enrichment is assembled, never calculated, per AD-13.** A stat block's `skills[]` carries `effectiveValue` computed by calling `WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(characteristic, mastery)` — the projection passes it the stat block's own characteristic value (from `StatBlockCharacteristics`) for the skill's `Characteristic` column, and **if that characteristic is `null`, `effectiveValue` is `null`, never coalesced**. No arithmetic is duplicated in `WFRP.Api`.
- **A `StatBlockCharacteristics` column that is `NULL` serialises as JSON `null`, never `0` and never omitted** (`data-model.md` §1.5's Skeleton/Zombie distinction — the same rule story 11's renderer already enforces on the client side).
- **`SpecialRule` references are resolved to full text; no `See X for rules` string reaches a response.** `GET /api/statblocks/{slug}` joins `StatBlockSpecialRule` → `SpecialRule.Text` and returns the text, never the pointer.
- **`StatBlock.CareerSlug` is a polymorphic pointer** (`data-model.md` §1.5) — it may name a `Career` or a `CreatureCareer` row and has no FK. The projection resolves it by trying `Career.Slug` then `CreatureCareer.Slug` and returns a tagged `{ slug, kind: "career" | "creature-career" }` (or `null` if absent) — never a bare string the client has to guess the type of.
- **`GET /api/careers/{slug}` returns skill/talent/trapping options grouped by `GroupIndex`, unresolved.** Rows sharing a `GroupIndex` are alternatives (`data-model.md` §1.2); the API's job is to project the choice-group *shape*, never to pick one. Resolution is AD-16's territory (`WFRP.Rules`/client), not this story's.
- **`Career.Note` is returned verbatim** alongside the machine-checkable `RaceRestriction`/`RequiresInsanity` columns — never re-derived, never dropped.
- **`GET /api/tables/{code}` takes a book-namespaced code (`WFRPCore:2-5`)**, splits on `:`, 404s with `ErrorEnvelope` (reusing story 10's shape) naming the code if the `SourceBook.Code` or the table code half doesn't resolve. It returns the table plus its entries; it does **not** roll anything (`POST /api/roll` is story 26).
- **Every rules response carries a strong `ETag` and `Cache-Control: public, max-age=<long>`, plus ASP.NET Core Output Caching keyed on the resolved book-filter set** (AD-9: valid until the next deployment, because the artifact never changes at runtime). See Design Notes for how the ETag stays stable within a deployment and changes across one without hashing every payload.
- **Response DTOs are distinct record types from the EF entities**, living in `WFRP.Api`, one file per feature group (`Endpoints/Careers/CareerDto.cs`, etc.) — the projection/shaping step AD-13 requires only makes sense as a DTO boundary, not as `RulesDbContext` entities serialized directly.
- **`TypedResults`, not raw `IResult`**, from every endpoint; `MapGroup("/api/careers")` etc., one file per route group, matching `api-surface.md` §1's own groupings.
- **`Race` is returned as `{ slug, name }`** wherever a stat block or career names one — never a bare display string, matching `data-model.md` §2.2's "one value, one owner" rule for race.

**Ask First:**
- **Whether `UserBookPreference` gets a write endpoint in this story.** No route for writing it appears anywhere in `api-surface.md`; the settings screen that would call one is story 12's "toggling active source books." Default: **build the entity, migration, and read-side fallback only** — `IBookFilter`'s middle tier resolves against real (if perpetually empty, until story 12) rows, but no `PUT`/`POST` route ships here. Flag if the human wants a minimal write route pulled forward into this story instead of left for story 12.
- **Whether anonymous access to rules endpoints (`api-surface.md` §1's explicit "anonymous, cacheable, book-filtered") is truly unauthenticated**, given `stack.md`'s "Private — public URL, allowlisted accounts" deployment posture. Story 10's `Program.cs` never installed a fallback auth policy — each endpoint group opts in to `RequireAuthorization()` individually (`AuthEndpoints`/`AdminEndpoints` do; nothing else exists yet) — so "anonymous" here reads as "this route group does not call `RequireAuthorization()`," consistent with `api-surface.md`'s own text. Default: **no auth requirement on any route in this story**, exactly as `api-surface.md` §1 states. Flag if the human intends the allowlist gate to cover rules content too (it would be a `stack.md` posture change, not just an implementation choice).

**Never:** `/api/characters*`, `/api/encounters*` (story 14/27); `/api/generate/*` (story 16); `POST /api/roll*` or `/api/slaughter-margin` (stories 26/20 — `GET /api/tables/{code}` is a lookup only, it does not roll); rate-limiting middleware (nothing in this story's scope needs it — `api-surface.md` §5 calls it out only for generation/simulation/roll endpoints); resolving a career's choice groups server-side; a second implementation of `EffectiveSkillValue` or any other `WFRP.Rules` formula; a write path anywhere in `RulesDbContext`; EF Core migrations for `RulesDbContext`; the Browse UI itself (story 12); the saved-character-resolver's actual exemption behaviour (there are no saved characters yet — see Design Notes) beyond making the global filter's `IgnoreQueryFilters()` seam trivially reachable for story 14 to use.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Notes |
|---|---|---|---|
| No `books` param | `GET /api/careers` | Falls back to `UserBookPreference` if authenticated and any rows exist, else all books | Absent ≠ empty |
| Explicit empty | `GET /api/careers?books=` | Empty result set, `booksExplicitlyEmpty: true` on the response | Never falls through to "all" |
| One book filtered | `GET /api/careers?books=WFRPCore` | Only `WFRPCore` careers | Parameterised test across every list endpoint |
| Stat block with special rule | `GET /api/statblocks/bandit` | `specialRules[].text` is the resolved rule prose | No `See X for rules` string anywhere |
| Stat block absent characteristic | `GET /api/statblocks/skeleton` | `characteristics.int` is JSON `null` | Never `0`, never omitted |
| Stat block zero characteristic | `GET /api/statblocks/zombie` | `characteristics.bs` is `0` | Distinct from the null case |
| Skill effective value | Stat block skill row, `mastery=10`, characteristic `35` | `effectiveValue: 45` | Calls `WFRP.Rules.Derived.Characteristics.EffectiveSkillValue` |
| Skill on a null characteristic | Stat block skill keyed to a characteristic that is `null` for this creature | `effectiveValue: null` | Never coalesced. **No corpus row exercises this (0 of 489 stat-block skills), so it is unit-tested against `EffectiveSkillValue` rather than over HTTP.** |
| Career polymorphic ref | `StatBlock.CareerSlug` resolves to a `CreatureCareer` row | `{ slug, kind: "creature-career" }` | Tried `Career` first, then `CreatureCareer`. **No corpus row exercises the `CreatureCareer` branch (all 11 `CareerSlug` values resolve to `Career`), so the resolver is tested directly against the real DB rather than over HTTP.** |
| Career choice groups | `GET /api/careers/agitator` | `skills` grouped by `groupIndex`, alternatives listed together, unresolved | AD-16 boundary |
| Table lookup | `GET /api/tables/WFRPCore:9-1` | Table + entries | Namespaced code required. (`api-surface.md` §1's example `WFRPCore:2-5` is not a real code — the corpus has `OWB:2-1`, `OWB:AP-1`…`AP-6`, `WFRPCore:6-3`, `9-1`…`9-6`, `11-1`.) |
| Table lookup, bad code | `GET /api/tables/bogus` | `404` `ErrorEnvelope` naming the code | No colon / unknown book / unknown table code |
| Repeat request, same deployment | Two `GET /api/skills` calls | Identical `ETag` | Output cache + ETag both stable |
| Same route, new deployment | `GET /api/skills` before/after a redeploy | `ETag` changes | Tied to a build identifier, not payload hashing |
| Weapon quality | `GET /api/weapons/hand-weapon` (via list or statblock) | `qualities[]` includes each quality's `description`, not just its name | `api-surface.md` §1's "more useful information" rule |
| Lore default | `GET /api/lores` | Dark Lores / Lore of Nagash / Lore of Spirits excluded | `IsNpcOnly` filter, default `false` |
| Lore NPC-only | `GET /api/lores?includeNpcOnly=true` | All lores including NPC-only | NPC maker's use case |

## Code Map

**New in `src/WFRP.Api/`:**
- `WFRP.Api.csproj` — add `ProjectReference` to `WFRP.Rules`, add `Microsoft.EntityFrameworkCore.Sqlite` (version matching the existing `10.0.12` EF Core packages).
- `Data/Rules/RulesDbContext.cs` — the read-only context, `Mode=ReadOnly` connection, `SaveChanges` override, `OnModelCreating` with the global book-filter query filter and every entity from `schema.py` mapped by Fluent API.
- `Data/Rules/Entities/*.cs` — one POCO per table in `schema.py` (or grouped sensibly per feature — `Careers.cs` for `Career`/`CareerAdvance`/`CareerSkillOption`/etc.), matching real column names and nullability exactly.
- `Data/Rules/RulesDbContextFactory.cs` — design-time-style factory if needed for test setup (mirrors story 10's `AppDbContextFactory` pattern, adapted for a file-path SQLite connection rather than a design-time migration tool).
- `Data/UserBookPreference.cs` + `AppDbContext` update + new migration — the fallback-chain persistence.
- `Filtering/IBookFilter.cs`, `Filtering/BookFilter.cs` — request-scoped, resolves `?books=` → `UserBookPreference` → all; exposes the resolved `SourceBook.Code` set and the `booksExplicitlyEmpty` flag.
- `Filtering/RulesEnrichment.cs` (or split per feature) — the projection layer: entity → DTO, calling into `WFRP.Rules` for every derived value, resolving `SpecialRule`/`CareerSlug`/`Race` pointers.
- `Endpoints/Rules/BooksEndpoints.cs`, `CareersEndpoints.cs`, `SkillsEndpoints.cs`, `TalentsEndpoints.cs`, `EquipmentEndpoints.cs` (weapons/armour/trappings), `LoresEndpoints.cs`, `SpellsEndpoints.cs`, `StatBlocksEndpoints.cs`, `TablesEndpoints.cs` — one `MapGroup` each, `TypedResults` throughout.
- `Endpoints/Rules/Dtos/*.cs` — the response record types mirroring `api-surface.md` §1's shapes, `characteristic: int?` etc. throughout.
- `Program.cs` — register `RulesDbContext`, `IBookFilter`, output caching, call each new `Map*Endpoints()`.

**New in `tests/api/`:**
- A fixture that builds a real `rules.sqlite` once per test run via `tools/build-rulesdb/build.py` (or reuses a committed-to-CI-cache copy), matching `verification.md` §3's "integration tests... with the real `rules.sqlite`."
- Book-filter tests parameterised over every list endpoint (inclusion, exclusion, explicit-empty, absent-vs-empty distinguishability).
- Enrichment tests: `effectiveValue` arithmetic and its null-propagation case; special-rule resolution with no dangling pointer string; polymorphic `CareerSlug` resolution both ways.
- ETag/caching tests: identical `ETag` across repeat requests within a run; changes when the build identifier changes.
- `RulesDbContext` write-guard test: calling `SaveChanges`/`SaveChangesAsync` throws.

## Tasks & Acceptance

**Execution:**
- [ ] `WFRP.Api` → `WFRP.Rules` `ProjectReference`; `Microsoft.EntityFrameworkCore.Sqlite` added
- [ ] `RulesDbContext` mapped against `schema.py`'s real DDL, `Mode=ReadOnly`, `SaveChanges` override throws, no migrations
- [ ] `IBookFilter` + `UserBookPreference` (entity, migration, fallback-chain resolution), global query filter wired once in `OnModelCreating`
- [ ] `/api/books`, `/api/skills`, `/api/talents`, `/api/weapons|armour|trappings`, `/api/lores`, `/api/spells` — list endpoints, book-filtered, enriched per `api-surface.md` §1
- [ ] `/api/careers`, `/api/careers/{slug}`, `/api/careers/graph` — including choice-group projection and the `CareerExit` graph
- [ ] `/api/statblocks`, `/api/statblocks/{slug}` — full enrichment: null-safe characteristics, resolved special rules, weapon qualities with descriptions, effective skill values, polymorphic career reference
- [ ] `/api/tables/{code}` — namespaced lookup, 404 on either half failing to resolve
- [ ] ETag + `Cache-Control` + Output Caching keyed on the resolved book filter
- [ ] Integration test suite against a real built `rules.sqlite`, covering every I/O matrix row above

**Acceptance Criteria:**
- Given no `?books=` and an anonymous caller, every list endpoint returns all books' content.
- Given `?books=WFRPCore`, every list endpoint returns only `WFRPCore` content — parameterised across all of them.
- Given `?books=` (present, empty), every list endpoint returns an empty set and the response is flagged `booksExplicitlyEmpty: true`, distinguishable from a filter that merely matched nothing.
- Given the Skeleton stat block, `characteristics.int`/`wp`/`fel` serialise as JSON `null`; given the Zombie stat block, `characteristics.bs` serialises as `0`.
- Given any stat block skill, `effectiveValue` equals `WFRP.Rules.Derived.Characteristics.EffectiveSkillValue(characteristic, mastery)`, or `null` if the characteristic is `null`.
- Given a stat block referencing a `SpecialRule`, the response contains the rule's resolved `text` and no `See X for rules` string appears anywhere in any response body across the test suite.
- Given `GET /api/tables/WFRPCore:2-5`, the table and its entries are returned; given an unresolvable code, `404` with an `ErrorEnvelope` naming it.
- Given two requests to the same route+query within one test run, `ETag` values are identical; given a changed build identifier, the `ETag` changes.
- Calling `SaveChanges`/`SaveChangesAsync` on `RulesDbContext` throws.
- `dotnet build WFRP.sln` is clean; the full integration suite passes against a `rules.sqlite` built fresh from the committed seed.

## Design Notes

**Why story 13 is built before story 12 despite the number.** `stories.yaml` numbers the Browse UI 12 and this API 13, but story 12's own description calls itself "the read-only surface over the rules API" and its `invoke_dev_with` assumes live `GET` calls, Zod-validated real responses, and TanStack Query — none of which can exist before this story does. Stories 9 and 10's frozen specs already reference "story 13" as `WFRP.Api`/`RulesDbContext` by name (`9-rules-engine-core.md`, `10-...md`), so the numbering itself is not a mislabel to fix — the two stories are simply sequenced by need rather than by number, the same way `stories.yaml`'s own commit history notes story 12 (in an earlier draft) landing ahead of 14/15 "by dependency rather than phase." This story is implemented and merged first; story 12 follows and finally has something real to call.

**Why `RulesDbContext` is hand-mapped against `schema.py` rather than scaffolded from `data-model.md`.** `data-model.md` is the spec's prose description of the rules store and it has drifted in small, real ways from what the loader actually built (the fix-pass and story-8c additions documented at the top of `schema.py` — `GroupIndex` on `StatBlockSkill`, the wildcard/`ChooseN` `CHECK` columns, nullable `Weapon.Encumbrance`/`Availability`, `StatBlock.RaceId` as a real FK). `schema.py` is executable and is what produces the actual `rules.sqlite` this story's tests run against, so it is the only correct source for the EF mapping — treating `data-model.md` as authoritative here would silently break on the first real query.

**Why the ETag is a build identifier, not a payload hash.** AD-9 says the artifact is valid until the next deployment. Hashing every response body on every request to prove that is wasted work when a single value already carries the same guarantee: combine an assembly-version/git-sha-style build identifier (set once at startup) with the route and resolved book-filter set. Two requests in the same deployment always produce the same `ETag` for the same query; a new deployment changes the identifier and therefore every `ETag`, satisfying `verification.md` §3's "ETags are stable across requests and change across deployments" without re-serializing anything to check.

**Why the saved-character exemption isn't behaviourally implemented here.** AD-10 requires a single resolver that always ignores the book filter for saved-character resolution — but there is no `Character` entity until story 14, so there is nothing yet to resolve. This story's job is to make sure that exemption is *cheap* to add later: the global filter lives entirely in `RulesDbContext.OnModelCreating`, and any query that needs to bypass it calls the ordinary EF Core `.IgnoreQueryFilters()` on that same context — no per-entity opt-out plumbing, no second code path. Story 14 writes the actual single resolver; this story just avoids building anything that would make that resolver need to fight the filter.

**Why `UserBookPreference` is created here but not written to yet.** `IBookFilter`'s three-tier fallback chain is a real, tested behaviour of this story (`data-model.md` §2.6), and a fallback tier that can never contain a row is not really implemented, it's aspirational. Creating the table and the read path now — with no write endpoint, since none is specified anywhere in `api-surface.md` — means story 12's settings screen adds exactly one thing (a write route) instead of also having to reach back into this story's filter logic.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — clean.
- `python tools/build-rulesdb/build.py` (or equivalent) — produces a fresh `rules.sqlite` from the committed seed, used by the integration suite.
- `dotnet test` (or the `tests/api` project directly) — full integration suite green, including every book-filter, enrichment, ETag, and write-guard case above.

## Suggested Review Order

**Start here — the guarantee everything else leans on**
- `RulesDbContext`'s global query filter and `IBookFilter`'s fallback chain; the explicit-empty-vs-absent distinction and its test.

**The enforcement that keeps the artifact immutable**
- `Mode=ReadOnly` connection string, the `SaveChanges` override and its test, absence of any `RulesDbContext` migration.

**The rule this project keeps needing to re-assert**
- `effectiveValue`'s call into `WFRP.Rules.Derived.Characteristics`, its null-propagation case, and the absence of any second formula implementation in `WFRP.Api`.

**The book-faithful detail**
- Special-rule resolution (no dangling `See X` strings), null-vs-zero characteristic serialisation, the polymorphic `CareerSlug` resolution.

**Boundary hygiene**
- No `/api/characters*`/`/api/encounters*`/`/api/generate*`/`/api/roll*`/`/api/slaughter-margin` route exists yet; no rate-limiting middleware; no career choice-group resolution; `UserBookPreference` has no write route.

**Deferred, not built here**
- Browse UI (story 12), the saved-character resolver's real behaviour (story 14), roll endpoints (story 26), generation (story 16), slaughter margin runtime endpoint (story 20).

</frozen-after-approval>

## Suggested Review Order

**Cross-book enrichment — the seam every patch below reinforces**

- The pattern: filter decides *what's listed*, `IgnoreQueryFilters()` decides *what a listed row embeds* — never let the filter gut an embedded reference.
  [`RulesQuery.cs:8`](../../../../src/WFRP.Api/Filtering/RulesQuery.cs#L8)

- `RulesDbContext`'s global query filter, wired from the request-scoped `IBookFilter` — the one place every list endpoint inherits filtering from, by construction.
  [`RulesDbContext.cs:25`](../../../../src/WFRP.Api/Data/Rules/RulesDbContext.cs#L25)

- A table's successor can live in a book the active filter excludes — the same cross-book seam, closed here with an explicit unfiltered re-read rather than an `Include`.
  [`TablesEndpoints.cs:49`](../../../../src/WFRP.Api/Endpoints/Rules/TablesEndpoints.cs#L49)

- Cross-book weapon qualities now carry their own `Book`, matching every other catalog DTO, instead of leaving the client to guess.
  [`RulesEnrichment.cs:23`](../../../../src/WFRP.Api/Filtering/RulesEnrichment.cs#L23)

**Filter-parameter correctness — review-triage patches**

- `type`/`kind`/`faction`/`lore` were `LIKE`-matched against exact-match query params, letting a caller widen the match with `%`/`_`; switched to `==`.
  [`CareersEndpoints.cs:20`](../../../../src/WFRP.Api/Endpoints/Rules/CareersEndpoints.cs#L20)

- Free-text `q` search now escapes `%`/`_` before wrapping in a `LIKE` pattern, so a literal wildcard character in a search term behaves as a literal.
  [`LikeSearch.cs:7`](../../../../src/WFRP.Api/Filtering/LikeSearch.cs#L7)

- Table-code lookup was case-sensitive on the book half while `SourceBookCatalog` is case-insensitive; now resolves the canonical code before querying.
  [`TablesEndpoints.cs:35`](../../../../src/WFRP.Api/Endpoints/Rules/TablesEndpoints.cs#L35)

- All of a caller's `UserBookPreference` rows disabled is now the same explicit "no books selected" signal as `?books=` present-and-empty, not silently indistinguishable from "no results."
  [`BookFilter.cs:44`](../../../../src/WFRP.Api/Filtering/BookFilter.cs#L44)

**Data integrity and fail-fast startup**

- `UserBookPreference.UserId` now has a real foreign key to `AppUser.Id` with cascade delete, closing the orphaned-row gap.
  [`AppDbContext.cs:31`](../../../../src/WFRP.Api/Data/AppDbContext.cs#L31)

- The API now fails fast at startup with a clear message if `rules.sqlite` is missing, instead of an opaque SQLite error on the first request.
  [`Program.cs:120`](../../../../src/WFRP.Api/Program.cs#L120)

**Peripherals**

- `If-None-Match: *` is now honoured per spec, not just an exact `ETag` match.
  [`RulesCache.cs:43`](../../../../src/WFRP.Api/Caching/RulesCache.cs#L43)

- Test-artifact builder no longer deadlocks on a chatty `stdout`, kills a hung build process on timeout, and surfaces `stderr` in the failure message.
  [`RulesDbArtifact.cs:60`](../../../../tests/WFRP.Api.Tests/Infrastructure/RulesDbArtifact.cs#L60)

- Dead code removed: `SourceBookCatalog.CodeFor` had no callers anywhere in the diff.
  [`SourceBookCatalog.cs`](../../../../src/WFRP.Api/Filtering/SourceBookCatalog.cs)

- New coverage: cross-book quality/successor resolution under a partial filter, `CareerGraph`'s `&&` two-sided visibility check under a partial filter, `/api/books`, and every list endpoint's narrowing filter.
  [`EnrichmentTests.cs`](../../../../tests/WFRP.Api.Tests/Rules/EnrichmentTests.cs), [`CareersTests.cs`](../../../../tests/WFRP.Api.Tests/Rules/CareersTests.cs), [`BooksEndpointTests.cs`](../../../../tests/WFRP.Api.Tests/Rules/BooksEndpointTests.cs)

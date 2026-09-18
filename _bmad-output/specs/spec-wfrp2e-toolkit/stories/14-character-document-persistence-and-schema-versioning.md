---
title: 'Story 14 — Character document, persistence and schema versioning'
type: 'feature'
created: '2026-09-18'
status: 'done'
baseline_commit: 'dae5856873eb6c264ee09a63698878ff449c3ae3'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-1d-user-document-schemas.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 9–13 built the rules engine and rules API, but no path exists to save or load a user-authored character — every later story (advancement engine, character builder, encounter runtime) depends on this shape existing first.

**Approach:** Add a `CharacterDocument` Postgres entity to the existing `AppDbContext`, validate the incoming JSON against `data/schema/character.v1.schema.json` and the four writer-enforced invariants before persisting, resolve every slug reference against `RulesDbContext` at the write boundary (AD-11), and expose owner-scoped create/read/update/list/delete endpoints under `Endpoints/Characters/`.

## Boundaries & Constraints

**Always:**
- Two DbContexts, no cross-store joins. Slug resolution queries `RulesDbContext` with `IgnoreQueryFilters()` (embedded refs bypass the book filter) — follow `Filtering/CareerReferences.cs`'s batch dictionary-resolve pattern.
- `baseCharacteristics` and `advances` stored separately, never merged on write. Current values are computed via `WFRP.Rules.Characteristics` helpers at read time, never persisted.
- `advances.IP` and `advances.FP` are forbidden — reject any document that sets them.
- Write-time invariants (schema does not express these): `0 <= state.wounds <= base.W + advances.W`; `state.fortune <= state.fate`; `xp.spent <= xp.total`.
- `schemaVersion` is mandatory and must equal `1` — no predecessor version exists yet, so an unknown/missing version is refused outright, not migrated.
- `race` is a bare slug validated against the `Race` entity.
- Every character row carries `OwnerId`; reads/writes are scoped to the owner. A request from a non-owner returns 404 (never 403), matching `AuthEndpoints.cs:30`'s existence-hiding precedent.
- JSON payload validates against `data/schema/character.v1.schema.json` + `common.schema.json` server-side before EF Core persists it — this is the authoritative contract, not merely the client's Zod check.
- Add the new table to `PostgresFixture.ResetDatabaseAsync`'s TRUNCATE list.

**Ask First:**
- Which .NET JSON Schema validation library to add — none is currently referenced (`JsonSchema.Net` vs `NJsonSchema`).
- Whether an unresolved slug reference refuses the whole write (proposed default) or persists with the slug flagged — `CareerReferences.ResolveAsync` itself stays silent on misses and lets the caller decide; character writes need an explicit choice.

**Never:**
- No `WFRP.Web` client work — persistence contract only.
- No XP/advancement legality logic (story 15 builds on `state`/`careerHistory` this story stores).
- No encounter-document work (separate schema, independent versioning, out of scope).
- No migration FROM a real prior version — v1 is first, so the migration pipeline is scaffolded with a registration point only.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Valid new character | Well-formed v1 document, all slugs resolve, owner authenticated | 201 + persisted row + `Location` header | N/A |
| Missing `schemaVersion` | Document lacks the field | 400 `ErrorEnvelope` | Code names the field; nothing persisted |
| Unresolvable slug | e.g. `careerSlug` not found in `RulesDbContext` | 400 `ErrorEnvelope` naming slug + field (AD-11) | Nothing persisted |
| `advances.IP` set | Document sets `advances.IP > 0` | 400 refusal, rule text "no IP advances" | Nothing persisted |
| Wounds out of bounds | `state.wounds` > `base.W + advances.W`, or < 0 | 400 refusal citing the wounds invariant | Nothing persisted |
| Fortune exceeds Fate | `state.fortune > state.fate` | 400 refusal citing the invariant | Nothing persisted |
| XP overspent | `xp.spent > xp.total` | 400 refusal citing the invariant | Nothing persisted |
| Non-owner access | User B requests GET/PUT/DELETE on User A's character | 404 | Existence hidden |
| Unauthenticated request | No session cookie | 401 | Existing cookie-auth middleware |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Data/AppDbContext.cs` -- existing Postgres context (DbSets: `AllowlistEntries`, `AppUsers`, `UserBookPreferences`) -- add `DbSet<CharacterDocument> Characters` here
- `src/WFRP.Api/Data/AppUser.cs`, `UserBookPreference.cs` -- existing entity shape to mirror (`Id` Guid, unique index, `CreatedUtc`)
- `src/WFRP.Api/Filtering/CareerReferences.cs` -- precedent: batches distinct slugs, queries `RulesDbContext.IgnoreQueryFilters()`, returns a resolve dictionary, no throw on miss — extend the pattern to race/skill/talent/weapon/armour/trapping/spell/insanity/injury slugs
- `src/WFRP.Api/Endpoints/AuthEndpoints.cs:30` -- `Results.NotFound()` ownership-hiding precedent
- `src/WFRP.Api/Endpoints/ErrorEnvelope.cs` -- `record ErrorEnvelope(string Code, string Message, string? Field)`, the one error shape to reuse
- `src/WFRP.Api/Endpoints/Settings/` -- `MapGroup` + `AntiforgeryEndpointFilter` precedent for state-changing endpoints (stories 12/13)
- `src/WFRP.Rules/Derived/Characteristics.cs` -- `CurrentCharacteristic`, `StrengthBonus`, `ToughnessBonus` — compute current values, never persist them
- `data/schema/character.v1.schema.json`, `data/schema/common.schema.json` -- authoritative JSON Schema (Python-tooling origin, unreferenced by C# today) — the single source of truth to validate against, not to duplicate
- `_bmad-output/implementation-artifacts/spec-1d-user-document-schemas.md` -- full character-document field list (read-only reference)
- `tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs` -- Testcontainers Postgres fixture; `ResetDatabaseAsync` TRUNCATEs `"AppUsers","AllowlistEntries","UserBookPreferences"` — add `"Characters"`
- `tests/WFRP.Api.Tests/Infrastructure/ApiFactory.cs`, `TestAuth.cs` -- `/__test/simulate-login` seam for authenticated integration tests
- `tests/WFRP.Api.Tests/Settings/` -- folder/naming precedent for new `tests/WFRP.Api.Tests/Characters/`

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Api/Data/CharacterDocument.cs` -- new entity: `Id`(Guid), `OwnerId`(FK→AppUser, cascade), `SchemaVersion`(int), `Name`(string, denormalized from the document for list queries), `Document`(jsonb), `CreatedUtc`, `UpdatedUtc` -- the Postgres row shape
- [x] `src/WFRP.Api/Data/AppDbContext.cs` -- add `DbSet<CharacterDocument>` and FK/index config -- wire the entity in
- [x] EF Core migration `AddCharacterDocument` -- creates the `Characters` table
- [x] `src/WFRP.Api/Characters/CharacterSchemaValidator.cs` -- loads `character.v1.schema.json` + `common.schema.json` (copy to output dir), validates raw JSON before deserialize -- server-authoritative contract enforcement
- [x] `src/WFRP.Api/Characters/CharacterReferenceValidator.cs` -- AD-11 batch slug resolution against `RulesDbContext.IgnoreQueryFilters()`, following `CareerReferences.cs`; refuses naming the first unresolved slug + field
- [x] `src/WFRP.Api/Characters/CharacterInvariants.cs` -- pure checks for the four write-time invariants, returning the `ErrorEnvelope` shape
- [x] `src/WFRP.Api/Characters/CharacterMigrations.cs` -- `schemaVersion -> transform` registration point; v1 has no predecessor, so this registers the pipeline shape with nothing to run yet
- [x] `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` -- `MapGroup("/api/characters")`: `POST` (antiforgery + schema + reference + invariant validation), `GET /{id}` (owner-only, else 404), `GET` (list mine), `PUT /{id}` (owner-only, same pipeline), `DELETE /{id}` (owner-only)
- [x] `tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs` -- add `"Characters"` to the TRUNCATE list
- [x] `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs` -- covers every I/O Matrix row via `ApiFactory` + `TestAuth`

**Acceptance Criteria:**
- Given an authenticated user posts a valid v1 character document, when saved, then a `Characters` row exists with `SchemaVersion = 1` and the response echoes the persisted id.
- Given a document referencing an unresolvable slug, when posted, then the API returns 400 naming the slug and field, and persists nothing.
- Given a document setting `advances.IP` or `advances.FP`, when posted, then the API refuses citing the forbidden-advance rule and persists nothing.
- Given `state.wounds`, `state.fortune`, or `xp.spent` violating its invariant, when posted, then the API refuses citing that invariant and persists nothing.
- Given a character owned by user A, when user B requests it, then the API returns 404.

## Design Notes

The document is stored as a single `jsonb` column, not decomposed into relational columns — enrichment and derived-value computation happen in `WFRP.Rules` at read time (AD-13), so the row need only round-trip the raw contract. `Name` is denormalized onto the row purely so list views avoid parsing `jsonb` per request; it is copied from `document.name` on every write, never edited independently.

The migration pipeline is a registration point (`schemaVersion -> Func<JsonNode, JsonNode>`) with nothing registered yet, so story-15+'s `v2` costs one function, not a redesign.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Api.Tests` -- expect all pass, including new `Characters/*` tests
- `dotnet ef migrations add AddCharacterDocument --project src/WFRP.Api` -- expect a clean, reviewable migration
- `dotnet build` -- expect 0 warnings/errors

## Suggested Review Order

**The write-boundary pipeline — the story's core guarantee**

- Entry point: every write runs invariants, then schema, then reference resolution, in that order.
  [`CharacterEndpoints.cs:165`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L165)

- Write-time invariants the schema can't express (forbidden IP/FP advances, wounds/fortune/xp bounds); guards non-object JSON so a malformed body defers to schema validation instead of throwing.
  [`CharacterInvariants.cs:16`](../../../../src/WFRP.Api/Characters/CharacterInvariants.cs#L16)

- Server-authoritative shape check against `character.v1.schema.json`; the deepest-node picker so an `anyOf` (slug vs. qualified-slug) failure reports the real cause, not rollup noise.
  [`CharacterSchemaValidator.cs:41`](../../../../src/WFRP.Api/Characters/CharacterSchemaValidator.cs#L41)

- AD-11 batch slug resolution against `RulesDbContext.IgnoreQueryFilters()`, extending `CareerReferences.cs`'s pattern to every entity family a character can reference.
  [`CharacterReferenceValidator.cs:24`](../../../../src/WFRP.Api/Characters/CharacterReferenceValidator.cs#L24)

**Endpoints — ownership, TypedResults, and the concurrency race**

- `POST /api/characters`: antiforgery + the full validation pipeline before persist.
  [`CharacterEndpoints.cs:34`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L34)

- `PUT /api/characters/{id}`: same pipeline, plus the `DbUpdateConcurrencyException` → 404 guard for a row deleted mid-request.
  [`CharacterEndpoints.cs:96`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L96)

- `DELETE /api/characters/{id}`: owner-only, same concurrency guard.
  [`CharacterEndpoints.cs:135`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L135)

- `GET /{id}` and list: ownership scoping, non-owner returns 404 not 403.
  [`CharacterEndpoints.cs:66`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L66)

**The Postgres row and its migration**

- `CharacterDocument` entity — `jsonb` document, denormalized `Name`, owner FK.
  [`CharacterDocument.cs:12`](../../../../src/WFRP.Api/Data/CharacterDocument.cs#L12)

- `AppDbContext` wiring — `DbSet`, jsonb column type, cascade FK.
  [`AppDbContext.cs:14`](../../../../src/WFRP.Api/Data/AppDbContext.cs#L14)

- The migration pipeline's registration point — nothing registered yet, v1 has no predecessor.
  [`CharacterMigrations.cs:12`](../../../../src/WFRP.Api/Characters/CharacterMigrations.cs#L12)

**Peripherals**

- Test coverage for the full I/O matrix plus the patch-round additions (PUT validation failures, antiforgery on PUT/DELETE, all 8 extended slug fields, nested schema-error selection).
  [`CharacterEndpointsTests.cs`](../../../../tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs)

- Test-isolation TRUNCATE list addition.
  [`PostgresFixture.cs`](../../../../tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs)

- EF Core migration and model snapshot (generated, not hand-reviewed line-by-line).
  [`20260918123224_AddCharacterDocument.cs`](../../../../src/WFRP.Api/Migrations/20260918123224_AddCharacterDocument.cs)

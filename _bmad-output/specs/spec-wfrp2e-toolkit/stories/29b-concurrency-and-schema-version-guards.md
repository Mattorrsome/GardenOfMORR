---
title: 'Story 29b — Concurrency and schema-version guards'
type: 'hardening'
created: '2026-10-13'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/14-character-document-persistence-and-schema-versioning.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/27-encounter-runner.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/29a-rate-limiting-margin-endpoint-and-specialisation.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'f5762b5'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Three deferred gaps in how `WFRP.Api` writes and reads the two jsonb documents:

1. **Lost updates** (DW-37, DW-58). Character PUT/DELETE/advance/vampire-overlay (`CharacterEndpoints.cs:182,221,255,335`) and every encounter write (`EncounterEndpoints.cs:70-76`) are last-write-wins (`EncounterEndpoints.cs:209`). The encounter runner's `writeCharacterState` runs GET-then-PUT on a character the builder may also have open (`useEncounter.ts:64-70`). Every `DbUpdateConcurrencyException` is mapped to 404 (`CharacterEndpoints.cs:211,241,320,400`, `EncounterEndpoints.cs:548-551`).
2. **No future-version or downgrade guard** (DW-59, DW-40). Reads migrate only when `SchemaVersion < CurrentVersion` (`CharacterEndpoints.cs:983,1038,368`, `EncounterEndpoints.cs:500`). A row written by a newer deploy, still present after a Render rollback (story 28), is served unmigrated, and a PUT from the older app then overwrites it and drops the newer fields. `Migrate` treats `from > target` as a no-op (`CharacterMigrations.cs:23`, `EncounterMigrations.cs:22`), and `Steps` is a plain static `Dictionary` (`:14`/`:12`).
3. **Migrated characters are never re-validated** (DW-45), although `CharacterSchemaValidator.cs:11-13` says they are. The five `MigratedDocument` callers (`CharacterEndpoints.cs:270,431,457,490,543`) also don't catch the migration's `InvalidOperationException`, so a bad row returns a 500. That breaks AD-3.

**Approach:** Use Postgres `xmin` as the EF concurrency token on both document tables, expose it as `version` in the JSON response, and have clients send it back in `If-Match`. Map `DbUpdateConcurrencyException` to 404 or 409 in one shared save helper. Put all version handling behind one read seam per document type, modelled on `EncounterEndpoints.TryRead` (`:495-522`), so every reader gets the newer-version refusal, the migration-failure envelope and post-migration validation from one place.

## Boundaries & Constraints

**Always:**
- **Concurrency token is Postgres `xmin`, no new column (DECIDED, Matthew, 2026-10-13).** `uint Version` mapped with `.IsRowVersion()` (Npgsql maps it to `xmin`) on `CharacterDocument` and `EncounterDocument`.
- **Wire: `version` in the JSON response body + `If-Match` request header (DECIDED, Matthew, 2026-10-13).** Add `version` to `CharacterResponseDto` and `EncounterResponseDto`; `apiGet` stays body-only, no `ETag` response header. PUT and DELETE honour `If-Match: "<version>"`.
- **`If-Match` is optional (DECIDED, Matthew, 2026-10-13).** Absent → the write is accepted, last write wins (keeps curl/tests simple). Present and stale → 409 `edit_conflict`, nothing persisted. Every in-app writer sends it.
- Server-side read-modify-write routes (advance, vampire-overlay, combatants, damage) need no header; the token alone turns their race into 409.
- **404 vs 409.** A `DbUpdateConcurrencyException` maps to 404 only if the row is gone, otherwise 409 `edit_conflict`. Put that once in a shared save helper used by every character and encounter write (replaces the four character catch sites and `TrySaveAsync`).
- **Version seam:** one `TryReadDocument(row, out doc, out error)` per type. A row with `SchemaVersion > CurrentVersion` is refused (`document_from_newer_version`, 409) on read and on PUT. A stale row is migrated and then schema-validated (validation runs only when a migration ran). Any failure is an `ErrorEnvelope`, never a 500: migration throwing `InvalidOperationException` → `character_migration_failed` / `encounter_migration_failed`; post-migration schema failure → the same code naming the version. Every character reader goes through it: `Project`, all five `MigratedDocument` callers, vampire-overlay's inline copy, and `CombatantResolver` (so roll endpoints and story 29a's margin endpoint inherit it).
- `Migrate` throws when `from > target`.
- **`Steps` registry becomes a `ConcurrentDictionary`; `Register` is kept (DECIDED, Matthew, 2026-10-13).** One-word change per file; the `EncounterEndpointsTests.cs:610-640` seam keeps working.
- **Client 409 UX: error banner with a Reload action (DECIDED, Matthew, 2026-10-13).** Reload fetches the fresh copy (and its new `version`); local edits are discarded. The banner is a `role="alert"` with a real button. Applies to the character builder save, the encounter runner and its `writeCharacterState`.

**Never:**
- No auto-merge, no "overwrite anyway", no diff/merge view, no silent client retry on 409.
- Don't use `UpdatedUtc` as the concurrency token. .NET ticks are 100 ns and Postgres `timestamp` stores µs, so values don't round-trip.
- No `428 Precondition Required`; a missing `If-Match` is never an error.
- No new column or EF migration for the token unless `dotnet ef migrations add` emits a non-empty one (xmin is a system column).
- No rate limiting or specialisation work here (story 29a).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error |
|---|---|---|---|
| Two tabs PUT same character | both hold version 7, both send `If-Match: "7"` | first 200 (new `version`); second 409 | `edit_conflict` |
| PUT without `If-Match` | header absent | 200, last write wins | N/A |
| DELETE with stale `If-Match` | row changed since read | 409, row kept | `edit_conflict` |
| Two vampire-overlays race | both pass the not-vampire check | one 200, one 409 | `edit_conflict` |
| Concurrent delete then PUT | row gone | 404 as today | `NotFound` |
| Encounter runner fortune spend | builder saved the character in between | 409; banner + Reload | `edit_conflict` |
| Client Reload | user clicks Reload on the banner | fresh document and `version` replace local state; local edits gone | N/A |
| Row from newer deploy | `SchemaVersion 3`, app at 2 | GET/list/PUT/advance/roll/margin/encounter GET refused; row never overwritten | 409 `document_from_newer_version` |
| Stale row, bad migration | v1 migrates to invalid v2 | refused, never 500 | `character_migration_failed` |
| Stale row, migration throws | registered step throws `InvalidOperationException` | refused, never 500, on all five `MigratedDocument` callers | `character_migration_failed` |
| Downgrade call | `Migrate(doc, 3, 2)` | throws | N/A (programming error) |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Data/{CharacterDocument,EncounterDocument}.cs`, `AppDbContext.cs:36-51`: add `Version` + `IsRowVersion()`. Check that `dotnet ef migrations add` produces an empty migration (xmin is a system column). Ship none if it is empty.
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs`: `TryReadDocument` replaces `Project`/`MigratedDocument`/`TryProject` (`:980-1068`) and the vampire-overlay inline copy (`:368`); `If-Match` checks on PUT (`:182`) and DELETE (`:221`); the shared save helper replaces the catches at `:211,241,320,400`.
- `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs`: add the `>` guard to `TryRead` (`:495-522`), `If-Match` on PUT/DELETE, 409 in `TrySaveAsync` (`:541`, catch at `:548-551`).
- `src/WFRP.Api/Characters/CharacterMigrations.cs:14,23`, `Encounters/EncounterMigrations.cs:12,22`: downgrade throw; `Steps` → `ConcurrentDictionary`. `Program.cs:27` `Register` call stays.
- `src/WFRP.Api/Characters/CharacterSchemaValidator.cs:11-13`: the doc comment becomes true (post-migration validation now runs).
- `src/WFRP.Api/Combat/CombatantResolver.cs:53`: call the new seam.
- Web: `lib/api-client.ts` (optional `ifMatch` on `apiPut`/`apiDelete`; a 409 surfaces as a typed conflict error); `lib/schemas.ts:288` (`version`); `features/encounters/{schemas.ts,useEncounter.ts:50-70}` (send the held `version`; `writeCharacterState` sends the GET's `version`); character builder save; `EncounterList.tsx:27`; a shared conflict banner with Reload.

## Tasks & Acceptance

- [ ] xmin token, `version` on both response DTOs, If-Match on PUT/DELETE, shared save helper with the 409/404 split. Tests: stale `If-Match` → 409; absent `If-Match` → 200; parallel overlay → one 409; delete-then-PUT → 404.
- [ ] Version seam. Tests: v3 row → 409 on GET/list/PUT/advance/fear-test/encounter GET, row unchanged afterwards; a registered step yielding invalid output → envelope, not 500; a registered step throwing → envelope on each of the five `MigratedDocument` callers; `Migrate(…, 3, 2)` throws.
- [ ] `Steps` → `ConcurrentDictionary` in both migration classes; `EncounterEndpointsTests.cs:610-640` unchanged and green.
- [ ] Client: `ifMatch` plumbing; 409 banner + Reload in builder and encounter runner (`onError` already refetches, `useEncounter.ts:46`; add the visible banner). Vitest: 409 renders the alert; Reload refetches and replaces local state; axe clean.

**AC:** Given two writers on one version, when both save with `If-Match`, then exactly one gets 409 and neither silently loses data. Given a write without `If-Match`, then it succeeds. Given a newer-version row, when any route reads it, then an envelope is returned and the row is never overwritten. Given a stale row whose migration throws or yields an invalid document, then every reader returns an envelope, never a 500. Given a 409 in the UI, then a banner with Reload appears and Reload replaces local state with the server copy.

## Design Notes

**Why optional `If-Match`.** Every in-app writer sends it, so the guard covers real users; making it optional keeps curl, contract tests and future scripts simple. The cost (a header-less writer can still clobber) is accepted.

**Why `xmin`.** Postgres bumps it on every row update for free; no column, no migration, no clock precision issue (see Never on `UpdatedUtc`). Story 27's `// ponytail:` note in the encounter `PUT` handler (`EncounterEndpoints.cs:209`, "upgrade is an If-Match on UpdatedUtc") is superseded; remove it.

**Why discard on Reload.** A merge view is a feature nobody asked for; the documents are small and one GM owns them. Reload-and-redo is honest and cannot corrupt.

## Verification

`dotnet test WFRP.sln` (Docker running for Postgres); `npm test && npm run build` in `src/WFRP.Web`.

## Suggested Review Order

1. The version seam and `Migrate` guard (data-loss path); every character reader routed through it.
2. Concurrency: the token, the shared save helper's 404/409 split, If-Match.
3. Client 409 banner and Reload.

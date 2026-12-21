# Open sign-in with a block list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any verified Google/Discord account can sign in; an admin can block (and unblock) an account, which ends its session on the next request.

**Architecture:** New `BlockedAccount` table in `AppDbContext`. Every gate that today asks "is there an `AllowlistEntries` row?" asks "is there no `BlockedAccounts` row?" instead. `AllowlistEntries` survives only as the admin flag (`AdminRequirement` unchanged). New admin group `/api/admin/blocks`.

**Tech Stack:** .NET 10 Minimal APIs, EF Core 10 + Npgsql, xUnit + Testcontainers Postgres (Docker must be running), React 19 + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-open-sign-in-design.md`

## Global Constraints

- Never store or log email or display name in a block row or a `signin_refused` line — provider + subject id only (story 10, AD-15).
- Blocking ends access on the very next request for both `Session` and `Provisional` cookies (checked live in `OnValidatePrincipal`).
- Every admin write endpoint carries `.AddEndpointFilter<AntiforgeryEndpointFilter>()` and `RequireAuthorization("Admin")`.
- Errors use the existing `ErrorEnvelope(code, text, field)`.
- Migration is generated, never applied on startup (AD-15).
- Run Api tests with `dotnet test tests/WFRP.Api.Tests` (Docker required); web tests with `npm test` in `src/WFRP.Web`.

## Review Focus

1. Blocked user mid-first-login (holding a provisional cookie) calls complete-profile → 401, no `AppUser` created. Test in Task 1.
2. Blocked then unblocked returning user → straight to a real session (their `AppUser` row was kept). Test in Task 2.
3. Admin tries to block themselves → 400 `cannot_block_self`, no row. Test in Task 2.
4. Block request with blank or unknown display name → 400 `display_name_required` / 404. Test in Task 2.
5. Block endpoints called without an anti-forgery token → 400, no row change. Test in Task 2.

---

### Task 1: Block table and the flipped gate

**Files:**
- Create: `src/WFRP.Api/Data/BlockedAccount.cs`
- Modify: `src/WFRP.Api/Data/AppDbContext.cs` (DbSet + unique index), `src/WFRP.Api/Data/AllowlistEntry.cs` (doc comment: now admin flag only)
- Modify: `src/WFRP.Api/Auth/AllowlistValidation.cs` (`HandleExternalLoginAsync`, `ValidateSessionPrincipal`, `ValidateProvisionalPrincipal`, class/method doc comments)
- Modify: `src/WFRP.Api/Endpoints/AuthEndpoints.cs:58-63` (complete-profile check)
- Create: migration via `dotnet ef migrations add AddBlockedAccounts --project src/WFRP.Api`
- Modify: `tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs:31` (add `"BlockedAccounts"` to the TRUNCATE)
- Modify: `tests/WFRP.Api.Tests/Infrastructure/TestAuth.cs` (`CompleteFirstLoginAsync` seeds an `AllowlistEntry` only when `isAdmin`; update its doc comment)
- Modify: `tests/WFRP.Api.Tests/RevocationTests.cs`, `tests/WFRP.Api.Tests/FirstLoginTests.cs`, `tests/WFRP.Api.Tests/AllowlistTests.cs`

**Interfaces:**
- Produces: `public class BlockedAccount { Guid Id; required string Provider; required string ProviderSubjectId; DateTime CreatedUtc; }` and `AppDbContext.BlockedAccounts` (`DbSet<BlockedAccount>`), unique on `(Provider, ProviderSubjectId)`.
- Produces: `AllowlistValidation.IsBlockedAsync(AppDbContext db, string provider, string providerSubjectId) -> Task<bool>` — the one query every gate uses.

- [ ] **Step 1: Write failing tests**

`FirstLoginTests`:
- Rename `AllowlistedFirstLogin_ProvisionalThenCompleteProfile_IssuesRealSession` → `UnknownAccount_FirstLogin_ProvisionalThenCompleteProfile_IssuesRealSession`; delete its `AllowlistEntries.Add` seeding. Same assertions.
- `CompleteProfile_DisplayNameAlreadyTaken_Returns409AndCreatesNoRow`: delete the allowlist seeding.
- New `BlockedAccount_WithProvisionalCookie_CompleteProfileReturns401_CreatesNoUser`: simulate-login `Google/blocked-mid` (gets provisional cookie), then add `BlockedAccount` row for it, then POST complete-profile with token → `401` (cookie rejected by `ValidateProvisionalPrincipal` or the endpoint check); `Assert.False(db.AppUsers.Any(u => u.ProviderSubjectId == "blocked-mid"))`.

`AllowlistTests`:
- `RefusedSignIn_LogsProviderAndSubjectId_IssuesNoCookie`: seed `BlockedAccount { Provider = "Google", ProviderSubjectId = "blocked-1" }` first and simulate-login `Google/blocked-1`; assert redirect `Location == "/auth/not-authorized"`, no `Set-Cookie`, and the same log shape with `providerSubjectId == "blocked-1"`.
- New `UnknownAccount_SignIn_RedirectsToCompleteProfile`: simulate-login `Discord/stranger-1` → redirect to `/auth/complete-profile`.

`RevocationTests` (rewrite both tests; update the class summary to "blocking"):
- `BlockingAccount_EndsLiveSession_OnVeryNextRequest`: complete first login `Google/block-me`, `/api/auth/me` → 200; insert `BlockedAccount` for it directly in db; `/api/auth/me` → 401.
- `RemovingAdminFlag_DoesNotEndSession_ButRemovesAdminAccess`: admin logs in (`isAdmin: true`); delete their `AllowlistEntries` row; `/api/auth/me` → 200; `GET /api/admin/allowlist` → 403.

- [ ] **Step 2: Run — expect failures**

Run: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~FirstLoginTests|FullyQualifiedName~AllowlistTests|FullyQualifiedName~RevocationTests"`
Expected: compile error (`BlockedAccount` / `BlockedAccounts` undefined).

- [ ] **Step 3: Add `BlockedAccount`, DbSet, index; generate migration `AddBlockedAccounts`**

Doc comment on `BlockedAccount`: who may not sign in; no email, no display name.

- [ ] **Step 4: Flip the gates**

- `IsBlockedAsync` = `db.BlockedAccounts.AnyAsync(b => b.Provider == provider && b.ProviderSubjectId == providerSubjectId)`.
- `HandleExternalLoginAsync`: `if (await IsBlockedAsync(...))` → existing log + redirect; otherwise unchanged.
- `ValidateSessionPrincipal`: replace the allowlist `AnyAsync` with `!await IsBlockedAsync(...)`; keep the `AppUsers` existence check.
- `ValidateProvisionalPrincipal`: same replacement.
- `AuthEndpoints` complete-profile: `if (await AllowlistValidation.IsBlockedAsync(db, provider, subjectId)) return Results.Unauthorized();`
- Update `TestAuth`, `PostgresFixture` as listed.

- [ ] **Step 5: Run the full Api suite — expect pass**

Run: `dotnet test tests/WFRP.Api.Tests`
Expected: all pass (other suites use `CompleteFirstLoginAsync` and must still work with no allowlist row for non-admins).

- [ ] **Step 6: Commit**

```bash
git add src/WFRP.Api tests/WFRP.Api.Tests
git commit -m "Open sign-in: gate on a block list instead of the allowlist"
```

---

### Task 2: Admin block endpoints

**Files:**
- Modify: `src/WFRP.Api/Endpoints/AdminEndpoints.cs` (new group in the same file, next to the allowlist group)
- Create: `tests/WFRP.Api.Tests/BlockTests.cs`
- Modify: `tests/WFRP.Api.Tests/AntiForgeryTests.cs`

**Interfaces:**
- Consumes: `AppDbContext.BlockedAccounts`, `BlockedAccount` (Task 1).
- Produces: `public record BlockRequest(string DisplayName);`
  - `GET /api/admin/blocks` → 200 `[{ provider, providerSubjectId, linkedDisplayName? }]`
  - `POST /api/admin/blocks { displayName }` → 201 `{ provider, providerSubjectId }`, Location `/api/admin/blocks/{provider}/{providerSubjectId}`; 400 `display_name_required` (blank); 404 `user_not_found` (no `AppUser` with that exact `DisplayName`); 400 `cannot_block_self` (target's `Id` == caller's `ClaimTypes.NameIdentifier`); 409 `block_exists` (already blocked, including the `DbUpdateException` race, mirroring the allowlist POST).
  - `DELETE /api/admin/blocks/{provider}/{providerSubjectId}` → 204; 404 if no row.

- [ ] **Step 1: Write failing tests in `BlockTests.cs`** (same `[Collection(PostgresCollection.Name)]` / `ResetDatabaseAsync` shape as `AllowlistTests`)

- `AdminBlocksUser_EndsTheirSession_AndRefusesNextSignIn`: admin + friend (`Discord/friend-b1`, "Friend") log in; admin POST `{ displayName = "Friend" }` → 201; friend `/api/auth/me` → 401; friend simulate-login `Discord/friend-b1` → redirect `/auth/not-authorized`.
- `AdminUnblocks_ReturningUserGetsSessionDirectly`: block then DELETE `/api/admin/blocks/Discord/friend-b2` → 204; friend simulate-login → redirect `/` and `/api/auth/me` → 200; repeat DELETE → 404.
- `BlockTwice_Returns409`.
- `BlockUnknownDisplayName_Returns404`; `BlockBlankDisplayName_Returns400` (code `display_name_required`).
- `AdminBlocksSelf_Returns400_AndCreatesNoRow` (code `cannot_block_self`).
- `GetBlocks_ListsLinkedDisplayName`.
- `NonAdmin_CallingBlocks_Returns403`.

`AntiForgeryTests`: add `AdminBlock_WithoutToken_Returns400_AndCreatesNoRow` and `AdminUnblock_WithoutToken_Returns400_AndLeavesRow`, same shape as the allowlist pair.

- [ ] **Step 2: Run — expect failures**

Run: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~BlockTests|FullyQualifiedName~AntiForgeryTests"`
Expected: 404s from unmapped routes.

- [ ] **Step 3: Implement the `/api/admin/blocks` group** with `TypedResults` per AGENTS.md (the existing allowlist group uses `Results`; leave it).

- [ ] **Step 4: Run full Api suite — expect pass**

Run: `dotnet test tests/WFRP.Api.Tests`

- [ ] **Step 5: Commit**

```bash
git add src/WFRP.Api/Endpoints/AdminEndpoints.cs tests/WFRP.Api.Tests
git commit -m "Add admin endpoints to block and unblock accounts"
```

---

### Task 3: Client copy and docs

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/errorCopy.ts:8-12`
- Modify: `src/WFRP.Web/tests/app/Routes.test.tsx:14-17`
- Modify: `src/WFRP.Web/src/features/auth/CompleteProfile.tsx:11` (comment: "an unblocked, profile-less login")
- Modify: `AGENTS.md` auth bullet (~line 60): "an allowlist gate that is necessary but not sufficient post-sign-in" → open sign-in for any verified Google/Discord account, with an admin block list checked on every request.
- Modify: `docs/specs/spec-wfrp2e-toolkit/stories/10-authentication-allowlist-ownership-and-reference-validation.md` — add an "Amended 2026-12-21" note under the title: sign-in is open; `BlockedAccount` replaces the allowlist gate; `AllowlistEntry` now only carries `IsAdmin`; see the design doc. Do not rewrite the original body.
- Modify: `docs/runbook-first-admin.md` — new steps: sign in and complete profile (no refusal now); read the subject id from the `AppUsers` row (by display name) in Neon; `INSERT INTO "AllowlistEntries" (...) VALUES (..., true, now())`. Later admins/bans via `POST /api/admin/allowlist` and `/api/admin/blocks`.

- [ ] **Step 1: Update the Routes test** — heading stays `"You can't sign in"`; add `expect(screen.getByText('This account has been blocked from The Garden of MORR.')).toBeInTheDocument();`
- [ ] **Step 2: Run — expect fail**: `npm test -- Routes` in `src/WFRP.Web`.
- [ ] **Step 3: Change `not-authorized.text`** to `'This account has been blocked from The Garden of MORR.'`
- [ ] **Step 4: Run web suite — expect pass**: `npm test` in `src/WFRP.Web`.
- [ ] **Step 5: Docs edits** listed above.
- [ ] **Step 6: Commit**

```bash
git add src/WFRP.Web AGENTS.md docs
git commit -m "Update not-authorized copy and docs for open sign-in"
```

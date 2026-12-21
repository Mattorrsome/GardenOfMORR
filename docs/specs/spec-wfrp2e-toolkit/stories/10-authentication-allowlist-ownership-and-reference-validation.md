---
title: 'Story 10 — Authentication, allowlist, ownership and reference validation'
type: 'feature'
created: '2026-09-15'
status: 'ready'
baseline_commit: '03b6c8ba16b26088ddfea2f1208bc3b5e7588ee0'
review_loop_iteration: 0
context:
  - '{project-root}/docs/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/docs/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/docs/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/docs/specs/spec-wfrp2e-toolkit/phasing.md'
  - '{project-root}/docs/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/docs/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/docs/implementation-artifacts/deferred-work.md'
  - '{project-root}/AGENTS.md'
---

> **Amended 2026-12-21:** sign-in is now open to any verified Google or Discord account. A
> `BlockedAccount` row replaces the allowlist gate (checked on every request); `AllowlistEntry`
> now only carries `IsAdmin`. The original text below is kept as written. See
> `docs/superpowers/specs/2026-12-21-open-sign-in-design.md`.

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `WFRP.Api` does not exist yet — this story stands up the project itself, and it does so with the security-critical surface first (CAP-16), not the rules read API (story 13). A successful OAuth sign-in is necessary but **not sufficient**: the site is a closed, hand-run tool for the operator (Matthew) and a small circle of friends, served `noindex, nofollow`, with **no self-service signup path of any kind** (`stack.md:38`). Two chicken-and-egg problems fall out of that "no invitation flow" rule and must be resolved here, since nothing in the existing spec docs resolves them explicitly:

1. **Nobody's `ProviderSubjectId` is knowable in advance** — not a friend's, not the operator's own. Google/Discord only reveal it once someone actually completes an OAuth round-trip. An allowlist keyed on that pair therefore cannot be pre-populated by a form, an invite code, or an email address (email storage is separately forbidden, `stack.md:42`).
2. **The very first allowlist row has no admin to grant it.** Standard admin-bootstrap tricks (seed via config, first-user-is-admin) both need a `ProviderSubjectId` this story cannot obtain ahead of time either.

Both resolve the same way: **a refused sign-in is not a dead end, it is the discovery mechanism.** Every refused callback logs `{ event: "signin_refused", provider, providerSubjectId }` to stdout (AD-15's only logging channel) — no email, no display name, nothing else. The operator reads that line off the Render log stream and inserts the row themselves, either directly (first bootstrap, before any admin exists) or via the small admin endpoint this story also ships (subsequent friends, once the operator's own row exists). There is still no invitation flow: nothing is issued to the invitee, nothing is redeemable, and the friend's only action is "try signing in, then wait to be told to try again."

**Approach:** `src/WFRP.Api/`, ASP.NET Core 10 Minimal APIs, cookie authentication with Google (`Microsoft.AspNetCore.Authentication.Google`) and Discord (the built-in generic OAuth2 handler, `Microsoft.AspNetCore.Authentication.OAuth`, configured against Discord's authorize/token/user endpoints — no third-party Discord package, matching `stack.md:36`'s literal phrasing and AD-15's minimal-dependency posture). `AppDbContext` (Npgsql/Postgres) carries exactly two tables this story needs: `AllowlistEntry` and `AppUser`. Every write endpoint is anti-forgery protected; a `CookieAuthenticationEvents.OnValidatePrincipal` hook re-checks the allowlist and the `AppUser` row on **every request**, so revoking access takes effect on the caller's next call, not on next cookie expiry (this is what "removal must kill live sessions" requires — a sliding-expiry cookie with no server-side recheck would outlive revocation indefinitely).

This story does **not** touch `Character` or `Encounter` — those tables, their JSON-Schema-validated document shapes, and the concrete AD-11 write-boundary reference validator all belong to story 14 (and, for encounters, story 27). Story 10 ships the reusable pieces those stories need — the ownership primitive (`AppUser.Id` as `OwnerId`), the authentication/authorization middleware pipeline, and the pattern this spec's Design Notes lay out for the validator — but there is nothing to validate references *against* yet. Building a placeholder `Character` table here to satisfy AD-11's letter would create the exact two-owners problem AD-13/DW-16 exist to prevent elsewhere: a document shape half-decided in story 10, fully decided in story 14.

## Boundaries & Constraints

**Always:**
- **No self-service path exists anywhere in this story.** No invite codes, no request-access form, no email-based pre-approval. The only way onto the allowlist is: attempt sign-in (refused, logged) → operator reads the log → operator calls `POST /api/admin/allowlist`. Do not build anything the friend can submit, click, or redeem.
- **`AllowlistEntry(Id, Provider, ProviderSubjectId, IsAdmin, CreatedUtc)`, unique on `(Provider, ProviderSubjectId)`.** No email column, no display-name column — the operator identifies a logged subject id by context (they know who they just told to try signing in), not by a stored hint.
- **`AppUser(Id, Provider, ProviderSubjectId, DisplayName, CreatedUtc)`, unique on `(Provider, ProviderSubjectId)` and unique on `DisplayName`** — exactly the shape `data-model.md:185` and `stack.md:41` already specify. **Never add an email column.** `DisplayName` is chosen by the user on first successful login, not derived from the OAuth profile.
- **First-login is two-phase.** A callback that passes the allowlist check but has no matching `AppUser` yet does **not** immediately issue the full session cookie. It issues a short-lived, narrowly-scoped "provisional" cookie (a separate auth scheme, e.g. `"Provisional"`) carrying only `(Provider, ProviderSubjectId)`, and the client is redirected to a choose-your-display-name step. `POST /api/auth/complete-profile { displayName }` reads the provisional cookie, creates `AppUser`, signs the provisional scheme out and the real session in. A `DisplayName` collision returns `409` and the user picks again — do not auto-suffix a name into uniqueness, since `DisplayName` is "the only user-visible identifier" (`stack.md:41`) and a silently-mutated one defeats that.
- **Every refused callback — failed allowlist check, expired provisional cookie, anything — logs exactly one structured stdout line naming `Provider` and `ProviderSubjectId` and nothing else.** This is not incidental logging, it is the load-bearing discovery mechanism Design Notes describes; do not skip it because "it's just a 403."
- **Revocation is checked per request, not per cookie issuance.** `CookieAuthenticationEvents.OnValidatePrincipal` (both the real session scheme and, for its own shorter window, the provisional scheme) re-queries `AllowlistEntry` for the caller's `(Provider, ProviderSubjectId)`; a miss calls `context.RejectPrincipal()` and signs the cookie out. Deleting an `AllowlistEntry` row must therefore end that user's access on their very next request, with no server restart and no waiting for expiry — this is what the story's SECURITY-CRITICAL tag is actually testing.
- **`POST /api/admin/allowlist` and `DELETE /api/admin/allowlist/{provider}/{providerSubjectId}` are gated on the caller's own `AllowlistEntry.IsAdmin == true`**, checked the same way every other authorization check in this codebase will be — not a hardcoded id, not a claim trusted from the OAuth provider. `GET /api/admin/allowlist` (admin-only) lists `{ provider, providerSubjectId, isAdmin, linkedDisplayName? }` for operator visibility — never an email, because none is stored to show.
- **Bootstrapping the very first admin still goes through the log-and-insert path**, manually, once, outside the app (a direct `INSERT` or an ad-hoc script run against the deploy database) — there is no seeded admin, no environment-variable-driven bootstrap account, because that would be exactly the kind of standing secret-as-identity AD-15's "no metrics, no tracing, minimal operational surface" posture argues against. Document the one-time manual step in this story's README/runbook note, not in code.
- **Cookie session (both schemes): `HttpOnly`, `Secure`, `SameSite=Lax`.** The real session scheme has sliding expiry; the provisional scheme is short and fixed (e.g. 10 minutes) since it exists only to bridge one redirect round-trip.
- **Anti-forgery on every state-changing endpoint this story adds**: `complete-profile`, `logout`, the two admin-allowlist writes. The OAuth challenge/callback endpoints are GET redirects protected by the handler's own `state` parameter, not by this app's anti-forgery token — do not add one to a redirect the user's browser initiates by clicking a link.
- **Postgres migrations are an explicit deploy step (AD-15).** `AppDbContext` is registered, a migration is authored and committed, but `Program.cs` never calls `Database.Migrate()` or `EnsureCreated()` on startup. Document the exact `dotnet ef database update` invocation in Verification.
- **Client secrets via .NET user-secrets locally, environment variables in production — never `appsettings.json`, never committed** (AD-15, restated because this is the first story that has a secret to mishandle).
- **`WFRP.Api.csproj` targets `net10.0`** and is added to `WFRP.sln` alongside the existing `WFRP.Rules`/`WFRP.Rules.Tests` entries from story 9.

**Ask First:**
- Whether `WFRP.Api` takes a `ProjectReference` to `WFRP.Rules` in this story. Nothing in story 10's scope calls into the rules engine, and AD-1 only forbids the reverse direction — but wiring the reference now versus waiting for story 13 (the first real caller) is a judgment call with no spec answer. Default to **not** adding it yet (an unused reference is dead weight a reviewer has to explain); flag if the human wants it pre-wired for `WFRP.sln` tidiness.
- The exact provisional-cookie/display-name-picker UX (a dedicated `WFRP.Web` route vs. a minimal server-rendered interim page) — story 11+ owns `WFRP.Web`'s existence, so story 10's API must work correctly against either, and the human may want to defer the picker UI itself to whichever web story lands first while this story ships the API contract alone.

**Never:** any `Character`/`Encounter` table, migration, or endpoint (story 14, story 27); a concrete `IReferenceValidator` implementation with real callers (define the interface shape in Design Notes only — story 14 implements and tests it against the real `Character` table); rate-limiting middleware wiring (the endpoints it would guard — generate, simulate — don't exist until stories 16/20/26; wiring it here against nothing to protect is speculative); storing a provider email anywhere, even transiently in a database column (in-memory during the single OAuth callback request is fine and required to read the claim, but it is never written to a column); an invite code, magic link, or any other redeemable-by-the-invitee artifact; `Database.Migrate()`/`EnsureCreated()` on startup; a hardcoded admin identity in source or config.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error Handling |
|---|---|---|---|
| Unlisted user signs in | valid Google OAuth, `(Provider, ProviderSubjectId)` not in `AllowlistEntry` | refused, redirected to a generic "not authorised" page | stdout log line with provider+subjectId; no cookie issued |
| Allowlisted user, first login | valid OAuth, entry exists, no matching `AppUser` | provisional cookie issued, redirect to display-name step | N/A |
| Complete profile, name free | `POST /api/auth/complete-profile { displayName: "Grethe" }`, valid provisional cookie | `201`, `AppUser` created, real session cookie issued, provisional cookie cleared | N/A |
| Complete profile, name taken | `displayName` already used by another `AppUser` | `409`, no row created | Result-style error envelope naming the field |
| Complete profile, no provisional cookie | direct call, no prior OAuth | `401` | N/A |
| Allowlisted user, returning login | valid OAuth, entry exists, `AppUser` already exists | real session cookie issued directly, no display-name step | N/A |
| Admin adds a friend | `POST /api/admin/allowlist { provider, providerSubjectId }` from an admin session | `201`, `AllowlistEntry` created, `IsAdmin` defaults `false` | `409` if the pair already exists |
| Non-admin calls admin endpoint | same request, caller's `AllowlistEntry.IsAdmin == false` | `403` | N/A |
| Admin revokes access | `DELETE /api/admin/allowlist/{provider}/{id}` | `204`, row removed | `404` if no such entry |
| Revoked user's next request | previously-valid session cookie, `AllowlistEntry` now missing | `401`, cookie signed out server-side | `OnValidatePrincipal` rejects the principal |
| Foreign-book/state CSRF attempt | state-changing POST without a valid anti-forgery token | `400` | Anti-forgery middleware rejects before the handler runs |
| Logout | `POST /api/auth/logout`, valid session | `204`, cookie cleared | N/A |
| `GET /api/auth/me`, no session | no cookie | `401` | N/A |
| `GET /api/auth/me`, valid session | valid cookie | `200 { id, displayName }` | N/A — never returns provider, subject id, or email |

## Code Map

**New in `src/WFRP.Api/`:**
- `WFRP.Api.csproj` — `net10.0`, ASP.NET Core Minimal API web SDK, `Npgsql.EntityFrameworkCore.PostgreSQL`, `Microsoft.AspNetCore.Authentication.Google`.
- `Program.cs` — host bootstrap: `AppDbContext` registration, cookie + Google + Discord (generic OAuth2) authentication schemes, anti-forgery services, `MapGroup("/api/auth")` and `MapGroup("/api/admin")`.
- `Data/AppDbContext.cs` — `DbSet<AllowlistEntry>`, `DbSet<AppUser>`; no `RulesDbContext` reference (that's story 13, a separate `DbContext` over SQLite per AD-10/data-model.md's "two stores, two DbContexts, no cross-store joins").
- `Data/AllowlistEntry.cs`, `Data/AppUser.cs` — entity classes matching the Boundaries shapes exactly.
- `Auth/DiscordAuthenticationExtensions.cs` — the generic-OAuth2-handler configuration for Discord (authorize/token/userinfo endpoints, claim mapping for `sub`/`username`).
- `Auth/AllowlistValidation.cs` — the `OnValidatePrincipal` / `OnTicketReceived` event handlers shared by both providers: allowlist lookup, refusal logging, provisional-vs-real cookie issuance.
- `Endpoints/AuthEndpoints.cs` — `GET /api/auth/login/{provider}`, `POST /api/auth/complete-profile`, `POST /api/auth/logout`, `GET /api/auth/me`.
- `Endpoints/AdminEndpoints.cs` — `GET|POST /api/admin/allowlist`, `DELETE /api/admin/allowlist/{provider}/{providerSubjectId}`, each requiring an `IsAdmin` authorization policy.
- `Authorization/AdminRequirement.cs` (+ handler) — the reusable "caller's own `AllowlistEntry.IsAdmin`" check, written once so story 14+'s ownership checks have a sibling pattern to follow, not a copy to diverge from.

**New in `tests/WFRP.Api.Tests/`** (xUnit + `Microsoft.AspNetCore.Mvc.Testing` `WebApplicationFactory`, Postgres via a disposable test container or `Testcontainers.PostgreSQL`):
- `AllowlistTests.cs` — refusal logs the correct line and issues no cookie; admin add/remove; non-admin `403`.
- `FirstLoginTests.cs` — provisional cookie → complete-profile → real session; display-name collision `409`; no-provisional-cookie `401`.
- `RevocationTests.cs` — a live session's next request fails once its `AllowlistEntry` is deleted (the SECURITY-CRITICAL assertion this whole story exists to prove).
- `AntiForgeryTests.cs` — every state-changing endpoint rejects a request without a valid token.

**Updated:** `WFRP.sln` (adds `WFRP.Api`, `WFRP.Api.Tests`); `.gitignore` if a local Postgres connection string file needs excluding; a short runbook note (`docs/` or this story's own Design Notes, human's choice) documenting the one-time manual first-admin `INSERT`.

## Tasks & Acceptance

**Execution:**
- [ ] `WFRP.Api.csproj`, `Program.cs` skeleton, `WFRP.sln` updated
- [ ] `AppDbContext`, `AllowlistEntry`, `AppUser` entities + initial EF Core migration (committed, not auto-applied)
- [ ] Google authentication scheme wired via `Microsoft.AspNetCore.Authentication.Google`
- [ ] Discord authentication scheme wired via the generic OAuth2 handler against Discord's real endpoints
- [ ] `AllowlistValidation` — refusal path (log line, no cookie), first-login path (provisional cookie), returning-user path (real session cookie)
- [ ] `OnValidatePrincipal` per-request revocation check on the real session scheme
- [ ] `Endpoints/AuthEndpoints.cs` — login, complete-profile, logout, me
- [ ] `Endpoints/AdminEndpoints.cs` + `AdminRequirement` authorization policy
- [ ] Anti-forgery wired on every state-changing endpoint
- [ ] `tests/WFRP.Api.Tests/` — all four suites above, green

**Acceptance Criteria:**
- Given an OAuth sign-in whose `(Provider, ProviderSubjectId)` is not in `AllowlistEntry`, the request is refused, no cookie is issued, and exactly one stdout log line names the provider and subject id and nothing else.
- Given an allowlisted `(Provider, ProviderSubjectId)` with no `AppUser` row, sign-in issues a provisional cookie and no real session cookie.
- Given a valid provisional cookie and an unused `displayName`, `POST /api/auth/complete-profile` creates `AppUser`, returns `201`, and the caller now holds a real session cookie.
- Given a valid provisional cookie and a `displayName` already in use, the same call returns `409` and creates no row.
- Given an admin session, `POST /api/admin/allowlist` creates a new entry and a repeat call with the same pair returns `409`.
- Given a non-admin session, the same call returns `403`.
- Given a live session whose `AllowlistEntry` is then deleted via `DELETE /api/admin/allowlist/...`, the next request from that session returns `401`.
- Given any state-changing endpoint called without an anti-forgery token, the response is `400` and no data changes.
- `dotnet build WFRP.sln` is clean; `WFRP.Api.csproj` has no `Microsoft.EntityFrameworkCore.Sqlite` or `RulesDbContext` reference (that boundary is story 13's, kept clean here so the two `DbContext`s never accidentally merge).

## Design Notes

**Why an invite code was rejected after initially being proposed.** The first pass at this scoping session proposed a single-use invite-code table as the answer to "how does the operator pre-approve someone whose `ProviderSubjectId` is unknowable." `stack.md:38` — an artifact already committed before this story was scoped — explicitly rules that out: *"adding a user is an operator action, with no invitation flow, quota, or self-service request path."* A redeemable code is an invitation flow by definition, however small. The log-and-hand-insert mechanism this spec settles on has no artifact for the invitee to hold, submit, or lose — the only thing that crosses the trust boundary is a stdout line the operator reads and a manual `INSERT`/API call the operator makes, matching "operator action" literally.

**Why the reusable authorization pattern matters for story 14+ even though `AdminRequirement` itself is a one-off.** `AdminRequirement` checks "does the caller's own record say they're authorized to act here" — the exact shape AD-11's later ownership checks (`OwnerId == caller`) and cross-reference checks (`referenced character owned-or-public`) will reuse, just against `Character.OwnerId` instead of `AllowlistEntry.IsAdmin`. Story 14 should follow this story's `IAuthorizationHandler` pattern rather than inventing a second one; this Design Note exists so that reviewer intent is written down once, here, rather than re-derived by whoever scopes story 14.

**The `IReferenceValidator` shape story 14 will need, sketched but not built:** a service taking a caller's `AppUser.Id` and a set of `(EntityType, Id)` references a document claims, returning per-reference `Ok | NotFound | Forbidden`. Story 10 does not implement this — there is exactly one entity kind (`Character`) it would validate against today, and that table doesn't exist — but the shape belongs in this Design Notes section because story 14's spec author should not have to re-derive "what does AD-11 actually need callable" from the architecture spine alone; they can start from this paragraph and data-model.md §2.1/2.5 instead.

**Why per-request revocation checking, not a shorter sliding-expiry window.** A shorter cookie lifetime still leaves a window equal to that lifetime during which a revoked user keeps working — and `stack.md`'s sliding expiry means the window never closes on its own as long as the revoked user keeps clicking. `CookieAuthenticationEvents.OnValidatePrincipal` runs on every authenticated request already, at the cost of one indexed lookup against a two-column unique key — cheap enough at this app's scale (AD-15: one operator, a handful of friends) that there is no tuning knob worth adding.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — expected: clean build, `net10.0`, no disallowed cross-`DbContext` references.
- `dotnet test tests/WFRP.Api.Tests/` — expected: all four suites pass, including the revocation test.
- `dotnet ef migrations add InitialAuth --project src/WFRP.Api` (already committed by the implementer) then, as the explicit deploy step this story documents rather than automates: `dotnet ef database update --project src/WFRP.Api` — expected: `AllowlistEntry` and `AppUser` tables exist in the target Postgres database, and re-running is a no-op.
- Manual: attempt sign-in with an account not on the allowlist against a local run; confirm the refusal log line appears on stdout and contains no email.

## Suggested Review Order

**Start here — the security-critical guarantee this story exists to prove**
- `OnValidatePrincipal`'s per-request allowlist recheck, and `RevocationTests.cs` proving a deleted `AllowlistEntry` ends a live session on its very next request.

**The chicken-and-egg resolution**
- The refusal-logging path (`AllowlistValidation.cs`) and confirm it logs `Provider`+`ProviderSubjectId` only — no email, no display name, nothing else — and confirm nothing in the codebase offers the invitee a code, link, or form.

**The two-phase login**
- Provisional cookie issuance → `complete-profile` → real session, and the `DisplayName` collision `409` path (no silent auto-suffixing).

**Authorization pattern for later stories**
- `AdminRequirement` — confirm it checks the caller's own record, not a hardcoded id or a trusted OAuth claim, since story 14's ownership checks are meant to follow this exact shape.

**Boundary hygiene**
- `WFRP.Api.csproj` has no SQLite/`RulesDbContext` reference; `Program.cs` never calls `Database.Migrate()`/`EnsureCreated()`.

**Deferred, not built here**
- `Character`/`Encounter` tables and the concrete `IReferenceValidator` implementation (story 14, story 27), rate-limiting middleware (stories 16/20/26), the display-name-picker UI (whichever `WFRP.Web` story lands first).

</frozen-after-approval>

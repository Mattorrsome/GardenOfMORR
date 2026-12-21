# Open sign-in with a block list — design (2026-12-21)

## Intent

On the hosted site, anyone with a Google or Discord account can sign in and use the
app — no per-person approval. The operator still needs a way to ban an account.

## Goals

- Any verified Google/Discord login proceeds to complete-profile (first time) or a session.
- Admin can block an account; a blocked account is signed out on its very next request
  and cannot sign in again with that provider account.
- Admin can unblock.

## Non-goals

- Stopping a banned person returning with a different Google/Discord account (IP/device
  bans). Add only if it happens.
- Admin UI. Admin stays API-only, as today.
- Hiding or deleting a blocked user's characters/encounters. Data stays untouched.

## Anti-goals

- Blocking must not be weaker than today's allowlist revocation: next-request sign-out
  for both the session and the provisional cookie, checked live against the database.

## Approaches

1. **New `BlockedAccounts` table (picked).** Gate flips from "has an allowlist row" to
   "has no block row". Allowlist table keeps only the admin flag. Each table means one
   thing.
2. `IsBlocked` column on `AllowlistEntries`. Smaller migration, but one table means
   allowed / admin / banned at once — bug risk on the security path.
3. Config switch (allowlist locally, open in prod). Two models to keep and test; nothing
   needs the allowlist. Dropped.

## Design

- **Data:** `BlockedAccount { Id, Provider, ProviderSubjectId, CreatedUtc }`, unique on
  `(Provider, ProviderSubjectId)`. No email, no display name stored (story 10). One EF
  migration, run as the explicit deploy step (AD-15).
- **Gate** (`AllowlistValidation`): `HandleExternalLoginAsync`,
  `ValidateSessionPrincipal`, `ValidateProvisionalPrincipal`, and the complete-profile
  check in `AuthEndpoints` all switch from "allowlist row exists" to "no block row
  exists". A refused login still logs `signin_refused` (provider + subject id only) and
  redirects to `/auth/not-authorized`.
- **Admin endpoints** (`/api/admin/blocks`, `Admin` policy, anti-forgery on writes):
  - `GET` — list blocks with linked display name.
  - `POST { displayName }` — look up the `AppUser`, block its provider/subject.
    404 if no such user; 409 if already blocked; 400 refusing to block yourself.
  - `DELETE /{provider}/{providerSubjectId}` — unblock.
- **Admin flag:** `AllowlistEntries` keeps `IsAdmin`; `AdminRequirement` unchanged.
  `POST/DELETE /api/admin/allowlist` stay as the way to grant/revoke admin (an entry
  without `IsAdmin` now means nothing — call: leave it, no rename churn).
- **Client:** `not-authorized` copy changes to say the account is blocked
  ("This account has been blocked from The Garden of MORR."). `CompleteProfile` comment
  updated.
- **Docs:** AGENTS.md auth bullet and spec story 10 text: allowlist gate → open sign-in
  with a block list. Runbooks (`runbook-first-admin.md`) checked for allowlist wording.

## Tests

- Rewrite `AllowlistTests` / `RevocationTests` / `FirstLoginTests` to the new rule:
  unknown account signs in; blocked account refused at sign-in; blocking an active
  session (and provisional cookie) ends it on next request; unblock restores sign-in.
- Admin blocks endpoints: auth, anti-forgery, 404/409/self-block cases.
- Client: `not-authorized` copy test if one exists.

## Calls made (not asked)

- Block by display name (what the operator sees), unblock by provider/subject (what
  `GET` returns).
- Blocked user's data left as-is; public characters stay visible.
- `AllowlistEntries` name kept for the admin flag.

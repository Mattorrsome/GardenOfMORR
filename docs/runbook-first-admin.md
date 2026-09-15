# Runbook: bootstrapping the first admin (story 10)

There is no seeded admin and no environment-variable bootstrap — by design (AD-15: no
standing secret-as-identity). The first allowlist row, and the first admin row, are created
by hand, once, the same way every later row is: read a `signin_refused` log line, then insert.

## Steps

1. Deploy `WFRP.Api` and attempt to sign in (Google or Discord) with the operator's own
   account. The callback is refused; stdout logs:
   ```json
   {"event":"signin_refused","provider":"Google","providerSubjectId":"<subject id>"}
   ```
2. Connect to the production Postgres database (Neon) and insert the row directly:
   ```sql
   INSERT INTO "AllowlistEntries" ("Id", "Provider", "ProviderSubjectId", "IsAdmin", "CreatedUtc")
   VALUES (gen_random_uuid(), 'Google', '<subject id from step 1>', true, now());
   ```
3. Sign in again. First login issues a provisional cookie and prompts for a display name
   (`POST /api/auth/complete-profile`); this creates the `AppUser` row and the real session.

From here on, the operator is an admin and can add every other friend through
`POST /api/admin/allowlist` instead of a manual `INSERT` — steps 1-2 above are only ever
needed this one time.

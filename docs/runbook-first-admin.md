# Runbook: bootstrapping the first admin (story 10)

There is no seeded admin and no environment-variable bootstrap — by design (AD-15: no
standing secret-as-identity). Sign-in is open to any verified Google or Discord account, so
the first admin row is created by hand, once: sign in, then insert the admin flag.

## Steps

1. Deploy `WFRP.Api`, sign in (Google or Discord) with the operator's own account and
   complete the profile (`POST /api/auth/complete-profile`). Nothing is refused; this creates
   the `AppUser` row and the real session.
2. Connect to the production Postgres database (Neon) and read the subject id from the
   `AppUsers` row, found by the display name just chosen:
   ```sql
   SELECT "Provider", "ProviderSubjectId" FROM "AppUsers" WHERE "DisplayName" = '<display name>';
   ```
3. Insert the admin row:
   ```sql
   INSERT INTO "AllowlistEntries" ("Id", "Provider", "ProviderSubjectId", "IsAdmin", "CreatedUtc")
   VALUES (gen_random_uuid(), '<provider>', '<subject id from step 2>', true, now());
   ```
4. Sign in again (or reload); the operator is now an admin.

From here on, further admins are added with `POST /api/admin/allowlist`, and people are
banned or unbanned with `POST /api/admin/blocks` and `DELETE /api/admin/blocks/{provider}/{providerSubjectId}`
instead of manual SQL — steps 2-3 above are only ever needed this one time.

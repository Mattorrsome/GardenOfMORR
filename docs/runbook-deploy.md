# Runbook: deploying GardenOfMORR (story 28)

One environment (AD-15): a free Render web service built from `Dockerfile`, a Neon Postgres
database, and `.github/workflows/ci.yml`.

## How a deploy happens

Every PR and push runs the `test` job (all suites plus the rules build). A push to `main` then runs
`deploy`, in this order, each step gating the next:

1. `docker build .` (SPA token lint, rules build with its calibration gate, publish, Chromium).
2. EF Core migration bundle applied to Neon.
3. `POST` to Render's deploy hook. Render builds the same commit and swaps it in.

A failed step stops the chain: the hook is never called and the old image keeps serving. The app
never migrates on startup. Render auto-deploy is off; the hook is the only deploy path, and this job
is the only writer to Neon's schema. Never run `dotnet ef database update` against production by hand.

## One-time setup

1. **Neon.** Create a project and database. Copy its connection string in Npgsql format, e.g.
   `Host=<host>;Database=<db>;Username=<user>;Password=<password>;SSL Mode=Require`.
2. **Render.** New > Blueprint, pick this repo; it reads `render.yaml`. When prompted, fill the
   `sync: false` secrets: `ConnectionStrings__AppDb` (the Neon string), and
   `Authentication__Google__ClientId/ClientSecret`, `Authentication__Discord__ClientId/ClientSecret`.
   Confirm auto-deploy is off (Settings > Build & Deploy). Copy the service's Deploy Hook URL.
3. **OAuth apps.** Register these redirect URIs, `https` only:
   - Google: `https://<render-host>/signin-google`
   - Discord: `https://<render-host>/signin-discord`
4. **GitHub.** Create an environment named `production` (Settings > Environments) and add two
   secrets to it: `NEON_CONNECTION_STRING` (same Neon string) and `RENDER_DEPLOY_HOOK_URL`.
   PR jobs never see them.
5. Push to `main` (or re-run the latest `main` workflow). The first bundle run creates every table,
   including `DataProtectionKeys`.
6. Bootstrap the first admin: [runbook-first-admin.md](runbook-first-admin.md).

## Migration rule: expand, then contract

The bundle runs before the new image is live, so the running (old) image must keep working against
the migrated schema. Add columns/tables first (nullable or defaulted); drop or rename only in a later
deploy, once no live image reads the old shape. Nothing enforces this; review every migration for it.

## Rolling back

Redeploy the previous commit from Render's dashboard (Events > the earlier deploy > Rollback).
Migrations are not reverted automatically; with expand/contract the old image runs on the newer
schema. If a schema change itself must be undone, ship a new forward migration through `main`.

## Operating notes

- **Sessions survive restarts.** Data Protection keys live in Postgres (`DataProtectionKeys`), so a
  cold start after the free tier's idle spin-down or a redeploy does not sign anyone out.
- **TLS proxy.** Render terminates TLS; the app trusts `X-Forwarded-Proto`/`-For` from any sender
  because the container is reachable only through Render's proxy.
- **Health check** is `GET /api/books`. A missing `rules.sqlite` fails startup and the deploy.
- **PDF export** config and memory notes: [export-pdf-deploy.md](export-pdf-deploy.md).
- Logs are stdout only (Render's log view).

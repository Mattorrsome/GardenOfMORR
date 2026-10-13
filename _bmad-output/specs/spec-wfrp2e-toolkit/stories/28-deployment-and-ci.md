---
title: 'Story 28 — Deployment image, CI and the migration-gated deploy'
type: 'infrastructure'
created: '2026-10-13'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/docs/export-pdf-deploy.md'
  - '{project-root}/docs/runbook-first-admin.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/AGENTS.md'
baseline_commit: '093a5a3'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Every story is merged and nothing can ship. The repo has no `Dockerfile`, no `render.yaml`, no `.github/` (`docs/export-pdf-deploy.md`: "There is no Dockerfile in the repo yet"; DW-66: "`find .github -type f` returns nothing"). `rules.sqlite` is gitignored (`.gitignore:16`) and must be built from `data/seed/` and baked into the image (AD-9, `ARCHITECTURE-SPINE.md:120`). Postgres migrations must be "an explicit deploy step, never on startup" (AD-15, `stack.md:9`), but Render's free web service has no pre-deploy command and no shell. Scoping also found two production defects that tests cannot see because tests run without a TLS-terminating proxy and without container restarts:

1. **No forwarded-headers handling.** `grep ForwardedHeaders src/WFRP.Api` is empty. Render terminates TLS and forwards plain HTTP, so `Request.Scheme` is `http` and the Google/Discord middleware builds an `http://…/signin-google` / `/signin-discord` (`DiscordAuthenticationExtensions.cs:26`) redirect URI. Providers reject it (registered URIs are `https`), so **no one can sign in in production**.
2. **Data Protection keys are ephemeral.** No `AddDataProtection` call exists, so keys live in the container's filesystem. The free instance spins down after ~15 min idle (`stack.md:8`) and every deploy replaces the container, so each cold start mints new keys and **every session cookie (14-day sliding, `Program.cs:72-79`), provisional cookie and antiforgery token becomes unreadable**: users are silently signed out after every idle period.

**Approach:** One multi-stage `Dockerfile` that builds the SPA, builds `rules.sqlite` (calibration gate included, AD-8) and publishes the API into a runtime image with Chromium. One GitHub Actions workflow: on every PR and push, run every test suite plus the rules build; on push to `main` only, after tests pass, build the image as a check, apply migrations to Neon with an EF Core migration bundle, then trigger Render's deploy hook. A failed migration never deploys (DECIDED, Matthew, 2026-10-13). Render auto-deploy is off; the hook is the only deploy path. Fix the two defects in `Program.cs`. CI closes DW-66 (DECIDED, Matthew, 2026-10-13).

## Boundaries & Constraints

**Always:**
- **Migrations gate the deploy.** Order in the deploy job: tests green -> `docker build` succeeds -> migration bundle applied to Neon -> deploy hook called. Any failure stops the chain; the hook is never called after a failed step. The app never migrates on startup (AD-15).
- **Migrations must be backward-compatible with the running image** (expand, then contract in a later deploy), because the bundle runs before the new image is live. State this in the runbook; nothing enforces it.
- **`rules.sqlite` is built inside the image build, from the committed seed,** via `tools/build-rulesdb/build.py`. A calibration regression fails `docker build` (AD-8: "if it regresses, the build fails and no artifact ships"). Never copy a locally built `rules.sqlite` into the image, never commit it. `build.py` shells out to `dotnet run --project tools/build-rulesdb/MarginBake` (`build.py:102-110`), so the stage that runs it needs the .NET 10 SDK, Python >= 3.12 and uv.
- **Runtime layout matches the app's defaults,** so production needs no path config: `rules.sqlite` at the content root (`Program.cs:193`), the built SPA in `wwwroot` (`Program.cs:171`), `data/schema/*.json` beside the binaries (copied by `WFRP.Api.csproj:29-34`, verify it survives `dotnet publish`).
- **Chromium installed at image build time, never at container start** (`docs/export-pdf-deploy.md` step 3), at the revision `Microsoft.Playwright` 1.63.0 expects (`WFRP.Api.csproj:18`).
- **Forwarded headers:** `UseForwardedHeaders` with `XForwardedFor | XForwardedProto`, registered before `UseAuthentication`. Render's proxy addresses are not published, so `KnownNetworks`/`KnownProxies` are cleared; this is safe only because the container is reachable solely through Render's proxy. Say so in a comment.
- **Data Protection keys persist in Postgres** via `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore` (`PersistKeysToDbContext<AppDbContext>`, new `DataProtectionKeys` table, new EF migration), with a fixed `SetApplicationName("GardenOfMORR")`. This is the one new package; it is Microsoft's own and replaces what would otherwise be a hand-written `IXmlRepository`. Keys at rest are not encrypted (no key vault on the free tier); note that as a `ponytail:` comment naming the upgrade path.
- **Secrets only from environment** (AD-15). GitHub repository secrets: `NEON_CONNECTION_STRING` (Npgsql format, `SSL Mode=Require`), `RENDER_DEPLOY_HOOK_URL`. Render env vars: `ConnectionStrings__AppDb`, `Authentication__Google__ClientId/ClientSecret`, `Authentication__Discord__ClientId/ClientSecret`, `Export__PrintBaseUrl`. Nothing secret in `render.yaml`, the `Dockerfile` or the workflow (`sync: false` for secret keys in the Blueprint).
- **CI runs every suite the repo already has** with no new test framework: `dotnet test WFRP.sln` (Testcontainers needs the runner's Docker; `ubuntu-latest` has it), `npm ci && npm test && npm run build` in `src/WFRP.Web` (Node pinned to `package.json` `engines` 24.21.0), and `uv run --with pytest --with jsonschema --with referencing pytest -q` (README). Chromium and the built SPA are present before `dotnet test` so the `ChromiumFact` PDF tests run rather than skip (`PdfRendererTests.cs:93-106`).
- `.NET` version from `global.json`; no second source of truth for SDK/Node/Python versions in the workflow beyond what setup actions need.

**Ask First:**
1. Free-tier memory (512 MB) vs Chromium is still an open product decision (`docs/export-pdf-deploy.md`, last paragraph). Ship with `Export:MaxConcurrency=1` (default) and report the measured idle RSS and one PDF render's peak from a local `docker run --memory=512m`; do not change tier or disable PDF without asking.
2. `Export:NoSandbox`: set `true` in `render.yaml` only if Chromium fails to launch in the image without it; report which.
3. Anything that would need a second environment (staging, preview deploys). Declined by AD-15.

**Never:**
- Never run migrations from `Program.cs`, a hosted service, or the container entrypoint.
- Never call the deploy hook from a PR, a fork, or any ref other than `main`; never expose secrets to `pull_request` jobs.
- Never add Asp.Versioning, health-check packages, metrics, tracing or an error-reporting service (AD-15: logs only). Health check uses an existing anonymous route.
- Never weaken `CookieSecurePolicy.Always` or `SameSite=Lax` to make local HTTP work.
- Never commit `rules.sqlite`, `dist/`, a migration bundle binary or any `.env`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| PR opened | any branch, PR to `main` | `test` job runs all suites + rules build; no `deploy` job; no secrets read | any failure -> red check |
| Calibration regression | seed edit drops margins below 80% within one step | `test` job fails in the rules build; `docker build` would also fail | merge blocked by the red check |
| Push to `main`, green | tests pass | `deploy`: image builds, bundle migrates Neon, hook POSTed, Render deploys that commit | N/A |
| Push to `main`, migration fails | bundle exits non-zero | hook not called; old image keeps serving | job red; DB left as the bundle's transaction left it |
| Push to `main`, image build fails | e.g. SPA token lint fails | migration not run, hook not called | job red |
| No pending migrations | bundle run against an up-to-date DB | exits 0, no-op; deploy proceeds | N/A |
| Fresh Neon DB | empty database | bundle creates all tables incl. `DataProtectionKeys`; first-admin runbook then applies | N/A |
| OAuth behind proxy | Render forwards `X-Forwarded-Proto: https` | provider redirect URI is `https://<host>/signin-google` (and `-discord`) | without the fix: provider `redirect_uri_mismatch` |
| Cold start after idle | instance spun down, user returns within 14 days | still signed in; antiforgery token from before the restart still validates | without the fix: 401 / `invalid_antiforgery_token` |
| Redeploy | new image replaces container | same as cold start: sessions survive | N/A |
| Missing `rules.sqlite` | image built wrong | container fails fast with the existing message (`Program.cs:140-146`) | Render marks deploy failed; previous deploy keeps serving |
| PDF export in prod | `GET /api/characters/{id}/export.pdf` | PDF rendered via `Export:PrintBaseUrl` pointing at the container's own port | launch failure -> existing 503 `pdf_unavailable` |
| Robots | any page | `noindex, nofollow` already in `index.html:6`; unchanged | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Program.cs` — add `AddDataProtection().PersistKeysToDbContext<AppDbContext>().SetApplicationName(...)`; add `ForwardedHeadersOptions` + `app.UseForwardedHeaders()` as the first middleware (before `UseAuthentication`, `Program.cs:148`).
- `src/WFRP.Api/Data/AppDbContext.cs` — implement `IDataProtectionKeyContext` (`DbSet<DataProtectionKey> DataProtectionKeys`); new migration `AddDataProtectionKeys` beside the existing ones in `src/WFRP.Api/Migrations/`. `Data/AppDbContextFactory.cs` already gives the bundle a design-time context.
- `tests/WFRP.Api.Tests/Infrastructure/PostgresFixture.cs` — add `"DataProtectionKeys"` to the TRUNCATE list only if tests leave rows that break isolation; otherwise leave it.
- New `Dockerfile` (repo root) + `.dockerignore` (exclude `node_modules`, `bin`, `obj`, `.git`, `.claude`, `_bmad*`, `rules.sqlite`, `dist`). Stages: (1) Node 24.21.0: `npm ci && npm run build` in `src/WFRP.Web`; (2) .NET 10 SDK + uv: `build.py --out /out/rules.sqlite`, `dotnet publish src/WFRP.Api -c Release -o /app`, Chromium install with `PLAYWRIGHT_BROWSERS_PATH` set to a copyable directory; (3) `mcr.microsoft.com/dotnet/aspnet:10.0` runtime with `/app`, `wwwroot` from stage 1, `rules.sqlite`, the browsers directory and Chromium's OS libraries. The implementer picks the Chromium-deps mechanism (the SDK image ships `pwsh` for `playwright.ps1 install --with-deps`; the runtime image does not) and reports the final image size.
- New `render.yaml` — one `web` service, `runtime: docker`, free plan, auto-deploy off, `healthCheckPath: /api/books` (anonymous, cached, touches `rules.sqlite`; `RulesEndpoints.cs:14-15`), env vars per Boundaries with secrets `sync: false`. Bind the app to Render's port explicitly (`ASPNETCORE_HTTP_PORTS` / `PORT`) and set `Export__PrintBaseUrl` to `http://localhost:<that port>`; verify the current Render Blueprint field names against Render's docs at implementation time rather than from memory.
- New `.github/workflows/ci.yml` — jobs `test` (all events) and `deploy` (`needs: test`, `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`, `environment: production`, `concurrency: deploy` with no cancel-in-progress). Deploy: `docker build .` -> `dotnet tool restore`/install `dotnet-ef` 10.x -> `dotnet ef migrations bundle --project src/WFRP.Api -o efbundle --self-contained -r linux-x64` -> `./efbundle --connection "$NEON_CONNECTION_STRING"` -> `curl -fsS -X POST "$RENDER_DEPLOY_HOOK_URL"`.
- `docs/export-pdf-deploy.md` — replace "There is no Dockerfile in the repo yet" with a pointer to the `Dockerfile`; keep the config table.
- New `docs/runbook-deploy.md` — one-time setup (Neon project + connection string; Render Blueprint from `render.yaml`; Google/Discord OAuth apps with `https://<render-host>/signin-google` and `/signin-discord` redirect URIs; the two GitHub secrets; GitHub `production` environment), the expand/contract migration rule, how to roll back (redeploy the previous commit from Render's dashboard; migrations are not auto-reverted), then link `runbook-first-admin.md`.
- `README.md` — add a short "Deploy" section linking `docs/runbook-deploy.md`.
- `_bmad-output/implementation-artifacts/deferred-work.md` — close DW-66 with the commit.

## Tasks & Acceptance

**Execution:**
- [ ] `Program.cs` forwarded headers + Data Protection, `AppDbContext : IDataProtectionKeyContext`, migration `AddDataProtectionKeys`
- [ ] API tests: (a) a request with `X-Forwarded-Proto: https` to the Google challenge yields a `Location` whose `redirect_uri` starts with `https://`; (b) a session cookie issued by one `ApiFactory` instance is accepted by a second instance sharing the same Postgres (simulates restart); (c) an antiforgery token survives the same restart
- [ ] `Dockerfile`, `.dockerignore`; `docker build .` succeeds locally; `docker run` with a local Postgres serves `/`, `/api/books`, a deep link like `/careers` (SPA fallback), and `export.pdf`
- [ ] `render.yaml`
- [ ] `.github/workflows/ci.yml`; the `test` job green on a PR from this branch
- [ ] `docs/runbook-deploy.md`, `docs/export-pdf-deploy.md` edit, README Deploy section, DW-66 closed, `.memlog.md` entry

**Acceptance Criteria:**
- Given a PR, when CI runs, then all four suites and the rules build run, the PDF tests run (not skip), and no secret is available to the job.
- Given a seed change that breaks calibration, when CI runs, then the PR check fails.
- Given a push to `main` whose migration fails, when the deploy job runs, then the Render hook is never called.
- Given the app behind a proxy sending `X-Forwarded-Proto: https`, when a user starts Google or Discord sign-in, then the provider receives an `https` redirect URI.
- Given a signed-in user, when the container restarts, then their session cookie and antiforgery token still validate.
- Given the built image run with `--memory=512m`, when one PDF is exported, then the measured peak memory is reported (Ask First 1), whatever it is.

## Design Notes

- **Why a bundle and not `dotnet ef database update` in CI:** the bundle is one self-contained binary built from the exact commit being deployed, needs no SDK at run time, and is the documented EF Core path for applying migrations from a pipeline.
- **Why `docker build` in CI when Render rebuilds the image anyway:** Render builds after the hook, i.e. after the migration. Building first in CI catches an image that would not build (token lint, calibration regression, publish failure) before the database is touched. The image is not pushed anywhere; Render's own build is the one that ships.
- **Why Data Protection in Postgres and not a mounted disk:** Render free web services have no persistent disk. Postgres is already the one durable store.
- The `.github/workflows` deploy job is the only writer to Neon's schema; the operator never runs `dotnet ef database update` against production by hand.

## Verification

- `dotnet test WFRP.sln`, `npm test` and `npm run build` in `src/WFRP.Web`, `uv run --with pytest --with jsonschema --with referencing pytest -q` — all green locally.
- `docker build .`, then `docker run --memory=512m` against a local Postgres migrated by the bundle: `/`, `/api/books` and `/careers` return 200. The image runs as Production, so the Testing login seam is absent; check the Google challenge with `curl -i -H "X-Forwarded-Proto: https"` and confirm the `redirect_uri` is `https`.
- CI `test` job green on the PR. The `deploy` job cannot be verified until the operator has created the Neon DB, Render service and secrets; state that in the PR rather than claiming it works.

## Suggested Review Order

1. `Program.cs` diff and its two tests (production correctness).
2. `.github/workflows/ci.yml` — trigger conditions, secret exposure, step order of the deploy job.
3. `Dockerfile` — rules build stage, runtime contents, image size.
4. `render.yaml` and `docs/runbook-deploy.md`.

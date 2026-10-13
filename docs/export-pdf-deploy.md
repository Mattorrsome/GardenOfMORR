# Deploying character export (story 24, CAP-11)

`GET /api/characters/{id}/export.pdf` renders the SPA's `/characters/:id/print` route in headless
Chromium (Playwright .NET). `export.md` needs none of this and keeps working when it does not.
The repo-root `Dockerfile` implements the steps below (story 28); deploy flow is in
[runbook-deploy.md](runbook-deploy.md).

## Image build steps

1. Build the SPA (`npm ci && npm run build` in `src/WFRP.Web`) and copy `dist/` into the image at
   the directory `Spa:Directory` points to (default: `wwwroot` next to the API binaries).
2. `dotnet publish src/WFRP.Api`. The publish output contains `playwright.ps1`.
3. Install Chromium and its OS libraries into the image, once, at build time:
   `pwsh playwright.ps1 install --with-deps chromium` (run from the publish output). The
   `Dockerfile` runs the same install through the publish output's bundled driver
   (`.playwright/node/linux-x64/node .playwright/package/cli.js install --with-deps --only-shell chromium`),
   because the runtime image has no `pwsh`; headless launches only need the headless shell.
   Costs roughly 300MB of image. Never install at container start.

## Configuration (environment variables, `__` for `:`)

| Key | Default | Meaning |
| --- | --- | --- |
| `Export:PrintBaseUrl` | none, required for PDF | Origin Chromium is pointed at, serving both the SPA and `/api`, e.g. `http://localhost:8080`. Never derived from a request. Unset means every PDF request is `503 pdf_unavailable`. |
| `Export:MaxConcurrency` | `1` | Concurrent Chromium renders. |
| `Export:QueueWaitMilliseconds` | `2000` | How long a request waits for a slot before `503`. |
| `Export:RenderTimeoutSeconds` | `20` | Bound on launch, load, data wait and print. |
| `Export:NoSandbox` | `false` | Adds `--no-sandbox`. Open question whether Render's container needs it; flip this instead of changing code. |
| `Spa:Directory` | `wwwroot` | Built SPA served by the API, with `index.html` fallback for non-`/api` deep links. |

## Failure behaviour

A missing Chromium, a launch failure, a timeout, a concurrency overflow or a print view that
reports `data-print-ready="false"` all return `503` with the AD-3 envelope (`pdf_unavailable`).
The free tier's 512MB ceiling and any paid-instance option are an open product decision, not
settled here.

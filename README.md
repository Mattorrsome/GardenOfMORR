# GardenOfMORR
Character and NPC builder for WFRP 2e

## Layout

```
src/WFRP.Rules/   functional core (dice, derivation, advancement, combat, generation)
src/WFRP.Api/     ASP.NET Core 10 API; serves the built client as static files
src/WFRP.Web/     React 19 + Vite client
tests/            xUnit suites
tools/            seed contracts + rules.sqlite build (Python)
```

## Prerequisites

- .NET 10 SDK, `dotnet-ef` 10.x (`dotnet tool install -g dotnet-ef`)
- Node 24.21.0
- Docker (or any PostgreSQL 16+)
- [uv](https://docs.astral.sh/uv/) (Python tooling)

## Build the rules database

`rules.sqlite` is a build artifact (gitignored). Generate it from `data/seed/` before first run,
and again whenever the seed data changes:

```bash
uv run --with jsonschema --with referencing tools/build-rulesdb/build.py   # writes ./rules.sqlite
```

## Run locally

### 1. Postgres

```bash
docker run -d --name wfrp-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=wfrp -p 5432:5432 postgres:16
```

### 2. Configure and migrate

Secrets live in user-secrets locally, never in `appsettings.json`.

```bash
cd src/WFRP.Api
dotnet user-secrets set "ConnectionStrings:AppDb" "Host=localhost;Database=wfrp;Username=postgres;Password=dev"
dotnet user-secrets set "Rules:DatabasePath" "<repo root>/rules.sqlite"
cd ../..
dotnet ef database update --project src/WFRP.Api
```

Migrations never run on startup; rerun `dotnet ef database update` after pulling new ones.

### 3. Run (dev, hot reload)

```bash
dotnet run --project src/WFRP.Api                    # http://localhost:5109
cd src/WFRP.Web && npm install && npm run dev        # Vite proxies /api to :5109
```

### 4. Sign in

Sign-in is allowlist-gated: an account must have a row in `AllowlistEntries` before it can log in.

**With real OAuth:** set `Authentication:Google:ClientId`/`ClientSecret` (or
`Authentication:Discord:*`) in user-secrets, then follow
[docs/runbook-first-admin.md](docs/runbook-first-admin.md).

**Without OAuth (Testing environment):** insert an allowlist row:

```sql
INSERT INTO "AllowlistEntries" ("Id","Provider","ProviderSubjectId","IsAdmin","CreatedUtc")
VALUES (gen_random_uuid(),'Google','gm1',true,now());
```

Build the client and run the API in `Testing` (user-secrets only load in `Development`, so pass
config as environment variables):

```powershell
cd src/WFRP.Web; npm run build; cd ../..
$env:ASPNETCORE_ENVIRONMENT="Testing"
$env:ConnectionStrings__AppDb="Host=localhost;Database=wfrp;Username=postgres;Password=dev"
$env:Rules__DatabasePath="$PWD\rules.sqlite"
$env:Spa__Directory="$PWD\src\WFRP.Web\dist"
$env:Export__PrintBaseUrl="http://localhost:5109"   # PDF/PNG export renders from here; unset = 503
dotnet run --project src/WFRP.Api --no-launch-profile --urls http://localhost:5109
```

Open `http://localhost:5109/__test/simulate-login/Google/gm1`, then set a display name.

## Deploy

Render (free web service, `render.yaml` + `Dockerfile`) and Neon Postgres. CI
(`.github/workflows/ci.yml`) runs every suite on each PR; a push to `main` builds the image,
migrates Neon with an EF Core bundle, then calls Render's deploy hook. Setup and rollback:
[docs/runbook-deploy.md](docs/runbook-deploy.md).

## Tests

```bash
dotnet test                         # WFRP.sln: Rules + Api tests (from repo root)
cd src/WFRP.Web && npm test         # Vitest
uv run --with pytest --with jsonschema --with referencing pytest -q   # tools/ (from repo root)
```

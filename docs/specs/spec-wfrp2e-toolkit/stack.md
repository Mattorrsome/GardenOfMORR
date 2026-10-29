# Stack, Auth, and Repository Layout

## 1. Decisions

| Area | Decision | Rationale |
|---|---|---|
| Deployment | **Private — public URL, allowlisted accounts, `noindex, nofollow`** | WFRP 2e is out of print but still owned (Games Workshop / Cubicle 7), and serving full career, spell and bestiary text openly is the exposed form of that. A closed set removes the exposure without gutting the enrichment feature that is the reason the tool exists. |
| Hosting | **Render** (container) + **Neon** (managed Postgres) | Git-push deploys; Render's free web service gives ~750 hrs/month and spins down after ~15 min idle. `rules.sqlite` is baked into the image and the API serves the static frontend, so the whole system is one container plus one database. Cold starts are acceptable. **Railway was excluded**: verified 2026-09-01, it removed its free tier in 2024 and does not run containers continuously on its remaining free plan, so it fails the premise this choice rests on. |
| Environments & operations | **One environment. Logs only.** | An allowlisted handful of users carries no uptime obligation — if it is down, restart it. Structured logs to stdout; no metrics, no tracing, no error-reporting service. Postgres migrations run as an **explicit deploy step, never on startup**: a failed migration on a cold-starting container is the one failure a restart cannot fix, and with logs-only nobody is notified. |
| PDF export | **Playwright, headless, over the print stylesheet** | The print stylesheet is already a mandated deliverable, so `export.pdf` costs almost nothing extra — and print output and PDF output cannot drift, because there is only one renderer. Costs ~300MB of chromium in the image. |
| Auth | OAuth 2.0 / OIDC — Google + Discord | No password storage, no reset flow, no credential-breach surface. Discord matters: the TTRPG audience already has an account. |
| Rules data store | **SQLite**, read-only build artifact | Immutable, read-heavy, tiny. Ships with the app; no content migration story needed. |
| User data store | **PostgreSQL** | Concurrent writes, real `jsonb`, managed hosting everywhere. |
| Frontend | React 19 + Vite + TypeScript | — |
| Styling | **Tailwind v4 + shadcn/ui** | Components you own and can restyle; strong fit for dense tabular UI. No runtime CSS-in-JS. |
| Ingestion | **Python parser → committed JSON seed** | Re-runnable per new sourcebook; a data change is a reviewable git diff. |
| Backend | .NET 10 (LTS), ASP.NET Core Minimal APIs, EF Core 10 | User requirement (latest ASP.NET Core Web API). Verified 2026-09-01: .NET 10 is the current LTS, supported to 2028-11-10. **.NET 11 arrives Nov 2026 but is STS with 24-month support — do not chase it.** .NET 8 and 9 both end support 2026-11-10. |
| Paradigm | **Functional core, imperative shell** | `WFRP.Rules` is pure functions over immutable values — no IO, no clock, no ambient randomness, no framework reference. Forced by the slaughter-margin simulator: 10,000 duels with no human in the loop cannot touch a database or a clock, and once that holds for combat it holds for everything, because the roll endpoints share the code. Full rationale and the rejected alternatives are in `ARCHITECTURE-SPINE.md` and its walkthrough. |

### Consequence of the split store

Two `DbContext`s, **no cross-store joins**. A character record in Postgres references rules rows by stable slug (`career:agitator`, `weapon:hand-weapon`), not by integer surrogate key — the rules DB is regenerated from source on every ingest and integer IDs are not stable across regenerations. Hard rule; violating it silently corrupts every saved character on the next reseed.

### Where logic lives

`WFRP.Rules` is a standalone C# library with **no ASP.NET dependency**, and holds all rules logic once. The frontend mirrors only sub-ten-line pure derivations (SB/TB, encumbrance sums, AP totals) for live form feedback; C# is authoritative and validates on save. A duplicated TypeScript engine drifts silently — see `rules-engine.md`.

### Frontend data layer

TanStack Query for server state; **rules queries use `staleTime: Infinity`** because rules data is immutable within a deployment. **Zod schemas validate every API response at the boundary**, so a seed regression surfaces as a clear validation error rather than a blank screen.

---

## 2. Authentication and ownership

OAuth 2.0 / OIDC. `Microsoft.AspNetCore.Authentication.Google` for Google; the generic OAuth2 handler for Discord. Cookie session (`HttpOnly`, `Secure`, `SameSite=Lax`), sliding expiry.

- **Access is allowlisted.** A successful OAuth sign-in is necessary but not sufficient: the resulting `(Provider, ProviderSubjectId)` must appear on the allowlist or the session is refused. The allowlist is small and hand-maintained — adding a user is an operator action, with no invitation flow, quota, or self-service request path.
- The site is served `noindex, nofollow`, and is not linked from anywhere public.
- **No passwords** are ever stored, hashed or otherwise. There is no reset flow to get wrong.
- `AppUser` stores only `Provider`, `ProviderSubjectId`, and a `DisplayName` the user picks on first login — unique, and the only user-visible identifier.
- **Provider email is not stored.** It is not needed, and storing it creates a data-protection obligation the app has no use for.
- Redirect URIs are configured per environment. **Client secrets live in .NET user-secrets locally and environment variables in production** — never in `appsettings.json`, never in the repo.
- Authorization is **ownership-based**: every character/encounter endpoint checks `OwnerId == caller` before acting. `IsPublic` grants read only, never write.
- **Anti-forgery** on all state-changing requests.
- **Rate-limit** the generation and simulation endpoints — `POST /api/slaughter-margin` runs 10,000 combat iterations and is the obvious way to burn a server.

The original sketch proposed unique-username-only login. That is a name tag, not authentication: on a public site anyone can type any username and become that user. Resolved in favour of OAuth.

---

## 3. Repository layout

```
Sources/                 extracted rulebook markdown — source of truth
/data/seed/              generated JSON, committed
/data/schema/            JSON Schema per seed type + per user-document version — the contract
/data/manifest/          per-book expected record counts, live and retired
/data/slugs/             the frozen slug registry + tombstones
/data/mappings/          hand-maintained: hit-location assignment, lore section map
Sources/Style.md         measured palette, typography, component specs — the design authority
/tools/ingest/           python parsers + golden-file tests
/tools/build-rulesdb/    seed JSON → rules.sqlite
/src/WFRP.Rules/         C# rules engine — dice, derivation, advancement, combat, slaughter margin
/src/WFRP.Api/           minimal API, RulesDbContext (SQLite) + AppDbContext (Postgres)
                         + Playwright, for rendering the print view to export.pdf
/src/WFRP.Web/           React + Vite + Tailwind + shadcn/ui
  src/styles/tokens.css  the only place a hex value appears
  public/fonts/          self-hosted subset WOFF2: Libre Caslon Text, Cinzel Decorative
/tests/WFRP.Rules.Tests/ xUnit
/tests/api/              integration tests against a throwaway Postgres
```

The corpus and `Style.md` stay in `Sources/`. They are the source of truth in place; nothing is gained by relocating them, and every reference in this spec — including `SPEC.md`'s `companions:` frontmatter — resolves there.

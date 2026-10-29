# Reviewer Lens 1 — Version & reality check

**Lens brief:** verify every committed decision was web-researched or reality-checked rather than asserted from training data — current library/framework versions, that each named technology still exists and fits, and the live defaults of any starter it leans on.

**Verdict:** PASS WITH FINDINGS. The core runtime bindings were verified live. Two findings are real and one invalidates half an inherited hosting decision.

---

## Verified live (2026-09-01)

| Claim | Status |
| --- | --- |
| .NET 10 is current LTS | ✅ Released Nov 2025, supported to 2028-11-10 |
| .NET 11 should not be chased | ✅ Confirmed — Nov 2026, **STS, 24 months** only |
| .NET 8 / 9 still viable | ❌ Both end support 2026-11-10 — two months out. Correctly avoided |
| EF Core 10 | ✅ Ships with .NET 10 |
| React 19 stable | ✅ |
| Tailwind CSS v4 | ✅ Stable at 4.1.18 (2025-12-11) |
| shadcn/ui supports Tailwind v4 + React 19 | ✅ Documented combination |
| Render free tier still exists | ✅ 750 hrs/month web service; spins down after ~15 min idle |

## CRITICAL — Railway is no longer a free-tier option

The inherited spec says hosting is "**Render or Railway** (container) + Neon (managed Postgres)", justified by "free tier acceptable at this scale".

Railway **removed its free tier in 2024** and charges from the first minute. What remains is a $5-or-30-days trial, after which containers stop. The "Free plan at $0" does not run containers continuously.

**Consequence:** the disjunction is false. Only Render satisfies the stated rationale.

**Fix applied:** AD-15 and the Stack table name **Render** specifically, with Railway recorded in the memlog as evaluated and excluded, and the reason. Keeping "or Railway" would have let a future reader pick the option that breaks the cost premise.

## HIGH — Playwright + Chromium in a free-tier container is a memory risk

`export.pdf` renders via headless Playwright (inherited decision, sound on drift grounds — one renderer). The spec notes it "costs ~300MB of chromium in the image", treating this as a **disk** cost.

The runtime cost was never checked. Render's free web service allocates 512 MB RAM. A .NET 10 process plus a launched Chromium instance rendering a multi-sheet, fully-expanded stat block (AD-12 forces every disclosure open, so pages are *larger* than the spec assumed) is plausibly over that ceiling. Platform comparisons for 2026 note .NET containers already pushing against small-instance RAM caps before adding a browser.

This is not a reason to change the renderer — the one-renderer argument holds. It is a reason to stop treating PDF export as free.

**Fix applied:** logged as a constraint against CAP-11 with three named escape hatches in order of preference (reuse one browser instance rather than launching per request; move export to an explicitly non-free instance; or accept PDF as a paid-tier-only feature while `export.md` stays free). Recorded under Deferred with a revisit trigger — first OOM — rather than pre-solved.

## MEDIUM — Several stack rows say "current" rather than a pinned version

`TanStack Query`, `Zod`, `Playwright (.NET)`, `xUnit`, `Vitest` and `shadcn/ui` are listed as "current". The lint pass does not catch this because the field is non-empty.

These are genuinely low-risk (all actively maintained, none load-bearing on a specific major), and pinning a version in a spine that says the code owns the stack would create a mirror to maintain. But "current" is an unverified assertion for each.

**Fix applied:** none to the versions. The Stack section now states explicitly that rows marked *current* were not individually version-verified and are pinned by the lockfile, not by this spine — so a reader knows which rows carry a checked claim and which carry a lockfile.

## LOW — Python and PostgreSQL floors are stated as minimums, not verified currents

`Python 3.12+` and `PostgreSQL 16+` are floors. Python 3.14 is in use in this very repo's toolchain (`uv` resolved cpython-3.14.0), so the floor is satisfied with room. Neon's supported major versions were not checked; 16+ as a floor is safe against any managed provider in 2026.

No fix. A floor is the right form for both.

---

**Sources**
- [Announcing .NET 10 — .NET Blog](https://devblogs.microsoft.com/dotnet/announcing-dotnet-10/)
- [The official .NET support policy](https://dotnet.microsoft.com/en-us/platform/support/policy)
- [Tailwind CSS blog](https://tailwindcss.com/blog)
- [shadcn/ui — Tailwind v4](https://ui.shadcn.com/docs/tailwind-v4)
- [Render vs Railway — Encore](https://encore.dev/articles/render-vs-railway)
- [Railway Free Tier 2026 — Kuberns](https://kuberns.com/blogs/railway-free-tier/)
- [Free Docker hosting platforms tested, 2026 — SnapDeploy](https://snapdeploy.dev/blog/free-docker-hosting-2026-platforms-compared)

# AGENTS.md — GardenOfMORR

Coding standards and current (2026) best practices for the two application projects in
this repo: **WFRP.Api** (ASP.NET Core) and **WFRP.Web** (React), both built on top of
`src/WFRP.Rules/`. This file is guidance for agents extending them, written against the
pinned stack and the decisions already locked in
`docs/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md`
("the spine"). Where a spine decision (`AD-n`) conflicts with a generic 2026 best
practice, **the spine wins** — it is project-specific and ratified; refresh this file's
generic advice as code lands, never the spine.

## Pinned stack (spine, verified 2026-09-01)

| Layer | Tech |
| --- | --- |
| API | .NET 10 (LTS to 2028-11-10), ASP.NET Core Minimal APIs 10, EF Core 10 |
| Client | React 19, TypeScript 7 + Vite 7, Tailwind CSS 4.1.x, React Router 7, TanStack Query 5, Zod 4 |
| Data | SQLite (`rules.sqlite`, read-only build artifact) + PostgreSQL 16+ (Neon) |
| Test | xUnit, Vitest, Playwright (.NET) |
| Host | Render (single free web service) + Neon Postgres |

Do not chase .NET 11 (STS, 24-month support) — stay on .NET 10 LTS per the spine.

## Repo layout

```
src/WFRP.Rules/        functional core — dice, derivation, advancement, combat, generation
src/WFRP.Api/          shell: endpoints, RulesDbContext + AppDbContext, auth, PNG/PDF/Markdown export
src/WFRP.Web/          React client; features under src/features/, Vitest tests under tests/
tests/                 xUnit (WFRP.Rules.Tests, WFRP.Api.Tests) + shared fixtures/
tools/                 Python: contracts (seed schemas), build-rulesdb
data/seed/             seed JSON (the rules source of truth) that build-rulesdb turns into rules.sqlite
```

---

## WFRP.Api — ASP.NET Core 10 Minimal APIs

**Architecture (already decided, not up for re-litigation):**
- **AD-1**: `WFRP.Api` references `WFRP.Rules`, never the reverse; `WFRP.Rules` has zero
  `ProjectReference`s and no ASP.NET/EF package. A build check enforces this
  (`ProjectStructureTests.cs` already does the `WFRP.Rules` half).
- **AD-3**: rule refusals are `Result<T>`/`RuleRefusal` values from `WFRP.Rules`, mapped to
  one error envelope (stable code + human rule text + field) — never let a domain refusal
  become an unhandled exception → 500.
- **AD-10**: book filtering is a single EF Core **global query filter** on
  `RulesDbContext`, driven by a request-scoped `IBookFilter`. Never re-implement filtering
  per endpoint. The saved-character resolver is the one path that **always** ignores it —
  centralise that exemption too, never touch `RulesDbContext` directly from a character
  handler.
- **AD-11 (story 10, security-critical)**: validate every reference a document carries at
  the write boundary, not just container ownership — a referenced character must be
  owned/public, a referenced slug must resolve.
- **AD-13**: the API projects and enriches; it never calculates. Every game-meaningful
  value (including `effectiveValue`) comes from `WFRP.Rules`.
- **Auth is cookie-based, decided — do not default to JWT.** 2026 guidance for a React SPA
  consuming an API generally favors JWT/bearer tokens, but this app is same-origin
  (`WFRP.Api` serves `WFRP.Web` as static files per the spine's runtime diagram), so the
  spec is explicit: OAuth 2.0/OIDC (Google + Discord) → `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie session with sliding expiry, open sign-in for any verified
  Google/Discord account with an admin block list checked on every request, and anti-forgery tokens on every state-changing
  request. `MapIdentityApi<TUser>()`/bearer-token Identity endpoints are the generic 2026
  Minimal API default — do **not** reach for them here, they're the wrong shape for this
  auth model.
- **AD-15**: Postgres migrations run as an explicit deploy step, never on startup. Secrets
  from environment variables in production, .NET user-secrets locally — never
  `appsettings.json`, never the repo.

**General 2026 Minimal API practice to follow where the spine is silent:**
- Group endpoints with `MapGroup(...)` per feature/capability (one file per `CAP-n`
  surface), not hundreds of routes in `Program.cs`. Keep business logic in `WFRP.Rules`
  or a thin handler class — never inline in the lambda.
- Complex POST/PUT/PATCH bodies bind automatically; no `[FromBody]` needed. Use
  `[FromServices]` when DI inference needs disambiguating.
- Request/response DTOs are distinct types from `WFRP.Rules` value types — the API
  contract is not the domain model, and enrichment (AD-13) only makes sense as a
  DTO-shaping step.
- Return `TypedResults`, not raw `IResult` — keeps the generated OpenAPI document honest.
- Validate at the boundary (DataAnnotations or FluentValidation); Zod on the client
  re-validates the response (belt-and-suspenders per the spine's consistency table).
- Rate-limit the generation, simulation and roll endpoints with the built-in ASP.NET Core
  rate-limiting middleware (spec explicitly calls this out for story 10/20/26).
- Strong `ETag` + `Cache-Control: public, no-cache` (revalidate each time, a 304 when unchanged) + Output Caching keyed on the book filter for every
  rules response (AD-9, immutable-artifact posture).
- Don't add API versioning (`Asp.Versioning`) speculatively — nothing in the spec asks
  for multiple API versions; add it only if a real second version is needed.

Sources: [Minimal APIs, .NET 10 — Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/min-web-api?view=aspnetcore-10.0) · [Authentication/authorization in Minimal APIs — Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/security?view=aspnetcore-10.0) · [Minimal APIs in ASP.NET Core .NET 10](https://codewithmukesh.com/blog/minimal-apis-aspnet-core/) · [ASP.NET Core Web API Best Practices in .NET 10](https://www.techieclues.com/articles/aspnet-core-web-api-best-practices-dotnet-10) · [ASP.NET Core Authentication in 2026](https://medium.com/@kerimkkara/asp-net-core-authentication-in-2026-jwt-cookies-oauth-and-repeat-mistakes-76ee1c41b039)

---

## WFRP.Web — React 19 / TypeScript / Vite

**Architecture (already decided):**
- **AD-12**: one stat-block component serves NPC Maker preview, Character Builder
  preview, bestiary detail and encounter combatant. The PNG export screenshots the
  `/print` routes, which always render `StatBlock` `variant="compact"` — never a second
  implementation. `export.md`/`export.txt` come from the server `CompactCardWriter`
  (same card content and order). Ticks `talents`/`qualities`/`spells` are query params on
  the PNG, Markdown and text exports (not the PDF). PDF is saved player characters only (NPC → 400 `pdf_pc_only`): stamped onto
  the bundled sheet `src/WFRP.Api/Export/Sheet/MI_WFRPCharSheet133.pdf` with PDFsharp
  (pinned 6.2.4, the last MIT release; 6.5+ is AGPL with a runtime licence check) and the
  bundled Caveat font (OFL), values from `CharacterSheetProjection`: pages 1-2, plus page 3 for casters. Playwright is PNG
  only; PNG and PDF share the `export-image` rate limit.
- **AD-13**: the client may mirror **only** the named whitelist of pure derivations
  (SB/TB, encumbrance sums, armour-point totals, each under ten lines), tested against the
  same committed fixture file as `WFRP.Rules`. Anything else is a server round-trip —
  resist the temptation to compute "just this one value" client-side for snappiness.
- **AD-16**: choice-group resolution (career skill/talent/trapping picks) happens only in
  `WFRP.Rules`. The client presents a group and collects a choice; it never invents or
  auto-resolves one, and "unresolved" is a legitimate, persisted, unblocking state.
- Rules queries use TanStack Query with `staleTime: Infinity` (story 12) — rules data is
  immutable within a deployment. User documents (characters/encounters) get normal
  `staleTime`.
- Zod validates every API response at the boundary (spine consistency table) — a seed
  regression surfaces as a named validation error, never a blank screen.
- No hex/`rgb()`/`hsl()` literal outside `tokens.css`; Tailwind's default palette is
  disabled so an unnamed color has nowhere to come from, enforced by a build lint (story
  11). One palette serves both OS themes: content sits on a parchment-scroll image on a
  dark brown page, so there are no dark-mode token overrides. The look is described in
  `.agents/skills/gardenofmorr-parchment-style/SKILL.md` for Codex and
  `.claude/skills/gardenofmorr-parchment-style/SKILL.md` for Claude.
- Accessibility is load-bearing, not a pass: every disclosure is a real button with
  `aria-expanded`, closed by default, independent state per name; WCAG AA 4.5:1
  for every foreground/background pair except the display-only `--gold` title fill
  exception; never convey wound/critical state by color alone (encounter runner, story
  27). Axe-clean per this repo's [Ponytail rule](#ponytail--what-you-build).
- No search or picker drops a long inline list of options — open a dialog (2026-12-10
  feedback; Add combatants, Roll dice, Roll damage, Special Training and Add item follow it).
- Dialog, button, caret, label and edit-in-place rules (`CornerClose`, `useBackdropClose`, roll dialogs
  that stay open, `.text-button`/`.choice-button`/`.add-box`, `.stat-label`) live in the parchment-style
  skill's "Interaction patterns"; follow them for any new dialog or control.
- `DESIGN.md`/`EXPERIENCE.md` in
  `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/` are the UX
  contract per story; `tokens.css` and the parchment-style skill supersede the old style notes
  on colour and type (2026-10-29 feedback restyle).

**General 2026 React practice to follow where the spine is silent:**
- Organize by feature, not by type: each feature (bestiary, careers, npc-maker,
  character-builder, encounter-runner) owns its components, hooks, API calls and types.
  Promote to a shared folder only when a second feature actually needs it.
- `useEffect` is a last resort, not the default for data fetching, derived state, or
  event responses — TanStack Query owns server state; derive UI state during render or
  with `useMemo` where it's genuinely expensive.
- If the React Compiler is wired into the Vite build, let it handle memoization and drop
  manual `useMemo`/`useCallback` except where profiling shows a real escape is needed —
  confirm it's actually enabled in this project's Vite config before relying on it; don't
  assume it by default.
- No component library is installed (the spine named shadcn/ui; the code never adopted
  it). UI primitives are hand-built with Tailwind against `tokens.css`; shared ones live
  in `src/features/shared/`. Reuse those before adding a dependency, and keep them
  composing into the one stat-block renderer (AD-12).
- Testing: Vitest for unit tests of hooks/logic, React Testing Library for components
  (query by role/label, not test-id, to keep accessibility honest), Playwright for the
  export/print path that already exists server-side (AD-12) and any critical end-to-end
  flow.
- Security: the API sets the session cookie (`HttpOnly`) — the client never sees, stores,
  or manually attaches a token. No `localStorage`/`sessionStorage` token pattern. Never
  put a secret or API key in client code or a committed `.env`.

Sources: [React Folder Structure Best Practices 2026](https://www.robinwieruch.de/react-folder-structure/) · [React in 2026: Start From Scratch the Right Way](https://dev.to/parsajiravand/react-in-2026-start-from-scratch-the-right-way-cheat-sheet-2j9f) · [Tailwind v4 — shadcn/ui docs](https://ui.shadcn.com/docs/tailwind-v4) · [Ultimate Guide: React, TypeScript, Vite & Vitest Setup for 2026](https://www.nandann.com/blog/react-typescript-vite-vitest-setup-guide-2026)

---

## Cross-cutting

- **Functional core, imperative shell** (AD-1–AD-3) governs both projects: rules logic
  lives once, in `WFRP.Rules`; everything else loads data, calls the core, writes the
  answer down. A DbContext, an endpoint, or a hook computing a rule value is the bug this
  whole document exists to prevent.
- Structured logs to stdout only — no metrics/tracing/error-reporting service (AD-15,
  deliberately one environment). Never log the OAuth provider email; it's never stored
  (story 10).
- Dates/ids: UTC throughout, ISO-8601 on the wire; cross-store references are slugs,
  never integer surrogate keys (AD-4/AD-5).

## Keeping this file current

This started as forward guidance written before `WFRP.Api` and `WFRP.Web` existed; both
now have real code. Prefer what the code actually does over what this file says on
any point that has drifted — update this file to match, don't let it fossilize into
aspirational fiction. Re-verify the "General 2026 practice" sections' currency
periodically; the spine's `AD-n` sections don't need re-verification, they're ratified
decisions.

## Superpowers step gating (MANDATORY)

Pause only at the end of these stages, not at every sub-step inside them:

- `superpowers:brainstorming`
- `superpowers:writing-plans`
- execution: `superpowers:executing-plans` / `superpowers:subagent-driven-development`
  together with `superpowers:test-driven-development` (one stage, no pause between TDD steps)
- review: `superpowers:requesting-code-review` / `superpowers:receiving-code-review`
- `superpowers:finishing-a-development-branch`

Skip the gate when the skill already stops for my input at that point (e.g. brainstorming's
spec approval, finishing-a-branch's options). Other skills and sub-steps (worktree setup,
TDD red/green/refactor, verification) run on without pausing.

At the end of each gated stage:

1. STOP. Do not call the next skill. Do not start the next stage.
2. Report exactly in this format:

   ✅ Done: <skill/phase just finished> — <one-line summary>
   ⏭️ Next: <exact skill name> — <exactly what it will do, which files/tasks>
   ❓ Proceed? (yes / y / change / stop)

3. Wait for my reply. Only "yes", "y", "go", or "proceed" counts as approval.
   Silence, questions, or feedback are NOT approval.

This applies even if a skill says to continue automatically.

## Plan checkboxes (MANDATORY)

When work reaches `superpowers:finishing-a-development-branch`, tick every completed
step in its plan under `docs/superpowers/plans/` (`- [ ]` → `- [x]`) and commit that
on the feature branch before it merges. Leave a step unticked only if it was skipped or
dropped, with a one-line note saying why.

## Merging into main (MANDATORY)

Run required tests on the feature branch before merging into `main`.
Do not run tests after merging into `main`. This overrides the post-merge
test step in `superpowers:finishing-a-development-branch`.

## Seed files (MANDATORY)

The seed files in `data/seed/` are the source of truth for rules content. The ingest
pipeline and the `Sources/` rule text are gone from the repo (`Sources/` is gitignored,
local reference only). Seed changes are hand edits to the seed files.

## Plan execution mode (MANDATORY)

When a plan is ready, STOP and ask exactly:

   ⏭️ Next: plan execution — choose a mode:
   1. executing-plans (recommended — pauses after every task)
   2. subagent-driven-development (faster — runs tasks without pausing)
   ❓ Pick 1 or 2

If I reply with anything other than "2", use executing-plans with batch size = 1.

## CodeGraph (applies to every agent, including subagents)

Repo root has a `.codegraph/` index (gitignored, local per developer), so it is the
default project — no `projectPath` needed. Use `codegraph_explore` (or `codegraph explore`
shell) BEFORE grep/find/reading files to locate code in `src/`, `tests/` or `tools/`.

## Agent modes (applies to every agent, including subagents)

Hook-injected modes (`SessionStart` / `SubagentStart`) can silently time out under
subagent fan-out. These rules are the fallback — they apply whether or not the hook fired.

### Caveman — response style

Terse. Drop articles, filler (just/really/basically/simply), pleasantries, hedging.
Fragments fine. Short synonyms. No tool-call narration, no decorative tables or emoji,
no long raw log dumps — quote the shortest decisive line.
Never invent abbreviations (`cfg`, `impl`, `req`) — same token count, worse to read.
Never name or announce the style.
Preserve the user's language; compress the style, not the language.

Verbatim zones — never shortened or paraphrased: code, commands, file paths,
identifiers, diffs, error text. Commit messages and PR bodies: write normal.

Write normal prose for: security warnings, irreversible-action confirmations,
multi-step sequences where fragment order risks misreading, and when the user
asks you to clarify or repeats a question.

Subagents: this applies to the final report returned to the parent, not just narration.

### Ponytail — what you build

Stop at the first rung that holds:
1. Does this need to exist at all? Speculative need = skip it, say so in one line.
2. Already in this repo? Reuse the helper/util/type/pattern. Look before you write.
3. Stdlib, .NET BCL or React built-in does it? Use it.
4. Native platform feature covers it? CSS over JS, derive during render over hand-rolled state.
5. Already-installed dependency solves it? Use it. Never add a new one for a few lines of code.
6. Can it be one line? One line.
7. Only then: the minimum code that works.

No unrequested abstractions, no scaffolding "for later". Deletion over addition.
Shortest working diff wins — but only after you understand the problem. Bug fix =
root cause in the shared function, not a guard in the one caller the ticket names.

Never simplify away: input validation at trust boundaries, error handling that
prevents data loss, security measures, accessibility (this repo requires AXE-clean
and WCAG AA), or anything explicitly requested.

Mark deliberate shortcuts with a `ponytail:` comment naming the ceiling and the upgrade path.

Output: code first, then at most three short lines — what was skipped, when to add it.
Explanation the user explicitly asked for is not debt; give it in full.

### RTK — shell output

`rtk` proxies CLI commands and strips up to 90% of output tokens. In Claude Code, a `PreToolUse` hook
rewrites Bash commands automatically (`git status` → `rtk git status`), so call commands
normally. Use `rtk` directly only for its own meta commands: `rtk gain`, `rtk discover`,
`rtk proxy <cmd>` (unfiltered, for debugging).
For Codex, prefix shell commands with `rtk`.

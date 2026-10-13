---
title: 'Story 29a — Rate limiting, slaughter-margin endpoint, career-pick specialisation'
type: 'hardening'
created: '2026-10-13'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/26-roll-endpoints.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/20-slaughter-margin-simulator-and-calibration.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/29b-concurrency-and-schema-version-guards.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'f5762b5'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Three deferred gaps in `WFRP.Api`, plus one deferred item closed without work:

1. **No rate limiting at all** (DW-52). No file in `src/WFRP.Api` mentions `RateLimit`. `SPEC.md:137` and `api-surface.md:65` require limits on generation and simulation.
2. **`POST /api/slaughter-margin { characterId }` is missing** (DW-61, `api-surface.md:60`).
3. **Career skill picks lose their specialisation** (DW-46). `NpcChoiceGroupOptionDto` (`NpcGenerationEndpoints.cs:40`) has no spec field, so both adapters write `spec: null` (`npcDraftAdapter.ts:201`, `characterDraftAdapter.ts:133`). The local `rules.sqlite` has 300 `CareerSkillOption` rows with a `Specialisation` and none where one group repeats a skill, so the option slug identifies the pick without ambiguity.
4. **DW-71 (rate-limit the roll and insanity-test endpoints) closes as won't-do** — see Boundaries.

**Approach:** Use the built-in ASP.NET Core rate limiter (shared framework, no package), partitioned per user, on generation and simulation only. Add the margin endpoint as a thin shell over the existing `WFRP.Rules` simulator, with the combatant projection moved into `WFRP.Rules` so MarginBake and the API share it. Expose `specialisation` on choice-group options.

Concurrency and schema-version guards (DW-37, DW-58, DW-59, DW-40, DW-45) are story 29b. The two stories touch disjoint code except `CombatantResolver`, which this story only calls.

## Boundaries & Constraints

**Always:**
- **Rate limits: `AddRateLimiter` + `RequireRateLimiting`, no new package (DECIDED, Matthew, 2026-10-13).** Partition by the `NameIdentifier` claim (every target route is authenticated). Fixed window, per user:
  - **`generation` — 30/min (DECIDED, Matthew, 2026-10-13):** `POST /api/npcs/generate` (`NpcGenerationEndpoints.cs:147`), `POST /api/characters/generate` (`CharacterGenerationEndpoints.cs:74`), `POST /api/characters/{id}/vampire-overlay`.
  - **`simulation` — 5/min (DECIDED, Matthew, 2026-10-13):** `POST /api/slaughter-margin`.
  - A rejection is 429 + `Retry-After` + `ErrorEnvelope("rate_limited", …)`, set in `OnRejected`. Permit counts come from config (`RateLimits:Generation`, `RateLimits:Simulation`) with the decided numbers as code defaults, because `ApiFactory` overrides config (`ApiFactory.cs:17-27`). Call `UseRateLimiter()` after `UseAuthorization()` (`Program.cs:149`).
- **Margin endpoint:** owner-scoped load via `CombatantResolver.ResolveAsync` (`CombatantResolver.cs:36-75`). The soldier is the `Benchmark` stat block (`MarginBaker.cs:100`), loaded with `IgnoreQueryFilters`. The character takes the creature slot. Run 10,000 iterations (`MarginBaker.cs:50`) with a fresh per-request seed, and return `{ characterId, label, winRate, medianRounds, iterations, seed }`. There is no printed margin and no `Impossible` caveat check (`RequiresMagicalWeapon` reads printed text only, `SlaughterMargin.cs:24`). Antiforgery: none, matching the `/api/npcs/generate` precedent (nothing is written).
- AD-13: weapon choice, parry/dodge availability and hit-location bands move from `MarginBaker.ToCombatant` (`:177-207`) into `WFRP.Rules`. MarginBake calls the moved code, so the calibration gate covers it.
- **Specialisation:** `NpcChoiceGroupOptionDto` gains `Specialisation` (nullable); both draft adapters write `spec` from the chosen option, never a client-side guess.

**Never:**
- **No rate limit on `/api/roll*` or the insanity tests (`fear-test`, `terror-test`, `breaking-point-test`) (DECIDED, Matthew, 2026-10-13).** Consistent with story 26 (`26-roll-endpoints.md:50`; `.memlog.md:233`): rolls are cheap (`api-surface.md:63`) and the GM spams them mid-fight. DW-71 closes as won't-do; Matthew updates `deferred-work.md`.
- No new NuGet/npm package. No Redis or distributed limiter (single Render instance).
- No version/concurrency handling here (story 29b).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error |
|---|---|---|---|
| Generate within limit | 30th call in the window | 200 as today | N/A |
| Generate over limit | 31st call in the window | 429 + `Retry-After` | `rate_limited` envelope |
| Limits are per user | user A exhausted, user B calls | B gets 200 | N/A |
| Margin over limit | 6th call in the window | 429 + `Retry-After` | `rate_limited` envelope |
| Roll spam | 200 `POST /api/roll` in a minute | all 200 | N/A |
| Insanity-test spam | repeated `fear-test`/`terror-test`/`breaking-point-test` | never 429 | N/A |
| Career pick with spec | option "Academic Knowledge (History)" | saved `spec: "History"` | N/A |
| Career pick without spec | option with no specialisation | saved `spec: null` | N/A |
| Margin, own character | valid id | label + winRate + seed | N/A |
| Margin, foreign/missing id | — | 404 | `reference_unresolved` |
| Margin, no melee weapon | — | unarmed duel (`DamageFormula: null`) | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Program.cs:149`: `AddRateLimiter` + `UseRateLimiter` after `UseAuthorization()`.
- `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:40,147,697-698`, `Characters/CharacterGenerationEndpoints.cs:74,382-383`: `RequireRateLimiting("generation")`; add `Specialisation` to the option DTO. Vampire-overlay route in `CharacterEndpoints.cs` gets `RequireRateLimiting("generation")`.
- New `src/WFRP.Rules/Simulation/DuelCombatant.cs` (or a static on `Combatant`): build a `Combatant` from characteristics, melee damage formulas, `LocationArmour[]`, hit-location table rows and dodge mastery. `MarginBaker.cs:177-207` calls it.
- New `src/WFRP.Api/Endpoints/Simulation/SlaughterMarginEndpoints.cs` (`RequireRateLimiting("simulation")`). Add a seeded `IDieSource` beside `Generation/RandomDieSource.cs`.
- `src/WFRP.Api/Combat/CombatantResolver.cs:36-75`: called as-is (29b changes its read path; no conflict).
- `tests/WFRP.Api.Tests/Infrastructure/ApiFactory.cs:17-27`: `extraConfig` sets permits to 1 in the limiter tests.
- Web: `lib/schemas.ts:247` (`specialisation` on the option); `npc-maker/NpcMakerBuilder.tsx:81`; both draft adapters (`spec` from the chosen option).

## Tasks & Acceptance

- [ ] Rate limiter, two policies, `OnRejected` envelope. Tests: `extraConfig` permit 1, second call 429 with envelope and `Retry-After`; a second user is unaffected; `POST /api/roll` and `fear-test` never 429 under the same config.
- [ ] Specialisation on options + adapters. Vitest: chosen option with spec → saved `spec`; without → `null`.
- [ ] Rules projection moved; MarginBake output unchanged (same calibration report).
- [ ] Margin endpoint: deterministic with a fixed seed injected in the test; foreign id → 404; rate-limited.

**AC:** Given the generation limit is exceeded by one user, then that user gets 429 + `Retry-After` + `rate_limited` envelope and other users are unaffected. Given any volume of roll or insanity-test calls, then none is rate-limited. Given an owned character, when `POST /api/slaughter-margin` runs with a fixed seed, then the result is deterministic and MarginBake's calibration report is byte-identical before and after the projection move. Given a career pick with a specialisation, then the saved document carries it.

## Design Notes

**Why fixed window per user.** One Render instance, one in-memory limiter; a user partition stops one account starving generation without punishing a shared IP. Sliding windows add nothing at 30/min.

**DW-71 won't-do.** The roll and insanity-test endpoints are the encounter runner's hot path (story 27 Ask First 8). Throttling them would only hurt the GM mid-fight; the spend they cost is trivial next to generation and the 10,000-iteration simulation.

## Verification

`dotnet test WFRP.sln`; `npm test && npm run build` in `src/WFRP.Web`; `build.py` gives the same calibration report before and after the projection move.

## Suggested Review Order

1. Rate-limiter wiring, middleware order, the two policies' route lists (and that roll/insanity routes are absent).
2. The Rules projection move + margin endpoint.
3. Specialisation on options and adapters.

---
title: 'Insanity, Fear and Terror, and permanent injuries'
type: 'feature'
created: '2026-09-28'
status: 'done'
review_loop_iteration: 0
context: ['{project-root}/AGENTS.md']
baseline_commit: 'edc53d3bf0e42a40401d3c730cb6985cd9c113b9'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Chapter IX (Fear, Terror, Insanity Points, disorders, permanent injuries) has no engine and no wired persistence. `state.insanity`, `insanities[]` and `injuries[]` already exist in `character.v2.schema.json` but nothing writes or reads them, so IP never accumulates and no breaking-point test, disorder, or cure path is reachable.

**Approach:** Add WFRP.Rules primitives for Fear/Terror tests and IP gain/loss (reusing `SkillTest.Test` for the underlying Will Power tests), a breaking-point evaluator with per-disorder overrides, and offer-only API endpoints — the app computes and offers, the GM applies via the existing character-write endpoints. No schema migration.

## Boundaries & Constraints

**Always:**
- Every test/outcome is OFFERED, never auto-resolved or auto-applied by the engine.
- Breaking-point Will Power Test fires only when an IP GAIN lands the total at 6+; never on downward movement; never re-fires for a character parked at 6+ who has not gained again.
- A failed Terror retry (MAY, never MUST) grants 1 IP per failure; if that gain reaches 6+, the breaking-point offer nests in the same round while still terrified.
- `hasDisorder` predicate + per-disorder overrides: `the-glorious-corruption` and `host-of-fiends` are offered ONLY to a character at 6+ IP who has NOT yet gained any disorder, bypass the breaking-point test, and consume 6 IP via their own path; `heart-of-despair` replaces the outcome (WP test or suicide fixation) instead of granting a new disorder.
- IP is non-monotonic: Surgery, Drugs, and the two Shallyan cure spells reduce it; the ratchet re-arms on the next gain.
- `insanitySlug` / `injurySlug` validated the same way as existing slug references (AD-11).
- Cure paths exactly as decided: Surgery (Heal Wounds + Surgery talent, 1d10 hours, patient reduced to 0 Wounds regardless of test outcome, difficulty per 9-2, botch 9-3); Drugs (Trade (Apothecary), Very Hard -30%, botch 9-4, suppresses one week, never cures); two Shallyan spells (locate by slug in the magic seed — not yet identified).

**Ask First:** none — both insanity-loop questions are decided (stories.yaml id "22").

**Never:** persist a pending/unresolved offer (story 14's shape question is still open — confirmed no such field exists in `character.v2.schema.json` or `CharacterInvariants.cs`); auto-apply IP, a disorder, or a cure; read per-disorder mechanic flags from seed data (hardcode by slug in WFRP.Rules — `Insanity`/`PermanentInjury` entities carry only Slug/Name/Description).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Critical Hit suffered | IP=5 | IP+1 offered → 6, breaking-point WP test offered | N/A |
| Terror test failed | frightened=false | +1 IP offered, `terrified` offered, retry-next-round MAY | N/A |
| Breaking-point test failed, no disorder yet | IP=12 | -6 IP, disorder gained, no further test until next gain | N/A |
| IP gain to 6+, already holds `the-glorious-corruption` | IP=5→6 | ordinary breaking-point test offered (bypass is pre-first-disorder only) | N/A |
| Surgery applied | IP=8 | IP reduced, no test offered, Wounds set to 0 regardless of test outcome | N/A |
| Unknown `insanitySlug` referenced | slug not in registry | write refused | AD-11 refusal envelope |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Tests/SkillTest.cs` -- `SkillTest.Test(...)` reused directly for Fear/Terror/breaking-point WP tests, no new primitive
- `src/WFRP.Rules/Combat/CriticalHits.cs` -- `EvaluateCritical` hook point for "1 IP per Critical Hit suffered"
- `data/schema/character.v2.schema.json` -- `state.insanity`, `insanities[]`, `injuries[]` already shaped to spec, zero migration
- `src/WFRP.Api/Characters/CharacterReferenceValidator.cs` -- add `insanitySlug`/`injurySlug` cases, same pattern as existing skill/talent slugs
- `src/WFRP.Api/Data/Rules/Entities/Core.cs:67,77` -- `Insanity`/`PermanentInjury` entities, Slug/Name/Description only
- `data/seed/insanity.seed.json:59-72` -- confirmed slugs `the-glorious-corruption`, `heart-of-despair`, `host-of-fiends`
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` -- existing direct-write endpoints; new offer endpoints are the first offer-only shape in this codebase
- `tests/WFRP.Rules.Tests/SkillTestTests.cs`, `CombatTests.cs`, `FixedSeedDieSource.cs` -- xUnit/fixture conventions to follow

## Tasks & Acceptance

**Execution:**
- [x] `src/WFRP.Rules/Insanity/FearTerror.cs` -- new `FearTest`/`TerrorTest` wrapping `SkillTest.Test` on WP -- Chapter IX core tests
- [x] `src/WFRP.Rules/Insanity/InsanityPoints.cs` -- new: gain/loss, gain-event breaking-point evaluator, `hasDisorder` predicate + per-disorder overrides -- ratchet + nesting logic
- [x] `src/WFRP.Rules/Combat/CriticalHits.cs` -- wire `IsCritical` to IP-gain hook, additive only -- "1 IP per Critical Hit suffered"
- [x] `src/WFRP.Api/Characters/CharacterReferenceValidator.cs` -- already validated insanity/injury slugs since story 14; no change needed (confirmed via git log + existing `UnresolvableSlugCases` coverage) -- AD-11
- [x] `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` -- offer-only endpoints (fear/terror/breaking-point/cure eligibility), compute-not-store -- AD-13
- [x] `tests/WFRP.Rules.Tests/InsanityTests.cs` -- new: ratchet, nesting, per-disorder overrides, non-monotonic re-arm -- 24 tests, ran and passed (162/162 total)
- [x] `tests/WFRP.Api.Tests/Characters/CharacterInsanityEndpointsTests.cs` -- new: reference validation + offer-endpoint coverage, 13 tests -- verified with Docker running: found and fixed a real bug (`breaking-point-test`'s `modifier` query param had no default, so the eligibility-only no-roll call the spec requires failed model binding with 400); full suite now 181/181 passing

**Acceptance Criteria:**
- Given IP=5, when a Critical Hit is suffered, then IP becomes 6 and a breaking-point Will Power Test is offered.
- Given IP=12 and no disorder held, when the breaking-point test fails, then IP drops to 6, a disorder is gained, and no further test is offered until the next gain.
- Given a character already holding `the-glorious-corruption`, when a later gain lands at 6+, then the ordinary breaking-point test is offered (bypass applies only pre-first-disorder).
- Given Surgery reduces IP, when applied, then no test is offered and Wounds are set to 0 regardless of the Heal Wounds/Surgery test outcome.
- Given an unknown `insanitySlug`, when a character write references it, then the write is refused per AD-11.

## Design Notes

Ratchet worked example: IP=12, fails breaking-point → IP=6, disorder gained, STOPS (no re-test while parked at 6+). Next gain to 7 arms the next offer.

Nested-offer example: Terror retry fails → +1 IP lands at 6 → breaking-point offer arms in the same round, while the character is still terrified and still facing next round's retry offer.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Rules.Tests` -- expected: all pass, including new `InsanityTests.cs`
- `dotnet test tests/WFRP.Api.Tests` -- expected: all pass, including new reference-validation/offer-endpoint cases

## Suggested Review Order

**Rules engine (pure, no IO)**

- Chapter IX's Fear/Terror tests, reusing `SkillTest.Test` at Basic/trained -- the same characteristic-test convention as `DuelSimulator.cs`.
  [`FearTerror.cs:20`](../../../src/WFRP.Rules/Insanity/FearTerror.cs#L20)

- The IP ratchet and breaking-point evaluator; `ResolveBreakingPointTest` is the extracted rule logic the endpoint below only calls (patch from code review, keeps AD-13's calculate-never-in-the-API line clean).
  [`InsanityPoints.cs:104`](../../../src/WFRP.Rules/Insanity/InsanityPoints.cs#L104)

- Per-disorder overrides and the pre-first-disorder bypass gate.
  [`InsanityPoints.cs:42`](../../../src/WFRP.Rules/Insanity/InsanityPoints.cs#L42)

- Surgery/Drugs cure primitives -- Wounds always forced to 0 on Surgery regardless of test outcome.
  [`InsanityCures.cs:43`](../../../src/WFRP.Rules/Insanity/InsanityCures.cs#L43)

- Additive-only IP-gain hook wired into the existing Critical Hit classifier.
  [`CriticalHits.cs:31`](../../../src/WFRP.Rules/Combat/CriticalHits.cs#L31)

**API: offer-only endpoints (AD-13, first of this shape in the codebase)**

- Fear test -- simplest of the four, read document, delegate to `FearTerror.FearTest`, shape the DTO.
  [`CharacterEndpoints.cs:311`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L311)

- Terror test -- same shape plus the nested-offer composition against `IsBreakingPointOffered`.
  [`CharacterEndpoints.cs:337`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L337)

- Breaking-point test -- eligibility-only when `roll` is omitted, else delegates to `ResolveBreakingPointTest`.
  [`CharacterEndpoints.cs:370`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L370)

- Cure eligibility -- gates Surgery/Drugs on both IP>0 and the matching trained skill (patch from code review).
  [`CharacterEndpoints.cs:423`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L423)

- `HasTrainedSkill` -- the skill/spec match backing the cure-eligibility gate above.
  [`CharacterEndpoints.cs:621`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L621)

**Null-safety hardening (patch from code review)**

- `ReadCharacteristic` now guards the container, not just the leaf value, so a malformed document refuses cleanly instead of a 500.
  [`CharacterEndpoints.cs:599`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L599)

- `MigratedDocument` -- the shared read path all four endpoints call.
  [`CharacterEndpoints.cs:583`](../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L583)

**Tests**

- Rules-side: ratchet, nesting, per-disorder overrides, non-monotonic re-arm, `d10Roll` clamp.
  [`InsanityTests.cs`](../../../tests/WFRP.Rules.Tests/InsanityTests.cs#L1)

- API-side: offer-endpoint coverage, ownership/auth on all four routes, malformed-document 400s, cure-eligibility skill gating.
  [`CharacterInsanityEndpointsTests.cs`](../../../tests/WFRP.Api.Tests/Characters/CharacterInsanityEndpointsTests.cs#L1)

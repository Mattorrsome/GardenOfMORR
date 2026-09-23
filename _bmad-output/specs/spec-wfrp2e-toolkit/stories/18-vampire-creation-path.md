---
title: 'Story 18: Vampire creation path'
type: 'feature'
created: '2026-09-23'
status: 'done'
review_loop_iteration: 0
context: []
baseline_commit: '2edc20bfa51dfd1d202ec4b97682ae065dc84958'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The NPC Maker's vampire toggle (`NpcMakerStart.tsx:164`) is inert — picking it just
shows "This path isn't built yet." (`:168`). Neither the randomised NDM Chapter VII generation
method nor the customisation (overlay-onto-a-living-NPC) method exists. `character.v2`'s
`vampire` block (`type`, `bloodGifts`) is schema-ready and `NDM:7-1/7-3/7-4` + the new
`blood_gift` family are now ingested and resolve; `NDM:7-2` (characteristics) has no roll
dimension and stays hardcoded content, same treatment as `WFRPCore:2-1`.

**Approach:** Extend `/api/npcs/generate` with a vampire branch (reusing
`CharacteristicGeneration.RollMainProfile` unchanged against bloodline-keyed content, not
race-keyed) for the randomised method. Add `POST /api/characters/{id}/vampire-overlay` for the
customisation method, reusing `CharacterEndpoints`'s ownership + three-stage validation
pipeline. Wire the NPC Maker toggle to the randomised path only — the overlay method has no
designed UI entry point yet (`EXPERIENCE.md` never covers it beyond the toggle), so it ships as
an API capability this story, UI follow-up deferred.

## Boundaries & Constraints

**Always:**
- `NDM:7-2` (`Vampire Rules.md:37-56`) is hardcoded bloodline content (mirror
  `NpcGenerationContent.ProfileFor(Race)`), keyed by the same six bloodline slugs the ingest's
  cross-check already pins (`blood-dragon`/`lahmian`/`necrarch`/`strigoi`/`von-carstein`/
  `independent`). Reuse `CharacteristicGeneration.RollMainProfile` unchanged for the 2d10+base
  roll — construct a `RaceCharacteristicsProfile` from bloodline bases; the record is
  structurally "8 characteristic bases + Movement," nothing ties it to race semantically. Fixed
  Attacks/Magic per bloodline (`3/2/2/2/2/1`, `1/1/2/1/1/0`) live alongside the bases, NOT from
  `CharacteristicGeneration.Attacks/Magic` (those constants are race-invariant; vampire's are
  bloodline-variant). IP is 0 for every bloodline (matches the existing constant).
- Vampires NEVER get Shallya's Mercy: the vampire branch skips `FindBestShallyaMercyOffer`
  entirely, not by threading `CharacterKind.Vampire` through — simpler, same guarantee
  `ShallyaMercy.Offer` already enforces structurally if it were called.
- `NDM:7-1` (type) and `NDM:7-3` (wounds, keyed by the rolled type's slug) are real
  `RulesDbContext` table rolls — same `ProjectTableAsync`/`RequireSeeded` pattern
  `WoundsFate`/`StartingCareer` already use, NOT hardcoded. `NDM:7-4` too, for the bloodline's
  own-column Blood Gift roll(s).
- Blood Gift grants (`Vampire Rules.md:90-97`) per bloodline: ALWAYS 3 fixed
  (`blood-drain`, `natural-necromancer`, `vampires-curse`). PLUS: Blood Dragon/Lahmian/Von
  Carstein get fixed `pass-for-human` + one rolled from their own `NDM:7-4` column; Necrarch/
  Strigoi get one rolled from their own column only; Independent gets one rolled from the
  Independent column AND one rolled from a uniformly-random OTHER column. Common trait talents
  (`Vampire Rules.md:90`) — `keen-senses`, `natural-weapons`, `night-vision`, `undead` always,
  plus bloodline's own (`frightening` for all but Necrarch, `terrifying` for Necrarch) — already
  exist as real `talent` rows; grant via the same `NpcTalentDto` shape `RacialGrantFor` uses.
- Randomised vampires default `race` to `human` (schema requires `race`; Table 7-1/7-2 never
  mention race, and `"Vampires pass their curse on to Humans"`, `Vampire Rules.md:101`, is the
  corpus's own precedent) but `race` stays overridable like any NPC step — it is cosmetically
  informational only once bloodline characteristics replace Table 2-1.
- Overlay endpoint (`POST /api/characters/{id}/vampire-overlay`, antiforgery-protected, mirrors
  `CharacterEndpoints.cs:114`'s ownership fetch): resolve `id` owned by caller (404 otherwise),
  refuse 409 if `vampire` is already non-null on the document — this single check covers BOTH
  "already a vampire" and "not living" per the story's own text ("same refusal for the same
  reason"; the schema has no separate alive/dead state to check). Apply the flat modifiers
  (`Vampire Rules.md:105-111`: WS+10%, S+10%, T+15%, Ag+15%, WP+10%, Fel+10% [halved-round-up
  instead if sire bloodline is Necrarch or Strigoi], A+1, W+6, M+2, Mag+1, FP reset to 0) as
  `advances` deltas, NEVER touching `baseCharacteristics`. Grant the customisation-method's own
  trait/Blood Gift set (`:115-121`, narrower than the randomised method's). Run the existing
  three-stage `ValidateAsync` (`CharacterEndpoints.cs:183`) before saving.
- Draft DTO: `NpcGenerateRequest.Vampire: bool = false`; `NpcDraftDto.Vampire:
  NpcVampireDto?` (`Type`, `IReadOnlyList<string> BloodGifts`) mapped straight into
  `character.v2`'s `vampire` block by `npcDraftAdapter.ts`, same division of labour the rest of
  the draft already has.
- Frontend: wire `NpcMakerStart.tsx`'s `pick(path)` (`:100-103`) to call `/generate` with
  `Vampire: true` when the toggle is checked, same as any other path — remove the
  `vampireBlocked` short-circuit and the "not built yet" copy.

**Ask First:** none — every rule above is either sourced directly (with line citations) or
mirrors an existing, working pattern in this codebase.

**Never:** No UI for the overlay/customisation method — `EXPERIENCE.md` never designed one; log
a deferred-work item rather than inventing UX. Do not thread `CharacterKind` through
`ShallyaMercy.Offer`'s vampire branch — the generation endpoint just never calls it for a
vampire request. Do not touch `NDM:7-2`'s ingest status (stays hardcoded, per DW-11).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Randomised, Independent bloodline | `Vampire: true`, roll lands `NDM:7-1` 51-100 | 2 Blood Gifts: one Independent-column roll + one uniformly-random-other-column roll | N/A |
| Randomised, Blood Dragon | bloodline rolled Blood Dragon | Blood Gifts = `pass-for-human` + one rolled from Blood Dragon's `NDM:7-4` column | N/A |
| Shallya's Mercy | `Vampire: true`, a Main Profile roll is poor | offer never appears in the response — no `PendingShallyaMercyOffer` | N/A |
| Overlay, already vampire | target character's `vampire` is non-null | `409`, refusal names the precondition | request rejected, no write |
| Overlay, foreign character | target owned by a different user | `404` (existence-hiding, matches PUT/DELETE) | request rejected |
| Overlay, valid living NPC | target's `vampire` is null, caller owns it | `advances` gain the flat deltas, `vampire` block populated, `state.fate`/`fortune` implicitly 0-capped by existing FP=0 | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Api/Endpoints/Npcs/NpcGenerationContent.cs` — add bloodline content (bases,
  Movement, Attacks, Magic, trait/Blood-Gift-grant tables), mirrors `ProfileFor(Race)` (`:38`).
- `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` — vampire branch in the
  `characteristics` and `woundsFate` steps (`:134+`); new `vampireType`/`vampireBloodGifts`
  step handling; `NpcVampireDto` added near `NpcShallyaMercyOfferDto` (`:53`).
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` — new `MapPost
  ("/{id:guid}/vampire-overlay", ...)`, mirrors the PUT handler's ownership fetch (`:114-126`)
  and `ValidateAsync` (`:183`).
- `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx` — remove the `vampireBlocked`
  short-circuit (`:100-103`, `:168-173`), route `Vampire: true` through the normal generate call.
- `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` — map `draft.vampire` into
  `character.v2`'s `vampire` block on Save.
- `_bmad-output/implementation-artifacts/deferred-work.md` — log the overlay method's missing
  UI entry point as a deferred item.

## Tasks & Acceptance

**Execution:**
- [x] `NpcGenerationContent.cs` — bloodline content tables
- [x] `NpcGenerationEndpoints.cs` — vampire generation branch, new DTOs/steps
- [x] `CharacterEndpoints.cs` — `/vampire-overlay` endpoint
- [x] `NpcMakerStart.tsx` + `npcDraftAdapter.ts` — wire the toggle
- [x] Unit tests (`GenerationTests.cs`-style) for bloodline characteristic rolls, Blood Gift
  grant rules per bloodline (incl. Independent's two-roll case), overlay guard (404/409/success)
- [x] Integration test: foreign character rejected at `/vampire-overlay` (mirrors story 10's
  reference-validation test)

**Acceptance Criteria:**
- Given `Vampire: true` and `RandomiseAll`, when generation completes, then the draft's
  characteristics come from `NDM:7-2` bases (not Table 2-1), no Shallya's Mercy offer appears,
  and `vampire.type`/`vampire.bloodGifts` are populated with resolving slugs.
- Given an already-vampire or foreign-owned target, when `/vampire-overlay` is called, then it
  returns 409 or 404 respectively and the document is unchanged.
- Given a valid living-NPC target, when overlaid, then `advances` (not `baseCharacteristics`)
  carry the flat deltas and the character round-trips through `CharacterSchemaValidator`.

## Verification

**Commands:**
- `dotnet test tests/WFRP.Rules.Tests` — expected: all pass (no new files here — bloodline content
  lives in `WFRP.Api`, per the Code Map, matching `NpcGenerationContent.ProfileFor(Race)`'s home).
- `dotnet test tests/WFRP.Api.Tests` — expected: all pass, including new bloodline/overlay guard/reference tests.
- `npm --prefix src/WFRP.Web test` — expected: all pass, toggle no longer shows blocked state.

## Suggested Review Order

**Randomised generation (NDM Chapter VII)**

- Entry point: the vampire branch through the existing step machinery — sex/race/type/
  characteristics/wounds all key off `isVampire`/`draft.Vampire` instead of race.
  [`NpcGenerationEndpoints.cs:155`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L155)

- `vampireType` step: rolls `NDM:7-1`, resolves to a bloodline slug, marks downstream steps
  stale on an actual change (mirrors the `race` block's own staleness pattern).
  [`NpcGenerationEndpoints.cs:226`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L226)

- Blood Gift grant: fixed 3(+1) plus `NDM:7-4` roll(s); Independent's second roll now retries
  on a same-gift collision per `Vampire Rules.md:129`'s "roll again" rule.
  [`NpcGenerationEndpoints.cs:389`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs#L389)

- Bloodline content tables (`NDM:7-2` hardcoded, same DW-11 treatment as `WFRPCore:2-1`) reused
  through `CharacteristicGeneration.RollMainProfile` unchanged.
  [`NpcGenerationContent.cs:159`](../../../../src/WFRP.Api/Endpoints/Npcs/NpcGenerationContent.cs#L159)

**Customisation method (overlay onto a living NPC)**

- New endpoint: ownership fetch mirrors the PUT handler, single 409 covers "already vampire or
  not living" per the story's own text.
  [`CharacterEndpoints.cs:194`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L194)

- Flat-modifier application as `advances` deltas (never `baseCharacteristics`); talent grant now
  merges by slug instead of duplicating.
  [`CharacterEndpoints.cs:274`](../../../../src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs#L274)

**Frontend wiring**

- Toggle now calls `/generate` for "From scratch"; the other three entry cards disable rather
  than silently dropping the vampire choice.
  [`NpcMakerStart.tsx:100`](../../../../src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx#L100)

- `draft.vampire` maps straight into `character.v2`'s `vampire` block on Save.
  [`npcDraftAdapter.ts`](../../../../src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts)

**Build-rulesdb fix (pre-existing gap, fixed incidentally)**

- `BloodGift` table + loader — without this, every `NDM:7-4` `resultRef` failed to resolve and
  the SQLite build refused to run at all (DEF-11).
  [`loader.py`](../../../../tools/build-rulesdb/loader.py)

**Tests**

- Overlay I/O matrix: valid/already-vampire/foreign/unknown-bloodline/duplicate-talent cases.
  [`CharacterVampireOverlayTests.cs`](../../../../tests/WFRP.Api.Tests/Characters/CharacterVampireOverlayTests.cs)

- Generation-side bloodline/Blood-Gift/staleness/cross-call-duplication cases.
  [`NpcGenerationEndpointsTests.cs`](../../../../tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs)

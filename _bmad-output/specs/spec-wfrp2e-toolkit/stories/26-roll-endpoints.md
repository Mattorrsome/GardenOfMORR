---
title: 'Story 26 — Roll endpoints'
type: 'feature'
created: '2026-10-01'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/rules-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/verification.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/19-combat-resolution-engine.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/22-insanity-fear-and-terror-and-permanent-injuries.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'eb629c918816a6b21ca05508de4df386131d199f'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CAP-14 has no surface. None of the seven `POST /api/roll*` routes (`api-surface.md:54-59`) exist, and four gaps sit under them that the story description does not mention. (1) **The critical-effect text is not in the artifact.** `CriticalEffect` has **0 rows** in `rules.sqlite` and no `critical_effect.seed.json` exists, although `data-model.md:148,157` defines it and `Sources/Combat.md:243-301` prints Tables 6-4…6-7 (AP-7 Wing in `Monster Optional Hit Location Tables.md`). Without it Jean-Pierre's worked example stops at "effect 7" and never reaches "Knocked out for 1d10 minutes" (`Combat.md:226`). (2) **Every hit-location table is an OWB table.** `OWB:AP-1`…`AP-6` are the only hit-location rows (`RandomTable` ids 9-14) and `RandomTable` is `IBookScoped` (`RandomTables.cs:3`), so a caller who disables OWB loses hit location for every attack, including the core biped table `Combat.md:108` cites. (3) **The per-attack sequence is private.** `DuelSimulator.Attack` (`DuelSimulator.cs:111-175`) composes the whole sequence but returns nothing, and `AttackDamage.RollDamageWithUlricsFury` (`AttackDamage.cs:25-38`) returns a bare `int`, so the Fury chain's dice — part of the "full working" — are lost. (4) **Sudden Death has no public rule.** The only implementation is `DuelSimulator.ResolveSuddenDeath` (`DuelSimulator.cs:198-215`), private, and it rolls a 1d10 rather than d100 on Table 6-3 as `Combat.md:315` prints; the Sudden Death worked example (78% at +4 → 6 → dead, `Combat.md:317`) needs the table.

**Approach:** Add a stateless `app.MapGroup("/api/roll")` with the seven routes, each a thin handler that loads data, projects it to primitives (AD-1), calls `WFRP.Rules`, and returns a full-working DTO (AD-13). Add the missing pure pieces to `WFRP.Rules` (Fury chain with working, Sudden Death classification, hit-location-to-critical-table mapping, armour at location) and extract the existing per-attack composition rather than duplicating it. Inject `IDieSource` through DI so API tests replay the four `Combat.md` worked examples exactly. Ingest Tables 6-4…6-7 and AP-7 into `CriticalEffect` (decided, Matthew 2026-10-01).

## Boundaries & Constraints

**Always:**
- **Full working, never a bare number** (CAP-14, `EXPERIENCE.md:160`). Every response carries every die rolled in order (raw ints, d100 `100` stays `100`; padding and `00` display are the client's job, `rules-engine.md:177`), the target, success flag, degrees, and for attacks: attack roll, reversed location roll, location name, table code, damage dice incl. every Ulric's Fury confirm roll and extra die, damage before reduction, TB, AP at location (doubled if unarmed), damage after reduction.
- **Offer, never apply.** No route writes to `AppDbContext` or any document. Crit trigger, Insanity Point, Terror IP and breaking point come back as `offered` flags plus values; the encounter runner (story 27) or the GM applies them.
- **Hit location reuses `HitLocation.ReverseRoll`** (`HitLocation.cs:13-22`) on the attack roll itself — never a second roll, never reimplemented. Roll 100 → location 1. The band lookup reuses `RandomTableRoll.Resolve` (`RandomTableRoll.cs:14-25`).
- **Critical trigger reuses `CriticalHits.EvaluateCritical`** (`CriticalHits.cs:14-23`): strictly exceeds remaining wounds; damage equal to remaining offers nothing. Table 6-3 lookup is `RandomTableRoll.Resolve` over the `ColumnKey == "+{CriticalValue}"` slice (story 19 Boundaries, `19-combat-resolution-engine.md:29`).
- **Tests and Fear/Terror reuse `SkillTest.Test`** (`SkillTest.cs:32-69`) and `FearTerror.FearTest`/`TerrorTest` (`FearTerror.cs:26-46`). `null` characteristic refuses with `absent-characteristic` (AD-14); a refusal maps to `400` with the AD-3 `ErrorEnvelope` (`ErrorEnvelope.cs:4`), the same `ToError` shape `CharacterEndpoints` uses.
- **Table-roll semantics (decision of record, `.memlog.md:196`, `api-surface.md:86`, `verification.md:97-98`):** `DieExpression == null` (`WFRPCore:9-2`, `9-5`) → `422` naming the code and that it is a lookup. Entry-less stub with `SupersededBy` (`WFRPCore:11-1`) → **follow it and roll the successor** (`OWB:2-1`), response carries `requestedCode` and `rolledCode`. The successor is fetched with `IgnoreQueryFilters()` exactly as `TablesEndpoints.cs:49-53` does. NOTE: `stories.yaml` story 26 `invoke_dev_with` still says "return a conflict naming SupersededBy" — superseded by `.memlog.md:196`; follow the memlog.
- **One die source per request, from DI.** Register `IDieSource` → `RandomDieSource` scoped in `Program.cs`; handlers take it as a parameter. Tests replace it with a queue source via `ConfigureTestServices` (precedent `CharacterExportEndpointsTests.cs:259`). Do not `new RandomDieSource()` in the new handlers.
- **Reference resolution.** `attackerRef`/`targetRef` is a tagged union: `{ "kind": "character", "id": "<guid>" }` or `{ "kind": "statBlock", "slug": "<slug>" }`. A character must be owned by the caller or `IsPublic` (AD-11 read rule, `api-surface.md:73-75`); its characteristics come from `Characteristics.CurrentCharacteristic` (`Characteristics.cs:28`) and its rules rows through `SavedCharacterResolver.ResolveAsync` (`SavedCharacterResolver.cs:29`), the AD-10 filter-ignoring seam. A missing/foreign character → `404 reference_unresolved` naming the id (the controlled refusal `api-surface.md:93` requires), never a 500.
- **Attacker's to-hit characteristic** is WS for `Weapon.Class == "Melee"`, BS for `"Missile"` (`rules-engine.md:168`); unarmed (`weaponSlug` absent) is WS with `AttackDamage.UnarmedDamage` and doubled AP via `AttackDamage.EffectiveArmourPoints` (`AttackDamage.cs:12-17`). The weapon must be one the attacker carries, else `400 weapon_not_carried`.
- **Hit-location table** is the target stat block's `HitLocationTableCode` (`StatBlocks.cs:21`); a character, which carries none, uses `OWB:AP-1` (`Combat.md:108`, `ingestion.md:35`).
- Group is `.RequireAuthorization()` like `/api/npcs` (`NpcGenerationEndpoints.cs:145`); no `AntiforgeryEndpointFilter` because nothing is written (precedent: `/api/npcs/generate` has none; `AntiforgeryEndpointFilter.cs:7` scopes it to state-changing endpoints). See Ask First 1.
- `TypedResults` everywhere; request/response DTOs are API types, never `WFRP.Rules` records on the wire.

**Ask First:**
1. **Auth posture.** Drafted as authenticated, no antiforgery. Alternative: public like the rules group (`RulesEndpoints.cs:15`) for `POST /api/roll` and `/hit-location`, which take no reference.
2. **GM-supplied dice. DECIDED (Matthew, 2026-10-01):** every route accepts optional pre-rolled values (`roll`, `attackRoll`, `damageDice[]`) and uses them instead of rolling, matching story 22's caller-supplied `roll` (`CharacterEndpoints.cs:415-417`). Alternative: rolls are app-only and the GM edits outcomes downstream.
3. **Attack target.** `api-surface.md:55` has no target, but CAP-14 success needs damage after TB + AP. Drafted: optional `targetRef` (+ optional `targetWoundsRemaining` to evaluate the crit trigger, optional `targetHelpless` for auto-hit +1d10, `rules-engine.md:196`). Without `targetRef` the response stops at damage before reduction.
4. **Critical-effect text ingest. DECIDED (Matthew, 2026-10-01): option (a), in this story.** `CriticalEffect` is empty. Options were: (a) add the Tables 6-4…6-7 + AP-7 parser and `critical_effect.seed.json` in this story, Python ingest + build-rulesdb, so `/critical` returns effect text; (b) `/critical` returns location + effect number only and the ingest is its own story. Drafted as (a).
5. **Book filter on combat tables. DECIDED (Matthew, 2026-10-01): exemption helper.** All hit-location tables are OWB. mechanics tables named by a rule (`WFRPCore:6-3`, `OWB:AP-*`, `WFRPCore:9-1`, `CriticalEffect`) resolve with `IgnoreQueryFilters()` through one helper, like the saved-character exemption; only generic `POST /api/roll { tableCode }` honours the filter. Alternative: honour the filter and refuse `422 table_filtered` when OWB is off.
6. **Rate limiting.** `AGENTS.md` says rate-limit roll endpoints; `SPEC.md:137` and `stack.md:46` limit generation and simulation only and call rolls cheap (`api-surface.md:63`). Drafted: none here (`Program.cs` has no `AddRateLimiter`).

**Never:**
- No persistence, no encounter document, no wound deduction, no applied Insanity Point (story 27 owns state).
- No weapon-quality mechanics (Impact, Fast, Precise, Slow…): nothing in `WFRP.Rules` models them (`.memlog.md` "weapon quality polarity: closed"); the attack response lists the weapon's qualities for the GM to apply.
- No parry/dodge inside `/attack` — reactions are separate tests the GM requests via `POST /api/roll` (rules-engine §4 "once per round" is the GM's to track).
- No change to `DuelSimulator` behaviour or the margin bake. Extracting shared pieces must leave `DuelSimulatorTests` and the calibration gate byte-identical in outcome for a fixed seed; its 1d10 Sudden Death shortcut is NOT changed here (see Design Notes).
- No arithmetic in `WFRP.Api` (AD-13), no new endpoint under `/api/characters`, no change to story 22's offer endpoints.
- No Fortune Point spends (story 27).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Dice expression | `POST /api/roll { expression: "2d10+30" }` | 200 `{ dice:[a,b], total }` via `DieExpression.Evaluate` | bad notation → 400 `invalid_expression` (catch `FormatException`, `DieExpression.cs:34`) |
| Characteristic/skill test | `{ test: { target: 42, modifier: -10 } }` | 200 roll, target 32, success, degrees per `SkillTest` | N/A |
| Test, supplied roll | `{ test: {...}, roll: 37 }` | uses 37, no die consumed | roll outside 1..100 → 400 |
| Table roll | `{ tableCode: "WFRPCore:9-3" }` | 200 die, entry result, `rolledCode` | unknown code → 404 `table_not_found` (same text as `TablesEndpoints.cs:19-20`) |
| Lookup table | `{ tableCode: "WFRPCore:9-2" }` / `9-5` | 422 `table_is_lookup` naming the code | AD-3 envelope |
| Stub table | `{ tableCode: "WFRPCore:11-1" }` | 200 result from `OWB:2-1`, `requestedCode:"WFRPCore:11-1"`, `rolledCode:"OWB:2-1"` | N/A |
| Ariel (`Combat.md:113`) | attacker BS 42 longbow (Damage 3), target Goblin TB 2, no arm armour; dice 25, 8 | hit; location roll 52 → Left Arm; damage 11; AP 0; after 9 | N/A |
| Arnalf (`Combat.md:181`) | SB 4 melee, dice: hit, 10, confirm pass, 10, 8 | fury chain `[10,10,8]`, confirms shown, total 32 | N/A |
| Fury confirm fails | damage die 10, confirm roll > target | chain stops at `[10]`; confirm roll shown as failed | N/A |
| Miss | attack roll > target | 200, `hit:false`; no location/damage fields; roll and target shown | N/A |
| Helpless target | `targetHelpless:true` | auto-hit; d100 still rolled for location; +1d10 shown separately | N/A |
| Unarmed | no `weaponSlug` | damage SB-4, AP doubled, both shown | N/A |
| Crit trigger | `targetWoundsRemaining: 5`, after-reduction 8 | `criticalOffered:true, criticalValue:3` | N/A |
| Exactly equal | remaining 9, damage 9 | `criticalOffered:false` | N/A |
| Jean-Pierre (`Combat.md:226`) | `POST /api/roll/critical { location:"Head", criticalValue:7, roll:85 }` | effect 7 (Table 6-3 `+7` 81-90 → `7`, verified in `rules.sqlite`); Table 6-6 #7 text; `insanityPointOffered:1` | N/A |
| Sudden Death (`Combat.md:317`) | `{ criticalValue:4, suddenDeath:true, roll:78 }` | effect 6 (`+4` column) → `dead:true` | N/A |
| Sudden Death, CV ≥ 5 | `{ criticalValue:5, suddenDeath:true }` | `dead:true` regardless of roll; roll still shown | N/A |
| Wing / quadruped leg | location `Right Wing` / `Left Rear Leg` | critical table Wing (AP-7) / Leg (6-5) | N/A |
| CV out of range | `criticalValue: 0` or `11` | 400 `invalid_critical_value` | AD-3 envelope |
| Hit location only | `/hit-location { tableCode:"OWB:AP-3", attackRoll:5 }` | location roll 50 → band result; without `attackRoll`, d100 rolled and shown | non-hit-location table → 400 |
| Insanity roll | `/insanity` | d100 on `WFRPCore:9-1`, insanity name, slug (`ResultRef`), description | N/A |
| Fear | `/fear { targetRef, kind:"fear", modifier }` | WP test working, `frightened` on failure, no IP | null WP → 400 `absent-characteristic` |
| Terror fails | character with `state.insanity: 5` | `terrified:true`, `insanityPointOffered:1`, `breakingPointOffered:true` (`InsanityPoints.IsBreakingPointOffered`), `retryAllowed:true` | N/A |
| Terror, stat block target | stat block ref | same, `breakingPointOffered` computed from the block's `IP` characteristic (`StatBlocks.cs:57`), `null` IP → `null` | N/A |
| Dangling attacker | `attackerRef` to deleted/foreign character | 404 `reference_unresolved` with the id | AD-3 envelope |
| Weapon not carried | slug not on attacker | 400 `weapon_not_carried` | AD-3 envelope |
| Null to-hit characteristic | stat block BS `null`, missile weapon | 400 `absent-characteristic` | AD-3 envelope |
| Unauthenticated | no cookie | 401 | N/A |
| OWB disabled (if Ask First 5 = drafted) | caller's books = WFRPCore only | attack still resolves location on `OWB:AP-1` | N/A |

</frozen-after-approval>

## Code Map

- `src/WFRP.Rules/Combat/HitLocation.cs:13-22` — `ReverseRoll`, reused as-is
- `src/WFRP.Rules/Combat/AttackDamage.cs:25-38` — `RollDamageWithUlricsFury` returns `int`; add a working-returning sibling, have the `int` one delegate to it so `DuelSimulator` is untouched
- `src/WFRP.Rules/Combat/CriticalHits.cs:14-31` — `EvaluateCritical`, `InsanityPointsGained`, reused
- `src/WFRP.Rules/Simulation/DuelSimulator.cs:111-175,198-228` — per-attack composition and private `ResolveSuddenDeath`/`ArmourAt`: the reference for the extracted single-attack resolver; do not change its outcomes
- `tools/build-rulesdb/MarginBake/MarginBaker.cs:207-220` — stat-block `ArmourAt` (Head/Wing→Arms/Arm/Body/Leg by name). Promote the name→location mapping into `WFRP.Rules` and have `MarginBaker` call it (same outputs)
- `src/WFRP.Rules/Derived/Damage.cs:23-50` — `EvaluateDamageFormula`, `DamageTaken`
- `src/WFRP.Rules/Tests/SkillTest.cs:32-69`, `Insanity/FearTerror.cs:26-46`, `Insanity/InsanityPoints.cs:58-59` — tests and offers, reused
- `src/WFRP.Rules/Generation/RandomTableRoll.cs:14-25` — band and table lookup
- `src/WFRP.Rules/Dice/DieExpression.cs:25-60`, `IDieSource.cs` — expression rolls and the injected source
- `src/WFRP.Api/Endpoints/Rules/TablesEndpoints.cs:22-53` — code parsing, `table_not_found` text, successor `IgnoreQueryFilters()` precedent
- `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:145,875-890` — auth-only stateless POST precedent; `ProjectTableAsync`/`RequireSeeded` table projection idiom (copy, or lift to a shared helper if both call it)
- `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:415-470` — story 22 fear/terror offer shapes (`InsanityTestOffer`, `TerrorTestOffer`) to mirror; `ReadCharacteristic`/`MigratedDocument` for character WP and `state.insanity`
- `src/WFRP.Api/Characters/SavedCharacterResolver.cs:29`, `CharacterStatBlockProjection.cs:22-23,128-133` — character weapons/armour (`LocationsCovered`, `ArmourPoints`) resolution
- `src/WFRP.Api/Data/Rules/Entities/StatBlocks.cs:21,40-58` and `StatBlockArmour` (`APHead/APArms/APBody/APLegs`) — stat block side
- `src/WFRP.Api/Generation/RandomDieSource.cs` — register in DI
- `src/WFRP.Api/Program.cs:149-155` — add `app.MapRollEndpoints()`
- `tools/ingest/parsers/`, `data/schema/`, `tools/build-rulesdb/{schema,loader}.py` — CriticalEffect ingest (Ask First 4)
- `tests/fixtures/derived-values.fixture.json:35-48` — worked-example fixtures to extend, not re-transcribe
- `tests/WFRP.Api.Tests/Infrastructure/ApiFactory.cs`, `Characters/CharacterExportEndpointsTests.cs:259` — factory and `ConfigureTestServices` override precedent

## Tasks & Acceptance

**Execution:**
- [ ] `WFRP.Rules/Combat/AttackDamage.cs` — `UlricsFuryWorking` record (damage dice, confirm rolls with pass/fail, total) + function; existing `int` overload delegates
- [ ] `WFRP.Rules/Combat/CriticalHits.cs` — `SuddenDeath(int criticalValue, int effectNumber) -> bool` (CV ≥ 5 or effect 6-10 → dead, `Combat.md:315`); `CriticalLocation` mapping from hit-location result text (Head, Arm, Leg incl. Front/Rear, Body, Wing)
- [ ] `WFRP.Rules/Combat/AttackResolution.cs` (name free) — single attack over primitives (to-hit target, attack roll, location bands with AP, damage formula/unarmed, SB, target TB, helpless, remaining wounds) returning the full working; fixture-driven tests incl. Ariel and Arnalf
- [ ] Armour at location in `WFRP.Rules` for both shapes (stat block per-location AP columns; character armour rows `LocationsCovered` + `ArmourPoints`); `MarginBaker.ArmourAt` calls it
- [ ] `src/WFRP.Api/Endpoints/Roll/RollEndpoints.cs` + DTOs — seven routes; one helper for mechanics-table projection (book-filter posture per Ask First 5); one ref resolver for character/stat block
- [ ] `Program.cs` — scoped `IDieSource`, `MapRollEndpoints()`
- [ ] (Ask First 4a) CriticalEffect parser, seed schema, seed JSON, build-rulesdb load; ingest assertions: 4 core locations × 10 effects + Wing
- [ ] Fixture: add Jean-Pierre and Sudden Death table rolls (`roll`, `criticalValue`, expected effect, expected outcome) to `derived-values.fixture.json`
- [ ] `tests/WFRP.Api.Tests/Roll/RollEndpointsTests.cs` — full matrix with a queue die source; four worked examples through HTTP; 9-2/9-5 parameterised 422; 11-1 → OWB:2-1 with both codes; ownership/401/404

**Acceptance Criteria:**
- Given the four `Combat.md` worked examples fed through the endpoints with a scripted die source, then each response reproduces the printed numbers exactly (25 → Left Arm, 11, 9; 32; effect 7 → knocked out 1d10 minutes; 6 → dead).
- Given any roll response, then it carries every die rolled and the target; an attack response carries damage before and after TB + AP.
- Given damage exactly equal to remaining wounds, then no critical is offered; given one more, then CV 1 is offered.
- Given `WFRPCore:9-2` or `9-5`, then 422; given `WFRPCore:11-1`, then a result from `OWB:2-1` with both codes.
- Given a fixed seed, then `DuelSimulatorTests` and the margin calibration produce the same outcomes as before this story.
- Given any roll route, then no row in `AppDbContext` changes.
- `dotnet build WFRP.sln`, `dotnet test tests/WFRP.Rules.Tests`, `dotnet test tests/WFRP.Api.Tests` pass; if 4a is taken, the four ingest commands pass too.

## Design Notes

**Why extract, not reuse `DuelSimulator` directly.** The simulator mutates `DuelState` and picks the best weapon itself; the endpoint needs a named weapon, a caller-owned wound count and every intermediate value. Extracting the pure composition and having the simulator call it is one sequence in one place (AD-1–3); if extraction risks any simulator drift, leave the simulator alone and have both share only the leaf functions, which already exist.

**Simulator Sudden Death discrepancy (out of scope, recorded).** `DuelSimulator.ResolveSuddenDeath` rolls 1d10 ≥ 6 for CV < 5; the book rolls d100 on Table 6-3 under the CV column, which skews toward low effects at low CV (e.g. `+1` column). The calibration gate is tuned against the current behaviour, so changing it is a margin-bake decision, not this story's.

**Display.** Raw ints on the wire; `05` padding and `00`/`100` rendering stay client-side per `rules-engine.md:177`, so one value never has two spellings in the API.

**Wing armour.** Matches `MarginBaker.cs:214`: Wing reads arm armour, since the data model has no wing AP column.

**Open questions (record, do not resolve here):** Ask First 1-6. Story 22's `GET /api/characters/{id}/insanity/fear-test` already resolves a supplied roll for a character; `/api/roll/fear` overlaps it for characters and adds stat-block targets — keep both, or retire one in story 27.

## Verification

**Commands:**
- `dotnet build WFRP.sln` — clean; `ProjectStructureTests.cs` still passes
- `dotnet test tests/WFRP.Rules.Tests` — all pass, new fixture cases included
- `dotnet test tests/WFRP.Api.Tests` — all pass (Docker running for Postgres)
- If Ask First 4a: `uv run tools/ingest/ingest.py`, `ingest.py --check`, `validate_contracts.py`, `pytest -q`, then rebuild `rules.sqlite` and confirm `select count(*) from CriticalEffect` is 50

## Suggested Review Order

**Rules (the correctness core)**
- Extracted attack resolver against `DuelSimulator.Attack`: same order, same leaf calls, simulator outcomes unchanged.
- `SuddenDeath` and `CriticalLocation`: CV ≥ 5 rule, quadruped legs, wings.

**API**
- `RollEndpoints.cs`: no arithmetic, every die surfaced, refusals as envelopes, book-filter helper used for every mechanics table.
- Ref resolver: ownership/public rule, 404 on dangling, never a 500.

**Tests**
- Worked examples through HTTP with a scripted die source; stub/lookup table cases.

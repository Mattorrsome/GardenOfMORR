# Encounter redesign, slice 3: click-to-roll Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clicking a skill in the combatant panel opens a Skill test dialog (difficulty). Clicking a weapon opens an Attack dialog (target, Aim, Charge, Called shot). The server rolls and sums both, and the result goes to the log, the "Latest" region and a "Last roll" box. That box has an **Apply damage** button the GM must press, and Fortune "Re-roll a failed test" re-sends the same choices. RollPanel is deleted. The damage form moves into the panel as "Apply raw damage", for damage from players' own dice.

**Architecture:** `WFRP.Rules` gains `Difficulty` (named steps to a modifier) and `AttackOptions`: aim/charge/called-shot modifiers, their refusals, and a fixed location for a called shot. Both are applied inside `AttackResolution.Resolve`, so the endpoint only passes them through. The API gains one stateless route, `POST /api/roll/skill-test`, in the existing unlimited `/api/roll` group, and `AttackRequest` gains the four options. The web client owns no rule logic: the panel turns a clicked stat-block row into a "pick" (raw slug, server values for the heading), and a dialog turns a pick into a `RollChoice`. `rolls.ts` turns a choice into a request (fresh refs and wounds at send time) and turns the response into log text. The runner keeps the last choice and outcome per combatant, which drives "Last roll", Apply damage and the Fortune re-roll. Damage still goes through the existing `POST /api/encounters/{id}/damage` (TB + AP, log line, critical offer), so `CriticalOffer` is unchanged.

**Tech Stack:** .NET 10 Minimal APIs, xUnit (Postgres fixture); React 19, TanStack Query 5, Zod 4, Tailwind 4, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-08-encounter-manager-redesign-design.md` (section "Roll dialogs", slice 3 of "Slices"). Builds on `docs/superpowers/plans/2026-12-08-encounter-redesign-slice2.md`; **slice 2 must be merged first**, and its names are used here as-is (`selectedId`/`selected`, `CombatantPanel`, `StatBlock`'s `onSkillClick`/`onWeaponClick`, `children`).

## Global Constraints

- AD-13: the client never calculates. Test targets, modifiers, degrees, damage, TB, AP and critical offers come from the server. Allowed display-only work: looking up a characteristic value by key for the dialog heading; formatting a signed modifier (`+10`, `−20`, using U+2212); de-duplicating nothing (called-shot locations come from the server's distinct `Resolution.hitLocations`); and reading `weapon.class === 'Missile'` to disable Charge (the server refuses it anyway).
- AD-3: every refusal is the `{ code, message, field }` envelope from a `RuleRefusal`. A dialog shows `message` verbatim and stays open.
- AD-1: the modifier sums and the called-shot location live in `WFRP.Rules`. Endpoints do no arithmetic.
- No rate limiting on the new route (Program.cs DW-71: roll routes are deliberately unlimited). No antiforgery filter on `/api/roll/*` (nothing is written there; the existing precedent).
- Damage is never applied without the GM pressing Apply damage, and one result applies at most once.
- No Fortune option inside a dialog. Fortune stays in `FortuneControl`, now a child of `CombatantPanel`.
- Dialogs are `<dialog>` opened with `showModal()` (the `InitiativeDialog` pattern). They remember the opener and return focus to it on close. **Roll** is focused right after `showModal()` (an explicit `.focus()`; do not rely on `autoFocus`). Escape and Cancel close without rolling. Shortcuts stay off while `dialog[open]` exists (already true).
- AXE-clean, WCAG AA. Every button is in a `Tooltip`. Use the `.btn` / `.btn-primary` / `.pill` scheme (`tests/design-system/button-scheme.test.ts`). No hex outside `tokens.css`. Difficulty is a `PickPills` radiogroup (the house pick-one control). Aim, Charge and Called shot are native checkboxes.
- Copy (exact):
  - Skill dialog heading: `{skill} test, {label} ({characteristic} {value}, trained: target {effectiveValue})`. When the characteristic value is null: `{skill} test, {label} ({characteristic} –)`.
  - Difficulty group label "Difficulty". Options in this order: "Very Easy +30", "Easy +20", "Routine +10", "Average +0" (default), "Challenging −10", "Hard −20", "Very Hard −30". Wire values: `veryEasy`, `easy`, `routine`, `average`, `challenging`, `hard`, `veryHard`.
  - Attack dialog heading: `{label} attacks with {weapon}`. Select label "Target". Its first option is "No target" (value `''`), followed by the targets.
  - Checkboxes: "Aim +10", "Charge +10", "Called shot −20". Charge help when disabled: "Melee weapons only." Called shot help when disabled (No target): "Pick a target to call a shot." *(Controller's call: a called shot needs the target's location table.)*
  - Apply raw damage form (moved from the runner, copy unchanged): heading "Apply raw damage to {label}", "Raw damage", "Hit location" (placeholder "Pick a location…"), "Ignore armour", button "Apply damage" (tooltip "Subtract this damage from the selected combatant's wounds"), warnings "Enter raw damage as a whole number, 0 or more." and "Pick a hit location, or tick Ignore armour." Location select label "Called location", placeholder "Pick a location…", warning "Pick a location for the called shot."
  - Dialog buttons: "Roll" (`btn btn-primary`; tooltip "Roll the test" / "Roll the attack") and "Cancel" (tooltip "Close without rolling").
  - Last roll: heading "Last roll". Button "Apply damage to {target label}" (tooltip "Subtract this hit's damage from {target label}'s wounds"). After it lands: "Damage applied."
  - Other rolls: "Unarmed attack" (tooltip "Attack without a weapon"), plus "Fear test", "Terror test", "Dice expression", "Roll dice" (copy moved unchanged from RollPanel).
- Keys line when running: `Keys: n next turn, r roll, d damage, w edit wounds, / log entry.` `r` focuses the first `Attack with …` button in the panel, otherwise the first `Test …` button. `d` keeps its old target, `[data-damage-amount]`, which now lives in the panel's raw-damage form.
- Commands: rules `dotnet test tests/WFRP.Rules.Tests --filter <Name>`; API `dotnet test tests/WFRP.Api.Tests --filter <Name>` (Postgres fixture); web from `src/WFRP.Web`: `npx vitest run <path>`, full `npx vitest run`, `npm run build`.

## Review Focus

1. The GM double-clicks Apply damage, or clicks it while the first request is in flight. Expected: one `/damage` POST, then "Damage applied." (Task 9 test `Apply damage applies once`.)
2. The GM presses Enter twice fast in a dialog. Expected: one roll request. (Task 6 and Task 7 test `Roll is disabled while the request is pending`.)
3. A character holds two daggers, or Speak Language twice with different specialisations. Expected: the request carries the raw slug (`dagger`, not the renderer's `dagger-2`) and the right specialisation. (Task 5 test `picks carry the server's raw slug and specialisation`.)
4. The GM ticks Called shot, picks a location, then changes the target. Expected: the location resets to "Pick a location…" and lists the new target's locations, so a stale location is never sent. Switching to No target also unticks and disables Called shot. (Task 7 tests `changing the target resets the called location` and `No target disables Called shot and says why`.)
5. A Fortune re-roll after the attack's target was dropped, or a re-roll the server refuses. Expected: the re-roll is disabled in the first case, and in the second no Fortune Point is spent. (Task 9 tests `re-roll is disabled when the attack's target has left` and `a refused re-roll spends no Fortune Point`.)

---

### Task 1: `Difficulty` and `AttackOptions` in `WFRP.Rules`

**Files:**
- Create: `src/WFRP.Rules/Tests/Difficulty.cs`
- Modify: `src/WFRP.Rules/Combat/AttackResolution.cs`
- Test: `tests/WFRP.Rules.Tests/SkillTestTests.cs`, `tests/WFRP.Rules.Tests/AttackResolutionTests.cs`

**Interfaces:**
- Produces:
  ```cs
  namespace WFRP.Rules.Tests;
  public enum Difficulty { VeryEasy, Easy, Routine, Average, Challenging, Hard, VeryHard }
  public static class Difficulties { public static int Modifier(Difficulty difficulty); } // +30 +20 +10 0 -10 -20 -30

  namespace WFRP.Rules.Combat;
  public sealed record AttackOptions(bool Aim = false, bool Charge = false, bool CalledShot = false, string? CalledLocation = null);
  // AttackResolution:
  public static Result<int> OptionsModifier(AttackOptions options, bool ranged); // Aim +10, Charge +10, Called shot -20
  public static Result<AttackWorking> Resolve(/* existing ten parameters unchanged */, AttackOptions? options = null, bool ranged = false);
  public static HitWorking ResolveHit(/* existing nine parameters unchanged */, string? calledLocation = null);
  // AttackWorking gains a trailing `int Modifier` (the total applied: caller's modifier + options).
  // HitWorking gains a trailing `bool CalledShot = false`.
  ```
- Refusals (code, message): `aim-and-charge`, "Aim and Charge cannot be combined on one attack."; `charge-ranged`, "Only a melee attack can Charge."; `called-location-required`, "A called shot names the location it aims at."; `called-location-without-shot`, "A location is only named for a called shot."; `called-location-unknown`, "'{location}' is not on the target's hit-location table." Field `options` for all.
- `Resolve` checks the options **before** the to-hit test, and checks the called location against `locations` (case-insensitive) before any die is consumed. For a called shot, `ResolveHit` uses the matching band's own `Location` text and `ArmourPoints`. `LocationRoll` still reports the reversed roll. `DuelSimulator` is untouched (it passes neither new argument).

- [ ] **Step 1: Failing tests.**
  - `SkillTestTests.Difficulty_Modifiers_AreThePrintedSteps`: theory over all seven values.
  - `AttackResolutionTests`:
    - `OptionsModifier_Sums`: theory with none → 0; aim → 10; charge (melee) → 10; called → −20; aim+called → −10; charge+called → −10.
    - `OptionsModifier_AimAndCharge_Refuses` (`aim-and-charge`).
    - `OptionsModifier_ChargeRanged_Refuses` (`charge-ranged`).
    - `OptionsModifier_CalledShotWithoutLocation_Refuses`.
    - `OptionsModifier_LocationWithoutCalledShot_Refuses`.
    - `Resolve_Aim_RaisesTheTargetAndReportsTheModifier`: `Resolve(40, 0, 45, Biped, "SB", 4, null, false, null, dice, new(Aim: true))` gives `Test.Target == 50`, `Hit`, `Modifier == 10`.
    - `Resolve_CalledShot_UsesTheNamedLocationAndItsArmour`: bands with Head AP 2; attack roll 47 (reverses to 74, Body); `new(CalledShot: true, CalledLocation: "head")` gives `Location == "Head"`, `ArmourPoints == 2`, `CalledShot`, `LocationRoll == 74`, `Test.Target == toHit − 20`.
    - `Resolve_CalledShot_UnknownLocation_RefusesBeforeAnyDie`: `QueueDieSource([])`, `"Tail"` gives `called-location-unknown`, no throw.
    - `Resolve_NoOptions_Unchanged`: the existing worked-example tests pass untouched.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Rules.Tests --filter "FullyQualifiedName~SkillTestTests|FullyQualifiedName~AttackResolutionTests"`. Expected: FAIL (types missing).
- [ ] **Step 3: Implement** the enum, the switch, the record and the two optional parameters.
- [ ] **Step 4: Run** the same filter, then the full `dotnet test tests/WFRP.Rules.Tests`. Expected: PASS (the DuelSimulator tests are unchanged).
- [ ] **Step 5: Commit** `feat(rules): test difficulty steps and attack options (aim, charge, called shot)`.

### Task 2: `POST /api/roll/skill-test`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Roll/RollEndpoints.cs`
- Test: `tests/WFRP.Api.Tests/Roll/RollEndpointsTests.cs`, `tests/WFRP.Api.Tests/RateLimiting/RateLimitingTests.cs`

**Interfaces:**
- Consumes: Task 1 `Difficulty`, `Difficulties.Modifier`; `SkillTest.Test`; `CombatantResolver.ResolveAsync`; `StatBlockDetails.LoadIgnoringFilterAsync`; `TestTotalsInput.Characteristics`; `SkillNames.SkillName`.
- Produces:
  ```cs
  public sealed record SkillTestRequest(RollRef? SubjectRef = null, string? SkillSlug = null, string? Specialisation = null, string? Difficulty = null, int? Roll = null);
  public sealed record SkillTestRollDto(
      CombatantDto Subject, string Skill, string Characteristic, bool Trained, string Difficulty, int Modifier,
      int Roll, int Target, bool Success, int Degrees);
  // roll.MapPost("/skill-test", SkillTestAsync);  (same group: RequireAuthorization, no limiter, no antiforgery)
  ```
- Behaviour:
  - Order of checks: roll range (`invalid_die_value`), then difficulty, then subject, then skill.
  - `Difficulty` null means `average`. It is parsed with `Enum.TryParse(ignoreCase: true)` **and** `Enum.IsDefined`; anything else, numeric strings included, is a 400 `invalid_difficulty` on field `difficulty`. The response `Difficulty` is the camelCase name (`hard`).
  - The subject resolves like `/attack`: 404 `reference_unresolved`, 409 on a newer document, 400 otherwise.
  - Held skills come from `profile.Sheet!.Skills` for a character, or from `LoadIgnoringFilterAsync(...).Skills` for a stat block. A skill is held when the slug is equal and the specialisation is equal ignoring case (null matches null).
  - A held skill tests `SkillTest.Test(held.EffectiveValue, SkillType.Basic, isTrained: true, modifier, roll)`, `Trained = true`.
  - An unheld skill is looked up in `rulesDb.Skills.IgnoreQueryFilters()` (404 `skill_not_found` on field `skillSlug` when absent). It tests `SkillTest.Test(characteristics[skill.Characteristic], type, isTrained: false, modifier, roll)`, `Trained = false`.
  - A refusal is a 400 with the `RuleRefusal` as the envelope (existing `ToError`).
  - `Skill` is `SkillNames.SkillName(name, specialisation)`. `Characteristic` is the skill row's key (`Int`).

- [ ] **Step 1: Failing tests.** Give `Character(...)` an optional `JsonArray? skills = null`. Items are `{ skillSlug, spec, mastery, source: "career:outlaw" }`, the shape from `CharacterEndpointsTests:990`.
  - `SkillTest_HeldSkill_TotalPlusDifficulty`: `Character("Hans", skills: [perception, mastery 10])` (Int 30), `difficulty = "hard"`, `roll = 15` gives `target 20`, `modifier -20`, `difficulty "hard"`, `trained true`, `skill "Perception"`, `characteristic "Int"`, `success true`, `degrees 0`.
  - `SkillTest_DifficultyOmitted_IsAverage`: `modifier 0`, `difficulty "average"`.
  - `SkillTest_StatBlock_UsesItsSkillTotal`: GET `/api/statblocks/goblin` and take the first skill with a non-null `effectiveValue`. Roll it with `roll = 1`, `difficulty "easy"`. Expected: `target == effectiveValue + 20`.
  - `SkillTest_UnheldBasicSkill_HalfCharacteristic`: `gamble`, Int 30, average gives `target 15`, `trained false`.
  - `SkillTest_UnheldAdvancedSkill_Is400WithTheRuleText`: `heal` gives code `advanced-untrained`, message "Advanced skills cannot be attempted untrained.".
  - `SkillTest_UnknownSkill_Is404`: `skill_not_found`.
  - `SkillTest_BadDifficulty_Is400`: theory over `"impossible"` and `"3"`, both `invalid_difficulty`.
  - `SkillTest_DanglingSubject_Is404ReferenceUnresolved`: the `Attack_DanglingOrForeignAttacker` pattern.
  - `SkillTest_SuppliedRollOutOfRange_Is400`: roll 0 gives `invalid_die_value`.
  - Add `"/api/roll/skill-test"` to `Unauthenticated_Is401`'s route list.
  - `RateLimitingTests.RollAndInsanityTests_AreNeverLimited`: inside the loop, a POST to `/api/roll/skill-test` with a random character id is never 429 (it is a 404).
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~RollEndpointsTests|FullyQualifiedName~RateLimitingTests"`. Expected: FAIL (404 route).
- [ ] **Step 3: Implement** `SkillTestAsync`. Reuse `OutOfRange`, `ToError` and the resolver error switch. Pull that switch into one private helper if it would be copied a third time.
- [ ] **Step 4: Run** the same filter. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): skill-test roll route with difficulty, unlimited like the other roll routes`.

### Task 3: Attack options on `/api/roll/attack`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Roll/RollEndpoints.cs`
- Test: `tests/WFRP.Api.Tests/Roll/RollEndpointsTests.cs`

**Interfaces:**
- Consumes: Task 1 `AttackOptions`, `Resolve(..., options, ranged)`, `AttackWorking.Modifier`, `HitWorking.CalledShot`.
- Produces:
  - `AttackRequest` gains these trailing fields: `bool Aim = false, bool Charge = false, bool CalledShot = false, string? CalledLocation = null`.
  - `AttackRollDto` gains a trailing `int Modifier`. `AttackHitDto` gains a trailing `bool CalledShot`.
  - The endpoint passes `new AttackOptions(request.Aim, request.Charge, request.CalledShot, request.CalledLocation)` and `ranged: usesBs`, and maps the new fields. A refusal is a 400 through `ToError`.

- [ ] **Step 1: Failing tests:**
  - `Attack_AimAndCalledShot_HeadIsHit_ModifierMinus10`:
    - Setup: the Ariel/Goblin setup, `Dice(25, 8)`, `aim = true, calledShot = true, calledLocation = "Head"`.
    - Expected: `target 32`, `modifier -10`, `hit`, `hitResult.location "Head"`, `calledShot true`, `locationRoll 52`, `armourPoints 0`, `damageAfterReduction 9`.
  - `Attack_Charge_Plus10`: Arnalf `ws 50`, hand-weapon, `charge = true`, `attackRoll = 55`, `damageDice = [5]`. Expected: `target 60`, `hit`, `modifier 10`.
  - `Attack_ChargeWithMissileWeapon_Is400`: `charge-ranged`.
  - `Attack_AimAndCharge_Is400`: `aim-and-charge`.
  - `Attack_CalledShotWithoutLocation_Is400`: `called-location-required`.
  - `Attack_CalledLocationNotOnTargetTable_Is400`: `"Tail"` against a character target gives `called-location-unknown`.
  - `Attack_NoOptions_ModifierZero_CalledShotFalse`: extend `Attack_ArielsWorkedExample_25_LeftArm_11_9` with these two assertions.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~RollEndpointsTests"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same filter. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): aim, charge and called shot on the attack roll`.

### Task 4: Client schemas and `rolls.ts`

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/schemas.ts`
- Create: `src/WFRP.Web/src/features/encounters/rolls.ts`
- Test: `src/WFRP.Web/src/features/encounters/rolls.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3 wire shapes; `apiPost`; `EncounterResponse`.
- Produces:
  ```ts
  // schemas.ts
  export const skillTestRollSchema = z.object({ subject: z.object({ name: z.string() }), skill: z.string(), characteristic: z.string(),
    trained: z.boolean(), difficulty: z.string(), modifier: z.number(), roll: z.number(), target: z.number(), success: z.boolean(), degrees: z.number() });
  export type SkillTestRoll = z.infer<typeof skillTestRollSchema>;
  // attackRollSchema gains `modifier: z.number()`; its hitResult gains `calledShot: z.boolean()`.

  // rolls.ts
  export const DIFFICULTIES: readonly { value: Difficulty; label: string }[]; // the seven, in spec order, labels exact (U+2212)
  export type Difficulty = 'veryEasy' | 'easy' | 'routine' | 'average' | 'challenging' | 'hard' | 'veryHard';
  export interface SkillPick { skillSlug: string; specialisation: string | null; name: string; characteristic: string; characteristicValue: number | null; effectiveValue: number | null }
  export interface WeaponPick { weaponSlug: string | null; name: string; melee: boolean } // null slug = unarmed
  export interface SkillChoice { kind: 'skill'; attackerId: string; skillSlug: string; specialisation: string | null; difficulty: Difficulty }
  export interface AttackChoice { kind: 'attack'; attackerId: string; weaponSlug: string | null; targetId: string | null; aim: boolean; charge: boolean; calledShot: boolean; calledLocation: string | null }
  export type RollChoice = SkillChoice | AttackChoice;
  export type RollOutcome = { kind: 'skill'; result: SkillTestRoll } | { kind: 'attack'; result: AttackRoll };
  export function signed(n: number): string;                                  // 10 → "+10", -20 → "−20", 0 → "+0"
  export function sendRoll(choice: RollChoice, encounter: EncounterResponse): Promise<RollOutcome>;
  export function describeRoll(label: string, choice: RollChoice, outcome: RollOutcome): string;
  export function failed(outcome: RollOutcome): boolean;                       // skill: !success; attack: !hit
  export function canRetarget(choice: RollChoice, encounter: EncounterResponse): boolean; // false only for an attack whose target id has left the document
  ```
- `sendRoll` builds the request when it is called, never earlier:
  - Skill test: `subjectRef` is the attacker's `resolutions[attackerId].rollRef`.
  - Attack: `attackerRef` is the attacker's `rollRef`; `targetRef` is the target's `rollRef`; `targetWoundsRemaining` is the target's **current** `wounds.current`; `modifier` is not sent.
  - It throws `Error("… is no longer in this encounter.")` when the attacker or the chosen target has left.
- `describeRoll` text (used for both Latest and the log):
  - Skill: `{label}, {skill} test ({difficulty label}): rolled {roll} against {target}, {passed|failed} by {degrees} degree{s}.`
  - Attack: `describeAttack` moves here from `RollPanel.tsx`. Its head gains `, modifier {signed}` when the modifier is non-zero. Its location clause reads `Called shot: {location}.` when `hitResult.calledShot`, else `Location roll {n}: {location}.` as today.

- [ ] **Step 1: Failing tests:**
  - `signed`: the three cases.
  - `sendRoll posts a skill test with the attacker's rollRef and the difficulty`: stub fetch, assert URL `/api/roll/skill-test` and body.
  - `sendRoll posts an attack with the target's current wounds`: change the target's wounds in the encounter between two calls, and the second body carries the new value.
  - `sendRoll refuses when the target has left` (rejects, no fetch).
  - `describeRoll skill`: the exact string for `{ roll 15, target 20, success true, degrees 0, difficulty 'hard' }` is `"Hans, Perception test (Hard −20): rolled 15 against 20, passed by 0 degrees."`.
  - `describeRoll attack called shot` contains `Called shot: Head.` and `modifier −10`.
  - `failed` covers both kinds.
  - `canRetarget` is false after the target is dropped.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/rolls.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): roll choices, requests and working text for skill tests and attacks`.

### Task 5: `CombatantPanel` turns clicked rows into picks

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/CombatantPanel.tsx`
- Modify (only if Step 2 shows a copy is passed): `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`
- Test: `src/WFRP.Web/src/features/encounters/CombatantPanel.test.tsx`

**Interfaces:**
- Consumes: Task 4 `SkillPick`, `WeaponPick`. Slice 2 `StatBlock` `onSkillClick(skill: EnrichedSkill)` / `onWeaponClick(weapon: EnrichedWeapon)` (StatBlock's own props unchanged).
- Produces: the `CombatantPanelProps` names stay, but the types change to `onSkillClick?: (pick: SkillPick) => void` and `onWeaponClick?: (pick: WeaponPick) => void`.
- Mapping by index: `i = data.skills.indexOf(skill)`, then the DTO row is `(resolution.character ?? resolution.statBlock)!.skills[i]`. Weapons work the same way. Both adapters map 1:1 in order. Only the renderer's ids are made unique (`characterStatBlockToData`'s `uid`), and that is why the raw slug must come from the DTO.
- Fields:
  - `characteristicValue` is `characteristics[row.characteristic.toLowerCase()]`, where `characteristics` is the resolution's `CharacteristicsDto`.
  - `effectiveValue` is `row.effectiveValue`.
  - `name` is `skillDisplayName(row.name, row.specialisation)` for a skill, and the rendered weapon name for a weapon.
  - `weaponSlug` is `null` for the stat block's `unarmed` row.
  - `melee` is `row.class !== 'Missile'`.
- `StatBlock` must hand back the very entry object from `data` (no spread), so `indexOf` works.
- The StatBlock wrapper gets `data-roll-area` (the runner's `r` key scopes to it).

- [ ] **Step 1: Failing tests:**
  - `picks carry the server's raw slug and specialisation` (Review Focus 3):
    - Setup: a character resolution holding two `dagger` weapons and Speak Language `reikspiel` / `breton`.
    - Click the second "Attack with …" button. Expected: called with `{ weaponSlug: 'dagger', … }`.
    - Click "Test Speak Language: Breton". Expected: `{ skillSlug: 'speak-language', specialisation: 'breton' }`.
  - `a skill pick carries the heading values`: bandit-style stat block, Perception `Int` 30, `effectiveValue` 30 gives `{ characteristic: 'Int', characteristicValue: 30, effectiveValue: 30, name: 'Perception' }`.
  - `the unarmed row picks weaponSlug null; a missile weapon is not melee`.
  - The existing slice 2 test `passes onSkillClick and onWeaponClick through…` still passes.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/CombatantPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same, plus `npx vitest run src/features/stat-block`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): combatant panel turns skill and weapon clicks into roll picks`.

### Task 6: `SkillTestDialog`

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/SkillTestDialog.tsx`
- Test: `src/WFRP.Web/src/features/encounters/SkillTestDialog.test.tsx`

**Interfaces:**
- Consumes: Task 4 `SkillPick`, `Difficulty`, `DIFFICULTIES`; `PickPills`; `NoMatchStatus`; `Tooltip`.
- Produces:
  ```ts
  export function SkillTestDialog(props: {
    label: string;                       // the combatant's label
    skill: SkillPick;
    onRoll: (difficulty: Difficulty) => Promise<unknown>; // rejects with the refusal (an Error whose message is the rule text)
    onClose: () => void;
  }): JSX.Element;
  ```
  Mounted only while open. It follows the `InitiativeDialog` pattern: `showModal` in the ref callback, then focus **Roll**; the opener gets focus back on close. Its body is a `<form>` holding the `<h3>` heading (Global Constraints copy), `PickPills label="Difficulty"` (default `average`), the warning line, then Cancel and Roll (`type="submit"`). On submit it disables Roll while pending and calls `onRoll`. On resolve it closes; on reject it shows `message` and stays open.

- [ ] **Step 1: Failing tests:**
  - `heading shows the server values`: "Perception test, Hans (Int 34, trained: target 34)".
  - `a null characteristic reads "(Int –)"`.
  - `lists the seven difficulties in order with Average checked`: labels exact.
  - `Roll has focus on open, so Enter rolls Average`: `onRoll` is called with `'average'`.
  - `picking Hard sends hard`.
  - `a refusal shows the rule text and keeps the dialog open`: `onRoll` rejects with `new ApiError(400, 'advanced-untrained', 'Advanced skills cannot be attempted untrained.')`, and the text appears inside the dialog.
  - `Roll is disabled while the request is pending` (Review Focus 2): two clicks give one call.
  - `Cancel closes without rolling and returns focus to the opener`.
  - `is axe clean`, plus `expectEveryButtonHasTooltip`.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/SkillTestDialog.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same, plus `npx vitest run tests/design-system`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): skill test dialog with difficulty`.

### Task 7: `AttackDialog`

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/AttackDialog.tsx`
- Test: `src/WFRP.Web/src/features/encounters/AttackDialog.test.tsx`

**Interfaces:**
- Consumes: Task 4 `WeaponPick`, `AttackChoice`.
- Produces:
  ```ts
  export interface AttackTarget { id: string; label: string; locations: string[] } // locations = target Resolution.hitLocations
  export function AttackDialog(props: {
    label: string;                        // attacker label
    weapon: WeaponPick;
    targets: AttackTarget[];              // other non-manual, resolved combatants, in turn order
    initialTargetId: string | null;       // the attacker's previous target if still listed (a previous No target counts), else the first, else null
    onRoll: (choice: Omit<AttackChoice, 'kind' | 'attackerId' | 'weaponSlug'>) => Promise<unknown>; // rejects with the refusal
    onClose: () => void;
  }): JSX.Element;
  ```
  The shell is the same as Task 6. Body:
  - The "Target" select, always rendered: "No target" (`''` → `targetId: null`), then the targets.
  - Three checkboxes. Ticking Aim clears Charge, and the reverse. Charge is `disabled` with `aria-describedby` → "Melee weapons only." when `!weapon.melee`.
  - Called shot is unticked and `disabled` with `aria-describedby` → "Pick a target to call a shot." while No target is selected *(controller's call)*. Otherwise ticking it reveals the "Called location" select (placeholder plus the target's `locations`).
  - Submitting a called shot with no location shows "Pick a location for the called shot.", focuses the select and sends nothing.

- [ ] **Step 1: Failing tests:**
  - `heading and target options`: "Bandit A attacks with Hand Weapon". Options are "No target" followed by the given targets, and `initialTargetId` is selected.
  - `Roll has focus; Enter rolls with no options`: the choice is `{ targetId: 'c2', aim: false, charge: false, calledShot: false, calledLocation: null }`.
  - `Aim and Charge are mutually exclusive`.
  - `Charge is disabled for a missile weapon and says why`.
  - `called shot sends the chosen location and combines with Aim`.
  - `a called shot with no location warns and sends nothing`.
  - `changing the target resets the called location` (Review Focus 4): pick Head on Bandit B, switch to a target whose `locations` are `['Head','Body','Tail']`. Expected: the select value is `''` and it lists the new locations.
  - `No target rolls with targetId null`: select "No target", then Roll. Expected: the choice has `targetId: null`, `calledShot: false`, `calledLocation: null`.
  - `No target disables Called shot and says why` (Review Focus 4):
    - With Called shot ticked and Head picked, switch to "No target".
    - Expected: Called shot is unticked and disabled, its description is "Pick a target to call a shot.", and the location select is gone.
  - `an empty target list still offers No target, selected`: `initialTargetId` is null.
  - `a refusal shows the rule text and keeps the dialog open`.
  - `Roll is disabled while the request is pending`.
  - `is axe clean` (Called shot ticked), plus `expectEveryButtonHasTooltip`.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/AttackDialog.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same, plus `npx vitest run tests/design-system`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): attack dialog with target, aim, charge and called shot`.

### Task 8: `LastRoll`, `OtherRolls` and `RawDamageForm`

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/LastRoll.tsx`, `src/WFRP.Web/src/features/encounters/OtherRolls.tsx`, `src/WFRP.Web/src/features/encounters/RawDamageForm.tsx`
- Test: `src/WFRP.Web/src/features/encounters/LastRoll.test.tsx`, `src/WFRP.Web/src/features/encounters/OtherRolls.test.tsx`, `src/WFRP.Web/src/features/encounters/RawDamageForm.test.tsx`

**Interfaces:**
- Consumes: Task 4 `RollOutcome`, `AttackRoll`; `describeFear` (moves from `RollPanel.tsx` into `OtherRolls.tsx`); the runner's damage `<form>` and its `amount` / `location` / `ignoreArmour` / `formWarning` state and refs (moved into `RawDamageForm`).
- Produces:
  ```ts
  export function LastRoll(props: {
    text: string;                         // describeRoll output
    apply: { targetLabel: string; onApply: () => Promise<boolean> } | null; // non-null only for an attack hit on a resolved target; null with No target (no Apply, so no critical offer)
    applied: boolean;
  }): JSX.Element;
  export interface ApplyDamageRequest { combatantId: string; amount: number; location: string | null; unarmed: boolean; ignoreArmour: boolean }
  export function RawDamageForm(props: {
    combatant: Combatant;                 // the viewed combatant (the one taking damage)
    locations: string[];                  // its Resolution.hitLocations
    onApply: (req: ApplyDamageRequest) => Promise<string | null>; // resolves null when applied, else the refusal message
  }): JSX.Element;
  export function OtherRolls(props: {
    rollRef: RollRef | null;              // null: Fear, Terror and Unarmed attack disabled (unresolved)
    label: string;
    onResult: (text: string) => void;     // announce + log
    onUnarmed: () => void;                // opens the Attack dialog with { weaponSlug: null, name: 'Unarmed', melee: true }
  }): JSX.Element;
  ```
  - `LastRoll`:
    - A `<section aria-labelledby>` with the "Last roll" heading and the text.
    - The Apply button while `!applied`. It is disabled while its own request is pending; set that state before awaiting.
    - "Damage applied." once applied.
  - `OtherRolls`:
    - Fear test, Terror test and the dice expression, moved verbatim from `RollPanel` (same requests and same tooltips). Each result goes to `onResult`, which now also logs it (it used to only announce).
    - "Unarmed attack" button.
    - `InlineError action="roll"` on failure.
  - `RawDamageForm`: the runner's damage `<form>` moved, behaviour and copy unchanged. The only differences:
    - The heading reads "Apply raw damage to {label}".
    - It calls `onApply` instead of the runner's `applyDamage`; a non-null result shows on the warning line.
    - Its own `locationFor` reset is dropped: the panel remounts it per combatant with `key={combatant.id}`.
    - The amount input keeps `data-damage-amount` (the `d` key).

- [ ] **Step 1: Failing tests:**
  - `LastRoll`:
    - `shows the working, and Apply only when apply is given`.
    - `Apply is disabled while pending and becomes "Damage applied."`: a double click gives one `onApply`.
    - `a refused apply keeps the button`: `onApply` resolves false.
    - axe.
  - `OtherRolls`:
    - `Fear test posts /api/roll/fear with the rollRef and reports the text`.
    - `Unarmed attack calls onUnarmed`.
    - `with no rollRef, Fear, Terror and Unarmed are disabled; Roll dice still works`.
    - `a failing roll shows "Couldn't roll: …" inside an alert` (ported from `RollPanel.test.tsx`).
    - axe, plus tooltips.
  - `RawDamageForm`: port the runner's `damage form says why nothing was applied` and `hit location select` describes here, against `onApply = vi.fn(async () => null)`:
    - `amount %j warns, focuses the amount and sends nothing` for `''`, `'-1'`, `'2.5'` and `'abc'`.
    - `amount 0 is valid and is sent`.
    - `lists a placeholder then the combatant's own locations`.
    - `warns and focuses the select instead of submitting with no location`.
    - `posts the chosen location`: called with `{ combatantId: 'c1', amount: 11, location: 'Left Leg', unarmed: false, ignoreArmour: false }`.
    - `Ignore armour disables the select and sends no location`.
    - `a refusal shows the server message; a later success clears it`.
    - `controls use the shared control height`.
    - axe, plus tooltips.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/LastRoll.test.tsx src/features/encounters/OtherRolls.test.tsx src/features/encounters/RawDamageForm.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy-move the form out of `EncounterRunner.tsx`. Task 9 deletes the runner's copy.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): last-roll box, other rolls and the raw-damage form as panel pieces`.

### Task 9: Runner wiring; delete RollPanel, re-home the damage form

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx`, `src/WFRP.Web/src/features/encounters/FortuneControl.tsx`
- Delete: `src/WFRP.Web/src/features/encounters/RollPanel.tsx`, `src/WFRP.Web/src/features/encounters/RollPanel.test.tsx`
- Test: `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`

**Interfaces:**
- Consumes: Tasks 4–8; slice 2 `selected`, `CombatantPanel`, `attempt`, `announce`; `writer.applyDamage`, `writer.edit`, `appendLog`.
- Produces (in `Runner`):
  ```ts
  type LastRollState = { choice: RollChoice; outcome: RollOutcome; applied: boolean };
  const [rolls, setRolls] = useState<Record<string, LastRollState>>({});        // keyed by attacker combatant id
  const [rollDialog, setRollDialog] = useState<
    { kind: 'skill'; attackerId: string; pick: SkillPick } | { kind: 'attack'; attackerId: string; pick: WeaponPick } | null>(null);
  const report = (text: string) => { announce(text); void writer.edit((d) => appendLog(d, text, 'rolled')); };
  const roll = async (choice: RollChoice): Promise<void>;   // sendRoll → setRolls → report(describeRoll); rethrows a refusal
  const reroll = (c: Combatant): Promise<boolean>;          // roll(rolls[c.id].choice); resolves false on refusal
  ```
- `FortuneControl.onReroll` becomes `() => Promise<boolean>`. For the reroll spend it disables every spend (`busy`) while pending and calls `onSpend` only when the promise resolves `true`. The other spends are unchanged.
- `CombatantPanel` gets:
  - `onSkillClick` / `onWeaponClick`, which open `rollDialog` for `selected` only while `running`.
  - These `children` while running for a non-manual entry:
    - `LastRoll`, when `rolls[selected.id]` exists.
    - `OtherRolls`.
    - `RawDamageForm key={selected.id}` with `locations = resolution.hitLocations ?? []` (resolved only; slice 2 already explains an unresolved entry).
    - `FortuneControl`, when `resolution.characterState` exists, with `canReroll = !!last && failed(last.outcome) && canRetarget(last.choice, encounter)`. The initiative and other spends are unchanged.
    - `CriticalOffer`, unchanged.
- `applyDamage(req: ApplyDamageRequest): Promise<string | null>` is the runner's existing function. It posts `writer.applyDamage`, announces `working`, sets `offer` from `criticalOffered`, and resolves `null` when applied or the refusal message otherwise. Both damage paths use it:
  - `RawDamageForm.onApply` uses it directly.
  - Last roll's Apply calls it with `{ combatantId: targetId, amount: hit.damageBeforeReduction, location: hit.location, unarmed: hit.unarmed, ignoreArmour: false }`. When the result is `null` it marks `applied`, and it resolves whether it landed.
  - An attack with `targetId: null` gets `LastRoll apply={null}`: no Apply button and no critical offer.
- Delete: RollPanel, plus the runner's damage `<form>` with its `amount` / `location` / `ignoreArmour` / `formWarning` / `locationFor` state and refs (Task 8 moved them into `RawDamageForm`).
- Keys: `d` stays as is (`[data-damage-amount]`, now in the panel). `r` focuses `[data-roll-area] [aria-label^="Attack with "]`, otherwise `[data-roll-area] [aria-label^="Test "]`.

- [ ] **Step 1: Update and add failing tests** in `EncounterRunner.test.tsx`.
  - Fixture changes:
    - Give `banditBlock` one skill (`perception`, `Int`, effectiveValue 30) and one weapon (`hand-weapon`, Melee, displayName "Hand Weapon").
    - `stubApi` answers `/api/roll/skill-test` (overridable, including a refusal).
    - Add a character combatant fixture with `characterState { fortune: 2, fate: 2, insanity: 0 }` for the Fortune tests.
  - Move the `damage form says why nothing was applied` and `hit location select` describes out of this file (Task 8 owns them now). Delete the RollPanel tests.
  - Keep `offers a critical only when…` and `shows no critical offer…` on the raw-damage form. Their labels are unchanged; only the form's heading moved into the panel.
  - Rewrite against the new layout: `disables rolls for an unresolved combatant…`, the `r`/`d`/`w`/`/` shortcut test (`d` focuses "Raw damage" in the panel), and the Fortune tests.
  - New tests:
    - `no RollPanel`: no "Roll attack", no heading /^Roll for/; the "Apply raw damage to Bandit A" form is in the panel.
    - `a hit from the Attack dialog applies through the same damage route and offers a critical`: with `damage: damageResult(true)`, the result shows "Critical hit on Bandit A".
    - `an attack with No target shows the working but no Apply damage and no critical offer`: no `/damage` call; no button /^Apply damage to/ in Last roll; no "Critical hit on".
    - `clicking a skill opens the Skill test dialog; Roll posts, closes, announces and logs`: the POST body is `{ subjectRef, skillSlug: 'perception', specialisation: null, difficulty: 'average' }`; the live region holds the `describeRoll` text; one encounter PUT whose log ends with that text.
    - `a refused skill test shows the rule text in the dialog`.
    - `clicking a weapon opens the Attack dialog listing No target, Bandit B and Bandit C only` (no self, no unresolved Ghost, no manual entry). The first attack defaults to Bandit B.
    - `a hit shows Last roll with Apply damage; nothing is applied until it is pressed`: no `/damage` call after Roll. Pressing it posts `{ combatantId: 'c2', amount: 7, location: 'Head', unarmed: false }`, then "Damage applied.".
    - `Apply damage applies once` (Review Focus 1).
    - `Fortune re-roll re-sends the last failed request with the same choices, then spends the point`: the second roll body deep-equals the first except `targetWoundsRemaining`, which is current; the character PUT comes after.
    - `re-roll is disabled after a success and before any roll`.
    - `re-roll is disabled when the attack's target has left` (Review Focus 5).
    - `a refused re-roll spends no Fortune Point` (Review Focus 5).
    - `the next attack defaults to the previous target`.
    - `Edit mode and setup: skills and weapons do not open dialogs` (no `Test …` / `Attack with …` buttons rendered).
    - `is axe clean with each dialog open and with Last roll showing`.
- [ ] **Step 2: Run** `npx vitest run src/features/encounters/EncounterRunner.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**; delete `RollPanel.tsx` and its test, and the runner's damage form.
- [ ] **Step 4: Run** full `npx vitest run`, `npm run build`, `dotnet test tests/WFRP.Rules.Tests`, `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Roll|FullyQualifiedName~Encounters|FullyQualifiedName~RateLimiting"`. Expected: PASS, build clean.
- [ ] **Step 5: Commit** `feat(web): click-to-roll in the encounter runner; RollPanel removed, raw damage moved into the panel`.

---

## Notes

- `Resolution.hitLocations` stays: it is the server's distinct location list, and the called-shot select uses it. Slice 2's note suggested dropping it, but keeping it avoids client de-duplication and an API change.
- User decisions on 2026-12-08:
  - Raw damage is kept, as `RawDamageForm` in the panel on the existing damage route, and `d` keeps its old target.
  - The Attack dialog has a "No target" option; a called shot needs a target (controller's call).
  - Skill tests are for held skills only.
  - Fear, Terror, the dice expression and Unarmed attack stay.
- Fear, Terror, the dice expression and an always-present "Unarmed attack" survive in `OtherRolls`. The spec removes RollPanel but never asked to drop these rolls, and a character has no unarmed row to click.

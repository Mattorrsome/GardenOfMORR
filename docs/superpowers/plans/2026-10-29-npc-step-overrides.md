# NPC Maker Step Overrides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every rolled NPC Maker step can also be picked by hand, from exactly the values its roll can produce, validated by the server against the game rules.

**Architecture:** A new `GET /api/npcs/options` returns, for the draft's race / bloodline / career, the legal values of each step (read from the same tables the dice use). `POST /api/npcs/generate` gains explicit-value fields for the steps it cannot override yet and refuses anything outside those options. The builder adds a "Pick" disclosure to each step row that renders selects/inputs fed by the options query and posts the override.

**Tech Stack:** .NET 10 Minimal API + EF Core (SQLite rules DB), xUnit + Postgres fixture; React 19, TanStack Query 5, Zod 4, Vitest + RTL + vitest-axe.

**Spec:** `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md` § Interaction Primitives ("**Override** — Any step, any time, any order. Typing or picking replaces the rolled value. No confirmation"), § Key Flows ("He overrides step 7 and leaves the other eight alone"), `mockups/key-npc-maker.html` (overridden career row: "Overridden — rolled Outlaw on Table 2-5: Starting Career. Restore roll"). User direction 2026-10-29: "should be able to pick options that randomizes has. follow game rules."

## Global Constraints

- Options per step = what the randomiser can produce for the current race/bloodline: sex `male|female`; race `human|halfling|dwarf|wood-elf`; each Main Profile characteristic `base+2 … base+20` (2d10 + Table 2-1 base, or the NDM bloodline profile for a vampire); Wounds = distinct numeric results of `WFRPCore:2-2` for the race (`NDM:7-3` for the bloodline); Fate = distinct results of `WFRPCore:2-3` (always `[0]` for a vampire); random talents = `RaceFacts.RandomTalentCount(race)` distinct talents from `WFRPCore:2-4` for the race; Free Advance = every `AdvanceKey` where `scheme.CeilingFor(key) >= AdvanceKeys.StepFor(key)`.
- Starting career: any career (the spec's own flow overrides Outlaw → Outlaw Chief). The picker lists the race's `WFRPCore:2-5` careers first ("Starting careers"), then the rest ("Other careers").
- Overrides never re-roll: an override that changes an existing value marks downstream steps stale exactly as the existing race/career overrides do, and clears its own step's stale flag.
- Rules logic stays server-side (AD-13); the client only renders options and posts picks. Zod-validate the new response.
- Refusals use `ErrorEnvelope(code, message, field)` → 400. Codes: `invalid_characteristic`, `invalid_wounds`, `invalid_fate`, `invalid_random_talents`, `invalid_free_advance`.
- UI: every disclosure is a `<button aria-expanded aria-controls>`, closed by default; axe-clean; tokens only (no hex); controls `min-h-11`.
- Scope: NPC Maker only. Vampire bloodline / Blood Gift picks and the Character Builder are out (no step rows for the former; the latter is a separate request).

## Review Focus

1. Race changes while a Pick panel is open — options must refetch for the new race; a stale characteristic value outside the new range stays displayed (stale), never silently clamped.
2. Wood Elf / Dwarf have 0 random talents — the Random talents row shows no picker, not an empty one.
3. Human picks the same talent twice — server refuses `invalid_random_talents`; UI prevents it by removing the first pick from the second select.
4. Characteristic typed outside `min..max` or non-numeric — server refuses `invalid_characteristic` naming the characteristic; the error shows in the existing "Couldn't roll" alert.
5. Free Advance pick on a career with no headroom anywhere — options list is empty, picker shows "No characteristic in this career's scheme can take a Free Advance."

---

### Task 1: `GET /api/npcs/options`

**Files:**
- Create: `src/WFRP.Api/Endpoints/Npcs/NpcStepOptions.cs`
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (make `ProjectTableAsync`, `BuildCareerSchemeAsync`, `TryParseRace` `internal`; map the GET in `MapNpcGenerationEndpoints` on the existing authorised `npcs` group)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcStepOptionsTests.cs`

**Interfaces:**
- Produces:
  ```csharp
  public sealed record NpcOption(string Slug, string Name);
  public sealed record NpcRange(int Min, int Max);
  public sealed record NpcStepOptionsDto(
      IReadOnlyList<string> Sexes, IReadOnlyList<string> Races,
      IReadOnlyDictionary<string, NpcRange>? Characteristics,   // keys "WS".."Fel"; null without race
      IReadOnlyList<int>? Wounds, IReadOnlyList<int>? Fate,      // null without race
      int RandomTalentCount, IReadOnlyList<NpcOption> RandomTalents,
      IReadOnlyList<NpcOption> StartingCareers, IReadOnlyList<NpcOption> OtherCareers,
      IReadOnlyList<string> FreeAdvanceKeys);                    // empty without career
  internal static class NpcStepOptions {
      public static Task<NpcStepOptionsDto> LoadAsync(RulesDbContext db, string? race, string? vampireType, string? careerSlug, CancellationToken ct);
  }
  ```
  Route: `GET /api/npcs/options?race=&vampireType=&careerSlug=` → 200 `NpcStepOptionsDto`; unknown race → 400 `unknown_race`; unknown bloodline → 400 `unknown_bloodline`; unknown career → 400 `career_not_found`. Careers are book-filtered by the existing global filter; `OtherCareers` excludes `StartingCareers`; both sorted by name. Random-talent names resolve to `db.Talents` by name (skip unresolved, as the roll does).

- [x] **Step 1: Write failing tests** (`[Collection(PostgresCollection.Name)]`, authed client as in `NpcGenerationEndpointsTests.AuthedClientAsync`)
  - `Options_WithoutAuthentication_Returns401`
  - `Options_NoRace_ListsSexesRacesAndCareers_ButNoRaceBoundSteps`: `sexes == ["female","male"]`, `races` contains `"wood-elf"`, `characteristics` null, `wounds` null, `startingCareers` empty, `otherCareers` non-empty.
  - `Options_Human_MatchesTable21AndRaceTables`: `characteristics["WS"] == {min: 22, max: 40}` (Human base 20), `randomTalentCount == 2`, `randomTalents` non-empty, `startingCareers` contains slug `"outlaw"`, `otherCareers` does not contain `"outlaw"`, `wounds`/`fate` non-empty and ascending.
  - `Options_Dwarf_HasNoRandomTalents`: `randomTalentCount == 0`, `randomTalents` empty.
  - `Options_Vampire_UsesBloodlineProfileAndZeroFate`: `race=human&vampireType=<first of NpcGenerationContent.VampireBloodlineSlugs>` → `fate == [0]`, `characteristics["WS"].min == bloodline base + 2`.
  - `Options_Career_ListsFreeAdvanceKeysWithHeadroom`: `careerSlug=outlaw` → `freeAdvanceKeys` non-empty, every key appears in Outlaw's advance scheme.
  - `Options_UnknownRace_Returns400`: `race=orc` → 400, `code == "unknown_race"`.
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter NpcStepOptionsTests` — expect FAIL (404 / compile error).
- [x] **Step 3: Implement** `NpcStepOptions.LoadAsync` and the GET mapping. Characteristic ranges from `NpcGenerationContent.ProfileFor(race)` or `VampireProfileFor(bloodline)`: `base+2 .. base+20`. Wounds/Fate: parse table results as `int`, distinct, ascending.
- [x] **Step 4: Run** the same filter — expect PASS.
- [x] **Step 5: Commit** `feat(api): list each NPC step's legal values at /api/npcs/options`

### Task 2: Explicit values in `POST /api/npcs/generate`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (`NpcGenerateRequest` + steps 3, 4, 5, 9)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`

**Interfaces:**
- Consumes: `NpcStepOptions.LoadAsync` (Task 1) — the single source of what is legal.
- Produces: new optional request fields, appended after `VampireType` with `= null` defaults:
  `IReadOnlyDictionary<string, int>? Characteristics` (final values, any subset of "WS".."Fel"), `int? Wounds`, `int? Fate`, `IReadOnlyList<string>? RandomTalents` (talent slugs), `string? FreeAdvanceKey`.
  An explicit value wins over a roll of the same step, like `Sex`/`Race`/`CareerSlug` already do.

Behaviour per field:
- `Characteristics`: each value must lie in its option range, else 400 `invalid_characteristic` (field `"characteristics"`, message names the key and range). Sets the value, `CharacteristicRolls[key] = value - base`, recomputes `SB`/`TB`; if the step has no prior values, also fill `A`, `Mag`, `IP`, `M` as the roll does. Clears `characteristics` stale; recomputes Shallya's Mercy offer the same way a roll does.
- `Wounds` / `Fate`: must be in the option lists, else `invalid_wounds` / `invalid_fate`. Clears `woundsFate` stale once both W and FP are set.
- `RandomTalents`: count must equal `RandomTalentCount`, slugs distinct and all in options, else `invalid_random_talents`. Clears `randomTalents` stale.
- `FreeAdvanceKey`: must be in `FreeAdvanceKeys`, else `invalid_free_advance`; replaces any existing key (unlike the roll, which only fills an empty one) and re-merges `Advances` via the existing advance-count block.
- Requires a race for the first three and a career for the last; without one → 400 with the same code and message "Pick a race first." / "Pick a career first."

- [x] **Step 1: Write failing tests**
  - `OverridingCharacteristics_SetsValuesAndRolls`: `{ race: "human", characteristics: { WS: 40, S: 22 } }` → `ws == 40`, `s == 22`, `sb == 2`, `characteristicRolls.WS == 20`.
  - `OverridingCharacteristic_OutOfRange_Returns400`: `{ race: "human", characteristics: { WS: 41 } }` → 400 `invalid_characteristic`.
  - `OverridingWoundsAndFate_FromTable_Applies` (take the first `wounds`/`fate` from `/api/npcs/options?race=human`) and `OverridingWounds_NotOnTable_Returns400` (`wounds: 99` → `invalid_wounds`).
  - `OverridingRandomTalents_HumanPicksTwoDistinct_Applies`; `OverridingRandomTalents_Duplicate_Returns400`; `OverridingRandomTalents_WrongCount_Returns400`.
  - `OverridingFreeAdvance_ReplacesExistingKey`: roll `careerSlug: "outlaw", steps: ["freeAdvance"]`, then send a different key from options → `freeAdvanceKey` equals it; unlisted key → 400 `invalid_free_advance`.
  - `OverridingCharacteristics_ClearsStaleFlag`: race human + roll characteristics, override race to dwarf (stale), then send dwarf-legal characteristics → `staleSteps` lacks `"characteristics"`.
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter NpcGenerationEndpointsTests` — new tests FAIL.
- [x] **Step 3: Implement** in each step block: `if (request.X is not null) { validate against options; apply; ClearStale } else if (steps.Contains(...)) { existing roll }`. Load options once per request, only when any new field is present.
- [x] **Step 4: Run** the filter — all PASS (old and new).
- [x] **Step 5: Commit** `feat(api): accept picked characteristics, wounds, fate, talents and free advance`

### Task 3: Pick disclosure for single-value steps

**Files:**
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (add `npcStepOptionsSchema`, `NpcStepOptions`)
- Modify: `src/WFRP.Web/src/features/npc-maker/StepRow.tsx` (optional `picker?: ReactNode`)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx`
- Test: `src/WFRP.Web/tests/npc-maker/StepRow.test.tsx`, `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: Task 1 response shape (camelCase), Task 2 request fields.
- Produces: `StepRow` prop `picker?: ReactNode` — when set, a button labelled `Pick {label}` (`aria-expanded`, `aria-controls`, text "Pick", terracotta link style) sits before the dice control; its panel (closed by default, own state per row) renders `picker` below the row. `NpcMakerBuilder` query: `useQuery({ queryKey: ['npc-options', draft.race, draft.vampire?.type, draft.careerSlug], queryFn: () => apiGet('/api/npcs/options?…', npcStepOptionsSchema), staleTime: Infinity })`.

Pickers (each `<select>` with a visible label, posts on change via the existing `generate` mutation):
- Sex → `{ sex }`; Race → `{ race }` (labels Human, Halfling, Dwarf, Wood Elf).
- Wounds & Fate → two selects, `{ wounds }` / `{ fate }`; hidden until a race is set.
- Starting career → one select with `<optgroup label="Starting careers">` and `<optgroup label="Other careers">` → `{ careerSlug }`.
- Free Advance → select of keys → `{ freeAdvanceKey }`; with no keys show "No characteristic in this career's scheme can take a Free Advance."
- Career row: when `draft.rolledCareerSlug && draft.rolledCareerSlug !== draft.careerSlug`, show "Overridden — rolled {name} on Table 2-5: Starting Career." with a "Restore roll" button posting `{ careerSlug: draft.rolledCareerSlug }` (name from the options' career lists, slug as fallback).

- [x] **Step 1: Write failing tests**
  - StepRow: `picker` renders a closed `Pick Sex` button; clicking sets `aria-expanded="true"` and shows the picker; no picker → no button.
  - Builder (mock `/api/npcs/options` and `/api/npcs/generate` like the existing tests): opening `Pick Race` and choosing "Dwarf" POSTs a body with `race: "dwarf"`; `Pick Starting career` shows both optgroups and posts `careerSlug`; an overridden career shows "Restore roll" which posts the rolled slug; axe has zero violations with a picker open.
- [x] **Step 2: Run** `npx vitest run tests/npc-maker` — new tests FAIL.
- [x] **Step 3: Implement** schema, `StepRow` picker slot, builder options query and the five pickers plus Restore roll.
- [x] **Step 4: Run** `npx vitest run tests/npc-maker` — PASS.
- [x] **Step 5: Commit** `feat(web): pick sex, race, wounds, fate, career and free advance by hand`

### Task 4: Characteristics and random-talent pickers

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx`
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: Task 3's `picker` slot and options query; Task 2's `characteristics` / `randomTalents` fields.

Pickers:
- Characteristics: eight labelled `<input type="number">` (WS … Fel) with `min`/`max` from options and a hint "{min}–{max}", prefilled from the draft; an "Apply" button posts `{ characteristics: {…} }` with only the filled, changed keys. Uncontrolled inputs keyed on the draft value so typing never loses focus.
- Random talents: `randomTalentCount` selects (`Talent 1`, `Talent 2`), each excluding the other's current pick; posts `{ randomTalents: [...] }` once every select has a value. Row shows no Pick button when `randomTalentCount === 0`.

- [x] **Step 1: Write failing tests**
  - Typing WS 35 and pressing Apply posts `characteristics: { WS: 35 }`; inputs carry `min`/`max` from options.
  - Human: two talent selects; the option chosen in "Talent 1" is absent from "Talent 2"; choosing both posts both slugs.
  - Dwarf options (`randomTalentCount: 0`): no `Pick Random talents` button.
- [x] **Step 2: Run** `npx vitest run tests/npc-maker` — FAIL.
- [x] **Step 3: Implement** both pickers.
- [x] **Step 4: Run** full web suite `npx vitest run` and `npx tsc -b` — PASS, clean.
- [x] **Step 5: Commit** `feat(web): pick characteristics and random talents by hand`

### Task 5: End-to-end check

- [x] **Step 1:** `dotnet test` (whole solution) — PASS.
- [x] **Step 2:** In Chrome at `/npcs/new` → From scratch: pick Female, Dwarf, set WS by hand, pick wounds/fate, pick a non-starting career (Restore roll appears after a roll), pick a Free Advance; preview updates each time; Save works. Repeat at 375px width (iframe overlay) for layout.
- [x] **Step 3:** Fix anything found, commit `fix(web): …` if needed.

# Career Data (Advancement Plan 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the rules data what advancement needs: careers' own entry race limits, career trappings linked to trapping/weapon/armour items (and added at creation), and the ten talents that raise the Starting Profile applied everywhere the profile is read.

**Architecture:** Fixed tables in the ingest parsers are the single source for the approved data; a one-off script writes them into the committed seeds (ingest is never re-run). `tools/build-rulesdb` loads the new shapes into new child tables; EF maps them; the generation endpoints offer every career trapping option with its items; `WFRP.Rules` gains a pure Starting Profile derivation that every profile reader calls.

**Tech Stack:** JSON Schema + Python (uv, pytest) for seeds/ingest/build; .NET 10 (EF Core over SQLite, xUnit); React 19 + Zod + Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-advancement-design.md` — decided 18, 19, 21, 22; goals 15, 16, 17, 22. Approved data: `docs/superpowers/plans/2026-11-17-career-data-review.md`. Plan 2 (advancement UI and purchases) is separate and comes after this one.

## Global Constraints

- Never regenerate `data/seed/*.seed.json` from `Sources/` and never run `tools/ingest/ingest.py` over the seeds. Seed changes come only from Task 1's one-off script, from the approved fixed tables.
- The user reviews the seed diff before it is committed (Task 1, step 6).
- `data/schema/character.v3.schema.json` is frozen. This plan adds no character-document field: linked items use `equipment.weapons` / `equipment.armour` / `equipment.trappings`, the rest uses the existing optional `textTrappings`.
- Spine: AD-1 (`WFRP.Rules` has no references), AD-3 (refusals are values), AD-6, AD-11 (every saved reference resolves), AD-12 (one stat block), AD-13 (the API projects; `WFRP.Rules` calculates; the client never computes a profile), AD-16 (the client presents choice groups and collects picks).
- Any item gained twice is added once, quantity unchanged (spec, user 2026-11-17).
- Talents whose `source` starts with `statblock:` never add a Starting Profile bonus (the printed profile already includes them).
- Every seed-schema object keeps `additionalProperties: false`; a new enum must not duplicate one in `common.schema.json` (`test_primitives_are_referenced_never_redefined`); craftsmanship uses `common.schema.json#/$defs/craftsmanship`.
- Web: WCAG AA, axe-clean, every button has a tooltip, labels capitalised, no colour literal outside `tokens.css`.
- Commands, all from the repo root:
  - Python: `uv run --with pytest --with jsonschema --with referencing pytest -q` (subset: append paths).
  - Rules DB: `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` (writes `./rules.sqlite`; needs `dotnet`).
  - .NET: `dotnet test` (subset: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~<Class>"`).
  - Web: `npm --prefix src/WFRP.Web test`.
- Commits on `feat/advancement`, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Leave the untracked `Feedback.md`, `2026-11-13_Feedback.md`, `Advancement_Profile.png` alone.

## Review Focus

1. A saved NPC seeded from a bestiary entry that prints Very Strong (e.g. `footpad`) must not get S +5 again — Task 4 test `StatBlock_BestiaryTalent_AddsNoStartingBonus`.
2. A talent held twice (a racial and a random row with the same slug, or `times: 2`) adds its bonus once — Task 4 test `BonusesFor_SameTalentTwice_CountsOnce`.
3. Reopening a saved character whose trapping pick was a linked option restores the pick instead of showing the group unresolved — Task 3 web test `reopening restores a linked trapping pick`.
4. Two sources giving the same item (two groups, or a bestiary entry and its career) add it once — Task 3 web test `an item gained twice is written once`.
5. A Hardy character saved with `state.wounds` = base W + 1 passes the wounds invariant, and W + 2 is still refused — Task 4 test `Put_HardyWounds_UpToStartingPlusAdvances`.

---

### Task 1: Fixed tables, seed shapes and the approved seed edits

**Files:**
- Create: `tools/ingest/parsers/career_data_tables.py` (`TRAPPING_LINKS`, `ENTRY_RACE_LIMITS`, `PROFILE_BONUSES`)
- Modify: `data/schema/career.seed.schema.json:88-125,247-260`, `data/schema/creature_career.seed.schema.json:88-125`, `data/schema/talent.seed.schema.json:28-82`
- Modify: `tools/ingest/parsers/career.py:387,572-581`, `tools/ingest/parsers/creature_career.py:24,333`, `tools/ingest/parsers/talent.py:210`
- Modify: `tools/build-rulesdb/schema.py:82-92,235-242,298-305`, `tools/build-rulesdb/loader.py:174-195,404-415,431-439`
- Modify (fixtures/tests): `tools/contracts/test_seed_schemas.py` (`VALID_ROWS` :111-124, :301-357; `GROUPS["trappingOptions"]` :1500-1506), `tools/build-rulesdb/tests/conftest.py:76-87,171,177`, `tools/build-rulesdb/tests/test_build.py`, `tools/ingest/tests/test_career.py:172,180`, `tools/ingest/tests/test_creature_career.py`
- Modify (data, by script): `data/seed/career.seed.json`, `data/seed/creature_career.seed.json`, `data/seed/talent.seed.json`

**Interfaces:**
- Produces — seed trapping option (both career families; replaces `trappingSlug`):
  ```json
  { "text": "Crossbow with 10 Bolts", "quantity": null,
    "items": [ { "kind": "weapon", "slug": "crossbow", "quantity": 1, "craftsmanship": "Common" } ],
    "remainder": "10 Bolts" }
  ```
  `kind` ∈ `trapping | weapon | armour`; `quantity` integer 1–100 (always 1 for weapon/armour); `craftsmanship` = common craftsmanship enum for weapon/armour, `null` for trapping; `items` may be `[]`; `remainder` string (minLength 1) or `null`, and only non-null when `items` is non-empty.
- Produces — talent seed field `startingProfileBonus`: `[]` or `[{ "characteristic": "S", "bonus": 5 }]`; `characteristic` ∈ WS BS S T Ag Int WP Fel W M; `bonus` integer ≥ 1.
- Produces — `raceRestriction` keeps its shape; its schema description changes to "the races that may **enter** this career, from the career's own note; null where the note states none".
- Produces — rules DB:
  - `CareerTrappingOption`: `Id, CareerId, GroupIndex, Text, TrappingId (kept, always NULL — Task 2 drops it), Quantity, Remainder TEXT NULL`. Same for `CreatureCareerTrappingOption`.
  - `CareerTrappingOptionItem(Id, CareerTrappingOptionId NOT NULL, Kind TEXT NOT NULL CHECK (Kind IN ('trapping','weapon','armour')), TrappingId, WeaponId, ArmourId, Quantity INTEGER NOT NULL, Craftsmanship TEXT NULL)`, with a CHECK that exactly the FK matching `Kind` is set. `CreatureCareerTrappingOptionItem` mirrors it with `CreatureCareerTrappingOptionId`.
  - `TalentProfileBonus(Id, TalentId NOT NULL REFERENCES Talent, Characteristic TEXT NOT NULL, Bonus INTEGER NOT NULL)`.
- Fixed tables: `TRAPPING_LINKS: dict[str, tuple[list[dict], str | None]]` keyed by exact option text (the approved list, 165 texts); `ENTRY_RACE_LIMITS: dict[str, list[str]]` (the nine careers); `PROFILE_BONUSES: dict[str, list[dict]]` (the ten talents: coolheaded WP 5, fleet-footed M 1, hardy W 1, lightning-reflexes Ag 5, marksman BS 5, savvy Int 5, suave Fel 5, very-resilient T 5, very-strong S 5, warrior-born WS 5). The approved trapping map is in `C:\Users\matto\AppData\Local\Temp\claude\b5fbd91865e93587\b386e327-86b1-4c7c-b765-938e1d1c499e\scratchpad\matches.js` (`map`); if that scratch file is gone, rebuild it from the review file's section 2 table, row for row.

- [x] **Step 1: Write the failing tests**
  - `tools/contracts/test_seed_schemas.py`: update `VALID_ROWS` (career `flagellant`, creature career `vampire-thrall`, talent `strike-mighty-blow` gains `startingProfileBonus: []`, plus a talent fixture with `[{"characteristic": "S", "bonus": 5}]`) and `GROUPS["trappingOptions"]` to the new option shape. Add `test_a_trapping_link_names_its_kind_and_slug` (rejects unknown `kind`, missing `slug`, `quantity` 0 and 101), `test_a_remainder_needs_linked_items` (a non-null `remainder` with `items: []` is rejected — express with `if/then` or `dependentSchemas`), `test_a_starting_profile_bonus_is_positive_and_names_a_profile_key` (rejects `bonus: 0`, `characteristic: "SB"`).
  - `tools/ingest/tests/test_career.py:172,180`: `build_trapping_option` returns `{"text", "quantity", "items", "remainder"}`, with the `TRAPPING_LINKS` entry when the text is listed and `items: []`, `remainder: None` otherwise. New `test_race_restriction_comes_from_the_entry_table` (troll-slayer `["dwarf"]`, agitator `None`, hedge-wizard `["human","wood-elf"]`).
  - New `tools/ingest/tests/test_career_data_tables.py`: every `TRAPPING_LINKS` slug exists in the committed weapon/armour/trapping seed of its kind; every key is an option text in the committed career or creature-career seed; `ENTRY_RACE_LIMITS` has exactly the nine careers; `PROFILE_BONUSES` has exactly the ten talents with the values above.
  - `tools/build-rulesdb/tests/conftest.py`: `outlaw`'s option becomes `{"text": "Rope", "quantity": 1, "items": [{"kind": "trapping", "slug": "rope", "quantity": 1, "craftsmanship": null}], "remainder": null}`; add a weapon-linked option to the same career (`hand-weapon`, remainder `"Spare Strap"`); one synthetic talent gains `startingProfileBonus`. `tools/build-rulesdb/tests/test_build.py`: new `test_trapping_option_items_are_loaded` (one row per item, right FK per kind, `Remainder` stored) and `test_talent_profile_bonuses_are_loaded`.

- [x] **Step 2: Run them to verify they fail**

  Run: `uv run --with pytest --with jsonschema --with referencing pytest tools/contracts tools/ingest tools/build-rulesdb -q`
  Expected: FAIL — unknown properties `items`/`remainder`/`startingProfileBonus`, missing `career_data_tables` module, missing tables.

- [x] **Step 3: Implement schemas, fixed tables, parsers, DDL and loader**
  Schemas as in Interfaces (both career families' `trappingOption` stay identical — `test_both_career_families_carry_the_same_child_shapes`). Parsers read the fixed tables; `career.py` takes `raceRestriction` from `ENTRY_RACE_LIMITS` instead of Table 2-5. Loader: `_insert_trapping_options` writes the option row (with `Remainder`) then one item row per `items[]` entry, resolving the slug against its own family; a miss is logged like today. `load_talent` writes `TalentProfileBonus` rows.

- [x] **Step 4: Run the Python suite**

  Run: `uv run --with pytest --with jsonschema --with referencing pytest -q`
  Expected: PASS, except tests that validate the committed seeds (they still carry `trappingSlug`) — those pass after step 5.

- [x] **Step 5: Write the seeds with a one-off script (scratchpad, not committed)**
  The script loads the three seeds, and for every career/creature-career trapping option replaces `trappingSlug` with `items`/`remainder` from `TRAPPING_LINKS` (else `[]`/`null`), sets every career's `raceRestriction` from `ENTRY_RACE_LIMITS` (else `null`), and adds `startingProfileBonus` from `PROFILE_BONUSES` (else `[]`) to every talent. It changes no other key and keeps key order and file formatting (`json.dump(..., indent=2, ensure_ascii=False)` plus the trailing newline the files already have — check `git diff` shows only those fields). Then run the Python suite (expected PASS) and rebuild `rules.sqlite` (expected: build succeeds; the unresolved-slug log is empty).

- [x] **Step 6: Show the user the seed diff and wait**
  Report `git diff --stat data/seed` and three sample hunks (a weapon+remainder option, a race limit, a talent). Wait for the user's OK before committing. This is the user's own condition for the seed edit.

- [x] **Step 7: Run .NET to confirm nothing broke (the API still reads `TrappingId`, now always NULL as before)**

  Run: `dotnet test`
  Expected: PASS except `CareersTests` asserting agitator `raceRestriction == ["dwarf","halfling","human"]` (`tests/WFRP.Api.Tests/Rules/CareersTests.cs:34-41`) — update it to `null`, and add a `ghost-strider` → `["wood-elf"]` assertion.

- [x] **Step 8: Commit**
  `git add data/schema tools data/seed tests/WFRP.Api.Tests/Rules/CareersTests.cs` then commit `feat(data): entry race limits, career trapping links, Starting Profile talent bonuses`.

### Task 2: Map the new rules tables in EF; careers read the links

**Files:**
- Modify: `tools/build-rulesdb/schema.py` (drop `TrappingId` from both option tables), `tools/build-rulesdb/loader.py`
- Modify: `src/WFRP.Api/Data/Rules/Entities/Careers.cs:74-84,157-167`, `src/WFRP.Api/Data/Rules/Entities/Core.cs:44-56`, `src/WFRP.Api/Data/Rules/RulesDbContext.cs`
- Modify: `src/WFRP.Api/Endpoints/Rules/Dtos/CareerDtos.cs`, `src/WFRP.Api/Filtering/RulesEnrichment.cs:70-73`, `src/WFRP.Api/Endpoints/Rules/CareersEndpoints.cs:89`
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:777-796` (`ComputeTrappingsHeldAsync`), `src/WFRP.Api/Endpoints/Npcs/CreatureCareerProjection.cs:30,48`, `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:1036,1054`, `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs:439,459`
- Modify: `src/WFRP.Web/src/lib/schemas.ts:203-207`, `src/WFRP.Web/src/features/careers/CareerDetail.tsx`
- Test: `tests/WFRP.Api.Tests/Rules/CareersTests.cs`, `src/WFRP.Web/src/features/careers/CareerDetail.test.tsx`

**Interfaces:**
- Consumes: Task 1's tables and columns.
- Produces — EF:
  - `CareerTrappingOption { int Id; int CareerId; Career Career; int GroupIndex; string Text; int? Quantity; string? Remainder; List<CareerTrappingOptionItem> Items }` (no `TrappingId`).
  - `CareerTrappingOptionItem { int Id; int CareerTrappingOptionId; CareerTrappingOption Option; string Kind; int? TrappingId; Trapping? Trapping; int? WeaponId; Weapon? Weapon; int? ArmourId; Armour? Armour; int Quantity; string? Craftsmanship }`.
  - `CreatureCareerTrappingOption` / `CreatureCareerTrappingOptionItem` mirror them.
  - `Talent.ProfileBonuses: List<TalentProfileBonus>`; `TalentProfileBonus { int Id; int TalentId; Talent Talent; string Characteristic; int Bonus }`.
- Produces — DTOs: `TrappingItemDto(string Kind, string Slug, string Name, int Quantity, string? Craftsmanship)`; `CareerTrappingOptionDto(string Text, IReadOnlyList<TrappingItemDto> Items, string? Remainder, int? Quantity)` (replaces the `TrappingRef? Trapping` member). Zod `careerTrappingOptionSchema` mirrors it.
- Produces — `ComputeTrappingsHeldAsync` keeps its signature and meaning: a group counts as held when the document holds every item of at least one of its linked options (trapping by `trappingSlug`, weapon by `weaponSlug`, armour by `armourSlug`); groups with no linked option are skipped (as today).

- [x] **Step 1: Write the failing tests**
  - `CareersTests`: `GetCareer_Mercenary_TrappingsCarryLinkedItems` — the "Crossbow (10 Bolts)" option has one item `{kind: "weapon", slug: "crossbow", quantity: 1, craftsmanship: "Common"}` and remainder `"10 Bolts"`; "Healing Draught" has `items: []`.
  - `CharacterAdvancementEndpointsTests` (existing career-entry tests): `CareerEntry_HoldingTheTargetsLinkedWeapon_IsNotFlaggedIncomplete` — a document holding `equipment.weapons` crossbow enters a career whose only linked group is the crossbow: `trappingsIncomplete == false`; without it, `true`.
  - `CareerDetail.test.tsx`: the trappings list still shows each option's text (no visual change).

- [x] **Step 2: Run to verify they fail**

  Run: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CareersTests|FullyQualifiedName~CharacterAdvancementEndpointsTests"`
  Expected: FAIL (no `items` on the DTO; held check ignores weapons).

- [x] **Step 3: Implement** — drop `TrappingId` from both option tables in DDL and loader; entities, `Include`s and DTO mapping as above; every `ThenInclude(o => o.Trapping)` becomes an `Include` of `Items` with its three navigations. In the two `CareerChoiceSpecs` copies and `CreatureCareerProjection`, keep today's behaviour for now (Task 3 changes it): an option with exactly one trapping-kind item maps to that trapping's slug/name; everything else is excluded from careers (and text-keyed for creature careers, as today).

- [x] **Step 4: Rebuild `rules.sqlite`, then run the suites**

  Run: `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` then `dotnet test` then `npm --prefix src/WFRP.Web test`
  Expected: PASS.

- [x] **Step 5: Commit** — `feat(api): map career trapping links and talent profile bonuses`.

### Task 3: Starting-career trappings at creation

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:46-61,1030-1059`, `src/WFRP.Api/Endpoints/Npcs/CreatureCareerProjection.cs:24-55`, `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs:432-516`
- Modify: `src/WFRP.Web/src/lib/schemas.ts:288-309`, `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts:120-154,278-363`, `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts:126-186`, `src/WFRP.Web/src/features/npc-maker/StepRow.tsx:256-306` (only if the option label needs the items)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`, `tests/WFRP.Api.Tests/Characters/CharacterGenerationEndpointsTests.cs`, `src/WFRP.Web/tests/npc-maker/npcDraftAdapter.test.ts`, `src/WFRP.Web/tests/character-builder/characterDraftAdapter.test.ts`

**Interfaces:**
- Consumes: Task 2's entities and `TrappingItemDto`.
- Produces — `NpcChoiceGroupOptionDto` gains optional `IReadOnlyList<TrappingItemDto>? Items = null`, `string? Remainder = null`, `int? Quantity = null` (set for trapping options only). Every trapping option of a career or creature career is offered, keyed `text:{option text}` (the existing `CreatureCareerProjection.TextTrappingPrefix`), label = option text. A group is never dropped. Zod `npcChoiceGroupOptionSchema` mirrors the three fields (optional/nullable).
- Produces — client write rule (both `toCharacterDocument`s): for each chosen trapping option, linked items go to `equipment.weapons` (`{weaponSlug, craftsmanship, equipped: false}`), `equipment.armour` (`{armourSlug, craftsmanship}`), `equipment.trappings` (`{trappingSlug, quantity}`); `remainder` (when set) or, for an option with no items, the text with its `quantity ?? 1` goes to `textTrappings`. An item or text already written (from another group or the bestiary entry) is not written again. The PC document now carries `textTrappings` when it has any.
- Produces — reopen rule: `careerPicksFromDocument` + `selectionsForPicks` restore a trapping group's pick to the first option whose items are all held and whose remainder/text (when it has one) is in `textTrappings`. Existing saved NPCs with creature-career picks (`text:Flail`) still reopen.

- [x] **Step 1: Write the failing tests**
  - API, NPC: `Generate_Mercenary_OffersEveryTrappingGroupWithItems` — every Mercenary trapping group is present; the crossbow option carries its weapon item and remainder `"10 Bolts"`; single-option groups come back chosen. Keep `Generate_CreatureCareer_TextTrappingsAreChoosable` passing.
  - API, PC: `Generate_PcCareerChoices_OfferTrappingGroups` — same for a PC draft with career `mercenary`.
  - Web, `npcDraftAdapter.test.ts`: `writes linked trapping items into equipment and the remainder as text`; `an item gained twice is written once` (bestiary entry weapon + career option with the same weapon; and two groups with the same text); `reopening restores a linked trapping pick`; keep `writes a text-only trapping pick to textTrappings, never as a slug`.
  - Web, `characterDraftAdapter.test.ts`: `a PC's starting trappings are written to equipment and textTrappings`.

- [x] **Step 2: Run to verify they fail**

  Run: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~GenerationEndpointsTests"` and `npm --prefix src/WFRP.Web test -- npcDraftAdapter characterDraftAdapter`
  Expected: FAIL (groups dropped; no items on options).

- [x] **Step 3: Implement** in both choice-spec copies (the PC file stays a deliberate parallel copy — `CharacterGenerationEndpoints.cs:70-79`), the creature projection and both adapters. Validation of a selection (`choice_not_in_group`) works on the new keys unchanged.

- [x] **Step 4: Run the suites**

  Run: `dotnet test` and `npm --prefix src/WFRP.Web test`
  Expected: PASS.

- [x] **Step 5: Commit** — `feat: starting-career trappings at creation, linked items into equipment`.

### Task 4: Starting Profile talents, everywhere the profile is read

**Files:**
- Create: `src/WFRP.Rules/Derived/StartingProfile.cs`, `tests/WFRP.Rules.Tests/StartingProfileTests.cs`
- Modify: `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs:67-106`, `src/WFRP.Api/Characters/SavedCharacterResolver.cs:44,58-60,106-109` (include `ProfileBonuses`), `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs:1065-1080` (`ReadCharacteristic` → the projection's current profile), `src/WFRP.Api/Characters/CharacterInvariants.cs:43-48`, `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:880-893,940-951`, `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs:21-52,400-411`
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (character draft `current`), `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts:61,180`, `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts:356`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`, `CharacterInsanityEndpointsTests.cs`, `CharacterEndpointsTests.cs`, `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`, `CharacterGenerationEndpointsTests.cs`, `src/WFRP.Web/tests/character-builder/characterDraftAdapter.test.ts`

**Interfaces:**
- Consumes: `Talent.ProfileBonuses` (Task 2).
- Produces — `WFRP.Rules.Derived`:
  - `public sealed record ProfileBonus(string Characteristic, int Bonus);`
  - `public sealed record HeldTalent(string Slug, string? Source);`
  - `public static class StartingProfile` with
    `IReadOnlyList<(string TalentSlug, ProfileBonus Bonus)> BonusesFor(IEnumerable<HeldTalent> held, IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>> catalog)` — each talent slug counted once; a talent whose `Source` starts with `statblock:` contributes nothing — and
    `IReadOnlyDictionary<string, int?> Apply(IReadOnlyDictionary<string, int?> baseProfile, IEnumerable<ProfileBonus> bonuses)` — adds each bonus to its key; a null base stays null. Keys are the document's (`WS … Fel`, `A`, `W`, `SB`, `TB`, `M`, `Mag`, `IP`, `FP`). SB/TB are not touched here; callers derive them from the current S/T as today.
- Produces — Current = `Characteristics.CurrentCharacteristic(starting, advance)` where starting = `Apply(base, BonusesFor(...))`, in: the saved stat block projection (and so `CombatantResolver`, every export, print and the encounter runner); the insanity offer endpoints' WP; `CharacterInvariants` max wounds (callers pass the resolved bonuses — its signature gains them); the NPC draft's `current` (racial, random and chosen talents; never `draft.Entry.Talents`); and a new PC draft `Current` (`CharacterDraftDto` gains `NpcCharacteristicsDto? Current`; base + bonuses + `draft.Advances`, the Free Advance included), which also feeds the PC `DraftTestTotals` call instead of the raw base. `draft.Characteristics` stays the raw roll (Shallya's Mercy reads it).
- Produces — client: the PC preview uses `draft.current ?? draft.characteristics` (as the NPC one does); both `toCharacterDocument`s write `state.wounds` from the current W when the draft has one.

- [x] **Step 1: Write the failing tests**
  - Rules: `Apply_AddsEachBonusToItsKey`, `Apply_NullBaseStaysNull`, `BonusesFor_SameTalentTwice_CountsOnce`, `BonusesFor_StatblockSource_AddsNothing`, `BonusesFor_HardyAndFleetFooted_RaiseWAndM` (W +1, M +1).
  - API: `StatBlock_VeryStrongHeld_RaisesStartingStrength` (S = base + 5 + advances, SB from it); `StatBlock_BestiaryTalent_AddsNoStartingBonus` (an NPC document with `statBlockSlug: "footpad"` and very-strong sourced `statblock:footpad`); `FearTest_CoolheadedHeld_UsesRaisedWillPower`; `Put_HardyWounds_UpToStartingPlusAdvances` (base W + 1 accepted, + 2 refused with today's code); `NpcDraft_RandomSavvy_RaisesCurrentIntelligence`; `PcDraft_Current_IncludesTalentBonusesAndFreeAdvance`.
  - Web: `the PC preview shows the server's current profile`; `state.wounds is written from the current W`.

- [x] **Step 2: Run to verify they fail**

  Run: `dotnet test tests/WFRP.Rules.Tests --filter "FullyQualifiedName~StartingProfileTests"` and `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~StatBlock|FullyQualifiedName~Insanity|FullyQualifiedName~GenerationEndpointsTests|FullyQualifiedName~CharacterEndpointsTests"`
  Expected: FAIL (no `StartingProfile`; values without bonuses).

- [x] **Step 3: Implement** — one API-side reader (builder's choice of home under `src/WFRP.Api/Characters/`) turns a document's `baseCharacteristics`, `advances` and `talents` plus the resolved bonus catalogue into the current profile through `StartingProfile`; the projection, `ReadCharacteristic`'s callers and `CharacterInvariants` all use it, so there is one path, not four. The two generation files keep their parallel copies, each calling `StartingProfile`.

- [x] **Step 4: Run the suites**

  Run: `dotnet test` and `npm --prefix src/WFRP.Web test`
  Expected: PASS. Existing pins that change only because a fixture's random talent is now applied are updated with a one-line reason in the test.

- [x] **Step 5: Commit** — `feat(rules): talents that modify the Starting Profile apply everywhere`.

### Task 5: Docs, full verification and a live check

**Files:**
- Modify: `docs/specs/spec-wfrp2e-toolkit/data-model.md` (career trapping option and talent seed shapes, `raceRestriction` meaning), `docs/specs/spec-wfrp2e-toolkit/rules-engine.md` (Starting Profile talents), `.claude/skills/gardenofmorr-parchment-style/SKILL.md` only if a visible pattern changed (none expected)

- [x] **Step 1: Update the docs** to the shapes and rules above (only the sections that describe them).
- [x] **Step 2: Full verification**

  Run: `uv run --with pytest --with jsonschema --with referencing pytest -q`; `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`; `dotnet test`; `npm --prefix src/WFRP.Web test`; `npm --prefix src/WFRP.Web run build`
  Expected: all PASS; build OK.
- [x] **Step 3: Live check in Chrome** (API in Testing mode, `/__test/simulate-login/Google/gm1`): a new PC Mercenary shows its trapping picks in Career choices and, once saved, the crossbow in the preview's weapons and "10 Bolts" in Trappings; a new NPC with a random talent from the ten shows the raised characteristic; `/careers/troll-slayer` shows its race limit and `/careers/agitator` none; a bestiary NPC from `footpad` keeps its printed S.
- [x] **Step 4: Commit** — `docs: career trapping links, entry race limits, Starting Profile talents`.
- [x] **Step 5: Final report notes for the user:** saved characters already holding one of the ten talents now show the bonus; existing saved characters gain no trappings retroactively (plan 2's "Add {Career} trappings" button covers that).

# Advancement Server (Advancement Plan 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the Advancement tab needs from the server: the engine's new rules, a per-career purchase log (saved character v4), one action endpoint per button (buy, undo, reset, finish, change career), a "what is open" projection returned with every action, the creation lock enforced on `PUT`, and the stat block's Career line.

**Architecture:** `WFRP.Rules` takes the character's held skills and talents, the current career's choice groups and this career's purchase log as plain values. From those it judges every purchase, projects what is open, plans Finish career, and validates undo. `WFRP.Api` loads that state from the saved document plus rules rows (`AdvancementStateLoader`). It applies each outcome to the document, appends the log entry the engine returns, and answers with the character plus the projection. The advancement handlers move out of the 1,076-line `CharacterEndpoints.cs` into `CharacterAdvancementEndpoints.cs`.

**Tech Stack:** .NET 10 Minimal API, EF Core over SQLite, xUnit + Testcontainers Postgres (Docker Desktop must be running); JSON Schema + pytest (uv) for the v4 contract; React 19/TypeScript only for the schema-version bump and the stat block Career line.

**Spec:** `docs/superpowers/specs/2026-11-17-advancement-design.md`. This plan covers decided 3–6, 8 (suggestions 1, 3, 7, 8, 10, 11), 9, 10–13, 16, 17, 20 and goals 2 (server half), 5–7, 9, 11–14, 18, 19. Plan 1 (career data) is merged. **Plan 3 (web Advancement tab)** covers goals 1, 3, 4, 8, 10, 15 (UI), 20, 21: tabs, preview toggle, table, chips, dialogs, XP strip, Trappings section. It consumes this plan's endpoints.

## Global Constraints

- Spine: AD-1 (`WFRP.Rules` has no references), AD-3 (refusals are `Result`/`RuleRefusal` values mapped to the one `ErrorEnvelope`), AD-6 (migrate on read; schema files are the shapes), AD-11 (every saved reference resolves at write), AD-12 (one stat block), AD-13 (the API projects and never calculates; the client never decides legality, cost or what is open), AD-16.
- `data/schema/character.v3.schema.json` is frozen. v4 is a new file, `character.v4.schema.json`: v3 plus `careerHistory[].purchases` and nothing else.
- Never regenerate `data/seed/*.seed.json` and never run `tools/ingest/ingest.py`. This plan edits no seed.
- Every state-changing endpoint: `RequireAuthorization`, `AntiforgeryEndpointFilter`, owner-only (404 for another owner's id), saved through `DocumentGuards.SaveAsync` (`xmin` race → 409 `EditConflict`), validated through `ValidateAsync` (invariants → schema → references).
- Refusal codes are kebab-case for game rules (`skill-not-offered`), snake_case for request/shape errors (`missing_skillSlug`), matching what exists.
- NPCs (`kind: "npc"`) are charged 0 XP for everything. Their purchases are still logged, with `xp: 0`.
- Any item gained twice is added once, with the quantity unchanged. Text matches case-insensitively.
- Commands, all from the repo root:
  - .NET: `dotnet test` (subset: `dotnet test tests/WFRP.Rules.Tests --filter "FullyQualifiedName~<Class>"`, same for `tests/WFRP.Api.Tests`). If a stale testhost locks `tests/WFRP.Rules.Tests/bin`, add `-o <scratch>`. The two `ProjectStructureTests` then fail only for the missing `WFRP.sln`.
  - Contracts: `uv run --with pytest --with jsonschema --with referencing pytest -q tools/contracts`.
  - Web: `npm --prefix src/WFRP.Web test`, then `npm --prefix src/WFRP.Web run build` (runs `tsc -b`).
- Branch `feat/advancement-server` off `main`. Every commit ends `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Leave the untracked `Feedback.md`, `2026-11-13_Feedback.md` and `Advancement_Profile.png` alone.

## Calls this plan makes (beyond the spec's own list — the user checks these)

1. **Satisfying a group:** a skill or talent group is satisfied when the character holds any of its options. A wildcard skill option (`Speak Language (any two)`) is satisfied when the character holds N rows of that skill, counting rows from earlier careers and race. A satisfied group sells only mastery of the option the character holds. Its other alternatives are Closed, so buying one of them needs Special Training.
2. **Mastery needs the skill known on entry:** a skill bought in the current career cannot be mastered in that same career. This makes purchases inside one career independent, so undo works in any order.
3. **The Free Advance is a creation step, not a logged purchase.** The lock ignores it. Buying is blocked until it is taken (spec call "counts as a creation choice").
4. **Trapping groups never count as open creation choices.** Trappings are editable at any time (decided 7).
5. **Career trappings are added only on Change career** (and by plan 3's "Add {Career} trappings" button, which uses `PUT`). Award XP and trapping edits use the existing `PUT`: decided 7 and goal 11 already make them editable while locked. No new endpoints are added for them.
6. **`ComputeTrappingsHeldAsync` and `TrappingsIncomplete` are deleted.** The Change career confirm lists what will be gained instead (goal 16).

## Review Focus

1. Undoing Hardy (W +1) when `state.wounds` equals the old maximum must still succeed: wounds clamp to the new current W, and the save is not refused by the wounds invariant. Covered in Task 6, `UndoHardy_AtFullWounds_ClampsWounds`.
2. Undoing one specialisation (Academic Knowledge (History)) leaves another specialisation of the same skill (Academic Knowledge (Law)) untouched. Covered in Task 6, `UndoSkill_RemovesOnlyThatSpecialisation`.
3. A `PUT` on a locked character that changes only key order or whitespace in the deny-listed fields is accepted. Fields are compared by `JsonNode.DeepEquals`, not by text. Covered in Task 7, `Put_Locked_ReorderedKeysOnly_Accepted`.
4. A v3 PC with `xp.spent > 0` and no log (a pre-v4 paid purchase) stays locked after migration. Covered in Task 2, `CreationLock_PreV4PaidSpend_Locks`, and Task 7, `Put_PreV4PaidCharacter_StaysLocked`.
5. A wildcard-specialisation skill typed in another case ("reikspiel" when "Reikspiel" is held) counts as known. Covered in Task 1, `SkillPurchase_SpecMatchesCaseInsensitively`.

---

### Task 1: Engine — held state, choice groups, new refusals, NPC free

**Files:**
- Create: `src/WFRP.Rules/Advancement/CareerGroups.cs`
- Modify: `src/WFRP.Rules/Advancement/CareerScheme.cs` (`CareerSummary`), `AdvancePurchase.cs`, `AdvanceOutcome.cs`, `Advancement.cs`
- Modify: `src/WFRP.Rules/Generation/NpcAdvanceSpending.cs` only if it constructs `CareerSummary`/`AdvancementState` (compile fix)
- Test: `tests/WFRP.Rules.Tests/AdvancementTests.cs` (rewrite the `Career(...)` helper, adapt existing cases)

**Interfaces:**
- Produces (`CareerGroups.cs`):
  ```csharp
  public sealed record SkillRef(string Slug, string? Spec)   // equality: Slug ordinal, Spec OrdinalIgnoreCase (override Equals/GetHashCode)
  { public int WildcardCount { get; } }                      // "any one|two|three|four" → 1–4, else 0
  public sealed record KnownSkill(SkillRef Skill, int Mastery);
  public sealed record SkillGroup(int GroupIndex, IReadOnlyList<SkillRef> Options);
  public sealed record TalentGroup(int GroupIndex, IReadOnlyList<string> Options);
  public enum PurchaseKind { Characteristic, Skill, Mastery, Talent, SpecialTrainingSkill, SpecialTrainingTalent }
  public sealed record LoggedPurchase(PurchaseKind Kind, string Target, string? Spec, int Xp); // Target = AdvanceKey name, skill slug or talent slug
  public sealed record CharacterFacts(
      string Race, bool IsNpc, bool IsVampire, bool HasInsanity,
      IReadOnlyList<KnownSkill> Skills, IReadOnlySet<string> Talents, IReadOnlySet<SkillRef> ArcaneLoreSkills);
  public static class Groups
  {
      public static bool Satisfied(SkillGroup g, IReadOnlyList<KnownSkill> skills);
      public static bool Satisfied(TalentGroup g, IReadOnlySet<string> talents);
      public static bool Matches(SkillRef option, SkillRef wanted); // equal, or option is a wildcard of the same slug and wanted.Spec is non-empty
  }
  ```
- Produces (`CareerSummary`, replacing the two offered-slug sets):
  `CareerSummary(string Slug, string Name, CareerTier Tier, IReadOnlySet<string> ExitSlugs, CareerScheme Scheme, IReadOnlyList<SkillGroup> SkillGroups, IReadOnlyList<TalentGroup> TalentGroups, IReadOnlySet<string>? RaceRestriction, bool RequiresInsanity, bool IsCreature, bool VampireOnly)`
- Produces (`AdvancementState`):
  `AdvancementState(IReadOnlyDictionary<AdvanceKey,int> Advances, CareerSummary CurrentCareer, XpState Xp, CharacterFacts Character, IReadOnlyList<LoggedPurchase> CurrentPurchases, bool IsStartingCareer)`
- Produces (purchases): `SkillPurchase(SkillRef Skill)`, `SkillMastery(SkillRef Skill)`, `TalentPurchase(string TalentSlug)`, `CareerEntry(CareerSummary Target)`, `SpecialTraining(SpecialTrainingKind Kind, string TargetSlug, string? Spec = null)`. `CharacteristicAdvance` and `FreeAdvance` are unchanged. The old `AlreadyKnown`, `CurrentMastery`, `AlreadyHeld` and `TrappingsHeld` fields are removed: the engine reads `CharacterFacts`.
- Produces (`AdvanceOutcome`): drops `TrappingsIncomplete` and gains `LoggedPurchase? Logged`. The engine fills `Logged` for every kind except `CareerEntry` and `FreeAdvance`, and its `Xp` equals `XpCost`.
- Rules the engine applies, in this order per kind:
  - **Skill:** a non-empty `Spec` is required when the matched option is a wildcard (`missing_spec`). If the skill is in `ArcaneLoreSkills` and not known, it is legal. If known → `skill-already-known`. If an unsatisfied group has a `Matches` option, it is legal. If only a satisfied group matches → `skill-group-taken` ("{career} offers {skill} only instead of {held option}, which you already have -- buy it as Special Training instead."). Otherwise → `skill-not-offered`.
  - **Mastery:**
    - not known → `skill-not-known`
    - `Mastery + 10 > 20` → `mastery-cap`
    - in `ArcaneLoreSkills` → legal (no per-career limit; three buys total = learn + 2 mastery)
    - `IsStartingCareer` → `mastery-not-offered` ("The starting career offers no mastery -- creation granted its skills.")
    - no current-career option `Matches` it → `mastery-not-offered`
    - logged `Skill`/`SpecialTrainingSkill` of it in `CurrentPurchases` → `mastery-not-offered` ("{skill} was learned in this career; mastery needs a later career that offers it.")
    - logged `Mastery` of it → `mastery-once-per-career`
  - **Talent:** held → `talent-already-held`. In an unsatisfied group → legal. Only in satisfied groups → `talent-group-taken`. Otherwise → `talent-not-offered`.
  - **Special Training:** a talent already held → `talent-already-held`; a skill already known (slug + spec) → `skill-already-known`.
  - **Career entry:**
    - PC and target `IsCreature` → `creature-career-not-for-pc`
    - target `IsCreature`: `VampireOnly` and not vampire → `career-vampire-only`; otherwise legal at 0 XP, with no exit or tier rule
    - `RaceRestriction` set and not containing `Race` → `career-race-restricted` ("{Name} is open only to {races joined ", "}.")
    - `RequiresInsanity` and not `HasInsanity` → `career-needs-insanity` ("{Name} needs at least one insanity.")
    - then the existing exit / Basic / Advanced branches
  - **Charging:** `ChargeXp` charges 0 when `Character.IsNpc`. An NPC is never refused for XP.

- [ ] **Step 1: Write the failing tests** in `AdvancementTests.cs`. Rewrite the `Career(...)` helper to build `SkillGroup`/`TalentGroup` lists (one single-option group per slug unless a test passes groups), and add `State(...)` / `Facts(...)` helpers. New cases (each asserts `Refusal.Code`, or `IsSuccess` + `XpCost`):
  - `SkillPurchase_GroupAlreadySatisfied_RefusesGroupTaken`: group [academic-knowledge(History), gossip], gossip known, buy AK(History) → `skill-group-taken`.
  - `SkillPurchase_WildcardSpec_Succeeds_AndLogsSpec`: option `speak-language("any two")`, buy `("speak-language","Eltharin")` → success, `Logged == new LoggedPurchase(PurchaseKind.Skill, "speak-language", "Eltharin", 100)`.
  - `SkillPurchase_WildcardWithoutSpec_RefusesMissingSpec`.
  - `SkillPurchase_SpecMatchesCaseInsensitively`: held `("speak-language","Reikspiel")`, buy `("speak-language","reikspiel")` → `skill-already-known`.
  - `SkillPurchase_ArcaneLoreSkill_OutsideCareer_Succeeds`.
  - `SkillMastery_StartingCareer_Refuses` → `mastery-not-offered`.
  - `SkillMastery_CareerDoesNotOfferSkill_Refuses` → `mastery-not-offered`.
  - `SkillMastery_LearnedInThisCareer_Refuses` → `mastery-not-offered`.
  - `SkillMastery_SecondStepSameCareer_Refuses` → `mastery-once-per-career`.
  - `SkillMastery_LaterCareerOffersKnownSkill_Succeeds_Plus10`: `UpdatedMastery == 10`.
  - `SkillMastery_ArcaneLoreSkill_TwiceInOneCareer_Succeeds`.
  - `TalentPurchase_GroupAlreadySatisfied_RefusesGroupTaken`.
  - `CareerEntry_WrongRace_Refuses` (dwarf entering `troll-slayer` → passes; human → `career-race-restricted`, message contains "Dwarf").
  - `CareerEntry_RequiresInsanity_NoneHeld_Refuses`.
  - `CareerEntry_CreatureCareer_ByPc_Refuses`, `CareerEntry_VampireOnlyCreatureCareer_NonVampireNpc_Refuses`, `CareerEntry_CreatureCareer_ByNpc_SucceedsFree`.
  - `Npc_PurchasesCostNothing_EvenWithZeroXp`: NPC with `XpState(0,0)` buys a characteristic → success, `XpCost == 0`, `Logged.Xp == 0`.
  - Delete `CareerEntry_TrappingsAbsent_SucceedsFlagged_EntryStillProceeds`.

- [ ] **Step 2: Run them and confirm they fail to compile** (red): `dotnet test tests/WFRP.Rules.Tests --filter "FullyQualifiedName~AdvancementTests"`.

- [ ] **Step 3: Implement** the types and rules above in the listed files. `WildcardCount` parses `^any (one|two|three|four)$` (case-insensitive) from `Spec`.

- [ ] **Step 4: Run** `dotnet test tests/WFRP.Rules.Tests` and expect all to pass. `WFRP.Api` will not compile until Task 4; that is expected. Do not run the API tests.

- [ ] **Step 5: Commit** `feat(rules): advancement judges held skills and talents, choice groups, race/insanity entry, free NPC purchases`.

---

### Task 2: Engine — what is open, Finish career, undo, creation lock

**Files:**
- Create: `src/WFRP.Rules/Advancement/CareerProgress.cs`
- Test: `tests/WFRP.Rules.Tests/CareerProgressTests.cs`

**Interfaces:**
- Consumes: everything Task 1 produces; `AdvancementEngine.Advance`.
- Produces:
  ```csharp
  public enum ItemStatus { Open, TakenThisCareer, TakenEarlier, Closed }
  public sealed record CharacteristicProgress(AdvanceKey Key, int Ceiling, int Taken, int Cost, bool CanBuy, bool Affordable, int? UndoIndex);
  public sealed record OptionProgress(SkillRef? Skill, string? TalentSlug, ItemStatus Status, PurchaseKind? BuyKind, int Cost, bool Affordable, int? UndoIndex);
  public sealed record GroupProgress(string Key, bool Satisfied, int Needed, IReadOnlyList<OptionProgress> Options); // Key "skill:{GroupIndex}" / "talent:{GroupIndex}"
  public sealed record IndexedPurchase(int Index, LoggedPurchase Purchase);
  public sealed record FinishQuote(int Advances, int Skills, int Talents, int Xp);
  public sealed record CareerProgress(
      IReadOnlyList<CharacteristicProgress> Characteristics, IReadOnlyList<GroupProgress> Skills, IReadOnlyList<GroupProgress> Talents,
      IReadOnlyList<IndexedPurchase> SpecialTraining, int Taken, int Total, bool Completed, FinishQuote Finish);
  public sealed record Pick(string Slug, string? Spec);
  public static class Progress
  {
      public static CareerProgress Of(AdvancementState state);
      public static bool CreationChoicesOpen(CareerSummary startingCareer, CharacterFacts facts, bool freeAdvanceTaken);
  }
  public static class CreationLock
  {
      public static bool IsLocked(int careerCount, int loggedPurchaseCount, int xpSpent, int loggedXp); // careers > 1 || purchases > 0 || xpSpent > loggedXp
  }
  // on AdvancementEngine:
  public static Result<IReadOnlyList<(AdvancePurchase Purchase, AdvanceOutcome Outcome)>> Finish(AdvancementState state, IReadOnlyDictionary<string, IReadOnlyList<Pick>> picks);
  public static Result<LoggedPurchase> Undo(AdvancementState state, int index);
  public static AdvancementState After(AdvancementState state, AdvancePurchase purchase, AdvanceOutcome outcome); // pure: advances, skills, talents, log, xp.spent
  ```
- How the projection is built:
  - **Characteristics:** one row per key with ceiling > 0. `Taken` = total advance. `CanBuy` = `Advance(state with ample XP, CharacteristicAdvance(key))` succeeds. `Affordable` = cost ≤ available, or NPC. `UndoIndex` = index of the last logged `Characteristic` purchase for the key, else null.
  - **Options:** a held option logged this career is `TakenThisCareer` (with its `UndoIndex`). A held option not logged this career is `TakenEarlier`, unless mastery is buyable: then `BuyKind = Mastery`, shown as Open. An unheld option in a satisfied group is `Closed`. Otherwise it is `Open` with `BuyKind = Skill/Talent`. A wildcard option is `Open` until N rows are held. A mastery logged this career makes that option `TakenThisCareer` with the mastery's index.
  - **Creature career:** every row and option has `CanBuy = false` and `BuyKind = null`, and `Completed = true`.
  - **Counts:** `Total` = Σ ceiling/step + Σ groups' `Needed`. `Taken` = Σ min(advance, ceiling)/step + Σ satisfied groups' `Needed`. `Completed` = `Taken == Total`.
  - **Finish quote:** the open steps and groups with their summed cost. It never includes mastery.
- `Finish`:
  1. Buy every missing characteristic step up to its ceiling.
  2. For each unsatisfied skill group, then each talent group: a group with one non-wildcard option needs no pick. Otherwise it needs `picks[group.Key]` with `Needed` minus held entries. A missing pick → `finish-pick-missing` with the field set to the group key.
  3. Thread each purchase through `After`, judging each with ample XP. Any refusal → return it.
  4. Finally, if the summed cost exceeds available → `insufficient-xp`: "Finishing costs {total} XP, but only {available} XP is available -- {total - available} more needed."
- `Undo`: an index outside `CurrentPurchases` → `purchase-not-found` ("Only purchases made in the current career can be undone."). Otherwise returns the logged purchase.

- [ ] **Step 1: Write the failing tests** in `CareerProgressTests.cs`:
  - `Of_CountsStepsAndGroups`: scheme WS 10, A 1, two single-option skill groups, one known → `Total == 5` (2 + 1 + 2), `Taken == 1`.
  - `Of_MarksOptionStatuses`: covers `TakenEarlier`, `TakenThisCareer` (UndoIndex = log index), `Closed`, `Open`, and mastery-buyable (`BuyKind == PurchaseKind.Mastery`).
  - `Of_EverythingTaken_Completed`.
  - `Of_CreatureCareer_NothingBuyable_Completed`.
  - `Of_Unaffordable_FlagsAffordableFalse`: 40 XP available → `Affordable == false`, `CanBuy == true`.
  - `Finish_BuysAllOpenItems_InOneList`: 3 steps + 1 skill + 1 talent → 5 outcomes, total XP 500.
  - `Finish_MissingPickForAlternatives_Refuses` → `finish-pick-missing`, field `"skill:0"`.
  - `Finish_ShortOfXp_RefusesNamingShortfall`: message contains "100 more needed".
  - `Finish_NeverBuysMastery`.
  - `Undo_IndexOutsideCurrentCareer_Refuses`.
  - `CreationChoicesOpen_UnpickedFreeAdvance_True`, `CreationChoicesOpen_UnresolvedTalentGroup_True`, `CreationChoicesOpen_TrappingsIgnored_AllResolved_False`.
  - `CreationLock_NoPurchasesOneCareer_Unlocked`, `CreationLock_SecondCareer_Locks`, `CreationLock_PreV4PaidSpend_Locks` (`IsLocked(1, 0, 100, 0) == true`).
- [ ] **Step 2: Run them and confirm they fail** (compile): `dotnet test tests/WFRP.Rules.Tests --filter "FullyQualifiedName~CareerProgressTests"`.
- [ ] **Step 3: Implement** `CareerProgress.cs` and the three engine methods.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Rules.Tests` and expect it all to pass.
- [ ] **Step 5: Commit** `feat(rules): career progress projection, finish career, undo and creation lock`.

---

### Task 3: Saved character v4 and the v3→v4 migration

**Files:**
- Create: `data/schema/character.v4.schema.json` (copy v3; `$id` and `schemaVersion.const` 4; frozen `$comment` naming v5 as the next file; `careerHistory.items.required` adds `purchases`)
- Create: `src/WFRP.Api/Characters/CharacterMigrationV3ToV4.cs`
- Modify: `src/WFRP.Api/Characters/CharacterSchemaValidator.cs` (`CurrentVersion = 4`, `SchemaFile`), `src/WFRP.Api/WFRP.Api.csproj` (copy v4 to output, as v1–v3 are), `src/WFRP.Api/Program.cs:31-32` (register step 3 after the app is built)
- Modify: `tools/contracts/test_user_documents.py` (v4 section, mirroring the v3 one at :1055-1110)
- Modify: every test helper writing `["schemaVersion"] = 3` (9 files under `tests/`; find them with `grep -rln '"schemaVersion"\] = 3' tests`) → 4, each career entry gaining `["purchases"] = new JsonArray()`
- Modify: `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts:163`, `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts:404` (`schemaVersion: 4`, `purchases: []` on each career entry), and their tests' fixtures where they assert the document
- Test: `tests/WFRP.Api.Tests/Characters/CharacterMigrationV3ToV4Tests.cs`

**Interfaces:**
- Produces (the `purchases[]` item shape, `additionalProperties: false`):
  ```json
  { "kind": "characteristic", "target": "WS", "spec": null, "xp": 100 }
  ```
  - `kind` ∈ `characteristic | skill | mastery | talent | specialTrainingSkill | specialTrainingTalent` (the camelCase of `PurchaseKind`)
  - `target`: `anySlug` or `advanceKey`
  - `spec`: string or null
  - `xp`: integer ≥ 0
- Produces: `CharacterMigrationV3ToV4.Transform(JsonNode document, IReadOnlySet<string> creatureCareerSlugs) : JsonNode`.
  - Sets `schemaVersion` to 4 and gives every career entry `purchases: []`.
  - Exception: for an NPC with exactly one career entry whose slug is not in `creatureCareerSlugs`, each characteristic `k` gets (`advances[k]` minus the Free Advance's step, if `freeAdvance == k`) ÷ step of `{kind:"characteristic", target:k, spec:null, xp:0}` entries, in `AdvanceKey` order.
- `Program.cs`: after `var app = builder.Build();`, read the creature career slugs once with `IgnoreQueryFilters()` from a scoped `RulesDbContext`, then `CharacterMigrations.Register(3, d => CharacterMigrationV3ToV4.Transform(d, slugs))`.

- [ ] **Step 1: Write the failing tests:**
  - Contracts: `test_character_v4_requires_purchases`, `test_character_v4_purchase_shape` (bad kind, negative xp and an extra key each rejected), `test_character_v4_is_v3_plus_purchases_only` (`careerHistory` items differ only by `purchases`; every other property is equal), `test_character_v3_is_untouched`.
  - .NET `CharacterMigrationV3ToV4Tests`:
    - `Pc_GetsEmptyPurchases`
    - `Npc_NormalCareer_AdvancesBecomeZeroXpPurchases`: `advances {WS:10, W:1}`, `freeAdvance:"WS"` → one WS, one W entry
    - `Npc_CreatureCareer_NotConverted`
    - `Npc_TwoCareers_NotConverted`
    - `Read_V3Row_MigratesToV4`: insert a raw v3 row, `GET` returns `schemaVersion 4`
- [ ] **Step 2: Run them and confirm they fail:** contracts command, then `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterMigrationV3ToV4Tests"`. The API build may still be broken from Task 1; if so, do Step 3 together with Task 4 Step 3 and verify both at Task 4 Step 4.
- [ ] **Step 3: Implement** the schema file, migration, registration, version bump, test-helper bump and web adapter bump.
- [ ] **Step 4: Run** the contracts and the web tests (`npm --prefix src/WFRP.Web test`) and expect them to pass. The API tests run green at Task 4.
- [ ] **Step 5: Commit** `feat: saved character v4 logs each career's purchases; existing NPCs become resettable`.

---

### Task 4: API — state loader, buying with the log, the projection on every response

**Files:**
- Create: `src/WFRP.Api/Characters/AdvancementStateLoader.cs`
- Create: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs` (`MapCharacterAdvancementEndpoints`, wired next to `MapCharacterEndpoints` in `Program.cs`)
- Create: `src/WFRP.Api/Endpoints/Characters/AdvancementDtos.cs`
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs`. Move out `/advance` (:272-350) with `AdvancePurchaseRequest`, `AdvanceResponseDto`, `BuildCareerSummaryAsync`, `ReadAdvances`, `GetInt`, `BuildPurchaseAsync` and `ApplyOutcome` and its helpers (:741-1000). Delete `ComputeTrappingsHeldAsync`. `ValidateAsync`, `TryReadDocument`, `ToDto` and `TryGetUserId` become `internal`.
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (`CareerChoiceSpecsAsync` → `internal`)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterAdvancementEndpointsTests.cs` (adapt; delete `CareerEntry_HoldingTheTargetsLinkedArmour_IsNotFlaggedIncomplete`)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces (`AdvancementStateLoader`):
  ```csharp
  internal sealed record LoadedAdvancement(AdvancementState State, CareerSummary StartingCareer, JsonObject CurrentEntry, int CareerCount, int LoggedXp, int LoggedCount);
  internal static class AdvancementStateLoader
  {
      public static Task<CareerSummary?> CareerAsync(RulesDbContext db, string slug, CancellationToken ct); // normal career, else creature career, else null
      public static Task<Result<LoadedAdvancement>> LoadAsync(RulesDbContext db, JsonObject document, CancellationToken ct); // no career → no_current_career; unresolved → unresolved_reference
      public static LoggedPurchase ReadPurchase(JsonObject item); public static JsonObject WritePurchase(LoggedPurchase p);
  }
  ```
  - Groups come from `NpcGenerationEndpoints.CareerChoiceSpecsAsync` / `CreatureCareerProjection.ChoiceSpecsAsync` (skill and talent kinds), so group indices match the creation picks.
  - `RaceRestriction` is split on `,` the way `RulesEnrichment.Races` does.
  - `ArcaneLoreSkills`: for each held talent `arcane-lore-{x}`, the `LoreSkill` (slug + `LoreSkillSpecialisation`) of lore `the-lore-of-{x}`.
  - `IsVampire` = `document["vampire"]` is an object. `HasInsanity` = `insanities` is non-empty. `IsStartingCareer` = `CareerCount == 1`.
- Produces (wire, `AdvancementDtos.cs`):
  ```csharp
  public sealed record AdvancementDto(
      string CareerSlug, string CareerName, bool IsCreatureCareer, XpDto? Xp, bool Locked, bool CreationChoicesOpen,
      IReadOnlyList<CharacteristicProgressDto> Characteristics, IReadOnlyList<GroupProgressDto> Skills, IReadOnlyList<GroupProgressDto> Talents,
      IReadOnlyList<PurchaseDto> SpecialTraining, int Taken, int Total, bool Completed, FinishQuoteDto Finish, IReadOnlyList<CareerHistoryDto> History);
  public sealed record XpDto(int Total, int Spent, int Available);              // null for an NPC
  public sealed record CharacteristicProgressDto(string Key, int Ceiling, int Taken, int Cost, bool CanBuy, bool Affordable, int? UndoIndex);
  public sealed record GroupProgressDto(string Key, bool Satisfied, int Needed, IReadOnlyList<OptionProgressDto> Options);
  public sealed record OptionProgressDto(string Slug, string? Spec, string Label, string Status, string? BuyKind, int Cost, bool Affordable, int? UndoIndex); // Status/BuyKind camelCase enum names
  public sealed record PurchaseDto(int Index, string Kind, string Target, string? Spec, int Xp);
  public sealed record FinishQuoteDto(int Advances, int Skills, int Talents, int Xp);
  public sealed record CareerHistoryDto(string CareerSlug, string CareerName, string Status); // "current" | "completed" | "left"
  public sealed record AdvancementActionResponse(CharacterResponseDto Character, AdvancementDto Advancement, int XpCost, bool RequiresGmApproval, bool IsSpecialTraining);
  public sealed record AdvancePurchaseRequest(string Kind, string? Key, string? SkillSlug, string? Spec, string? TalentSlug, string? TargetCareerSlug,
      string? SpecialTrainingKind, IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? Picks); // Picks used by careerEntry (Task 5)
  public sealed record PickDto(string Slug, string? Spec);
  ```
  - Labels come from the choice-spec option labels; a wildcard option's label is "{Skill name} ({spec typed})" once taken.
- Routes in this task:
  - `GET /api/characters/{id}/advancement` → `Ok<AdvancementDto>`
  - `POST /api/characters/{id}/advance` → `Ok<AdvancementActionResponse>`
- `POST /advance` behaviour:
  - While `Progress.CreationChoicesOpen(...)` it refuses every kind except `freeAdvance` with `creation-choices-open` ("Pick your open Creation choices first.").
  - On success: append `WritePurchase(outcome.Logged)` to the current entry's `purchases`; write the skill row with its `spec` (no longer always null); set `xp.spent += XpCost`.
  - Then validate, save, and answer with a fresh `LoadAsync` + `Progress.Of`.

- [ ] **Step 1: Write the failing tests** (adapt the helpers to v4 and to an `AdvancementActionResponse` body):
  - `Advance_LogsPurchaseOnCurrentCareer`: WS buy → `careerHistory[0].purchases[0]` is `{kind:"characteristic", target:"WS", spec:null, xp:100}`.
  - `Advance_SkillWithSpec_SavesSpec`.
  - `Advance_Npc_ChargesNothing_LogsZeroXp`.
  - `Advance_ResponseCarriesProjection`: `advancement.characteristics` has the WS row with `taken` 5, and `advancement.xp.available` is 900.
  - `Advance_CreationChoiceOpen_Refuses`: unresolved talent group in the starting career → 400 `creation-choices-open`.
  - `Advance_MasteryInStartingCareer_Refuses` → `mastery-not-offered`.
  - `Advance_NpcInCreatureCareer_SpecialTrainingWorks_CharacteristicRefused`.
  - `GetAdvancement_OtherOwner_Returns404`, `GetAdvancement_Npc_XpIsNull`.
- [ ] **Step 2: Run them and confirm they fail:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterAdvancementEndpointsTests"`.
- [ ] **Step 3: Implement** the loader, the DTO mapping, the two routes and the move.
- [ ] **Step 4: Run** `dotnet test` and expect everything to pass (this includes the Task 3 tests).
- [ ] **Step 5: Commit** `feat(api): purchases are logged per career and every advance answers with what is open next`.

---

### Task 5: API — Change career (trappings, completion, creature careers) and the career picker

**Files:**
- Create: `src/WFRP.Api/Characters/CareerTrappings.cs`
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs`, `AdvancementDtos.cs`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterCareerChangeTests.cs`

**Interfaces:**
- Consumes: Task 4's loader, `AdvancePurchaseRequest.Picks`, the choice specs' trapping options (`NpcChoiceGroupOptionDto` with `Items`, `Remainder`, `Quantity`).
- Produces:
  - `CareerTrappings.Add(JsonObject document, IEnumerable<NpcChoiceGroupOptionDto> chosen) : void`. Each linked weapon, armour or trapping row is written once, in the row shapes `withCareerTrappings` writes (`npcDraftAdapter.ts`). It is skipped when that slug is already held. The text left over (or an unlinked option's label) goes into `textTrappings` with quantity `Quantity ?? 1`, and is skipped when the same text is already held (case-insensitive).
  - `GET /api/characters/{id}/career-options` → `Ok<IReadOnlyList<CareerOptionDto>>`:
    ```csharp
    public sealed record CareerOptionDto(string Slug, string Name, string Group, int? Cost, bool RequiresGmApproval, string? Refusal, IReadOnlyList<string> TrappingsGained);
    // Group: "exit" | "basic" | "creature"; Refusal: the engine's refusal message, null when legal
    ```
    - Order: exits first, then the other Basic careers, then (NPC only) creature careers, each by name.
    - Advanced non-exits are omitted. Creature careers are never listed for a PC; vampire-only ones are listed only for a vampire NPC.
    - Every career is judged by `Advance(state, CareerEntry(target))` from all careers loaded in one query (no query per career).
    - `TrappingsGained`: the labels of single-option trapping groups not already held, plus "{a} or {b}" for groups with alternatives.
- `careerEntry` on `POST /advance` (replacing the plain append):
  1. Before leaving, the current entry's `completed` = `Progress.Of(state).Completed`.
  2. Append `{careerSlug, completed:false, advancesTaken:{}, purchases:[]}`.
  3. Trapping groups: a single-option group is added automatically. A group with alternatives uses `Picks["trapping:{i}"]` (the option slug, e.g. `text:Shield`); if missing → `career-pick-missing` (field `trapping:{i}`).
  4. Creature target (NPC): add the flat bonus to `advances` and set it as the new entry's `advancesTaken`. Add skill groups (picks `skill:{i}`, or the single option) as skill rows with source `career:{slug}`, skipping ones already known. Add talent groups the same way, skipping talents already held. The bonus is never logged.

- [ ] **Step 1: Write the failing tests:**
  - `ChangeCareer_AddsLinkedAndTextTrappings_Once`: entering a career whose trappings include an item already held and a text already held in another case → neither is duplicated.
  - `ChangeCareer_GroupWithAlternatives_NoPick_Refuses` → `career-pick-missing`.
  - `ChangeCareer_EverythingTaken_MarksCompleted`, `ChangeCareer_LeftEarly_StaysNotCompleted`, and `GetAdvancement_History_ShowsCompletedAndLeft`.
  - `ChangeCareer_NpcIntoCreatureCareer_AppliesPackage`: NPC into a creature career → `advances` raised by the bonus, picked skill and talent present, `xp.spent` 0.
  - `CareerOptions_Pc_ExitsFirst_NoAdvancedNonExits_NoCreatureCareers`.
  - `CareerOptions_RaceRestricted_CarriesRefusal`: human PC sees `troll-slayer` with a refusal containing "Dwarf" (only if `troll-slayer` is an exit or Basic; otherwise use a Basic restricted career from the plan 1 list, such as `kithband-warrior` for a human).
  - `CareerOptions_Npc_ListsCreatureCareers_VampireOnlyOnlyForVampire`.
- [ ] **Step 2: Run them and confirm they fail:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterCareerChangeTests"`.
- [ ] **Step 3: Implement** `CareerTrappings`, the entry changes and the picker route.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests` and expect it all to pass.
- [ ] **Step 5: Commit** `feat(api): change career adds its trappings, records completion, enters creature careers; career picker`.

---

### Task 6: API — undo, reset career, finish career

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterUndoFinishTests.cs`

**Interfaces:**
- Consumes: `AdvancementEngine.Undo`, `Finish`, `After`; Task 4's apply and append helpers.
- Produces, each answering `Ok<AdvancementActionResponse>` (`XpCost` negative for a refund):
  - `POST /api/characters/{id}/purchases/{index:int}/undo`
  - `POST /api/characters/{id}/career/reset`: undoes every current-career purchase, last first. No refusal when there is nothing to undo.
  - `POST /api/characters/{id}/career/finish` with body `FinishRequest(IReadOnlyDictionary<string, IReadOnlyList<PickDto>>? Picks)`. It applies every outcome `Finish` returns, in order, through the same apply-and-log path as `/advance`, then saves once. A refusal applies nothing.
- `UndoPurchase(JsonObject document, JsonObject currentEntry, LoggedPurchase p)` reverses the apply:
  - `characteristic`: `advances[k] -= step` (remove the key at 0) and `advancesTaken[k] -= step` (same).
  - `skill`/`specialTrainingSkill`: remove the skill row matching slug + spec (spec compared case-insensitively).
  - `mastery`: `mastery -= 10`.
  - `talent`/`specialTrainingTalent`: remove the talent row with that slug.
  - Every kind: `xp.spent -= p.Xp`, and the purchase is removed from `purchases`.
  - Then `state.wounds = min(state.wounds, current W)` using `CharacterProfile.CurrentAsync`.
- Creation choices open does **not** block undo or reset (they are the way out). It does block finish (`creation-choices-open`).

- [ ] **Step 1: Write the failing tests:**
  - `Undo_Characteristic_RefundsAndLowersAdvance`: WS +5 bought, undo → `advances` has no WS, `xp.spent` 0, `purchases` empty.
  - `Undo_EarlierCareerPurchase_Refuses`: index 0 after a career change → `purchase-not-found`.
  - `UndoSkill_RemovesOnlyThatSpecialisation`.
  - `UndoHardy_AtFullWounds_ClampsWounds`: W base 12, Hardy bought, wounds 13 → undo succeeds, wounds 12.
  - `Reset_StartingCareer_UnlocksCreation`: after reset, `advancement.locked == false`.
  - `Reset_MigratedNpc_UnlocksCreation` (v3 NPC row from Task 3's case).
  - `Finish_BuysEverythingInOneRequest_LogsEach`: costs match `advancement.finish.xp` from the previous `GET`.
  - `Finish_ShortOfXp_BuysNothing`: 400 `insufficient-xp`, document unchanged.
  - `Finish_MissingPick_Refuses` → `finish-pick-missing`.
- [ ] **Step 2: Run them and confirm they fail:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterUndoFinishTests"`.
- [ ] **Step 3: Implement** the three routes and `UndoPurchase`.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests` and expect it all to pass.
- [ ] **Step 5: Commit** `feat(api): undo a purchase, reset the current career, finish a career in one request`.

---

### Task 7: API — creation lock enforced on PUT

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` (PUT handler, after the newer-version check, before `ValidateAsync`)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterLockTests.cs`

**Interfaces:**
- Consumes: `CreationLock.IsLocked`, `TryReadDocument` (the stored document, migrated to v4).
- Produces: `CreationLockGuard.Check(JsonObject stored, JsonElement incoming) : ErrorEnvelope?`, in a private static class or a method in `CharacterEndpoints`.
  - When the stored document is locked, each of `kind`, `race`, `sex`, `baseCharacteristics`, `advances`, `careerHistory`, `freeAdvance`, `skills`, `talents`, `shallyaMercyUsed` and `xp.spent` must be `JsonNode.DeepEquals` between the stored and incoming documents.
  - The first that differs → 400 `creation-locked`, message "Creation steps are locked while purchases exist. Reset {career name} to unlock." (or, after a career change, "Creation steps are locked for good after a career change."), with the field set to the differing name.
  - Everything else passes through unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `Put_Locked_ChangedBaseCharacteristics_Refused`.
  - `Put_Locked_ChangedSkills_Refused`.
  - `Put_Locked_NameNotesEquipmentTextTrappingsXpTotal_Accepted`.
  - `Put_Locked_ReorderedKeysOnly_Accepted`.
  - `Put_Locked_LoweringXpTotalBelowSpent_Refused` (existing `xp_overspent`).
  - `Put_Unlocked_CreationChangesAccepted`.
  - `Put_AfterCareerChange_MessageSaysForGood`.
  - `Put_PreV4PaidCharacter_StaysLocked`.
- [ ] **Step 2: Run them and confirm they fail:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterLockTests"`.
- [ ] **Step 3: Implement** the guard.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests` and expect it all to pass (existing PUT tests must not trip the lock; fix a test only if it really edits a locked character's creation fields).
- [ ] **Step 5: Commit** `feat(api): a locked character's creation fields cannot change by PUT`.

---

### Task 8: Stat block Career line

**Files:**
- Modify: `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs` (`CharacterStatBlockDto` gains `string? Career`), `src/WFRP.Api/Characters/CharacterMarkdownWriter.cs`, `src/WFRP.Api/Characters/SavedCharacterResolver.cs` (resolve the `careerHistory` names in one query, both career tables, `IgnoreQueryFilters()` as its other lookups do)
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (stat block schema `career: z.string().nullable().optional()`), `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`, `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` (`toStatBlockData`) and `character-builder/characterStatBlockAdapter.ts` if it maps the DTO field by field
- Test: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`, `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx` (or the existing stat block test file)

**Interfaces:**
- Produces: `CharacterStatBlockProjection.CareerLine(IReadOnlyList<(string Name, bool Completed)> history) : string?`. It returns null for an empty history. One career → `"Sergeant"`. More → `"Sergeant · Earlier: Mercenary (Completed), Rat Catcher (Left)"`, with earlier careers listed most recent first.
- `StatBlock.tsx` renders `Career: {career}` as a line under the name block when `career` is non-empty (no new component). Print and every export inherit it (AD-12). The markdown writer prints `**Career:** {career}`.
- `npcDraftAdapter.toStatBlockData` builds the same line from the draft's career name (one career, so just the name).

- [ ] **Step 1: Write the failing tests:**
  - .NET `CareerLine_FormatsCurrentAndEarlier`.
  - `ExportMarkdown_IncludesCareerLine`.
  - Web `renders the career line` and `omits the career line when there is none`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `dotnet test`, `npm --prefix src/WFRP.Web test` and `npm --prefix src/WFRP.Web run build`. Expect all green, `tsc` clean and axe tests green.
- [ ] **Step 5: Commit** `feat: stat block shows the current and earlier careers`.

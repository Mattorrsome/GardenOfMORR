# NPC Creature Careers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any NPC (never a PC) can take a creature career in the NPC Maker, vampire careers only for vampires, and an NPC
seeded from a bestiary entry keeps that entry's skills, talents, gear, special rules, lores and spells through preview,
save and every later view.

**Architecture:** Data marks the three vampire-only careers. The NPC options/generate endpoints resolve a career slug
against `Career` then `CreatureCareer`; a creature career's flat advances become the draft's `Advances`, its options become
the existing choice groups (wildcard talent families expanded). The draft carries `statBlockSlug`; the server reloads that
stat block's content on every generate call. Saving uses a new `character.v3` (v2 + `statBlockSlug`); the saved-character
projection reads special rules, lores, armour text and text-only trappings back from that stat block.

**Tech Stack:** .NET 10 Minimal APIs + EF Core (SQLite rules DB), xUnit; Python build-rulesdb + jsonschema contracts,
pytest; React 19 + Zod 4 + TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-06-npc-creature-careers-design.md`

## Global Constraints

- AD-1/AD-13/AD-16: eligibility and every game value come from `WFRP.Rules` or the data, projected by the API; the
  client only displays and collects picks. "Unresolved" stays a legitimate state.
- AD-10: `CreatureCareer` is `IBookScoped`; disabled books hide creature careers like any rules row.
- Seed edits are hand edits to `data/seed/creature_career.seed.json`; never re-run ingest over seeds.
- Seed schemas: every named field required, optionality is `null` on the wire, `additionalProperties: false`.
- `character.v2.schema.json` and `character.v1.schema.json` are frozen: v3 is a NEW file.
- Vampire-only creature careers: `thrall`, `vampire-count`, `vampire-lord`.
- A stat block is a vampire iff its special rules include slug `vampire-s-curse`.
- Creature career advances are a flat bonus onto the profile, not bought through a scheme (user confirmed).
- A creature career skill the entry already holds (same slug + specialisation) adds +10 mastery, capped at 20.
- WCAG AA, axe-clean; no hex outside `tokens.css`.
- After any `uv run`: `git checkout -- uv.lock`. Stage files by explicit path. Commit trailer
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: build DB `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`; contracts
  `uv run --with pytest --with jsonschema --with referencing python -m pytest tools/contracts -q`; build tests
  `uv run --with pytest --with jsonschema --with referencing python -m pytest tools/build-rulesdb -q`; API tests
  `dotnet test tests/WFRP.Api.Tests --filter <Class>` (full suite ~11 min, run in background); rules tests
  `dotnet test tests/WFRP.Rules.Tests`; web `cd src/WFRP.Web && npx vitest run <file>` / `npm test`.

## Review Focus

1. A creature career on a draft whose `advanceCount > 0` or with a Free Advance key: the NPC spend/Free Advance code must
   not wipe the flat creature advances (Task 3 pins this).
2. Switching from a creature career back to an ordinary career (and back): `Advances`, choice groups and Free Advance reset
   cleanly, no creature advances left behind (Task 3).
3. A vampire-only career requested for a non-vampire draft via the API directly, not the UI: named 400 (Task 3).
4. A saved v2 NPC/PC opened after deploy: migrates to v3 with `statBlockSlug: null` and renders unchanged (Task 6).
5. A `statBlockSlug` naming a stat block from a disabled book, or one later retired: generate and the projection still
   load it (ignore book filter), and a retired slug degrades to "no entry content", never a 500 (Tasks 5, 7).

---

### Task 1: Mark vampire-only creature careers in the data

**Files:**
- Modify: `data/schema/creature_career.seed.schema.json` (row properties + `required`)
- Modify: `data/seed/creature_career.seed.json` (all 9 rows)
- Modify: `tools/build-rulesdb/schema.py:250` (`CreatureCareer` table), `tools/build-rulesdb/loader.py:494` (insert)
- Modify: `src/WFRP.Api/Data/Rules/Entities/Careers.cs:96` (`CreatureCareer`)
- Test: `tools/build-rulesdb/tests/test_build.py`, `tools/contracts/test_seed_schemas.py`

**Interfaces:**
- Produces: seed field `vampireOnly: boolean` (required); SQLite column `CreatureCareer.VampireOnly INTEGER NOT NULL`;
  EF property `CreatureCareer.VampireOnly` (`bool`).

- [ ] **Step 1: Write the failing tests**

`test_seed_schemas.py`: `test_creature_career_row_requires_vampire_only` — a row without `vampireOnly` fails validation
naming `vampireOnly`. `test_build.py`: `test_creature_career_vampire_only_is_loaded` — after build,
`SELECT Slug FROM CreatureCareer WHERE VampireOnly = 1 ORDER BY Slug` returns `['thrall', 'vampire-count', 'vampire-lord']`
against the real seed (or the fixture equivalent the file already uses — follow its existing pattern).

- [ ] **Step 2: Run to verify both fail** — Expected: missing-field assertion fails; `no such column: VampireOnly`.

- [ ] **Step 3: Implement** — schema property `"vampireOnly": {"type": "boolean"}` added to `required`; hand-edit the
  seed (`true` on the three, `false` on the other six, placed after `description`); column + loader insert; EF property.

- [ ] **Step 4: Rebuild DB, run contracts + build tests** — Expected: PASS; `build.py` prints no errors.

- [ ] **Step 5: Commit** — `feat(data): mark vampire-only creature careers`

### Task 2: Creature careers in the NPC options

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcStepOptions.cs`
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:164` (options route binds `statBlockSlug`)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcStepOptionsTests.cs`

**Interfaces:**
- Consumes: `CreatureCareer.VampireOnly` (Task 1).
- Produces:
  - `NpcStepOptionsDto` gains a last positional parameter `IReadOnlyList<NpcOption> CreatureCareers`.
  - `NpcStepOptions.LoadAsync(RulesDbContext db, string? race, string? vampireType, string? careerSlug, string? statBlockSlug, CancellationToken ct)`.
  - `internal static Task<bool> NpcStepOptions.IsVampireAsync(RulesDbContext db, string? vampireType, string? statBlockSlug, CancellationToken ct)`:
    true iff `vampireType` is non-null, or the stat block `statBlockSlug` (ignoring the book filter) has special rule
    `vampire-s-curse`.
  - `careerSlug` validation accepts a `Career` OR a `CreatureCareer` slug; still `career_not_found` for neither.
  - `FreeAdvanceKeys` is empty for a creature career.

- [ ] **Step 1: Write the failing tests**
  - `Options_ListCreatureCareers_WithoutVampireOnes_ForAnOrdinaryNpc` — `GET /api/npcs/options` → `creatureCareers`
    slugs set-equal `brute, sneak, chief, apprentice-shaman, shaman, shaman-lord`.
  - `Options_IncludeVampireCareers_ForAVampireBloodline` — `?race=human&vampireType=lahmian` → also `thrall,
    vampire-count, vampire-lord`.
  - `Options_IncludeVampireCareers_ForAVampireStatBlock` — `?statBlockSlug=lahmian` → includes `vampire-count`;
    `?statBlockSlug=goblin` → does not.
  - `Options_AcceptACreatureCareerSlug_WithNoFreeAdvanceKeys` — `?careerSlug=brute` → 200, `freeAdvanceKeys` empty.

- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter NpcStepOptionsTests` — Expected: FAIL (no
  `creatureCareers`; `career_not_found` for brute).

- [ ] **Step 3: Implement** the Produces list; order `CreatureCareers` by `Name`.

- [ ] **Step 4: Run the same filter** — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(api): offer creature careers in NPC options`

### Task 3: Apply a creature career in `/api/npcs/generate`

**Files:**
- Create: `src/WFRP.Api/Endpoints/Npcs/CreatureCareerProjection.cs`
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (step 7 at :590, step 8 at :640, Free Advance :657,
  advance spend :715; `NpcGenerateRequest`/`NpcDraftDto` at :62/:100)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`

**Interfaces:**
- Consumes: `NpcStepOptions.IsVampireAsync` (Task 2).
- Produces:
  - `NpcDraftDto` gains `string? StatBlockSlug` (positional, after `Vampire`; Task 5 fills its content) and
    `string? CareerKind` (`"career"` | `"creature-career"` | null, after `CareerName`).
  - `internal static class CreatureCareerProjection`:
    - `Task<IReadOnlyDictionary<string,int>?> AdvancesAsync(RulesDbContext db, string slug, CancellationToken ct)` —
      the career's `(Stat, Value)` rows keyed by `AdvanceKey` name, null if not a creature career.
    - `Task<List<(string Kind, int GroupIndex, List<NpcChoiceGroupOptionDto> Options)>?> ChoiceSpecsAsync(RulesDbContext db, string slug, CancellationToken ct)`.
  - Wildcard talent expansion (shared with ordinary careers, which today drop their 10 wildcard rows):
    `internal static Task<List<NpcChoiceGroupOptionDto>> NpcGenerationEndpoints.TalentFamilyAsync(RulesDbContext db, string family, CancellationToken ct)`
    = every talent whose slug starts with `{family}-`, by name. A group whose only option is a wildcard with count N
    becomes N sibling groups with the same candidates; a wildcard mixed with named talents (count 1) contributes its
    family to that group's candidates. Group indices are renumbered 0.. per kind in source order.
  - Text-only trapping options (`TrappingId` null) become options with `Slug = Text` and `Label = Text`.
  - Refusal: `vampire_career_requires_vampire` (field `careerSlug`) when a vampire-only career is picked for a draft
    where `IsVampireAsync(draft.Vampire?.Type, draft.StatBlockSlug)` is false.

- [ ] **Step 1: Write the failing tests**
  - `Generate_CreatureCareer_AddsItsFlatAdvances` — draft from `EmptyDraft` with race human, `careerSlug: "brute"` →
    `careerKind == "creature-career"`, `advances["WS"] == 20`, `advances["A"] == 1`, `advances["W"] == 6`,
    `freeAdvanceKey == null`.
  - `Generate_CreatureCareer_KeepsAdvances_WhenAdvanceCountIsSet` — same with `advanceCount: 3` → `advances["WS"] == 20`.
  - `Generate_CreatureCareer_ExpandsAWildcardTalentGroup` — `careerSlug: "chief"` → two `talent` groups whose options
    are exactly the 12 `specialist-weapon-group-*` talents.
  - `Generate_CreatureCareer_TextTrappingsAreChoosable` — `careerSlug: "brute"` → a `trapping` group with options
    labelled `Flail` and `Two-handed Weapon`.
  - `Generate_VampireCareer_RefusedForANonVampire` — `careerSlug: "vampire-count"` on a human draft → 400
    `vampire_career_requires_vampire`.
  - `Generate_VampireCareer_AllowedForAVampireDraft` — vampire draft (seed `vampire: true`, `randomiseAll`) then
    `careerSlug: "thrall"` → 200.
  - `Generate_SwitchingFromCreatureCareerToCareer_ClearsCreatureAdvances` — brute, then `careerSlug: "soldier"` →
    `advances` has no `WS: 20`, `careerKind == "career"`.

- [ ] **Step 2: Run** `--filter NpcGenerationEndpointsTests` — Expected: the new tests FAIL (`career_not_found`), the
  existing ones PASS.

- [ ] **Step 3: Implement.** Step 7 resolves `Career` then `CreatureCareer` (setting `CareerKind`). Step 8 builds specs
  from `CreatureCareerProjection.ChoiceSpecsAsync` for a creature career, else the existing career specs (now with
  wildcard expansion); the selection-validation and resolution loop below stays shared — extract it from
  `ResolveCareerChoicesAsync` so both feed the same loop. For a creature career skip the Free Advance and the
  `NpcAdvanceSpending` block entirely and set `Advances` to `AdvancesAsync`'s result.

- [ ] **Step 4: Run the filter, then the whole `WFRP.Api.Tests` in the background** — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(api): apply creature careers to NPC drafts`

### Task 4: Merge a career skill into a held skill (+10)

**Files:**
- Create: `src/WFRP.Rules/Derived/HeldSkills.cs`
- Test: `tests/WFRP.Rules.Tests/HeldSkillsTests.cs`

**Interfaces:**
- Produces: `public static IReadOnlyList<HeldSkill> HeldSkills.Merge(IReadOnlyList<HeldSkill> held, IReadOnlyList<HeldSkill> added)`
  — each added skill matching a held one (slug equal, specialisation equal ignoring case, nulls equal) raises that held
  skill's mastery by 10, capped at 20; non-matching added skills are appended at their own mastery. Order: `held` order,
  then appended in `added` order.

- [ ] **Step 1: Write the failing tests** — `Merge_RepeatedSkill_AddsTen` (`intimidate` 0 + `intimidate` 0 → one
  `intimidate` at 10); `Merge_CapsAtTwenty` (held 20 + added → 20); `Merge_DifferentSpecialisation_IsANewSkill`
  (`speak-language`/`Reikspiel` + `speak-language`/`Dark Tongue` → two); `Merge_SpecialisationMatchIgnoresCase`.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Rules.Tests --filter HeldSkillsTests` — Expected: FAIL, type missing.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(rules): merge a repeated skill as +10 mastery`

### Task 5: Carry a bestiary entry's content on the draft

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (DTOs; end of generate before `DraftTestTotals`)
- Modify: `src/WFRP.Api/Endpoints/Npcs/DraftTestTotals.cs`
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs:360` (pass empty entry lists)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`

**Interfaces:**
- Consumes: `NpcDraftDto.StatBlockSlug` (Task 3), `HeldSkills.Merge` (Task 4),
  `StatBlockDetails.LoadIgnoringFilterAsync(db, slug, ct)` (`Endpoints/Rules/StatBlocksEndpoints.cs:132`),
  `TestTotalsInput.FromSpecialRule` (`Filtering/RulesEnrichment.cs:105`).
- Produces:
  - `NpcDraftDto` gains init property `NpcEntryContentDto? Entry` (null when `StatBlockSlug` is null):
    `public sealed record NpcEntryContentDto(IReadOnlyList<NpcSkillDto> Skills, IReadOnlyList<NpcTalentDto> Talents, IReadOnlyList<StatBlockWeaponDto> Weapons, IReadOnlyList<StatBlockArmourDto> Armour, IReadOnlyList<StatBlockTrappingDto> Trappings, IReadOnlyList<SpecialRuleDto> SpecialRules, IReadOnlyList<StatBlockLoreDto> Lores, IReadOnlyList<StatBlockSpellDto> Spells)`.
    Entry skills/talents use `Source = "statblock:{slug}"`. Rebuilt from the slug on every call (client copy ignored).
  - `DraftTestTotals.ComputeAsync` gains `IReadOnlyList<NpcSkillDto> entrySkills, IReadOnlyList<NpcTalentDto> entryTalents, IReadOnlyList<string> entrySpecialRules`
    and `DraftTotals` gains `EntrySkills`. Held skills = racial ++ `HeldSkills.Merge(entry, chosen career skills)`;
    special rules are bonus sources. A chosen career skill merged into an entry skill reports that skill's total as its
    `ChosenEffectiveValue`.
  - Retired/missing `StatBlockSlug` → `Entry` null, no error.

- [ ] **Step 1: Write the failing tests**
  - `Generate_FromStatBlock_CarriesTheEntrysContent` — draft `{ statBlockSlug: "bestigor", characteristics from the
    entry }` → `entry.skills` contains `intimidate` with `bonus == 20` and `effectiveValue == 61` (same as
    `StatBlocksTests.Detail_Skill_FoldsAlwaysOnBonusesIntoItsTotal`), `entry.weapons` contains `horns`,
    `entry.specialRules` non-empty.
  - `Generate_CreatureCareerSkillAlreadyHeld_IsPlusTen` — `statBlockSlug: "gor"` + `careerSlug: "brute"` with the
    `intimidate` group picked → entry `intimidate` mastery is the entry's own + 10, and no duplicate skill.
  - `Generate_UnknownStatBlockSlug_HasNoEntry` — `statBlockSlug: "no-such-thing"` → 200, `entry == null`.
- [ ] **Step 2: Run the filter** — Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list.
- [ ] **Step 4: Run the filter, then `CharacterGenerationEndpointsTests`** — Expected: PASS (PC output unchanged).
- [ ] **Step 5: Commit** — `feat(api): NPC drafts keep their bestiary entry's content`

### Task 6: `character.v3` — `statBlockSlug`, migration, PC guard

**Files:**
- Create: `data/schema/character.v3.schema.json` (copy of v2; `schemaVersion` const 3; `$id`/description/`$comment`
  updated; new required property `statBlockSlug`: `{"oneOf": [{"$ref": "common.schema.json#/$defs/slug"}, {"type": "null"}]}`
  — use whichever slug `$def` v2 already references)
- Create: `src/WFRP.Api/Characters/CharacterMigrationV2ToV3.cs`
- Modify: `src/WFRP.Api/Program.cs:31` (`CharacterMigrations.Register(2, CharacterMigrationV2ToV3.Transform)`)
- Modify: `src/WFRP.Api/Characters/CharacterSchemaValidator.cs` (`CurrentVersion = 3`, load v3)
- Modify: `src/WFRP.Api/Characters/CharacterReferenceValidator.cs`
- Modify: `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts:231`, `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts:159`
  (`schemaVersion: 3`, `statBlockSlug` — null for PCs)
- Test: `tools/contracts/test_user_documents.py`, `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs`, the
  web adapter tests.

**Interfaces:**
- Produces: persisted `statBlockSlug: string | null`; `CharacterMigrationV2ToV3.Transform(JsonNode) -> JsonNode` sets
  `schemaVersion = 3`, `statBlockSlug = null`. Validator refusals: `statBlockSlug` must resolve to a `StatBlock` (ignore
  book filter) — field `statBlockSlug`; a `careerHistory[].careerSlug` that resolves to a creature career on a
  `kind: "pc"` document → 400 `creature_career_not_for_pc`, field `careerHistory[i].careerSlug`.

- [ ] **Step 1: Write the failing tests**
  - contracts: `test_character_v3_requires_stat_block_slug`, `test_character_v3_accepts_null_stat_block_slug`,
    `test_character_v2_is_untouched` (follow the file's existing v1/v2 freeze tests).
  - API: `Post_PcWithCreatureCareer_Returns400` (`creature_career_not_for_pc`); `Post_NpcWithCreatureCareer_Succeeds`;
    `Post_UnknownStatBlockSlug_Returns400`; `Get_V2Document_MigratesWithNullStatBlockSlug` (insert a v2 row directly, GET
    returns `schemaVersion` 3 and `statBlockSlug` null).
  - web: adapter tests assert `schemaVersion: 3` and `statBlockSlug` (`'bestigor'` for a seeded NPC, `null` for a PC).
- [ ] **Step 2: Run contracts, `--filter CharacterEndpointsTests`, the two adapter test files** — Expected: FAIL.
- [ ] **Step 3: Implement.** `npcDraftAdapter.toCharacterDocument` also writes the entry's skills/talents (deduped
  against chosen ones with the server-merged mastery already on `entry.skills`), weapons (`{weaponSlug, craftsmanship:
  "common", equipped: true}`), spells (`{spellSlug}`) and slugged trappings; `fromCharacterDocument` reads
  `statBlockSlug` back.
- [ ] **Step 4: Run all of the above, then the full API suite in the background** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: character.v3 records the NPC's bestiary entry`

### Task 7: Saved NPCs show their entry's rules, lores and armour

**Files:**
- Modify: `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs` (DTO :40, `Build` :62) and its caller in
  `CharacterEndpoints.cs` (load the stat block when `statBlockSlug` is set)
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (`characterStatBlockSchema`) and the adapter in
  `src/WFRP.Web/src/features/character-builder/useCharacterStatBlock.ts` / `features/encounters/schemas.ts` as needed
- Test: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`, the matching web test

**Interfaces:**
- Consumes: `statBlockSlug` (Task 6), `StatBlockDetails.LoadIgnoringFilterAsync`.
- Produces: `CharacterStatBlockDto` gains `IReadOnlyList<SpecialRuleDto> SpecialRules` and `IReadOnlyList<StatBlockLoreDto> Lores`;
  `Armour` and `Trappings` append the stat block's text armour / text-only trappings; special rules feed `TestTotals`
  as bonus sources. Empty lists when `statBlockSlug` is null or no longer resolves (logged, never a 500).

- [ ] **Step 1: Write the failing tests** — `Statblock_NpcFromBestiary_ShowsTheEntrysSpecialRulesAndArmour` (save an
  NPC with `statBlockSlug: "bestigor"`, GET `/statblock` → special rules non-empty, armour contains the bestigor's
  armour text); `Statblock_RetiredStatBlockSlug_RendersWithoutEntryContent`; web: the saved-NPC stat block renders a
  special rule name.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, plus `npm test`** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: saved NPCs show their bestiary entry's rules`

### Task 8: NPC Maker web — creature careers and entry content

**Files:**
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (`npcStepOptionsSchema` + `creatureCareers`; `npcDraftSchema` +
  `statBlockSlug`, `careerKind`, `entry`)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (options query passes `statBlockSlug`; career
  select `<optgroup label="Creature careers">` when non-empty; `careerName` lookup includes creature careers)
- Modify: `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` (`fromStatBlockDetail` sets `statBlockSlug`;
  `toStatBlockData` uses `draft.entry` for skills/talents/weapons/armour/specialRules/lores/spells instead of the
  hard-coded empties at :184-186)
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`, `src/WFRP.Web/tests/npc-maker/npcDraftAdapter.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 5 DTO fields (camelCase on the wire).

- [ ] **Step 1: Write the failing tests** — builder: options returning `creatureCareers: [{slug: 'brute', name: 'Brute'}]`
  render an option `Brute` inside a group named `Creature careers`, and picking it posts `careerSlug: 'brute'`; adapter:
  `fromStatBlockDetail` sets `statBlockSlug`; `toStatBlockData` with an `entry` carrying a weapon and a special rule
  emits both; axe-clean builder with the creature group present.
- [ ] **Step 2: Run the two files** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: `npm run build` and `npm test`** — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(web): creature careers and bestiary content in the NPC Maker`

# Skill Totals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every stat block shows each skill as `Char + bonus = **total**`, folding in always-on talent and special-rule bonuses. Conditional bonuses, and always-on bonuses for skills the creature lacks, show as result lines in the granting talent's or special rule's own entry.

**Architecture:** A hand-authored bonus table in ingest goes into the talent and special_rule seed rows (`testBonuses`), and from there into a `TestBonus` table in `rules.sqlite`. One pure function, `WFRP.Rules.Derived.TestTotals.Compute`, turns characteristics, held skills and bonus sources into skill totals and per-source result lines. Every API path that produces skill values (bestiary enrichment, saved-character projection, character and NPC drafts, Markdown export) maps its data into that function and returns the parts. The web only formats them.

**Tech Stack:** Python ingest + jsonschema, SQLite, .NET 10 (WFRP.Rules, WFRP.Api, EF Core), React 19 + Zod + Vitest.

**Spec:** `docs/superpowers/specs/2026-11-03-skill-totals-design.md`

## Global Constraints

- AD-1: `WFRP.Rules` keeps zero project or package references; bonus data reaches it as plain records.
- AD-13: the client never adds numbers. Every total, base and bonus comes from the API.
- No runtime parsing of talent text. Only the authored table grants bonuses.
- A conditional bonus never changes a skill's own total.
- A 0% bonus is not printed. A penalty prints with `−` (U+2212). An untrained basic skill's base is `½ Char` = ceil(value / 2) (`SkillTest.cs:54`). An advanced skill the creature lacks gets no line. A null characteristic gets no line, and a held skill on it has a null total.
- Bold is real markup: `<strong>` in HTML and `**…**` in the Markdown export.
- WCAG AA, axe-clean. Run pytest separately per directory (`tools/ingest`, `tools/contracts`, `tools/build-rulesdb/tests`). Python is `py`.
- Work on branch `feat/skill-totals`, cut from `main`.

## Review Focus

1. **Specialised skills held twice** (`Speak Language (Reikspiel)` and `(Dark Tongue)`). Each gets the bonus and each gets its own conditional line. Pinned in Task 3.
2. **A skill held at a null characteristic** (an undead's `–` Int). Its total is null and it gets no line, and nothing throws. Pinned in Task 3.
3. **A creature with the same source twice** (a talent listed twice, or a talent granted by both the race and the career in a draft). The bonus counts once. Pinned in Task 3.
4. **A disabled-book talent on a saved character.** Its bonuses still apply (the saved-character exemption). Pinned in Task 5.
5. **A draft with an unresolved talent group.** It grants nothing, and once resolved the choice does grant. Pinned in Task 6.

---

### Task 1: Bonus table in ingest and seed schemas

**Files:**
- Create: `tools/ingest/parsers/test_bonuses.py`
- Modify: `tools/ingest/parsers/talent.py` (`build`, ~191), `tools/ingest/parsers/stat_block.py` (`_resolve_special_rules` row build, ~782)
- Modify: `data/schema/talent.seed.schema.json`, `data/schema/special_rule.seed.schema.json`
- Modify (regenerated): `data/seed/talent.seed.json`, `data/seed/special_rule.seed.json`
- Test: `tools/ingest/tests/test_test_bonuses.py` (new), `tools/contracts/test_seed_schemas.py`

**Interfaces:**
- Produces: `TEST_BONUSES: dict[str, list[dict]]`, keyed by talent or special-rule slug. Each bonus is `{"skillSlug": str|None, "specialisations": list[str]|None, "characteristic": str|None, "bonus": int, "condition": str|None}`, with exactly one of `skillSlug` and `characteristic` set. Every talent row and special_rule row gains `"testBonuses": TEST_BONUSES.get(slug, [])`.

- [x] **Step 1: Failing tests** in `test_test_bonuses.py`:
  - `test_every_keyed_slug_exists`: every key is a real talent or special_rule slug in the committed seeds, and every `skillSlug` is a real skill slug.
  - `test_always_on_values`:
    - `TEST_BONUSES["keen-senses"] == [{"skillSlug": "perception", "specialisations": None, "characteristic": None, "bonus": 20, "condition": None}]`
    - `silent-as-the-beasts-of-the-woods` gives silent-move 20 and concealment 10, both with condition None
    - `artistic` includes `{"skillSlug": "trade", "specialisations": ["Artist"], ..., "bonus": 20, "condition": None}`
  - `test_conditional_values`:
    - `rover` gives concealment and silent-move +10, condition `"rural"`
    - `night-goblins` == `[{"skillSlug": None, "specialisations": None, "characteristic": "WS", "bonus": 5, "condition": "vs Dwarfs"}]`
    - `frenzy` has four characteristic rows: S +10, WP +10, WS −10, Int −10, all with condition `"frenzied"`
  - `test_exactly_one_target`: every row sets exactly one of `skillSlug` and `characteristic`.
  - In `test_seed_schemas.py`, add `"testBonuses": []` to the talent and special_rule fixtures. Add one schema test that a row with both `skillSlug` and `characteristic` set fails.
- [x] **Step 2:** `py -m pytest tools/ingest/tests/test_test_bonuses.py -q`. Expected: FAIL (module missing).
- [x] **Step 3:** Write `test_bonuses.py` with every row of the spec's three tables, values and condition labels copied verbatim.
  - Dwarfcraft's `specialisations` are `["Armourer","Brewer","Gem Cutter","Gunsmith","Miner","Smith","Stoneworker","Weaponsmith"]`.
  - Mimic's are `["Actor","Clown","Comedian","Jester","Storyteller"]`.
  - Of Shifting Aspect has two rows: T +20 `"Ash aspect"` and S +20 `"Oak aspect"`.
  - Excellent Vision has Perception +10 `"sight"` (conditional) and Lip Reading +10 (always-on).
  - Super-numerate has Gamble/Navigation +10 (always-on) and Perception +20 `"estimation"`.
  - Schemer has Charm +10 `"intrigue"` and WP +10 `"resisting Charm"`.

  Emit `testBonuses` on both families. In the schemas, `testBonuses` is a required array. Each item has required keys and `additionalProperties: false`:
  - `oneOf`: `skillSlug` is a string and `characteristic` is null, or the other way round.
  - `characteristic` enum: `WS BS S T Ag Int WP Fel`.
  - `bonus`: a non-zero integer.
  - `condition`: string or null.
- [x] **Step 4:** `py -m pytest tools/ingest -q`, then `py -m pytest tools/contracts -q`. Expected: PASS once the seeds are regenerated with `py tools/ingest/ingest.py` and `py tools/ingest/ingest.py --check` exits 0.
- [x] **Step 5: Commit** `feat(ingest): authored talent and special-rule test bonuses`.

### Task 2: rules.sqlite TestBonus table

**Files:** Modify `tools/build-rulesdb/schema.py`, `tools/build-rulesdb/loader.py` (talent and special_rule loaders), `tools/build-rulesdb/tests/conftest.py`. Test: `tools/build-rulesdb/tests/test_build.py`.

**Interfaces:**
- Produces the table `TestBonus(Id INTEGER PK, TalentId INTEGER NULL REFERENCES Talent(Id), SpecialRuleId INTEGER NULL REFERENCES SpecialRule(Id), SkillId INTEGER NULL REFERENCES Skill(Id), Specialisations TEXT NULL /* JSON array */, Characteristic TEXT NULL, Bonus INTEGER NOT NULL, Condition TEXT NULL)`.
- A CHECK constraint enforces exactly one owner and exactly one target.
- `skillSlug` resolves through the existing `resolve(ids, "skill", …)`. A miss is a build error naming the owner row.

- [x] **Step 1:** Failing test `test_test_bonuses_are_loaded`. Give the conftest talent row `testBonuses: [{skillSlug: <a fixture skill slug>, specialisations: None, characteristic: None, bonus: 20, condition: None}]` and the special rule row one characteristic bonus. Assert the rows are present in `TestBonus` with the right owner ids. Add `"testBonuses": []` to every other fixture talent and special_rule row.
- [x] **Step 2:** `py -m pytest tools/build-rulesdb/tests -q`. Expected: FAIL.
- [x] **Step 3:** Add the DDL and inserts.
- [x] **Step 4:** Same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(build-rulesdb): TestBonus table`.

### Task 3: TestTotals in WFRP.Rules

**Files:** Create `src/WFRP.Rules/Derived/TestTotals.cs`. Test: `tests/WFRP.Rules.Tests/TestTotalsTests.cs`.

**Interfaces:**
- Produces:

```csharp
namespace WFRP.Rules.Derived;
public sealed record TestBonus(string? SkillSlug, IReadOnlyList<string>? Specialisations, string? Characteristic, int Bonus, string? Condition);
public sealed record BonusSource(string Slug, IReadOnlyList<TestBonus> Bonuses);
public sealed record SkillDef(string Slug, string Name, string Characteristic, bool IsBasic);
public sealed record HeldSkill(string Slug, string? Specialisation, int Mastery);
public sealed record SkillTotal(int Bonus, int? Total);
/// Skill is the display name ("Speak Language (Reikspiel)"); null on a characteristic line.
public sealed record TestLine(string? Skill, string Characteristic, bool Halved, int Bonus, int Total, string? Condition);
public sealed record TestTotalsResult(IReadOnlyList<SkillTotal> Skills, IReadOnlyDictionary<string, IReadOnlyList<TestLine>> Lines);
public static class TestTotals
{
    /// Skills[i] matches skills[i]. Lines is keyed by BonusSource.Slug, with an entry only for a source that has a line.
    public static TestTotalsResult Compute(
        IReadOnlyDictionary<string, int?> characteristics, IReadOnlyList<HeldSkill> skills,
        IReadOnlyList<BonusSource> sources, IReadOnlyDictionary<string, SkillDef> catalog);
}
```

- Rules:
  - A bonus matches a held skill when `SkillSlug` is equal and `Specialisations` is null or contains the held specialisation (ordinal, ignoring case).
  - Sources are de-duplicated by `Slug`.
  - Always-on bonus (`Condition` null) that matches held skills: added to each one's `Bonus`.
  - Always-on bonus that matches no held skill: a line in its source.
  - Conditional skill bonus: one line per matching held skill, with `Bonus` = that skill's always-on bonus + the conditional bonus.
  - Conditional skill bonus with no matching held skill: one line as for a missing skill.
  - Missing skill: basic gives a halved line (`Bonus` = this bonus alone); advanced gives no line.
  - Characteristic bonus: a line on the raw characteristic (`Halved` false). A null characteristic gives no line.
  - A held skill's `Total` = characteristic + `Bonus`, or null.

- [x] **Step 1: Failing tests.** Characteristics are `{WS:27, S:41, Ag:37, Int:30, Fel:25, WP:null}`. The catalog holds the needed real skills, with names, characteristics and types copied from `data/seed/skill.seed.json`.
  - `Bestigor_FoldsAlwaysOnBonusesIntoSkills`:
    - Skills: intimidate m10, silent-move m0, concealment m0.
    - Sources: menacing (intimidate +10, torture +10) and silent-as-the-beasts-of-the-woods (silent-move +20, concealment +10).
    - Skills = `[(20, 61), (20, 57), (10, 47)]`.
    - No line for menacing, because Torture is advanced and not held.
  - `ConditionalSkillBonus_StacksOnTheAlwaysOnTotal_InTheSourcesEntry`: the same plus rover (concealment and silent-move +10 `"rural"`). Rover's lines are `[("Concealment","Ag",false,20,57,"rural"), ("Silent Move","Ag",false,30,67,"rural")]`.
  - `AlwaysOnBonus_ForAMissingBasicSkill_IsAHalvedLine`: keen-senses with no Perception held gives `[("Perception","Int",true,20,35,null)]`.
  - `MissingAdvancedSkill_HasNoLine`: aethyric-attunement (channelling +10) with nothing held has no `Lines` entry.
  - `CharacteristicBonus_AndPenalty`:
    - night-goblins WS +5 `"vs Dwarfs"` gives `(null,"WS",false,5,32,"vs Dwarfs")`.
    - frenzy WS −10 `"frenzied"` gives `(null,"WS",false,-10,17,"frenzied")`.
  - `NullCharacteristic_NoLine_NullTotal`: stout-hearted WP +10 has no line. A held skill on WP has `Total` null.
  - `SpecialisedSkills_EachGetTheBonus`: speak-language (Reikspiel) m0 and (Dark Tongue) m10, with linguistics and seasoned-traveller (both speak-language +10). Totals are `(20, 50)` and `(30, 60)`.
  - `SpecialisationScopedBonus_OnlyMatchingSpecialisation`: artistic trade ["Artist"] +20. Trade (Artist) gets 20 and Trade (Smith) gets 0.
  - `DuplicateSource_CountsOnce`: menacing passed twice still gives intimidate a bonus of 20.
- [x] **Step 2:** `dotnet test tests/WFRP.Rules.Tests --filter TestTotalsTests`. Expected: build FAIL.
- [x] **Step 3:** Implement `Compute`. Reuse `Math.Ceiling(v / 2.0)`, the same as `SkillTest.cs:54`.
- [x] **Step 4:** Same command. Expected: PASS. Then run the full `dotnet test tests/WFRP.Rules.Tests`.
- [x] **Step 5: Commit** `feat(rules): TestTotals — skill totals and conditional test lines`.

### Task 4: Bestiary API

**Files:**
- Modify: `src/WFRP.Api/Data/Rules/Entities/Core.cs` (new `TestBonus` entity; `Talent.TestBonuses`, `SpecialRule.TestBonuses`), `src/WFRP.Api/Data/Rules/RulesDbContext.cs` (DbSet, relationships)
- Modify: `src/WFRP.Api/Filtering/RulesEnrichment.cs`, `src/WFRP.Api/Endpoints/Rules/Dtos/StatBlockDtos.cs`
- Create: `src/WFRP.Api/Filtering/TestTotalsInput.cs`
- Test: `tests/WFRP.Api.Tests/Rules/StatBlocksTests.cs`, `tests/WFRP.Api.Tests/Rules/EnrichmentTests.cs`

**Interfaces:**
- Consumes: Task 3's `TestTotals.Compute`, Task 2's table.
- Produces:
  - `TestLineDto(string? Skill, string Characteristic, bool Halved, int Bonus, int Total, string? Condition)`.
  - `StatBlockSkillDto` gains `int Bonus`. Its `EffectiveValue` becomes the total.
  - `StatBlockTalentDto` and `SpecialRuleDto` gain `IReadOnlyList<TestLineDto> Lines` (empty when none).
  - `TestTotalsInput` holds `static BonusSource FromTalent(Talent t)`, `FromSpecialRule(SpecialRule r)`, `Catalog(IEnumerable<Skill>)` and `Characteristics(...)`. Tasks 5 and 6 reuse it.

- [x] **Step 1: Failing tests:**
  - `GET /api/statblocks/bestigor`: Intimidate `bonus == 20`, `effectiveValue == 61`; Silent Move `bonus == 20`; Concealment `bonus == 10`.
  - Gor: the `rover` talent `lines` has two entries with condition `"rural"`.
  - The Night Goblin stat block (find its slug in the seed): the `night-goblins` special rule `lines[0]` is `{skill: null, characteristic: "WS", bonus: 5, condition: "vs Dwarfs"}`.
  - Update `SkillEffectiveValue_IsCharacteristicPlusMastery_FromTheCore` so it uses a skill with no bonus source.
- [x] **Step 2:** `dotnet build tests/WFRP.Api.Tests`, then the filtered tests. Expected: FAIL.
- [x] **Step 3:** Implement. The stat-block query includes `Talents.Talent.TestBonuses.Skill` and `SpecialRules.SpecialRule.TestBonuses.Skill`. Load the skill catalog once per request (`db.Skills.IgnoreQueryFilters()`). Remove the old `EffectiveValue` helper if nothing else uses it.
- [x] **Step 4:** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Rules"`. Expected: PASS.
- [x] **Step 5: Commit** `feat(api): stat-block skill totals and conditional test lines`.

### Task 5: Saved characters and Markdown export

**Files:** Modify `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs`, `src/WFRP.Api/Characters/SavedCharacterResolver.cs` (include TestBonuses + catalog), `src/WFRP.Api/Characters/CharacterMarkdownWriter.cs`. Test: the existing projection, statblock and markdown tests under `tests/WFRP.Api.Tests/Characters`.

**Interfaces:**
- `CharacterSkillDto` gains `int Bonus`, and its `EffectiveValue` is the total.
- `CharacterTalentDto` gains `IReadOnlyList<TestLineDto> Lines`.
- Markdown skill text is `S + 20% = **61%**`, or `Ag = **37%**` when the bonus is 0. Each talent entry ends with its lines, one per line:
  - `Concealment (rural): Ag + 20% = **57%**`
  - `WS (vs Dwarfs) + 5% = **32%**`
  - `½ Int + 20% = **35%**` for a halved line, prefixed `Perception: `

- [x] **Step 1: Failing tests:**
  - A saved character with Keen Senses and Perception m0 at Int 31 gives Perception bonus 20, total 51.
  - The same character with the talent's book disabled in settings still gives a bonus of 20.
  - The Markdown export contains `Int + 20% = **51%**`.
  - A Rover character with no Concealment and Ag 35 gives the line `Concealment (rural): ½ Ag + 10% = **28%**`.
- [x] **Step 2:** Run the character tests. Expected: FAIL.
- [x] **Step 3:** Implement through `TestTotalsInput` + `TestTotals.Compute`. The Markdown formatter is a private helper whose shape matches the web formatter in Task 7.
- [x] **Step 4:** Same tests PASS.
- [x] **Step 5: Commit** `feat(api): character skill totals and Markdown export`.

### Task 6: Character and NPC drafts

**Files:** Modify `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs` (~439, ~575-586), `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (DTOs 31-52, ~882, `EnrichSkillsAsync` ~1076). Test: the existing generation endpoint tests under `tests/WFRP.Api.Tests/Characters` and `tests/WFRP.Api.Tests/Npcs`.

**Interfaces:**
- `NpcSkillDto` gains `int Bonus = 0`, and its `EffectiveValue` is the total.
- `NpcTalentDto` gains `IReadOnlyList<TestLineDto>? Lines = null`.
- `NpcChoiceGroupDto` gains `int? ChosenBonus = null`, and `ChosenEffectiveValue` includes it.
- Bonus sources are the draft's racial talents plus the chosen options of resolved talent groups. Unresolved groups add nothing.
- Held skills are the racial skills plus the chosen options of resolved skill groups.

- [x] **Step 1: Failing tests:**
  - An NPC draft whose resolved talent group picks Keen Senses, with Perception held, gives that skill `bonus == 20`.
  - With the same group unresolved, `bonus == 0`.
  - A Character draft carries the same `bonus` on `ChosenBonus` for a chosen Perception.
- [x] **Step 2:** FAIL.
- [x] **Step 3:** Replace both `EnrichSkillsAsync` bodies and the `ChosenEffectiveValue` computations with one call to `TestTotals.Compute` per draft response.
- [x] **Step 4:** PASS. Then run the full `dotnet test` (about 14 min) and record the counts.
- [x] **Step 5: Commit** `feat(api): draft skill totals include talent bonuses`.

### Task 7: Web display

**Files:**
- Create: `src/WFRP.Web/src/features/stat-block/TestExpression.tsx`
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (stat-block skill/talent/specialRule, character skill/talent, npc skill/talent/choice group)
- Modify: `src/WFRP.Web/src/features/stat-block/types.ts` (`EnrichedSkill.bonus?: number`; `lines?: TestLine[]` on talent and special rule)
- Modify: the adapters (`bestiary/StatBlockAdapter.ts`, `character-builder/characterStatBlockAdapter.ts`, `characterDraftAdapter.ts`, `npc-maker/npcDraftAdapter.ts`)
- Modify: `stat-block/StatBlock.tsx` (skill meta → expression; talent and special-rule panels list their lines)
- Modify: `DESIGN.md`
- Test: `src/WFRP.Web/src/features/stat-block/TestExpression.test.tsx` (new), `StatBlock.test.tsx`

**Interfaces:**
- `TestExpression({ characteristic, halved, bonus, total }: { characteristic: string; halved?: boolean; bonus: number; total: number })`. It renders `[½ ]Char[ + N% | − N%] = <strong>T%</strong>` and drops the bonus part when it is 0.
- `TestLineText({ line })`:
  - skill line: `Skill[ (condition)]: <TestExpression/>`
  - characteristic line: `Char[ (condition)][ ± N%] = <strong>T%</strong>`

- [x] **Step 1: Failing tests:**
  - `TestExpression` with S, 20, 61 has textContent `S + 20% = 61%`, and `container.querySelector('strong')?.textContent === '61%'`.
  - Bonus 0 gives `Ag = 37%`.
  - −10 gives `WS − 10% = 17%`.
  - Halved gives `½ Int + 20% = 35%`.
  - `StatBlock`:
    - A skill with `bonus: 20, effectiveValue: 61, characteristic: 'S'` shows the expression with a `<strong>` holding `61%`.
    - A talent with lines shows `Concealment (rural): Ag + 20% = 57%`.
    - axe stays clean.
- [x] **Step 2:** `npx vitest run src/features/stat-block`. Expected: FAIL.
- [x] **Step 3:** Implement. Zod requires the new fields on the stat-block and character schemas, and they are optional (default 0 / `[]`) on the draft schemas.
  - A skill with no description shows the expression inline in brackets.
  - A talent or special rule with lines but no description still renders as a disclosure.
  - Update DESIGN.md's anatomy paragraph with the expression and the result lines.
- [x] **Step 4:** `npm test` in `src/WFRP.Web` (token lint + Vitest) and `npx tsc -b`. Expected: PASS.
- [x] **Step 5: Browser check.** Restart the API on a rebuilt `rules.sqlite` (`uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`). In Chrome:
  - `/bestiary/bestigor`: Intimidate's panel reads `S + 20% = 61%`, and the page HTML has `<strong>61%</strong>`.
  - Gor's Rover entry shows the two rural lines.
  - A Night Goblin's special rule shows `WS (vs Dwarfs) + 5% = …`.
- [x] **Step 6: Commit** `feat(web): skill totals and conditional test lines on every stat block`.

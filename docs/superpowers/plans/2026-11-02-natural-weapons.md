# Natural Weapons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bare body-part weapons on stat blocks (`Claws`, `Teeth`, `Horns`…) become their own weapon rows. They are never `hand-weapon` and can never parry. A printed `(SB-1 Damage)` becomes a per-creature damage override that the API, the bestiary display and combat all use.

**Architecture:** The change runs through every layer. Ingest adds natural and unarmed catalog rows plus a `damageFormula` override on each stat-block weapon reference. Seed schemas and `rules.sqlite` carry the new columns. EF entities expose them. `WFRP.Rules`' `Combatant.ForDuel` owns the parry and unarmed rules. API projections pass the effective damage through. The web needs only tests and docs, because a weapon with no note and no qualities already renders as a plain name.

**Tech Stack:** Python 3 ingest + pytest, JSON Schema contracts, sqlite build (`tools/build-rulesdb`), .NET 10 / EF Core / xUnit, React + Vitest.

**Spec:** `docs/superpowers/specs/2026-11-02-natural-weapons-design.md`

## Global Constraints

- Natural weapon damage `SB` unless printed otherwise; natural weapons **never parry**, with or without the Natural Weapons talent.
- Natural weapons are not unarmed: armour does not double.
- `Unarmed`/`Fists`: with the `natural-weapons` talent → the natural `fists` row; without it → the `unarmed` row (`SB-4`, armour doubles via the engine's null-formula path, cannot parry).
- No damage value may live in a `note`. An unparseable `(… Damage)` on a natural weapon raises `IngestError`.
- AD-1/AD-13: parry and unarmed logic lives in `WFRP.Rules`; entities/DTOs carry data; the client computes nothing.
- Seeds are generated. Change the parser, then run `py tools/ingest/ingest.py`; never hand-edit `data/seed/*.json`.
- `data/seed/stat_block.seed.json` currently has the user's uncommitted `"Chaose"` → `"Chaos"` fix. After regenerating, confirm it is still present. Never stage the user's other uncommitted files (`AGENTS.md`, `CLAUDE.md`, `Sources/Bestiary Creature Descriptions.md`, `src/WFRP.Web/src/features/shared/SiteHeader.tsx`, `Feedback.md`, `2026-10-29_Feedback.md`). Stage by explicit path only.
- Slaughter Margin gate (≥80% within one step) must pass. If it doesn't, stop and report the misses; do not tune.

## Review Focus

1. **A creature carrying the same natural weapon twice with different overrides.** Not in the corpus. `CombatantResolver`'s `DistinctBy(slug)` keeps the first. Acceptable, and no test.
2. **`Horn` (Unicorn) vs `Horns`.** Both must be natural, and both stay distinct rows. Covered by the Task 1 test.
3. **A stat block whose only weapon is `Unarmed`** (Small Prey Animal, Small Raptors). It must duel as unarmed (SB-4, no parry) and must not show "Unarmed" twice in the encounter roll panel. Covered by Tasks 4 and 5.
4. **`Lance (if mounted)` and `Hand Weapon (Club)`.** Non-natural notes must stay notes, with `damageFormula: null`. Covered by the Task 2 test.
5. **Leading counts on natural weapons** (`2 Claws`, if ever printed). The quantity must still be stripped before resolving. Covered by the Task 2 test.

---

### Task 1: Natural and unarmed weapon catalog rows

**Files:**
- Modify: `tools/ingest/parsers/equipment.py` (`build_weapons` rows, `build_hand_authored_weapons`)
- Modify: `data/schema/weapon.seed.schema.json`
- Test: `tools/ingest/tests/test_equipment.py`, `tools/contracts/test_seed_schemas.py`

**Interfaces:**
- Produces: every weapon seed row gains `"natural": bool` and `"unarmed": bool` (both required). New rows from `build_hand_authored_weapons`, all `_unpriced` shape, `sourceBook: "OWB"`, `damageFormula: "SB"`, `natural: True`: `Claws`, `Teeth`, `Fangs`, `Horns`, `Huge Horns`, `Hooves`, `Beak`, `Tusks`, `Mandibles`, `Wings`, `Tail`, `Fists`, `Mighty Fists`, `Decaying Limbs`, `Various Natural Weapons`, `Pincer Hand`. The existing `Horn` gets `natural: True`. A new `Unarmed` row: `damageFormula: "SB-4"`, `natural: False`, `unarmed: True`. Slugs come from the registry, as `slugify(name)`.
- Exposes `NATURAL_WEAPON_NAMES: tuple[str, ...]` (the 16 names above, plus `Horn`) from `equipment.py`. Task 2 reuses it.

- [ ] **Step 1: Write failing tests** in `test_equipment.py`:
  - `test_hand_authored_natural_weapons_are_sb_unpriced_and_natural`: for each name in `equipment.NATURAL_WEAPON_NAMES`, the row exists with `damageFormula == "SB"`, `natural is True`, `unarmed is False`, `cost is None`.
  - `test_unarmed_row_is_sb_minus_4_and_flagged`: the `Unarmed` row has `damageFormula == "SB-4"`, `unarmed is True`, `natural is False`.
  - `test_catalog_weapons_are_neither_natural_nor_unarmed`: `hand-weapon` has `natural is False` and `unarmed is False`.
  - Update `test_hand_authored_weapons_yields_five_owb_rows` to the new count (5 + 16 + 1 = 22).
- [ ] **Step 2:** Run `py -m pytest tools/ingest/tests/test_equipment.py -q`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `build_weapons` rows get `"natural": False, "unarmed": False`. `_unpriced(name, damage_formula, natural=False, unarmed=False)`. Update the docstring: natural rows are body parts per the 2026-11-02 ruling, reversing DW-22.
- [ ] **Step 4:** In `weapon.seed.schema.json`, add `natural` and `unarmed` (`"type": "boolean"`, required, each with a description quoting the parry rule). Update `tools/contracts/test_seed_schemas.py`'s `row_of("weapon")` fixtures (lines ~134, ~151, ~925) and the required-field list (~1141) to include both.
- [ ] **Step 5:** Run `py -m pytest tools/ingest/tests/test_equipment.py tools/contracts -q`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(ingest): natural and unarmed weapon catalog rows`, staging only the files above.

### Task 2: Stat-block weapon references resolve natural weapons, with a damage override

**Files:**
- Modify: `tools/ingest/parsers/stat_block.py` (`_NATURAL_WEAPON_FLAVOURS` comment, `build_weapon`, `build_weapons`, `build()`)
- Modify: `data/schema/stat_block.seed.schema.json` (`weapon` def)
- Modify (regenerated): `data/seed/*.seed.json`, `data/slugs/registry.json`
- Test: `tools/ingest/tests/test_stat_block.py`, `tools/contracts/test_seed_schemas.py`

**Interfaces:**
- Consumes: Task 1's catalog slugs.
- Produces: `build_weapon(text: str, has_natural_weapons: bool = False) -> dict` and `build_weapons(text: str, has_natural_weapons: bool = False) -> list[list[dict]]`. Every reference is `{"weaponSlug", "quantity", "note", "damageFormula"}`, where `damageFormula: str | None` is the per-creature override.

- [ ] **Step 1: Rewrite the DW-22 tests** (lines ~374-395) as failing tests:
  - `build_weapon("Claws") == {"weaponSlug": "claws", "quantity": None, "note": None, "damageFormula": None}`
  - `build_weapon("Horns (SB-1 Damage)") == {"weaponSlug": "horns", ..., "note": None, "damageFormula": "SB-1"}`, and `"Horns (SB Damage)"` → `"SB"`
  - `build_weapon("Unarmed")["weaponSlug"] == "unarmed"`; `build_weapon("Fists")["weaponSlug"] == "unarmed"`; `build_weapon("Fists", has_natural_weapons=True)["weaponSlug"] == "fists"`
  - `build_weapon("Mighty Fists")["weaponSlug"] == "mighty-fists"`
  - `build_weapon("2 Claws") == {"weaponSlug": "claws", "quantity": 2, "note": None, "damageFormula": None}`
  - `build_weapon("Lance (if mounted)") == {"weaponSlug": "lance", "quantity": None, "note": "if mounted", "damageFormula": None}`
  - `build_weapon("Hand Weapon (Club)")["note"] == "Club"` and its `damageFormula is None`
  - `pytest.raises(IngestError)` for `build_weapon("Claws (sharp)")`
  - Keep `test_wight_blade_is_excluded_from_natural_weapon_folding` (add the `damageFormula: None` key).
  - Add `"damageFormula": None` to every other `build_weapon` expectation in the file.
- [ ] **Step 2:** Run `py -m pytest tools/ingest/tests/test_stat_block.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Natural slugs come from `{slugify(n) for n in equipment.NATURAL_WEAPON_NAMES}`, replacing the hard-coded set. Drop `unarmed` from it.
  - A natural slug's parenthetical must match `^(SB(?:[+-]\d+)?|\d+) Damage$`. The match becomes `damageFormula`; anything else raises `IngestError`.
  - `fists` and `unarmed` map to `"fists" if has_natural_weapons else "unarmed"`.
  - In `build()`, compute `has_natural_weapons = any(o.get("talentSlug") == "natural-weapons" for g in talents for o in g)` before `build_weapons(rec["weapons_raw"], has_natural_weapons)`.
  - Rewrite the DW-22 comment to state the reversal.
- [ ] **Step 4:** In `stat_block.seed.schema.json`'s weapon def, add `damageFormula`: `["string","null"]`, required, with the same pattern as `weapon.seed.schema.json`'s `damageFormula`. Description: "the creature's own printed damage, overriding the catalog row's". Update the `stat_block` fixtures in `test_seed_schemas.py` (~375, 411, 443, 474, 1588) with `"damageFormula": None`. Change the fixture at ~376 to `{"weaponSlug": "horns", "quantity": None, "note": None, "damageFormula": "SB"}`.
- [ ] **Step 5:** Run `py -m pytest tools/ingest tools/contracts -q`. Expected: PASS.
- [ ] **Step 6: Regenerate.** Run `py tools/ingest/ingest.py`, then `py tools/ingest/ingest.py --check`. Expected: exit 0.
- [ ] **Step 7: Verify the seed.**
  - `git diff --stat data/` touches only `weapon.seed.json`, `stat_block.seed.json` and `registry.json`.
  - `grep -c '"weaponSlug": "hand-weapon"' data/seed/stat_block.seed.json` drops by ~68, the former natural-weapon count.
  - `grep -n Chaose data/seed/stat_block.seed.json` returns nothing.
  - Five `"damageFormula": "SB` overrides are present.
- [ ] **Step 8: Commit** `feat(ingest): natural weapons are their own weapons; per-creature damage override`. Stage the parser, schema, tests, `data/seed/weapon.seed.json`, `data/seed/stat_block.seed.json` and `data/slugs/registry.json`. The stat-block seed also carries the user's "Chaos" fix; say so in the commit body.

### Task 3: rules.sqlite columns

**Files:**
- Modify: `tools/build-rulesdb/schema.py` (`Weapon`, `StatBlockWeapon` tables), `tools/build-rulesdb/loader.py` (~243-255, ~752-754)
- Test: `tools/build-rulesdb/tests/test_build.py`

**Interfaces:**
- Produces: `Weapon.Natural INTEGER NOT NULL`, `Weapon.Unarmed INTEGER NOT NULL`, `StatBlockWeapon.DamageFormula TEXT` (nullable).

- [ ] **Step 1: Failing test** `test_natural_flags_and_weapon_override_are_loaded`: build from the conftest seed with one natural weapon row and one stat-block ref carrying `damageFormula: "SB-1"`. Assert `SELECT Natural, Unarmed FROM Weapon WHERE Slug='horns'` == `(1, 0)`, and `SELECT DamageFormula FROM StatBlockWeapon` contains `'SB-1'`. Add `natural`/`unarmed`/`damageFormula` to the conftest fixtures.
- [ ] **Step 2:** Run `py -m pytest tools/build-rulesdb/tests -q`. Expected: FAIL.
- [ ] **Step 3:** Add the columns and inserts.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(build-rulesdb): store natural/unarmed flags and stat-block damage override`.

### Task 4: Duel rules — natural weapons never parry, unarmed is unarmed

**Files:**
- Modify: `src/WFRP.Rules/Simulation/DuelSimulator.cs` (`Combatant.ForDuel`)
- Test: `tests/WFRP.Rules.Tests/DuelCombatantTests.cs`

**Interfaces:**
- Produces: `ForDuel(..., IEnumerable<(string Class, string? DamageFormula, bool Natural)> weapons, ...)`. A null `DamageFormula` means unarmed: it is ignored for both attack choice and parry. `CanParry` = any `Class == "Melee"` with non-null formula and `!Natural`. Attack = best-damage melee among non-null formulas (natural included); none → null (unarmed).

- [ ] **Step 1:** Update the two existing tests to the 3-tuple (`Natural: false`). Add:
  - `ForDuel_NaturalWeapon_AttacksButCannotParry`: weapons `[("Melee","SB",true)]` → `DamageFormula == "SB"`, `CanParry` false.
  - `ForDuel_NaturalPlusHandWeapon_ParriesWithTheHandWeapon`: `[("Melee","SB-1",true),("Melee","SB",false)]` → `CanParry` true.
  - `ForDuel_UnarmedRowOnly_IsUnarmed_NoParry`: `[("Melee",null,false)]` → `DamageFormula` null, `CanParry` false.
- [ ] **Step 2:** Run `dotnet test tests/WFRP.Rules.Tests --filter DuelCombatantTests`. Expected: build/test FAIL.
- [ ] **Step 3:** Implement the signature. Update the XML doc: parry iff a non-natural melee weapon is carried.
- [ ] **Step 4:** Run the same command. Expected: PASS. Callers in Api/MarginBake won't compile until Task 5; build only `WFRP.Rules.Tests` here.
- [ ] **Step 5: Commit** `feat(rules): natural weapons cannot parry; null-formula weapon is unarmed`.

### Task 5: API and bake — effective damage and new flags end to end

**Files:**
- Modify: `src/WFRP.Api/Data/Rules/Entities/Equipment.cs` (`Weapon.Natural`, `Weapon.Unarmed`), `src/WFRP.Api/Data/Rules/Entities/StatBlocks.cs` (`StatBlockWeapon.DamageFormula` string?)
- Modify: `src/WFRP.Api/Filtering/RulesEnrichment.cs:110-113` (DTO `DamageFormula` = `x.DamageFormula ?? x.Weapon.DamageFormula`)
- Modify: `src/WFRP.Api/Combat/CombatantResolver.cs` (`CombatWeapon` gains `bool Natural = false`; the stat-block branch selects `StatBlockWeapon`s, skips `Weapon.Unarmed`, uses the effective formula and `Weapon.Natural`)
- Modify: `src/WFRP.Api/Endpoints/Simulation/SlaughterMarginEndpoints.cs:65,73`, `tools/build-rulesdb/MarginBake/MarginBaker.cs:167` — pass `(Class, Unarmed ? null : (DamageFormula ?? Weapon.DamageFormula), Natural)`. Characters pass `(w.Class, w.DamageFormula, false)`.
- Test: `tests/WFRP.Api.Tests` — stat-block detail endpoint test, CombatantResolver/roll test, `MarginBakeTests`

**Interfaces:**
- Consumes: Task 3's columns; Task 4's `ForDuel` tuple.
- Produces: `StatBlockWeaponDto.DamageFormula` is the effective damage; the DTO shape is unchanged.

- [ ] **Step 1: Rebuild rules.sqlite.** Run `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`. Expected: exit 0 and a printed bake report. **If the calibration gate fails, stop and report the `Misses:` line to the user.**
- [ ] **Step 2: Failing API tests.**
  - `GET /api/statblocks/bestigor` returns a `horns` weapon with `damageFormula == "SB"`; a creature with `Horns (SB-1 Damage)` returns `"SB-1"`.
  - `GET /api/statblocks/bandit` still returns `hand-weapon` with `note == "Sword"`.
  - Rolling an attack for a stat block whose only weapon is `unarmed` with no `weaponSlug` succeeds as Unarmed; `weaponSlug: "unarmed"` is refused with `weapon_not_carried`.
  - MarginBake test: a claws-only creature's `ForDuel` projection has `CanParry == false`.
  - Put each test next to the existing tests for the same endpoint.
- [ ] **Step 3:** Run `dotnet test tests/WFRP.Api.Tests`. Expected: FAIL.
- [ ] **Step 4:** Implement the entity, enrichment, resolver and caller changes above.
- [ ] **Step 5:** Run `dotnet test`. Expected: all Rules + API tests PASS.
- [ ] **Step 6: Commit** `feat(api): stat-block weapons carry effective damage and natural/unarmed flags into combat`. Include `rules.sqlite` only if the repo already tracks it (`git ls-files | grep rules.sqlite`).

### Task 6: Web check and documentation

**Files:**
- Test: `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.test.ts`
- Modify: `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md` (stat-block **Weapons** paragraph), `docs/implementation-artifacts/deferred-work.md` (DW-22 entry)

- [ ] **Step 1: Add test** `natural weapon reads as its own plain name with the creature's damage`: a `horns` DTO (`name: 'Horns'`, `damageFormula: 'SB-1'`, `note: null`, `qualities: []`) gives `name === 'Horns'`, `damage === 'SB-1'` and `description` undefined. Run `npx vitest run src/features/bestiary` from `src/WFRP.Web`. Expected: PASS with no code change. If it fails, fix the adapter, not the test.
- [ ] **Step 2: Docs.**
  - In DESIGN.md's Weapons paragraph, add: "A bare body part (`Claws`, `Horns`) is a natural weapon in its own right, never `Hand Weapon (…)`; a creature's printed damage (`Horns (SB-1 Damage)`) replaces the catalog damage for that creature."
  - In `deferred-work.md` DW-22, append a dated line: "2026-11-02: reversed — natural weapons are their own rows (`docs/superpowers/specs/2026-11-02-natural-weapons-design.md`)."
- [ ] **Step 3: Browser check.** With the API restarted on the new `rules.sqlite`, open `/bestiary/bestigor`. It should read `Horns (Dmg 1d10+SB)`. A creature with SB-1 horns should read `Horns (Dmg 1d10+SB-1)`. Bandit is unchanged.
- [ ] **Step 4: Commit** `docs: natural weapons in the stat-block design; DW-22 reversed`.

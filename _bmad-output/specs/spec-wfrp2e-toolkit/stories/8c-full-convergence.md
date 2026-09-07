---
title: 'Story 8c — Full convergence (DW-23 through DW-28, DEF-8 through DEF-10)'
type: 'fix'
created: '2026-09-07'
status: 'ready'
baseline_commit: '19dd1611775808d5bf1b7fe6a2f935b290ae150c'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/8b-cross-reference-fix-pass.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 8b's fix pass brought `build-rulesdb` from 297 unresolved references to 30 — every one newly logged (`DW-23`–`DW-28`, `DEF-8`–`DEF-10`), none swept under the rug. This story closes all 30. **Goal, unchanged from 8b's own: `build-rulesdb` exits 0 against the real corpus.**

**Four more schema changes, decided with the human, already made and verified as valid JSON before this spec was written:**

1. **`stat_block.skills` gains the same choice-group shape** `weapons`/`talents` already got in 8b (`DW-28`) — `Ride or Swim` becomes a real two-option group instead of a permanently-unresolvable flat entry.
2. **`stat_block`'s `weapon` link gains a nullable `quantity`** (`DW-25`) — `2 Javelins` → `{weaponSlug: "javelin", note: null, quantity: 2}`, mirroring `career.trappingOption.quantity`'s existing null-is-not-1 rule.
3. **`weapon`'s `encumbrance` and `availability` become nullable** (`DEF-8`/`DEF-9`, extended to `Choppa` per this story's own scoping read) — null means "not commercially available at all" (racial equipment, a unique named magic weapon), a different null from "the book prints a dash," which does not occur for these two fields anywhere else in the corpus. `cost` was already nullable.
4. **`career`/`creature_career` talent choices gain a third shape, `explicitChoiceOfN`** (`{chooseN, from: [specific talent slugs]}`) — `Entertainer`'s `Choice of any two: (Contortionist, ..., Wrestling)` names a count *and* an explicit list of real talents, genuinely distinct from both a normal "pick one" group and `wildcardTalent`'s open-ended family.

**Three findings from re-reading the source while scoping this story, not previously in any DW/DEF entry:**

- **`Entertainer`'s *skill* choice (`plus choice of one: (Animal Training, Blather, ...)`) needs no schema change at all** — "choice of **one**" from 8 named skills is exactly what an ordinary choice group already means. The original bogus `plus-choice-of-one` slug was a text-parsing failure (the intro phrase `plus choice of one:` was never stripped before the parenthetical list), not a missing shape. Only the *talent* line (`choice of any **two**`) is genuinely new.
- **`Warplock Jezzail`/`Warplock Pistol` have complete, unambiguous derivation text**: *"Treat the Warplock Jezzail as a Hochland Long Rifle with Damage 5. Treat the Warplock Pistol as a Pistol with Damage 5 and Range 10/20"* (`Bestiary Creature Descriptions.md:1618`) — author both as real `weapon` rows, copying every other stat from the named base row, overriding only what the text names.
- **`Throwing Stars` and `Knuckle-dusters` are naming variants of existing catalog rows, not new weapons** — no separate mechanical text exists for either; they resolve to `Throwing Dagger/Star` and `Gauntlet/Knuckle-duster` respectively. Fix as alias recognition in `stat_block.py`'s weapon-name normalisation, not as new `weapon` rows.

## Boundaries & Constraints

**Always:**
- **`Choppa` becomes a real `weapon` row**: `class: "Melee"`, `damageFormula: "SB"` (the steady-state value *"SB damage thereafter"* — the first-round `SB+1` bonus and the non-Orc `Slow`-quality penalty are both already fully captured in the deduplicated `special_rule` text the `*Choppas:*` cross-reference resolves to; the weapon row itself does not need to re-encode round-dependent or wielder-dependent logic no other weapon row encodes either), `cost: null`, `encumbrance: null`, `availability: null`, `groupName: "Ordinary"`, `qualities: []`, `sourceBook: "OWB"`.
- **`Warplock Jezzail` and `Warplock Pistol` become real `weapon` rows**, each copying its named base row's `class`/`cost`/`encumbrance`/`groupName`/`reload`/`twoHanded`/`qualities`/`availability`, overriding only what the text names (`Warplock Jezzail`: `damageFormula: "5"`, base `Hochland Long Rifle`; `Warplock Pistol`: `damageFormula: "5"`, `range: "10/20"`, base `Pistol`). `sourceBook: "OWB"` (Clan Skryre content).
- **`Throwing Stars`/`Knuckle-dusters` resolve via alias, not new rows** — `stat_block.py`'s weapon-name normalisation recognises `Throwing Stars`/`Throwing Star` as `Throwing Dagger/Star` and `Knuckle-dusters` as `Gauntlet/Knuckle-duster`.
- **A bare `Spear` on a `stat_block`'s `Weapons:` line resolves to `spear-melee`** (`DW-27`) — every other bare weapon name on these lines names a wielded weapon, never a thrown one; a genuinely thrown weapon is always printed with a `Throwing`/`Javelin`-style name. Document this as the applied default directly in the parser, not just in this spec.
- **`Mummy`'s `Specialist Weapon Group (Flail, Great Weapon)` is corrected to `... Two-handed)`** (`DEF-10`) — a source typo (`Great Weapon` is a `weapon` row and an `Equipment.md` weapon-group label, never a `Specialist Weapon Group` variant; `Two-handed` is the real variant Great Weapons belong to), fixed in the parser's name-normalisation table, `Sources/` untouched, documented as an editorial correction the same way `Careers List Core.md`'s already-fixed typos are.
- **`stat_block.py`'s weapon-count parsing** (`2 Javelins`, `2 Throwing Axes`, `2 Hand Weapons`, `second Hand Weapon`, `2 Warplock Pistols`) strips a leading count into the new `quantity` field before resolving the base weapon name — `2 Throwing Axes`/`2 Javelins` needed *two* independent fixes layered (the count-strip, and the singular/plural catalog-name mismatch already fixed by earlier point-fixes or aliasing).
- **`career.py`'s talent-option builder recognises `Choice of any N: (A, B, C, ...)` and emits `{chooseN: N, from: [...]}`**, and separately recognises a bare `<intro phrase> choice of one: (A, B, ...)` on a *skill* line as an ordinary choice group (no wildcard, no `explicitChoiceOfN` — just strip the intro phrase, parse the parenthetical as a normal comma list).
- **`tools/build-rulesdb/schema.py`/`loader.py` updated for all four schema changes**: `StatBlockSkill` gains `GroupIndex`; `StatBlockWeapon` gains `GroupIndex` and a nullable `Quantity`; `Weapon.Encumbrance`/`Weapon.Availability` become nullable columns; `CareerTalentOption`/`CreatureCareerTalentOption` gain nullable `ChooseN` plus a `TalentOptionFrom` child table (one row per slug in an `explicitChoiceOfN`'s `from` list) — the `CHECK` constraint from 8b (exactly one of `TalentId`/wildcard-pair non-null) extends to exactly one of `TalentId`/wildcard-pair/`ChooseN` non-null.
- **Full re-run, and this time it must converge**: `ingest.py`, then `build-rulesdb/build.py` against the real corpus — **exit 0**, `rules.sqlite` written, zero unresolved references, zero count mismatches.
- **Every touched parser and `build-rulesdb` module keeps its existing tests green, gains new tests for every fix.**

**Ask First:** none outstanding — every decision this story needed was resolved with the human before it was written. If the real run surfaces anything genuinely new after all of the above, stop and report rather than guessing — but the expectation, unlike story 8b, is zero remainder this time.

**Never:** touching `Sources/` for the Mummy typo (fix in the parser, exactly like every prior corpus-typo fix this project has made); inventing further schema shapes beyond the four named here.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error Handling |
|---|---|---|---|
| Skill choice group | `Ride or Swim` | Two-option group | N/A |
| Weapon quantity | `2 Javelins` | `{weaponSlug: "javelin", quantity: 2, note: null}` | N/A |
| Unpriced racial weapon | `Choppa` | Real `weapon` row, `cost`/`encumbrance`/`availability` all `null` | N/A |
| Derived weapon stats | `Warplock Jezzail` | Real row, `damageFormula: "5"`, else = Hochland Long Rifle | N/A |
| Weapon alias | `Throwing Stars` | Resolves to `Throwing Dagger/Star`'s real slug | N/A |
| Bare Spear default | Gor's `Weapons:` line | `spear-melee` | N/A |
| Corrected typo | Mummy's talent list | `specialist-weapon-group-two-handed` | N/A |
| Entertainer skill choice (no schema change) | `plus choice of one: (...)` | Ordinary 8-option choice group | N/A |
| Entertainer talent choice (new shape) | `Choice of any two: (...)` | `{chooseN: 2, from: [10 real talent slugs]}` | N/A |
| Full pipeline | `ingest.py` then `build-rulesdb/build.py`, real corpus | **Exit 0**, `rules.sqlite` written | Any remaining failure is a new, unexpected finding |

</frozen-after-approval>

## Tasks & Acceptance

**Execution:**
- [x] `data/schema/stat_block.seed.schema.json` — `skills` choice groups, `weapon.quantity` — done, verified valid JSON
- [x] `data/schema/weapon.seed.schema.json` — nullable `encumbrance`/`availability` — done, verified valid JSON
- [x] `data/schema/career.seed.schema.json`, `creature_career.seed.schema.json` — `explicitChoiceOfN` — done, verified valid JSON
- [ ] `data/seed/weapon.seed.json` — `Choppa`, `Warplock Jezzail`, `Warplock Pistol` authored
- [ ] `parsers/stat_block.py` — skill choice groups, weapon quantity, Throwing Stars/Knuckle-dusters alias, bare-Spear default, Mummy typo fix
- [ ] `parsers/career.py` (shared by `creature_career.py`) — `explicitChoiceOfN` recognition, Entertainer's skill-line intro-phrase strip
- [ ] `tools/build-rulesdb/schema.py`, `loader.py` — DDL and load logic for all four schema changes
- [ ] Full re-run: `ingest.py`, `build-rulesdb/build.py` against the real corpus — **must exit 0**
- [ ] Tests for every fix; existing tests stay green
- [ ] `_bmad-output/implementation-artifacts/deferred-work.md` — mark `DW-23`–`28`, `DEF-8`–`10` resolved; log anything genuinely new found

**Acceptance Criteria:**
- Given the real corpus, when `build-rulesdb/build.py` runs, then it **exits 0** and writes `rules.sqlite`.
- Given the full suite, when run, then every prior story's tests stay green alongside this one's new ones.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` -- exit 0
- `uv run tools/ingest/ingest.py --check` -- `no diff`
- `uv run --with jsonschema --with referencing tools/contracts/validate_contracts.py` -- exit 0
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` -- **exit 0**, `rules.sqlite` written
- `uv run --with pytest --with jsonschema --with referencing pytest -q` -- every prior test plus this story's new ones, all pass

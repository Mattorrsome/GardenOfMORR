---
title: 'Story 30a — Permanent injuries: ingest and display'
type: 'feature'
created: '2026-10-13'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/22-insanity-fear-and-terror-and-permanent-injuries.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/24-character-export-markdown-and-pdf.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stories/26-roll-endpoints.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'f5762b5'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem (DW-12 remainder):** `permanent_injury` has no seed, and injuries a character holds are never shown. `Sources/Combat.md:303-311` prints `#### Permanent Effects` with five bullets (`**Lost Hand:**` … `**Lost Leg:**`). Everything downstream already exists: `data/schema/permanent_injury.seed.schema.json`, `PermanentInjury` in `tools/build-rulesdb/schema.py:348-355`, `load_permanent_injury` (`loader.py:645-658`), the `PermanentInjury` entity/DbSet (`Core.cs:77`, `RulesDbContext.cs:37`), `character.v2` `injuries[{injurySlug, location}]` (`character.v2.schema.json:428-457`) and AD-11 validation (`CharacterReferenceValidator.cs:59-60`). But no parser writes `data/seed/permanent_injury.seed.json`, the manifest expects `live: 0` (`data/manifest/manifest.json:69-71`), and `loader.py:818` keeps the family in `OPTIONAL_FAMILIES`. Net effect: **every** `PUT` of a character holding an injury is refused `reference_unresolved` — CAP-10's "injuries round-trip as slug references" (`SPEC.md:69`) is unreachable. `CharacterEndpointsTests.cs:577-581,638-639` says so in a comment. And once they resolve, nothing displays them: `CharacterStatBlockDto` (`CharacterStatBlockProjection.cs:37-46`), `CharacterMarkdownWriter` and `StatBlock.tsx` have no injury section (story 24 left it out, `.memlog.md:227`).

**Approach:** Add `tools/ingest/parsers/permanent_injury.py`, a `**Name:** text` bullet splitter modelled on `parsers/insanity.py`; wire it into `ingest.py` and the manifest (`WFRPCore` live 0 → 5); move `permanent_injury` and `critical_effect` to `REQUIRED_FAMILIES`; surface a character's injuries beside its insanities in the projection, the stat block, `export.md` and the print view.

## Boundaries & Constraints

**Always:**
- **Source text is the only authority.** Every name and description is the printed text (bold markup kept, the convention `insanity`/`spell`/`critical_effect` follow). Names are the book's term verbatim — `Lost Hand`, never an invented `Paralysis` or `Flightless`.
- **Injury slugs go through the slug registry** exactly as `insanity.build` does (`insanity.py`, `Ask`, `registry.json` append). `lost-hand` is the slug the contract tests already assume (`tools/contracts/test_user_documents.py:157,849`); no collision exists today (only `lost-heart` is near it in `data/slugs/registry.json:122`).
- **Only the five printed injuries are ingested (DECIDED, Matthew, 2026-10-13):** Lost Hand, Lost Arm, Lost Eye, Lost Foot, Lost Leg. Body #8 paralysis (`Combat.md:299`) and Wing #7/#8 flight loss (`Monster Optional Hit Location Tables.md:102-103`) get no rows; the GM records them in `notes`. Whether `character.v2`'s `Body`/`Wing` locations should go is a later `character.v3` question.
- **`Lost Arm` / `Lost Leg` resolve through a committed resolution map (DECIDED, Matthew, 2026-10-13).** `data/mappings/permanent_injury_resolutions.json` holds, per pointer row, the printed pointer string and the resolved description assembled **only from printed fragments**. The parser compares the pointer it reads from `Combat.md:308,311` against the map's; any drift is an `IngestError`. The stored `description` is never the bare pointer (`permanent_injury.seed.schema.json` row `description`).
  - **Lost Arm** = Lost Hand's text (`:307`) **without** its last sentence "A shield can still be strapped to the injured arm." + the rider "a shield cannot be strapped to the arm (there is none to strap it to)."
  - **Lost Leg** = Lost Foot's text (`:310`) **without** the parenthetical "(including Dodge)" + the rider "the character can no longer use the Dodge Skill." **(DECIDED, Matthew, 2026-10-13)** — mirrors Lost Arm: the rider overrides the base clause it contradicts, so the base clause goes.
- **Injury ↔ location pairing stays unvalidated (DECIDED, Matthew, 2026-10-13).** `{lost-eye, Arm}` is accepted; story 22's offer-only posture, the GM applies.
- **Injury display is in scope (DECIDED, Matthew, 2026-10-13), following the insanities pattern exactly:** `SavedCharacterResolver` loads `PermanentInjuries` (`IgnoreQueryFilters`, `SourceBook` included) into `ResolvedRules`; `CharacterStatBlockProjection` adds `CharacterInjuryDto(Slug, Name, Description, Location, DisabledBookCode)` and an `Injuries` list on `CharacterStatBlockDto` after `Insanities`; an unresolved slug degrades like every other (title-cased name, no description, logged). `CharacterMarkdownWriter` writes an `Injuries` section after `Insanities` (`Location: Arm` as the meta); `StatBlockData.injuries?` renders as an `Injuries` `LabelRow` after `Insanities`; the print view and `export.pdf` get it for free (same `StatBlock`, AD-12). Duplicate rows (both arms) display twice.
- **`critical_effect` and `permanent_injury` both move from `OPTIONAL_FAMILIES` to `REQUIRED_FAMILIES`** (`tools/build-rulesdb/loader.py:798-818`; `test_build.py:38-40,128-142`). `OPTIONAL_FAMILIES` ends empty.
- Verification commands (below) all pass; `ingest.py --check` reports no diff after the run.

**Never:**
- No per-injury mechanics in `WFRP.Rules` (BS −20%, Movement halved, no Dodge): story 22's Never applies — entities carry Slug/Name/Description only; applying the effect is the GM's.
- No injury rows for Body #8 or Wing #7/#8; no rows named from effect text.
- No injury/location pairing check.
- No change to `character.v2.schema.json`, no `character.v3`, no change to `IsPermanent` semantics (`data-model.md` §1.8, decided 2026-10-02).
- No edits to `Sources/`.
- No new endpoint (`/api/injuries` is not in `api-surface.md` §1).
- No stat-block spell work (story 30b).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Injury ingest | `Combat.md:303-311` | 5 rows `lost-hand`, `lost-arm`, `lost-eye`, `lost-foot`, `lost-leg`, `sourceBook: WFRPCore`, source order | missing heading / ≠5 bullets → `IngestError` naming the file |
| Lost Arm | pointer `:308` | Lost Hand's first two clauses + shield rider; no "can still be strapped" sentence | printed pointer drifts from the map → `IngestError` |
| Lost Leg | pointer `:311` | "Movement Characteristic permanently halved; -20% penalty on Skill and Characteristic Tests reliant on mobility" + Dodge rider; no "(including Dodge)" | printed pointer drifts from the map → `IngestError` |
| Intro line | `Combat.md:305` "Some Critical Effects are permanent…" | not a row | N/A |
| Unnamed injuries | Body #8, Wing #7/#8 | no rows | N/A |
| Manifest | `WFRPCore.permanent_injury.live` | 5 (OWB, NDM stay 0) | mismatch → `assert_counts` failure |
| Build | `permanent_injury.seed.json` or `critical_effect.seed.json` absent | build fails (both required) | `required seed file missing` |
| Character PUT | `injuries:[{injurySlug:"lost-hand", location:"Arm"}]` | 200, persisted | N/A |
| Character PUT | `injurySlug:"not-a-real-injury"` | 400 `reference_unresolved` (unchanged) | AD-3 envelope |
| Mismatched pairing | `{lost-eye, Arm}` | 200, accepted | N/A |
| Both arms lost | two byte-identical `lost-arm`/`Arm` rows | accepted; displayed twice | N/A |
| Character projection | character holding `lost-hand`/`Arm` | `injuries: [{slug, name: "Lost Hand", description, location: "Arm", disabledBookCode: null}]` | unresolved slug → title-cased name, empty description, logged, never 500 |
| No injuries | `injuries` empty or absent | `injuries: []`; no section in stat block or `export.md` | N/A |
| `export.md` | as above | `## Injuries` after `## Insanities`: `- **Lost Hand** (Location: Arm): <description>` | N/A |
| Print view | as above | `Injuries` row in the print view, disclosure forced open | N/A |

</frozen-after-approval>

## Code Map

**Ingest and build**
- `Sources/Combat.md:303-311` — Permanent Effects (the only injury source in the corpus)
- `tools/ingest/parsers/insanity.py` — template for the new `permanent_injury.py` (registry `Ask`, `read_lines`, `**Name**` entry regex — bullets here are `- **Name:** text`)
- `tools/ingest/parsers/critical_effect.py` — pointer-resolution precedent (`_POINTER`, `_COMPOSABLE`); new `data/mappings/permanent_injury_resolutions.json`
- `tools/ingest/ingest.py:176-183,243,278-326` — family wiring, per-book counts, `assert_counts`
- `data/manifest/manifest.json:69-71` (and the OWB/NDM blocks at `:147`, `:225`) — `permanent_injury` counts
- `tools/build-rulesdb/loader.py:798-818` — both families into `REQUIRED_FAMILIES`; `load_permanent_injury` `:645-658` docstring
- `tools/build-rulesdb/build.py:66-72` — docstring naming the two "unclaimed" families
- `tools/build-rulesdb/tests/test_build.py:38-40,128-142` — zero-row expectation and the optional-family test both change
- `tests/WFRP.Api.Tests/Characters/CharacterEndpointsTests.cs:577-581,638-639` — positive injury case; drop the "no seed exists" comments

**Display (insanities pattern)**
- `src/WFRP.Api/Characters/SavedCharacterResolver.cs:10-17,39,50` — `Injuries` on `ResolvedRules`; load `db.PermanentInjuries` by `injurySlug`
- `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs:32-46,156-170` — `CharacterInjuryDto`; `Injuries` on `CharacterStatBlockDto`; map `injuries` items (`injurySlug`, `location`)
- `src/WFRP.Api/Characters/CharacterMarkdownWriter.cs:54-55` — `Injuries` section after `Insanities`
- `src/WFRP.Web/src/lib/schemas.ts:442-450` — `injuries` on `characterStatBlockSchema`
- `src/WFRP.Web/src/features/character-builder/characterStatBlockAdapter.ts:87-93` — map to `EnrichedDetailEntry` (`details: "Location: Arm"`, `uid()` for duplicates)
- `src/WFRP.Web/src/features/stat-block/types.ts:121`, `StatBlock.tsx:177,253-259` — `injuries?` field, disclosable id, `Injuries` `LabelRow`
- `src/WFRP.Web/src/features/character-builder/CharacterPrint.tsx` — unchanged (renders `StatBlock`); covered by test
- Tests: `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`, `src/WFRP.Web/tests/character-builder/characterStatBlockAdapter.test.ts`, `src/WFRP.Web/src/features/stat-block/StatBlock.character.test.tsx`, `src/WFRP.Web/tests/character-builder/CharacterPrint.test.tsx`

## Tasks & Acceptance

**Execution:**
- [ ] `permanent_injury.py` + `permanent_injury_resolutions.json` — five rows; drift check; unit tests on the real file (count 5, slugs, `WFRPCore`; Lost Arm lacks the "can still be strapped" sentence; Lost Leg lacks "(including Dodge)" and ends with the Dodge rider; drift → `IngestError`)
- [ ] `ingest.py` wiring + `manifest.json` `WFRPCore.permanent_injury.live: 5`; registry gains five `permanent_injury` assignments
- [ ] `loader.py` — `permanent_injury` and `critical_effect` to `REQUIRED_FAMILIES`; `build.py` docstring; `test_build.py`
- [ ] `CharacterEndpointsTests` — positive `lost-hand`/`Arm` round-trip; mismatched pairing accepted
- [ ] Display: resolver, projection DTO, markdown section, Zod, adapter, `StatBlock` row. Tests: `/statblock` returns `injuries`; `export.md` has `## Injuries` after `## Insanities` and none when empty; adapter maps location into `details` and dedupes ids; `StatBlock` renders the row; print view shows it; axe clean
- [ ] `deferred-work.md` DW-12 status line (at merge)

**Acceptance Criteria:**
- Given a fresh ingest, then `data/seed/permanent_injury.seed.json` holds exactly the five printed injuries with `WFRPCore`, Lost Arm/Lost Leg carry resolved printed text without the contradicted base clause, and `ingest.py --check` is clean.
- Given a rebuilt `rules.sqlite`, then `select count(*) from PermanentInjury` is 5 and a build without either the injury or critical-effect seed fails.
- Given a character holding `lost-hand` on `Arm`, then `PUT` succeeds, `GET` returns it unchanged, and the stat block, print view and `export.md` all show "Lost Hand" with its location and description.
- All Verification commands pass.

## Design Notes

**Why the pointer rows drop a base clause.** Composing base + rider verbatim (the AP-7 precedent) contradicts itself twice: Lost Hand ends "A shield can still be strapped to the injured arm." (`:307`), and Lost Foot gives "-20% … (including Dodge)" (`:310`) while Lost Leg forbids Dodge outright. The book's "but" means override, so the map drops the overridden fragment. Every remaining word is printed; the drift check keeps the map honest.

**Why `critical_effect` also leaves `OPTIONAL_FAMILIES`.** Story 26 shipped its seed (50 rows) but `loader.py:818` still lists it optional and `test_build.py:38-40,128-142` still assert both families may be missing. Once both seeds exist, "optional" only hides a deleted file.

**Injury descriptions vs. prosthetics.** `Equipment.md:968` (False Leg) and `:970` (Veteran's Hand) modify injuries; they are trappings, owned by the equipment parser, out of scope.

**Retirement note.** `Combat.md:305` "a character suffering more than one such effect is usually retired" is GM guidance, not stored, not enforced.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` — exit 0; writes `permanent_injury.seed.json`
- `uv run tools/ingest/ingest.py --check` — no diff
- `uv run tools/contracts/validate_contracts.py` — exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` — all pass (ingest, build-rulesdb, contracts)
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` — exit 0; `select count(*) from PermanentInjury` = 5
- `dotnet test` — `WFRP.Rules.Tests` and `WFRP.Api.Tests` pass (Docker running for Postgres)
- `cd src/WFRP.Web && npm test && npm run build` — Zod, adapter, `StatBlock`, print, `lint-tokens`

## Suggested Review Order

1. `permanent_injury.py` output against `Combat.md:307-311`; the resolution map's assembled text against the printed fragments.
2. `ingest.py` wiring, manifest, registry diff (exactly five new `permanent_injury` slugs); `REQUIRED_FAMILIES` move and `test_build.py`.
3. Display mirrors insanities in all four places (projection, `StatBlock`, `export.md`, print).

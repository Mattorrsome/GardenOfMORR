---
title: 'Story 30b — Stat-block lores and spells'
type: 'feature'
created: '2026-10-13'
status: 'ready'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/ingestion.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/data-model.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-GardenOfMORR-2026-09-01/ARCHITECTURE-SPINE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/deferred-work.md'
  - '{project-root}/AGENTS.md'
baseline_commit: 'f5762b5'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem (DW-29):** Stat blocks carry no spells. `api-surface.md:30` requires "its `spells[]` return CN, casting time and description". There is no spell field in `stat_block.seed.schema.json`, no link table, nothing on `StatBlock`/`StatBlockDetailDto` (`StatBlockDtos.cs:39-49`). Six seed rows have `Mag > 0`: `necrarch` 2; `blood-dragon`, `carstein`, `lahmian`, `strigoi`, `horrors-of-tzeentch` 1. None of the five vampires prints a spell list; they print magic *talents* (`Dark Lore (Necromancy)`, `Petty Magic (Arcane)`, `Lesser Magic (Dispel, Magic Lock)`) or nothing (Design Notes table). Only the Horrors print real per-creature spells (`Bestiary Creature Descriptions.md:449-463`), deferred as DW-74.

**Approach:** Derive at ingest, from printed talents only, the **lores** and **single spells** each stat block can cast; store them as two link tables; serve them on `GET /api/statblocks/{slug}` as `lores[]` (each with its spells) + `spells[]`; render them in the bestiary through the one `StatBlock`.

## Boundaries & Constraints

**Always:**
- **Shape is `StatBlockLore` + `StatBlockSpell` (DECIDED, Matthew, 2026-10-13).** Not a fully expanded spell list.
  - Seed: `stat_block.seed.schema.json` rows gain required `lores: [loreSlug]` and `spells: [spellSlug]` (both arrays, possibly empty).
  - DB: `StatBlockLore(StatBlockId, LoreId)` and `StatBlockSpell(StatBlockId, SpellId)`, mirroring `StatBlockTalent`.
  - Wire: `StatBlockDetailDto` gains `lores: [{ slug, name, spells: [Spell] }]` (each lore's full spell list, from the `Spell` rows of that lore) and `spells: [Spell]` (single granted spells). `Spell` = slug, name, lore name, CN, casting time, range, target, duration, ingredient, ingredient bonus, description — the field set of `CharacterSpellDto` (`CharacterStatBlockProjection.cs:26-28`). Both arrays always present, never null.
  - **`api-surface.md:30` changes** to: "its `lores[]` (each with its `spells[]`) and `spells[]` (single spells granted by `Lesser Magic`) return CN, casting time and description per spell". `data-model.md:109-112` gains the two link tables.
- **Derivation from printed facts only.** The casting criteria are `Magic.md:28-33` (Mag ≥ 1, Channelling, Speak Arcane Language, a Petty/Arcane/Dark/Divine Lore talent). `Petty Magic (X)` → lore `wfrpcore:petty-magic-x` ("any spell from that talent", `Character Rules Summary.md:623`); `Dark Lore (X)` → the lore of X ("any spell from that lore", `:515`); `Lesser Magic (X, Y)` → spells X and Y (`:575`). A block printing none of these gets `lores: []`, `spells: []` — never an inferred lore.
- **The talent → lore/spell resolution is a fail-loud lookup.** An unmatched magic talent (`Lesser Magic (Foo)` with no `foo` spell) is an `IngestError`, like story 7's special-rule resolution.
- **API enrichment, not calculation (AD-13).** Lores and spells come straight from their rows through `StatBlockDetails.WithDetail()` (`StatBlocksEndpoints.cs:69-81`), so the bestiary and the encounter runner get them from one include.
- **Book filter (AD-10):** a stat block's lores and spells resolve through the same include as its other child links (`WithDetail()`, and the `IgnoreQueryFilters()` path in `LoadIgnoringFilterAsync`, `StatBlocksEndpoints.cs:85-96`) — no per-endpoint filtering. Every derived lore/spell is `WFRPCore`.
- **Bestiary display: flat spell rows, lore name leading `details` (DECIDED, Matthew, 2026-10-13).** The bestiary adapter flattens `lores[].spells` then `spells` into `StatBlockData.spells`, one disclosable row per spell, `details` = `<lore name> · CN … · Casting time …`. No grouped lore section.
- **No `REQUIRED_FAMILIES` change.** `lore`, `spell` and `stat_block` are already required (`tools/build-rulesdb/loader.py:798-816`), and `stat_block` already loads after `lore` and `spell`, so the link tables resolve. The `permanent_injury`/`critical_effect` move is story 30a.

**Never:**
- **No Horror spells (DECIDED, Matthew, 2026-10-13: deferred as DW-74).** `horrors-of-tzeentch` gets `lores: []`, `spells: []`; no `Horror Magic` lore row, no `Tzeentch's Fire` / `Uncontrollable Mutation` rows, no sidebar parse.
- **No change to Horrors' `Mag` (DECIDED, Matthew, 2026-10-13).** Printed `1-3` (`Bestiary Creature Descriptions.md:447`) stays stored as integer `1` (`stat_block.py:227-231` `ponytail:`); the 1/2/3 scaling lives in `living-magic` (`:471`).
- No lores or spells for `blood-dragon` or `strigoi`: Mag 1 but no Channelling, no Speak Arcane Language, no magic talent (`:2111,2113`; `:2260,2262`). `Natural Necromancer` (`:2118`) is undead control, not a spell grant.
- No spells from `Dark Magic` (`Character Rules Summary.md:518`): it modifies casting, grants no spell.
- No edits to `Sources/`. No new endpoint. No change to how characters hold spells (`character.v2` `spells[]` unchanged).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Necrarch | talents `Dark Lore (Necromancy)`, `Lesser Magic (Dispel, Magic Lock)`, `Petty Magic (Arcane)` (`:2226`) | `lores`: `the-lore-of-necromancy` (10 spells), `wfrpcore:petty-magic-arcane` (6); `spells`: `dispel`, `magic-lock` | unmatched talent → `IngestError` |
| Carstein / Lahmian | `Petty Magic (Arcane)` only (`:2150`, `:2187`) | `lores`: `wfrpcore:petty-magic-arcane`; `spells: []` | N/A |
| Blood Dragon / Strigoi | Mag 1, no magic talent | `lores: []`, `spells: []` | N/A |
| Horrors | sidebar `:449-463` | `lores: []`, `spells: []`; Mag 1 | N/A |
| Non-caster | any `Mag 0` block | `lores: []`, `spells: []`, never omitted, never null | N/A |
| `GET /api/statblocks/necrarch` | | `lores[].spells[]` and `spells[]` each with CN, casting time, description (and range/duration/ingredient as stored) | N/A |
| Encounter combatant | stat-block ref to `necrarch` | same `lores[]`/`spells[]` via `WithDetail()` | N/A |
| Bestiary detail | `necrarch` | 18 flat spell rows, Necromancy first, then Petty Arcane, then Dispel, Magic Lock; each `details` led by its lore name | Zod mismatch → `ResponseShapeError` |

</frozen-after-approval>

## Code Map

- `Sources/Bestiary Creature Descriptions.md:2097-2275` — the five vampires
- `tools/ingest/parsers/stat_block.py` — talents already parsed to slugs (`lesser-magic-dispel`, `dark-lore-necromancy`, `petty-magic-arcane`); add the lore/spell derivation
- `tools/ingest/parsers/magic.py` — lore/spell rows the derivation joins against (`data/seed/lore.seed.json`: `wfrpcore:petty-magic-arcane`, `the-lore-of-necromancy`; `spell.seed.json`: `dispel`, `magic-lock`)
- `data/schema/stat_block.seed.schema.json:296-315` (row `required` list) — `lores`, `spells`
- `tools/build-rulesdb/schema.py:413-455` — `StatBlockTalent`…`StatBlockSpecialRule`, the shape `StatBlockLore`/`StatBlockSpell` mirror; loader for both
- `src/WFRP.Api/Data/Rules/Entities/StatBlocks.cs:26-31`, `Magic.cs:3-15` (`Lore` gains a `Spells` collection), `RulesDbContext.cs:71` — link entities/collections
- `src/WFRP.Api/Endpoints/Rules/StatBlocksEndpoints.cs:69-81` — `WithDetail()` include (`LoreLinks → Lore → Spells`, `SpellLinks → Spell → Lore`)
- `src/WFRP.Api/Endpoints/Rules/Dtos/StatBlockDtos.cs:39-49`, `src/WFRP.Api/Filtering/RulesEnrichment.cs:95` (`ToDetail`) — `Lores`, `Spells` on the DTO
- `src/WFRP.Web/src/lib/schemas.ts:121-129` (`statBlockDetailSchema`), `features/bestiary/StatBlockAdapter.ts:17` (`toStatBlockData`) — Zod; flattening into `StatBlockData.spells` (`types.ts:117`, rendered by `StatBlock.tsx:246-252`)
- `_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md:30`, `data-model.md:109-112` — contract text

## Tasks & Acceptance

**Execution:**
- [ ] Seed schema fields; parser derivation (fail-loud lookup); `schema.py` tables; loader; contract tests in `tools/contracts/test_seed_schemas.py`
- [ ] Entities, `Lore.Spells`, `WithDetail()` include, DTO, enrichment
- [ ] Stat-block endpoint tests — necrarch 2 lores (10 + 6) + 2 spells, carstein 1 lore + 0 spells, blood-dragon/strigoi/horrors 0/0, a Mag-0 block 0/0
- [ ] Client: Zod `lores`/`spells`; bestiary adapter flattening; adapter test (order, lore name leads `details`)
- [ ] `api-surface.md:30` and `data-model.md:109-112` edited per Boundaries
- [ ] `deferred-work.md` DW-29 status line (at merge); DW-74 already recorded

**Acceptance Criteria:**
- Given `GET /api/statblocks/necrarch`, then `lores[]` holds Necromancy and Petty Arcane with their spells and `spells[]` holds Dispel and Magic Lock, each spell with CN, casting time and description; `blood-dragon`, `strigoi` and `horrors-of-tzeentch` return empty arrays.
- Given any stat block, then `lores` and `spells` are present (possibly empty), never null or absent.
- Given the bestiary detail for `necrarch`, then 18 spell rows render through the one `StatBlock`, each led by its lore name.
- All Verification commands pass.

## Design Notes

**What the six casters print (human check for DW-29, read 2026-10-13).**

| Slug | Mag (printed) | Magic as printed | Stored |
|---|---|---|---|
| `necrarch` | 2 (`:2222`) | Talents: "Aethyric Attunement, Dark Lore (Necromancy), Dark Magic, …, Lesser Magic (Dispel, Magic Lock), Meditation, …, Petty Magic (Arcane)" (`:2226`); Channelling +10%, Speak Arcane Language (Magick) +10% (`:2224`); "+3 bonus on the Casting Roll" for Necromancy (`:2230`) | lores Necromancy, Petty Arcane; spells Dispel, Magic Lock |
| `carstein` | 1 (`:2146`) | "Dark Magic, …, Petty Magic (Arcane), …" (`:2150`); Channelling, Speak Arcane Language (Magick) (`:2148`) | lore Petty Arcane |
| `lahmian` | 1 (`:2183`) | "Dark Magic, …, Petty Magic (Arcane), …" (`:2187`); Channelling, Speak Arcane Language (Magick) (`:2185`) | lore Petty Arcane |
| `blood-dragon` | 1 (`:2109`) | No magic talent (`:2113`); only Magical Sense (`:2111`); Natural Necromancer (`:2118`) | nothing |
| `strigoi` | 1 (`:2258`) | No magic talent (`:2262`); only Magical Sense (`:2260`) | nothing |
| `horrors-of-tzeentch` | `1-3` (`:447`) | Sidebar: Tzeentch's Fire CN 6 (`:453-457`), Uncontrollable Mutation CN 18 (`:459-463`); Channelling +20%, Speak Arcane Language (Daemonic) (`:465`) | nothing (DW-74) |

All line numbers are `Sources/Bestiary Creature Descriptions.md`. NDM agrees: `Vampire Rules.md:54` and `:79-86` (NDM's Necrarch reads `Lesser Magic (any two)`, `:84`). The bestiary prints **talents**, which resolve to lores or single spells by rule — hence `StatBlockLore` + `StatBlockSpell` rather than an 18-row expanded list per Necrarch.

**DW-74: Horrors of Tzeentch spells (deferred).** The two sidebar spells exist in no seed. Ingesting them needs a lore: `Spell.loreSlug` is required (`spell.seed.schema.json:34,52`), and a `Horror Magic` lore row would need a `Lore.Type` (`Petty|Lesser|Arcane|Dark|Divine|Ritual`, none printed) and an `IsNpcOnly` value that ingestion.md §2.8 only takes from a `**NPC / Monster only.**` source marker the sidebar lacks. Until then `horrors-of-tzeentch` has no lores/spells and `living-magic` (`:471`) points at sidebar text no seed holds.

**Why flat rows.** `StatBlockData.spells` already renders one disclosable row per spell (`StatBlock.tsx:246-252`); leading `details` with the lore name keeps the one renderer (AD-12) without a new grouped section.

## Verification

**Commands:**
- `uv run tools/ingest/ingest.py` — exit 0; stat-block `lores`/`spells` written
- `uv run tools/ingest/ingest.py --check` — no diff
- `uv run tools/contracts/validate_contracts.py` — exit 0
- `uv run --with pytest --with jsonschema --with referencing pytest -q` — all pass
- `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py` — exit 0; `StatBlockLore` = 4 rows (necrarch 2, carstein 1, lahmian 1); `StatBlockSpell` = 2
- `dotnet test` — `WFRP.Api.Tests` pass (Docker running for Postgres)
- `cd src/WFRP.Web && npm test && npm run build` — Zod, adapter, `lint-tokens`

## Suggested Review Order

1. Lore/spell derivation: the fail-loud lookup and the per-caster rows in the Design Notes table.
2. `WithDetail()` include and DTO: `lores`/`spells` always present, enrichment only.
3. Bestiary adapter renders spells through the one `StatBlock` (AD-12); contract-doc edits.

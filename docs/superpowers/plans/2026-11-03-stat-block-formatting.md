# Stat-block formatting, weapon Special rules, export and themed controls — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every stat-block line reads as finished text (`Common Knowledge: The Empire`, `Dmg 1d10+3`, `Special: <rule>`), bestiary entries export as Markdown or PNG, and checkboxes/radios wear the cross-pattée style site-wide.

**Architecture:** `WFRP.Rules` keeps owning values (resolved damage via the existing `Damage.EvaluateDamageFormula`); `WFRP.Api` projects them onto weapon DTOs and gains two anonymous export endpoints (Markdown writer; Playwright PNG of a new bestiary print route on its own render slot). `WFRP.Web` changes only presentation in the single `StatBlock` (AD-12) plus a native `<dialog>` and global input CSS.

**Tech Stack:** .NET 10 Minimal APIs, EF Core 10 (SQLite), Microsoft.Playwright, xUnit; React 19, TS, Tailwind 4, TanStack Query 5, Zod 4, Vitest + RTL + jest-axe; Python (uv) seed contracts + build-rulesdb.

**Spec:** `docs/superpowers/specs/2026-11-03-stat-block-formatting-design.md`

## Global Constraints

- Never regenerate `data/seed/*.seed.json` from `Sources/`. Hand-edit `weapon.seed.json` only.
- Do not touch, stage or commit `data/seed/skill.seed.json`, `talent.seed.json`, `weapon_quality.seed.json` (user's uncommitted edits). Stage files by explicit path, never `git add -A`/`.`.
- AD-13: no arithmetic in `RulesEnrichment`/projections or the client; damage comes from `WFRP.Rules.Derived.Damage.EvaluateDamageFormula`. Sign formatting of an already-resolved number is presentation (client/Markdown).
- AD-12: one `StatBlock` renderer; export/print reuse it.
- No hex/rgb literal outside `src/WFRP.Web/src/styles/tokens.css`. WCAG AA, axe-clean.
- Python is run through uv: `uv run --with pytest --with jsonschema --with referencing pytest <path>` (`python` is not on PATH).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Creature with no SB (`–`)** — weapon shows the stored formula (`Dmg 1d10+SB`), never `1d10+0` or a crash. Test in Task 3 (`ToDetail_NullSb_DamageIsNull`) and Task 4 (`renders stored formula when damage is null`).
2. **Damage ≤ 0** (`Unarmed` `SB-4` at SB 2/4) — `Dmg 1d10-2` / `Dmg 1d10`, never `1d10+-2`. Task 4 test `formats zero and negative damage`.
3. **Bestiary entry only visible under a non-default book selection** — PNG render must see the same entry: forward `books` query and session cookie to the headless page. Task 8 test `ImageEndpoint_ForwardsBooksQuery`.
4. **Anonymous burst on PNG** — callers from different IPs get separate buckets; same IP gets 429 with `rate_limited` envelope. Task 8 test `ExportImage_AnonymousCallers_PartitionedByIp`.
5. **Clipboard image unsupported (Firefox without `ClipboardItem`)** — Copy for Image shows an inline message, Download still works. Task 9 test `copy image falls back with message when ClipboardItem missing`.

---

### Task 1: `Skill: Specialisation` format everywhere

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx:86-88` (`entryDisplayName`)
- Modify: `src/WFRP.Rules/Derived/TestTotals.cs:101-102` (`DisplayName`)
- Modify: `src/WFRP.Api/Characters/CharacterMarkdownWriter.cs` (skills `Entry` name)
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`, `tests/WFRP.Rules.Tests/TestTotalsTests.cs:134`, `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`

**Interfaces:**
- Produces: C# `public static string SkillName(string name, string? specialisation)` in new `src/WFRP.Rules/Derived/SkillNames.cs` → `name` or `"{name}: {Capitalised}"` (first char upper-invariant, rest unchanged). TS `export function skillDisplayName(name: string, specialisation?: string | null): string` in `src/WFRP.Web/src/features/stat-block/skillDisplayName.ts`, same rule. Task 7 uses `SkillNames.SkillName`.

- [ ] **Step 1: Failing tests**
  - Vitest `skillDisplayName.test.ts`: `('Common Knowledge','the Empire')` → `'Common Knowledge: The Empire'`; `('Academic Knowledge','any three')` → `'Academic Knowledge: Any three'`; `('Speak Language',"Thieves' Tongue")` → `"Speak Language: Thieves' Tongue"`; `('Dodge Blow', null)` → `'Dodge Blow'`.
  - `StatBlock.test.tsx`: a skill `{ name: 'Common Knowledge', specialisation: 'the Empire' }` renders button name `Common Knowledge: The Empire`.
  - `TestTotalsTests.cs:134`: expected becomes `"Speak Language: Reikspiel"`.
  - xUnit `SkillNamesTests.SkillName_CapitalisesFirstLetterOnly` with the same four cases.
  - `CharacterExportEndpointsTests`: Markdown for a character with `Common Knowledge` spec `the Empire` contains `**Common Knowledge: The Empire**`.
- [ ] **Step 2: Run, expect FAIL** — `cd src/WFRP.Web && npx vitest run src/features/stat-block` ; `dotnet test tests/WFRP.Rules.Tests --filter "TestTotals|SkillNames"` ; `dotnet test tests/WFRP.Api.Tests --filter CharacterExportEndpoints`
- [ ] **Step 3: Implement** both helpers; `entryDisplayName` calls `skillDisplayName`; `TestTotals.DisplayName` calls `SkillNames.SkillName`; `CharacterMarkdownWriter` skill name uses `SkillNames.SkillName`.
- [ ] **Step 4: Run same commands, expect PASS.** Also run full `dotnet test` + `npx vitest run` — fix any other assertion still expecting `Name (Spec)`/`Name Spec`.
- [ ] **Step 5: Commit** `feat: show specialised skills as "Skill: Specialisation"`

---

### Task 2: Weapon `specialRule` data, contract check and DB column

**Files:**
- Modify: `data/schema/weapon.seed.schema.json` (add required nullable `specialRule`)
- Modify: `data/seed/weapon.seed.json` (add `"specialRule": null` to every row; text on 6)
- Modify: `tools/ingest/parsers/equipment.py` (weapon rows emit `"specialRule": None`), `tools/ingest/tests/test_equipment.py` if it asserts exact row keys
- Modify: `tools/contracts/validate_contracts.py` (new cross-file check), `tools/contracts/test_validate_contracts.py`
- Modify: `tools/build-rulesdb/schema.py:103-119` (`SpecialRule TEXT` on `Weapon`), `tools/build-rulesdb/loader.py:256-296`
- Modify: `src/WFRP.Api/Data/Rules/Entities/Equipment.cs` (`public string? SpecialRule { get; set; }` on `Weapon`)
- Test: `tools/build-rulesdb/tests/` (loader test for the column)

**Interfaces:**
- Produces: seed field `specialRule: string | null` (minLength 1 when string); `Weapon.SpecialRule` entity property; SQLite `Weapon.SpecialRule`. Contract error text: `weapon: {slug} has the 'special' quality but no specialRule`.

- [ ] **Step 1: Failing tests**
  - `test_validate_contracts.py::test_special_weapon_without_rule_is_flagged`: fixture tree with a weapon row `qualities: ["special"], specialRule: null` → errors contain `weapon: <slug> has the 'special' quality but no specialRule`.
  - `test_validate_contracts.py::test_special_weapon_with_rule_passes`.
  - build-rulesdb loader test: a weapon row with `specialRule: "x"` loads `SELECT SpecialRule FROM Weapon` = `"x"`.
- [ ] **Step 2: Run, expect FAIL** — `uv run --with pytest --with jsonschema --with referencing pytest tools/contracts tools/build-rulesdb/tests -q`
- [ ] **Step 3: Implement** schema field (`"oneOf": [{"type":"null"},{"type":"string","minLength":1}]`, description: plain text, no markdown); contract check; ingest emitter `None`; DB column + loader insert; entity property. Hand-edit seed: `"specialRule": null` on all 60 rows, then plain text (strip `**`) from `Sources/Equipment.md` for:
  - `halberd` (l.281): `When you attack with a halberd you may treat it as a spear or as a great weapon — that is, it either has the Fast quality or both the Impact and Slow qualities.`
  - `shield` (l.311): `Due to its size, ranged attacks against you suffer a -10% BS penalty if you are aware of the attack.`
  - `sword-breaker` (l.321): `On a successful attack you may try to break your opponent's dagger, foil, main gauche, rapier, or sword. Resolve as an Opposed Strength Test. On a win, the blade is broken and counts as an improvised weapon thereafter.`
  - `repeater-crossbow` (l.307): `Features a 10-bolt magazine. The listed reload time applies only while bolts remain in the magazine; once empty it takes 4 full actions to refill.`
  - `repeater-firearm`, `repeater-pistol` (l.309): `Six barrels. The listed reload time applies only while barrels remain undischarged; after six shots it takes 6 full actions to refill.`
  (Use the actual slugs in the seed; verify all 6 `special` weapons are covered.)
- [ ] **Step 4: Run tests, expect PASS**; run full contracts `uv run --with pytest --with jsonschema --with referencing pytest tools/contracts -q` (repo seed passes the new check); rebuild `uv run --with jsonschema --with referencing tools/build-rulesdb/build.py`.
- [ ] **Step 5: Commit** (explicit paths, NOT the three user-edited seeds) `feat(data): weapon Special rules for the six Special weapons`

---

### Task 3: API — resolved damage and Special rule on weapon DTOs

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Rules/Dtos/StatBlockDtos.cs:26-29`
- Modify: `src/WFRP.Api/Filtering/RulesEnrichment.cs:119-122`
- Modify: `src/WFRP.Api/Characters/CharacterStatBlockProjection.cs:17-20,128-140`
- Modify: `src/WFRP.Api/Characters/CharacterMarkdownWriter.cs` (weapons line)
- Test: `tests/WFRP.Api.Tests/Rules/EnrichmentTests.cs`, `tests/WFRP.Api.Tests/Characters/CharacterExportEndpointsTests.cs`

**Interfaces:**
- Consumes: `Weapon.SpecialRule` (Task 2); `Damage.EvaluateDamageFormula(string, int) : int`.
- Produces: `StatBlockWeaponDto(..., IReadOnlyList<WeaponQualityDto> Qualities, int? Damage, string? SpecialRule)` (appended); `CharacterWeaponDto(..., string? DisabledBookCode, int? Damage, string? SpecialRule)` (appended). JSON: `damage`, `specialRule`. `Damage` null iff SB null. Formula used = `x.DamageFormula ?? x.Weapon.DamageFormula` (override wins).
- Produces: `internal static string DamageText(int? damage, string formula)` in new `src/WFRP.Api/Export/MarkdownText.cs` → `1d10+3` / `1d10` / `1d10-2`, or `1d10+{formula}` when null. Task 7 reuses it.

- [ ] **Step 1: Failing tests**
  - `ToDetail_SbThree_WeaponDamageResolved`: SB 3, weapon `SB` → `Damage == 3`; override `SB-1` → `2`; flat `3` → `3`.
  - `ToDetail_NullSb_DamageIsNull`.
  - `ToDetail_SpecialWeapon_CarriesSpecialRule`: shield row with `SpecialRule = "Due to…"` → DTO `SpecialRule` equal.
  - Character: statblock endpoint for a character with SB 4 holding `hand-weapon` → `damage: 4`; Markdown contains `Dmg 1d10+4`.
  - `MarkdownTextTests.DamageText`: `(3,"SB")→"1d10+3"`, `(0,"SB-4")→"1d10"`, `(-2,"SB-4")→"1d10-2"`, `(null,"SB")→"1d10+SB"`.
- [ ] **Step 2: Run, expect FAIL** — `dotnet test tests/WFRP.Api.Tests --filter "Enrichment|CharacterExport|MarkdownText"`
- [ ] **Step 3: Implement.** In both projections: `sb is int s ? Damage.EvaluateDamageFormula(formula, s) : null`. Character Markdown weapons meta: `Dmg {DamageText(...)}` replacing `Damage {formula}`; quality body: `Special` quality's description replaced by `SpecialRule` when present.
- [ ] **Step 4: Run, expect PASS**, then full `dotnet test`.
- [ ] **Step 5: Commit** `feat(api): weapons carry resolved damage and their Special rule`

---

### Task 4: Client weapon line (option D), Special line, damage text

**Files:**
- Modify: `src/WFRP.Web/src/lib/schemas.ts:99-111` and character weapon schema (`:461-475`): add `damage: z.number().nullable()`, `specialRule: z.string().nullable()`
- Modify: `src/WFRP.Web/src/features/stat-block/types.ts:77-87` (`EnrichedWeapon`)
- Modify: `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts:61-71,102-105`, `src/WFRP.Web/src/features/character-builder/characterStatBlockAdapter.ts:62-72`
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx:160-206` (`WeaponRows`)
- Modify: fixtures `src/WFRP.Web/src/features/stat-block/__fixtures__/*.ts`, any test mocks the Zod change breaks
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`, `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.test.ts`

**Interfaces:**
- Consumes: API `damage`, `specialRule` (Task 3).
- Produces: `EnrichedWeapon { …; damage: number | null; damageFormula: string; specialRule?: string; qualities?: WeaponQuality[] }` (`damage` was the formula string — now the resolved number; formula moves to `damageFormula`). `export function damageText(damage: number | null, formula: string): string` in `src/WFRP.Web/src/features/stat-block/damageText.ts` (same rule as C# `DamageText`).

Line shape (decided): `{name} <atk>WS 41%</atk> <meta>(Dmg 1d10+3 · Range 16/32 · Reload Free · Defensive, Special)</meta>`; no `→`. `<atk>` = `font-bold text-blood-dark`; `<meta>` = `text-ink-muted`. Quality names listed in meta. When the weapon has `specialRule`, a line below it, always visible (not inside the disclosure): `<i>Special:</i> {specialRule}` (indented `ml-[var(--hanging-indent)]`). The disclosure body lists quality `Name: description` for every quality **except** `Special` when `specialRule` is set. A weapon with the `Special` quality but null `specialRule` keeps the generic quality text (contract test already guards data).

- [ ] **Step 1: Failing tests**
  - `damageText.test.ts`: `(3,'SB')→'1d10+3'`, `(0,'SB-4')→'1d10'`, `(-2,'SB-4')→'1d10-2'`, `(null,'SB')→'1d10+SB'`.
  - `StatBlock.test.tsx` `renders resolved damage`: weapon `{damage: 3, damageFormula: 'SB'}` → text `Dmg 1d10+3`.
  - `renders stored formula when damage is null` → `Dmg 1d10+SB`.
  - `formats zero and negative damage` → `Dmg 1d10`, `Dmg 1d10-2`.
  - `shows Special rule line instead of generic text`: shield with `specialRule: 'Due to its size…'` and qualities `[Defensive, Special(generic)]` → visible `Special:` + rule; `queryByText(/See the weapon description/)` null even after expanding.
  - `attack value styled as option D`: element with text `WS 41%` has class `text-blood-dark`.
  - axe clean on bandit fixture.
- [ ] **Step 2: Run, expect FAIL** — `cd src/WFRP.Web && npx vitest run src/features/stat-block src/features/bestiary`
- [ ] **Step 3: Implement** schema, types, adapters (`damage: w.damage, damageFormula: w.damageFormula, specialRule: w.specialRule ?? undefined`; `describeQualities` skips Special when `specialRule`), `WeaponRows`. Confirm `text-blood-dark` utility exists from tokens (Tailwind theme maps `--blood-dark`); if not, add the theme mapping in `tailwind.css`.
- [ ] **Step 4: Run, expect PASS**; full `npx vitest run` and `npx tsc -b`.
- [ ] **Step 5: Commit** `feat(web): weapon line shows resolved damage and its Special rule`

---

### Task 5: Stat-block header row — right-aligned Expand/Collapse, actions slot, initial open ids

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx:208-272`
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`

**Interfaces:**
- Produces: `StatBlockProps { data; showName?; actions?: ReactNode; initialOpenIds?: string[] }`. `actions` renders in the same right-aligned row as Expand/Collapse (left of it). `initialOpenIds` seeds `useState` (used by print/export, Task 8). Exported `export function disclosableIds(data: StatBlockData): string[]` (existing list, lifted out) for Task 8.

- [ ] **Step 1: Failing tests**: `Expand all sits in a right-aligned toolbar` (button's parent has class `justify-end`); `renders actions before Expand all`; `initialOpenIds opens those disclosures` (`aria-expanded="true"` on that entry only).
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run src/features/stat-block/StatBlock.test.tsx`
- [ ] **Step 3: Implement**: a `div.flex.justify-end.gap-3.print:hidden` toolbar holding `actions` then the toggle; toolbar renders if `actions` or `disclosableIds.length > 3`.
- [ ] **Step 4: Run, expect PASS** + full vitest.
- [ ] **Step 5: Commit** `feat(web): stat-block toolbar right-aligned with an actions slot`

---

### Task 6: Cross-pattée checkboxes and radios, site-wide

**Files:**
- Modify: `src/WFRP.Web/src/styles/tokens.css` (add `--cross-pattee` next to `--triangle-down`)
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (`@layer base` rules)
- Test: `src/WFRP.Web/tests/design-system/` (existing token/lint tests — extend if they enumerate tokens); `src/WFRP.Web/src/styles/contrast.ts` check

**Interfaces:**
- Produces: `--cross-pattee: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M6 1h8l-2.5 7.5L19 6v8l-7.5-2.5L14 19H6l2.5-7.5L1 14V6l7.5 2.5z'/%3E%3C/svg%3E");`

Rules (option B): `input[type=checkbox], input[type=radio]` — `appearance:none; width/height 1.15em; border 2px solid var(--blood-dark); background var(--parchment); display:inline-grid; place-content:center; margin:0`; radio `border-radius:50%`; `::before` `0.8em` square, `background: var(--blood-dark)`, `mask`/`-webkit-mask: var(--cross-pattee) center/contain no-repeat`, `transform: scale(0)` → `:checked::before { scale(1) }`, `transition: transform .12s ease-out` wrapped in `@media (prefers-reduced-motion: no-preference)`; `:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px }`; `:disabled { opacity: .45; cursor: not-allowed }`; `print`: border black.

- [ ] **Step 1: Failing test**: if a design-system test asserts no hex outside tokens / lists tokens, add `--cross-pattee`; add contrast assertion `--blood-dark` vs `--parchment` ≥ 3:1 (non-text UI, WCAG 1.4.11) using `contrast.ts`.
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run tests/design-system`
- [ ] **Step 3: Implement** CSS.
- [ ] **Step 4: Run PASS**; full vitest; visually check `/settings` (existing checkboxes) in the running app.
- [ ] **Step 5: Commit** `feat(web): cross-pattée checkboxes and radios site-wide`

---

### Task 7: Markdown export endpoint for bestiary entries

**Files:**
- Create: `src/WFRP.Api/Export/StatBlockMarkdownWriter.cs`
- Modify: `src/WFRP.Api/Export/MarkdownText.cs` (move `Table`, `Section`, `Entry`, `Expression`, `BonusPart`, `Line`, `Join` from `CharacterMarkdownWriter` as `internal static`; character writer calls them)
- Modify: `src/WFRP.Api/Endpoints/Rules/StatBlocksEndpoints.cs` (add `/{slug}/export.md`; lift the detail load at `:50-66` into a private `LoadDetailAsync` shared by both)
- Test: `tests/WFRP.Api.Tests/Rules/StatBlockExportTests.cs`

**Interfaces:**
- Consumes: `StatBlockDetailDto` (with Task 3 fields), `SkillNames.SkillName` (Task 1), `MarkdownText.DamageText` (Task 3).
- Produces: `public static string StatBlockMarkdownWriter.Write(StatBlockDetailDto d, bool skillDescriptions, bool talentDescriptions)`. Route `GET /api/statblocks/{slug}/export.md?skills=true&talents=false` → `text/markdown; charset=utf-8`, file `{slug}.md` via `CharacterExportEndpoints.FileName(name,"md")`; 404 `statblock_not_found` as detail.

Content rules (user decided): skills/talents bodies only when flag true (names + expression/lines always); special rules always full text; weapons: name, `WS 41%`/`BS 35%`, `Dmg …`, range/reload, quality **names**, plus `Special: {specialRule}` when present; spells and lore spells always with descriptions; profile tables as character writer.

- [ ] **Step 1: Failing tests**: `ExportMd_Default_NoSkillDescriptions` (goblin: contains `**Dodge Blow**` but not its description text); `ExportMd_SkillsTrue_IncludesDescriptions`; `ExportMd_SpecialRulesAlwaysFull`; `ExportMd_WeaponQualitiesNamesOnly_SpecialRuleShown` (fixture with shield: contains `Special: Due to its size`, not `See the weapon description`); `ExportMd_UnknownSlug_404`; `ExportMd_ContentTypeAndFileName`; character export tests still green after helper move.
- [ ] **Step 2: Run, expect FAIL** — `dotnet test tests/WFRP.Api.Tests --filter "StatBlockExport|CharacterExport"`
- [ ] **Step 3: Implement.** Endpoint sits in the rules group (cache + ETag filter apply); confirm output cache varies by `skills`/`talents` query — test `ExportMd_DifferentFlags_DifferentBodies` back-to-back.
- [ ] **Step 4: Run PASS** + full `dotnet test`.
- [ ] **Step 5: Commit** `feat(api): bestiary entry Markdown export`

---

### Task 8: PNG export — print route, renderer slot, rate limit per IP

**Files:**
- Create: `src/WFRP.Web/src/features/bestiary/BestiaryPrint.tsx` + route `/bestiary/:slug/print` in `src/WFRP.Web/src/App.tsx:131`
- Modify: `src/WFRP.Api/Export/PdfRenderer.cs` (implement new interface, own semaphore), `ExportOptions` (`ImageMaxConcurrency = 1`)
- Modify: `src/WFRP.Api/Program.cs:154-180` (register interface; new `"export-image"` policy)
- Modify: `src/WFRP.Api/Endpoints/Rules/StatBlocksEndpoints.cs` (`/{slug}/export.png`)
- Test: `src/WFRP.Web/src/features/bestiary/BestiaryPrint.test.tsx`, `tests/WFRP.Api.Tests/Rules/StatBlockExportTests.cs`, `tests/WFRP.Api.Tests/RateLimiting/`, `tests/WFRP.Api.Tests/Characters/PdfRendererTests.cs`

**Interfaces:**
- Consumes: `StatBlock` `initialOpenIds`, `disclosableIds` (Task 5); `toStatBlockData`.
- Produces: `public interface IStatBlockImageRenderer { Task<ImageOutcome> RenderAsync(string slug, bool skills, bool talents, string? books, KeyValuePair<string,string>? sessionCookie, CancellationToken ct); }`, `public sealed record ImageOutcome(byte[]? Png, string? FailureReason)`. `PdfRenderer` implements both, sharing the browser, separate `_imageSlots` semaphore. Route `GET /api/statblocks/{slug}/export.png?skills=&talents=` → `image/png`, `{slug}.png`; 503 `image_unavailable` envelope ("Image export is unavailable right now; the text export still works."); `.RequireRateLimiting("export-image")`.
- Print route contract: `/bestiary/:slug/print?skills=1&talents=1[&books=…]` renders `<div data-print-ready data-export-root>` with `StatBlock` (name shown, `initialOpenIds` = special rules + spells (+ skills if `skills=1`) (+ talents if `talents=1`); weapon disclosures closed), parchment styling (not print CSS). Screenshot = element `[data-export-root]`, viewport width 820, `DeviceScaleFactor = 2`, `Type = Png`.
- Rate-limit partition key: user id if signed in, else `ip:{ctx.Connection.RemoteIpAddress}` (forwarded headers already applied). Default permits `RateLimits:ExportImage` = 10/min.

- [ ] **Step 1: Failing tests**
  - Vitest `BestiaryPrint`: `skills=1` opens skill disclosures, talents closed; special rules open; `data-print-ready="true"` after load, `"false"` on 404.
  - `PdfRendererTests` style (overridden `LaunchAsync`): `ImageRender_UsesOwnSlot_DoesNotBlockPdf` (hold the image slot, PDF still acquires); `ImageRender_PrintBaseUrlMissing_Fails`.
  - `ImageEndpoint_RendererFails_503Envelope`; `ImageEndpoint_ForwardsBooksQuery` (fake renderer captures `books`); `ExportImage_AnonymousCallers_PartitionedByIp` (two remote IPs each get their own permits; third request from one IP over limit → 429 `rate_limited`).
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run src/features/bestiary` ; `dotnet test tests/WFRP.Api.Tests --filter "StatBlockExport|PdfRenderer|RateLimit"`
- [ ] **Step 3: Implement.** Navigate to `/bestiary/{Uri.EscapeDataString(slug)}/print?skills=…&talents=…` (+`&books=` when given) on `PrintBaseUrl`, same same-origin route guard and `data-print-ready` wait as PDF.
- [ ] **Step 4: Run PASS** + full suites.
- [ ] **Step 5: Commit** `feat: bestiary entry PNG export on its own render slot`

---

### Task 9: Export dialog on bestiary detail

**Files:**
- Create: `src/WFRP.Web/src/features/bestiary/ExportDialog.tsx`
- Modify: `src/WFRP.Web/src/features/bestiary/BestiaryDetail.tsx` (pass `actions={<ExportDialog slug name />}` to `StatBlock`)
- Test: `src/WFRP.Web/src/features/bestiary/ExportDialog.test.tsx`

**Interfaces:**
- Consumes: endpoints from Tasks 7–8; `StatBlock.actions` (Task 5).
- Produces: `export function ExportDialog({ slug, name }: { slug: string; name: string })` — renders the `Export` trigger button + native `<dialog>` (`showModal()`), `aria-labelledby` heading `Export {name}`.

UI (mockup `export-dialog.html`): fieldset "Format" radios `Text (Markdown)` (default) / `Image (PNG)`; fieldset "Include descriptions for" checkboxes `Skills`, `Talents` (unticked); note `Special rules and weapon Special text are always included.`; buttons `Cancel`, `Copy`, `Download`. URL = `/api/statblocks/{slug}/export.{md|png}?skills={b}&talents={b}` (+ current `books` param the bestiary already sends, if any). Download = `<a download href>` click. Copy text = `fetch` → `navigator.clipboard.writeText`; Copy image = `fetch` blob → `navigator.clipboard.write([new ClipboardItem({'image/png': blob})])`. Status line (`role="status"`): `Copied.` / `Copying images isn't supported in this browser — use Download.` / envelope `message` on 429/503. Esc and Cancel close; focus returns to `Export`.

- [ ] **Step 1: Failing tests**: opens on click with Text checked and boxes unticked; Download href reflects choices (`export.png?skills=true&talents=false`); Copy text calls `clipboard.writeText` with fetched body and shows `Copied.`; `copy image falls back with message when ClipboardItem missing`; 429 shows envelope message; Cancel closes and focus returns to trigger; axe clean with dialog open.
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run src/features/bestiary/ExportDialog.test.tsx`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run PASS**; full vitest + `npx tsc -b`; manual check in running app: export Goblin as text and image, both flags.
- [ ] **Step 5: Commit** `feat(web): export dialog on bestiary entries`

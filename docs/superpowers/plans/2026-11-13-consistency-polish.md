# Consistency Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the NPC Maker, PC Character Builder, stat block and `/careers` read and behave consistently: capitalised display text, one stale-step message with real actions, racial names listed, PC sex/race/starting-career pickers, rule text in the PC preview, tooltips on rule-text names and on every button.

**Architecture:** Server keeps owning every rule value and every rule text (AD-13): stale reasons, PC starting-career options and validation, career skill/talent descriptions all come from WFRP.Api. Frontend promotes the NPC pickers to `features/shared/`, extends the shared `Tooltip`, and touches the one `StatBlock` (AD-12). NPC and PC builders stay separate components with separate endpoints.

**Tech Stack:** ASP.NET Core 10 Minimal APIs + EF Core (xUnit, Postgres fixture); React 19 + TypeScript + Tailwind 4 + TanStack Query + Zod (Vitest, RTL, vitest-axe).

**Spec:** `docs/superpowers/specs/2026-11-13-consistency-polish-design.md`

## Global Constraints

- Wire values stay lowercase (`male`, `wood-elf`, `applied` never reach the screen raw); display text capitalised.
- Stale text, exactly: `Choice Invalid due to Changes`
- PC starting careers = the draft race's Table 2-5 (`WFRPCore:2-5`) careers only; never creature careers.
- Disabled-button tooltip = what the button does (same text as enabled), never why it is disabled.
- No colour literals outside `tokens.css`; WCAG AA; axe-clean (`expect((await axe(container)).violations).toEqual([])`).
- AD-12 one stat block; AD-13 client computes nothing; AD-3 refusals are `ErrorEnvelope` 400s.
- No new dependency. Never regenerate `data/seed/*.seed.json`.
- Web tests: `cd src/WFRP.Web && npx vitest run <path>`. API tests: stop the running Testing API first, then `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~<Class>"`. Never run vitest and dotnet test at the same time.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. PC picks a starting career, then changes race to one whose Table 2-5 lacks it → Career row goes stale (`Choice Invalid due to Changes` + Re-roll + Pick), never a 400. Test in Task 6.
2. PC request carries both `race` and `careerSlug` → career validated against the *new* race. Test in Task 6.
3. PC request with `careerSlug` but no race on the draft → 400 `career_needs_race`, field `careerSlug`. Test in Task 6.
4. Hovering a disabled button (e.g. Randomise while a request is pending) still shows its tooltip. Test in Task 1.
5. Racial skills & talents step before a race is rolled shows no names and no stray "Applied". Test in Task 5.

---

### Task 1: Tooltip — visual-only mode, disabled triggers, test marker

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/Tooltip.tsx`
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (or the file holding base `button` rules — find with grep `button` under `src/styles`)
- Test: `src/WFRP.Web/src/features/shared/Tooltip.test.tsx`

**Interfaces:**
- Produces: `Tooltip({ text, children, announce = true }: { text: string; children: ReactElement; announce?: boolean })`. Wrapper `<span>` carries `data-tooltip=""` (test marker used by Task 11). `announce={false}`: no `aria-describedby` added, tooltip box `aria-hidden="true"`, no `role="tooltip"`.
- Produces: CSS `button:disabled { pointer-events: none; }` so the wrapper receives hover over a disabled button.

- [x] **Step 1: Write failing tests** in `Tooltip.test.tsx`:
  - `announce={false} shows the text on hover but never describes the trigger`: hover → `screen.getByText('Strike twice.')` visible; `button` has no `aria-describedby`; `queryByRole('tooltip')` is null.
  - `shows on hover over a disabled trigger`: `<Tooltip text="Roll the race."><button disabled>Randomise</button></Tooltip>`; `user.hover(container.querySelector('[data-tooltip]'))` → text visible.
  - `marks its wrapper with data-tooltip`: `container.querySelector('[data-tooltip]')` contains the button.
- [x] **Step 2: Run** `npx vitest run src/features/shared/Tooltip.test.tsx` — expect 3 FAIL.
- [x] **Step 3: Implement** the prop, marker and CSS rule.
- [x] **Step 4: Run** same command — all PASS (existing 8 too).
- [x] **Step 5: Commit** `feat(web): Tooltip visual-only mode and disabled-trigger support`

### Task 2: Promote pickers and display helpers to shared

Pure move; existing tests are the safety net.

**Files:**
- Create: `src/WFRP.Web/src/features/shared/pickers.tsx` — `PickSelect`, `PickPills` (moved verbatim from `NpcMakerBuilder.tsx:23-89`)
- Modify: `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` — add `RACE_LABELS` (moved from `NpcMakerBuilder.tsx:20`) and `raceLabel`
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` — import from the new homes
- Test: `src/WFRP.Web/tests/npc-maker/npcDraftAdapter.test.ts`

**Interfaces:**
- Produces: `export function PickSelect(props: { label: string; value: string | number | null; onPick: (v: string) => void; children: ReactNode })`, `export function PickPills(props: { label: string; value: string | null; options: { value: string; label: string }[]; onPick: (v: string) => void })` in `features/shared/pickers.tsx`.
- Produces: `export function raceLabel(slug: string): string` — `RACE_LABELS[slug] ?? titleCase(slug)` — in `npcDraftAdapter.ts`. Existing `capitalise`, `characteristicLabel`, `titleCase` stay there.

- [x] **Step 1: Failing test** `raceLabel`: `raceLabel('wood-elf') === 'Wood Elf'`, `raceLabel('human') === 'Human'`, `raceLabel('snotling') === 'Snotling'`.
- [x] **Step 2: Run** `npx vitest run tests/npc-maker/npcDraftAdapter.test.ts` — FAIL.
- [x] **Step 3: Move** the components and constant; NPC race pills use `raceLabel(r)` (replaces `RACE_LABELS[r] ?? r`).
- [x] **Step 4: Run** `npx vitest run tests/npc-maker` — all PASS; `npx tsc -b --noEmit` clean.
- [x] **Step 5: Commit** `refactor(web): shared PickSelect/PickPills and raceLabel`

### Task 3: Capitalised display text

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` (Sex `:364`, Race `:371`, Shallya's Mercy `:346`, racial `:405`, career choices `:424`)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (racial `:503`, career choices `:559`)
- Modify: `src/WFRP.Web/src/features/stat-block/Disclosure.tsx:46`, `src/WFRP.Web/src/features/stat-block/StatBlock.tsx:101`
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`, `src/features/stat-block/Disclosure.test.tsx`

**Interfaces:** Consumes `capitalise`, `raceLabel`, `characteristicLabel` (Task 2).

Exact display copy:
- PC Sex value `Male`/`Female`; PC Race value `Wood Elf` etc.
- Racial step value: `` `Applied — ${raceLabel(race)}` `` (both builders).
- Career choices value: `Resolved` / `` `${n} Unresolved` `` (both builders).
- PC Shallya's Mercy: `characteristicLabel(key)` as NPC `:384`.
- Disabled-book flag: `From a disabled book (${code})`.

- [x] **Step 1: Failing tests:**
  - PC: draft `{ sex: 'male', race: 'wood-elf' }` → step rows show `Male`, `Wood Elf`, `Applied — Wood Elf`; never `wood-elf`.
  - NPC: racial row `Applied — Human`; career choices row `2 Unresolved` for two open groups, `Resolved` when none.
  - Disclosure with `disabledBookCode="NDM"` → `From a disabled book (NDM)`.
- [x] **Step 2: Run** the three files — FAIL.
- [x] **Step 3: Implement** the copy changes; update any existing assertion expecting the old lowercase text.
- [x] **Step 4: Run** `npx vitest run tests/npc-maker tests/character-builder src/features/stat-block` — PASS.
- [x] **Step 5: Commit** `fix(web): capitalised status and selection text in both builders`

### Task 4: Stale steps — one message, Re-roll and Pick

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:263,320`, `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs:129`
- Modify: `src/WFRP.Web/src/features/npc-maker/StepRow.tsx:119-128`
- Modify: NPC `NpcMakerBuilder.tsx:440,458,487,515` and PC `CharacterBuilder.tsx:382,391,400,417` fallbacks and career `stale` props
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`, `tests/WFRP.Api.Tests/Characters/CharacterGenerationEndpointsTests.cs`, `src/WFRP.Web/tests/npc-maker/StepRow.test.tsx`

**Interfaces:**
- Produces: `StepRow` stale rendering rule — shows `stale.reason`; then if `stale.onRestore` → that one button (`stale.restoreLabel`); else a `Re-roll` button (calls `onRoll`) when `onRoll` is set and a `Pick` button (opens the row's picker disclosure, same state as the Pick icon) when `picker` is set. Buttons styled like the existing restore link (`min-h-11 text-terracotta underline`).
- `StepRowProps.stale` type unchanged: `{ reason: string; onRestore?: () => void; restoreLabel?: string }`.
- Callers: career rows drop their `onRestore`/`restoreLabel: 'Re-roll'` for race-change staleness (StepRow now supplies Re-roll); the NPC override notice keeps `onRestore` + `Restore roll`. Client fallback string = `Choice Invalid due to Changes`.

- [x] **Step 1: Failing API tests** (one per endpoint): change race on a drafted NPC/PC → every stale reason equals `"Choice Invalid due to Changes"`. NPC bloodline change → same. Replace any existing assertion on `Race changed from` (`rtk proxy grep -rn "Race changed" tests src/WFRP.Web`).
- [x] **Step 2: Failing web tests** in `StepRow.test.tsx`:
  - `a stale row with dice and a picker offers Re-roll and Pick`: click `Re-roll` → `onRoll` called; click `Pick` → `Pick Sex` button `aria-expanded="true"`.
  - `a stale row without a picker offers only Re-roll`.
  - `onRestore replaces the default actions` (label `Restore roll`).
- [x] **Step 3: Run** (Testing API stopped) `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~GenerationEndpointsTests"` then `npx vitest run tests/npc-maker/StepRow.test.tsx` — FAIL.
- [x] **Step 4: Implement** server strings, StepRow rule, caller changes.
- [x] **Step 5: Run** both again plus `npx vitest run tests/npc-maker tests/character-builder` — PASS.
- [x] **Step 6: Commit** `feat: stale steps say "Choice Invalid due to Changes" with Re-roll and Pick`

### Task 5: Racial skills & talents step lists names

**Files:**
- Modify: `NpcMakerBuilder.tsx` (racial StepRow `:503`), `CharacterBuilder.tsx` (`:405`)
- Test: `tests/npc-maker/NpcMakerBuilder.test.tsx`, `tests/character-builder/CharacterBuilder.test.tsx`

**Interfaces:** Consumes `RuleTextNames({ kind, slugs, ruleTexts, name })` from `StepRow.tsx`. Both builders pass, as the racial StepRow's `children`, a block:
`<p>Skills: <RuleTextNames kind="skill" slugs={draft.racialSkills.map(s => s.skillSlug)} …/></p>` and `<p>Talents: <RuleTextNames kind="talent" slugs={draft.racialTalents.map(t => t.talentSlug)} …/></p>`; `name` = `ruleTexts[kind:slug]?.name ?? titleCase(slug)`. Small text (`text-[length:var(--fs-small)]`). Rendered only when `draft.race` is set.

- [x] **Step 1: Failing tests** (each builder): drafted Human → racial row contains `Skills:` with a known racial skill name and `Talents:` with a known racial talent name; hovering a talent name shows its description (fixture `ruleTexts`). Review Focus 5: empty draft → racial row has no `Skills:` and no `Applied`.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(web): racial skills & talents step lists names with tooltips`

### Task 6: PC options endpoint and starting-career validation (API)

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs` (new GET in the existing `/api/characters` group; validation in step 7 `:222-234`)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterGenerationEndpointsTests.cs`

**Interfaces:**
- Produces: `GET /api/characters/options?race={slug?}` → `CharacterStepOptionsDto(IReadOnlyList<string> Sexes, IReadOnlyList<string> Races, IReadOnlyList<NpcOption> StartingCareers)`, built from `NpcStepOptions.LoadAsync(db, race, null, null, null, ct)` (`Sexes`, `Races`, `StartingCareers` only). Unknown race → that loader's 400 envelope. Authorised like the rest of the group.
- Produces: generate refusal when `request.CareerSlug` is set: draft race (after this request's race is applied) null → 400 `ErrorEnvelope("career_needs_race", "Choose a race before a starting career.", "careerSlug")`; slug not in that race's `StartingCareers` → 400 `ErrorEnvelope("career_not_starting", "<Career> is not a starting career for <Race> (Table 2-5: Starting Career).", "careerSlug")`. Rolled careers (dice path) unaffected.

- [x] **Step 1: Failing tests:**
  - `Options_ReturnsSexesRacesAndRaceStartingCareers` (race=human: StartingCareers non-empty, all from Table 2-5; no `OtherCareers`/`CreatureCareers` properties in JSON).
  - `Options_UnknownRace_400`.
  - `Generate_PicksStartingCareer_ForRace_Ok`.
  - `Generate_NonStartingBasicCareer_400_career_not_starting`.
  - `Generate_CreatureCareerSlug_400` (creature slug from the seed; expect `career_not_starting` or the existing `career_not_found` — assert 400 + field `careerSlug`).
  - Review Focus 2: `Generate_RaceAndCareerInOneRequest_ValidatesAgainstNewRace`.
  - Review Focus 3: `Generate_CareerWithoutRace_400_career_needs_race`.
  - Review Focus 1: `Generate_RaceChangeAfterPickedCareer_MarksCareerStale_NotError` (200, `stale` has `career` with `Choice Invalid due to Changes`).
- [x] **Step 2: Run** (Testing API stopped) `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CharacterGenerationEndpointsTests"` — FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(api): PC step options and Table 2-5-only starting careers`

### Task 7: PC builder pickers — Sex, Race, Starting career, override notice

**Files:**
- Modify: `src/WFRP.Web/src/lib/schemas.ts` — `characterStepOptionsSchema`
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx`
- Test: `tests/character-builder/CharacterBuilder.test.tsx`

**Interfaces:**
- Consumes: Task 6 endpoint; `PickPills`, `PickSelect` (Task 2); `capitalise`, `raceLabel`.
- Produces: `characterStepOptionsSchema = z.object({ sexes: z.array(z.string()), races: z.array(z.string()), startingCareers: z.array(z.object({ slug: z.string(), name: z.string() })) })`. Query key `['characters', 'options', draft.race]`, `staleTime: Infinity`, `placeholderData: keepPreviousData` (same as the NPC options query).
- PC rows get `picker`: Sex → `PickPills` (`capitalise` labels) posting `{ sex }`; Race → `PickPills` (`raceLabel`) posting `{ race }`; Starting career → `PickSelect` listing only `startingCareers`, posting `{ careerSlug }`, shown when `draft.race` set. Career row shows the NPC override notice when `draft.rolledCareerSlug && draft.careerSlug !== draft.rolledCareerSlug`: reason `` `Overridden — rolled ${name} on Table 2-5: Starting Career.` ``, `onRestore` posts `{ careerSlug: draft.rolledCareerSlug }`, `restoreLabel: 'Restore roll'`.

- [x] **Step 1: Failing tests:** Pick Sex shows pills, clicking `Female` posts `sex: 'female'`; Pick Race posts `race: 'dwarf'`; Pick Starting career lists exactly the options-fixture careers (no creature/other group) and posts `careerSlug`; override notice + `Restore roll` posts the rolled slug; axe clean with a picker open.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/character-builder` — PASS.
- [x] **Step 5: Commit** `feat(web): PC builder picks sex, race and starting career`

### Task 8: PC preview uses server rule text

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/characterDraftAdapter.ts:60-126`
- Test: `tests/character-builder/characterDraftAdapter.test.ts`

**Interfaces:** `toStatBlockData(draft, name)` unchanged signature; every skill/talent entry takes `name` = `draft.ruleTexts[`skill:${slug}`|`talent:${slug}`]?.name ?? titleCase(slug)` and `description` = matching `.description ?? ''` (mirrors `npcDraftAdapter.ts:207-268`).

- [x] **Step 1: Failing test:** draft with `ruleTexts: { 'skill:dodge-blow': { name: 'Dodge Blow', description: 'Avoid a hit.' }, 'talent:savvy': {...} }` → entries carry those names/descriptions.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/character-builder` — PASS.
- [x] **Step 5: Commit** `feat(web): PC preview shows skill and talent rule text`

### Task 9: Stat block rule-text tooltips

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/Disclosure.tsx`, `StatBlock.tsx` (`LabelRow` `:122-169`)
- Test: `src/features/stat-block/Disclosure.test.tsx`, `src/features/stat-block/StatBlock.test.tsx`

**Interfaces:**
- Produces: `DisclosureProps.tooltip?: string` — when set, the trigger button is wrapped in `<Tooltip text={tooltip} announce={false}>`. `LabelRow` passes `tooltip={entry.description || undefined}`.

- [x] **Step 1: Failing tests:** hovering a skill name in a StatBlock with a description shows the description text; the trigger has no `aria-describedby`; click still toggles `aria-expanded`; axe clean while hovered; print view (`forceOpen`/print test, if one exists) renders no tooltip.
- [x] **Step 2: Run** `npx vitest run src/features/stat-block` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(web): stat block names show rule text on hover`

### Task 10: /careers skill and talent descriptions

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Rules/Dtos/CareerDtos.cs` (`CareerSkillOptionDto` + `Description`), `Dtos/Common.cs` (`TalentRef` + `Description`), `src/WFRP.Api/Filtering/RulesEnrichment.cs:60-70` (and the career query's `Include`s if the descriptions are not loaded)
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (`talentRefSchema`, `careerSkillOptionSchema` + `description: z.string()`), `src/WFRP.Web/src/features/careers/CareerDetail.tsx` (`:63-80`, `:136-138`)
- Test: `tests/WFRP.Api.Tests/Rules/CareersTests.cs`, `src/features/careers/CareerDetail.test.tsx`

**Interfaces:**
- Produces: `CareerSkillOptionDto(string Slug, string Name, string Characteristic, string Type, bool IsGrouped, string? Specialisation, string Description)`; `TalentRef(string Slug, string Name, string Description)` (only careers use it). Specialised/grouped skills carry the base skill's description; wildcard families carry none (no `TalentRef`).
- CareerDetail: each skill option and each talent (`talent` and every `from` entry) renders as `Disclosure` with `tooltip={description}` and the description as panel body; wildcard family stays plain text. Local `openIds` state in CareerDetail, same toggle idiom as StatBlock.

- [x] **Step 1: Failing tests:** API — a known career's skill option and talent option JSON carry non-empty `description`; a choose-N talent's `from` entries each carry one. Web — hovering a skill name shows its description; clicking opens the disclosure panel with it; wildcard family has no disclosure button; axe clean.
- [x] **Step 2: Run** (sequentially) `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CareersTests"`, `npx vitest run src/features/careers` — FAIL.
- [x] **Step 3: Implement.** **Step 4: Run** both — PASS.
- [x] **Step 5: Commit** `feat: career skills and talents show descriptions (disclosure + tooltip)`

### Task 11: A tooltip on every button

**Files:**
- Create: `src/WFRP.Web/src/test/expectButtonTooltips.ts`
- Modify: every non-test `.tsx` under `src/WFRP.Web/src` containing `<button` (list with `rtk proxy grep -rln "<button" src --include=*.tsx | grep -v test`)
- Test: the existing page tests named below

**Interfaces:**
- Produces: `export function expectEveryButtonHasTooltip(root: HTMLElement): void` — fails naming each `button` (by accessible name) with no `closest('[data-tooltip]')`.
- Wording: icon-only buttons → `announce={false}`, text = their `aria-label` (e.g. `Randomise Sex`). Text buttons → announced, one short line saying what happens (e.g. `Save` → `Save this character to your account`; `Re-roll` → `Roll this step again`; `Pick` → `Choose this step by hand`; pills/choice options → visual-only, text = rule text where it exists (already done) or the option's effect). Disclosure triggers are covered by Task 9 only when they have a description; others get `announce={false}` with `Show details`/`Hide details`. Disabled buttons: same text as enabled.

- [x] **Step 1: Write the helper and failing calls** at the end of one render test in each of: `tests/npc-maker/NpcMakerBuilder.test.tsx`, `tests/character-builder/CharacterBuilder.test.tsx`, `src/features/stat-block/StatBlock.test.tsx`, `src/features/careers/CareerDetail.test.tsx`, `src/features/bestiary/BestiaryDetail.test.tsx`, `src/features/encounters/EncounterRunner.test.tsx`, `src/features/settings/BookSettings.test.tsx`, `src/features/shared/SiteHeader.test.tsx`, `src/features/auth/CompleteProfile.test.tsx`.
- [x] **Step 2: Run** `npx vitest run` — those FAIL listing untooltipped buttons.
- [x] **Step 3: Wrap** every button; prefer adding the `Tooltip` inside small shared components (StepRow, Disclosure, PickPills) over each call site.
- [x] **Step 4: Run** `npx vitest run` — whole suite PASS (axe tests included).
- [x] **Step 5: Commit** `feat(web): every button has a tooltip`

### Task 12: Documentation

**Files:**
- Modify: `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md` (§ Voice and Tone near `:92`, § step-row `:116-123`, § State Patterns Stale row `:133`)
- Modify: `docs/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md` (§ buttons `:323`)
- Modify: `.claude/skills/gardenofmorr-parchment-style/SKILL.md`

Content (spec Goal 10): capitalisation rule *"Statements, statuses and notifications start with a capital letter; game names (races, careers, skills, talents) take the book's capitalisation; wire values stay lowercase and never reach the screen raw."* + Do `Applied — Human` / Don't `applied — human`; Stale row = `Choice Invalid due to Changes` + Re-roll / Pick; racial step lists names; PC builder Sex/Race/Starting-career pickers (Table 2-5 only); every button has a tooltip (icon buttons visual-only), pills for short fixed lists; skill one-liner pointing at `features/shared/Tooltip.tsx` and `features/shared/pickers.tsx`.

- [x] **Step 1: Edit** the three files.
- [x] **Step 2: Commit** `docs: capitalisation rule, stale pattern, tooltips and pickers`

### Task 13: Full verification and Chrome check

- [x] **Step 1:** `cd src/WFRP.Web && npm test` (token lint + vitest) — all PASS; `npm run build` — clean.
- [x] **Step 2:** Stop the Testing API; `dotnet test` from repo root — all PASS (a lone `CreateAuthClient` host-start timeout: rerun that class alone and report it).
- [x] **Step 3:** Start the Testing API (command in the session notes: `ASPNETCORE_ENVIRONMENT=Testing`, `--urls http://localhost:5109`, `Spa__Directory=src/WFRP.Web/dist`); sign in at `/__test/simulate-login/Google/gm1`.
- [x] **Step 4:** In Chrome at desktop width and at 375px (use a 375px same-origin iframe if window resize does not apply), walk `/npcs/new` (As PC from Scratch → Randomise all, open every Pick, change race to trigger stale rows), `/characters/new` (same plus Starting career pick), a saved character, `/careers` → a career detail, `/bestiary/<slug>`. Hover tooltips near the right edge. Check: no horizontal overflow (`document.documentElement.scrollWidth <= clientWidth`), no clipped tooltips, aligned step rows, readable contrast.
- [x] **Step 5:** Fix anything found on this branch (test-first where behaviour), rerun Step 1, commit `fix(web): styling issues from Chrome check`.

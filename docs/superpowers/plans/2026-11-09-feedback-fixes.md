# 2026-11-09 Feedback Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the NPC Maker career-choice and Save bugs, give every live-preview name its rule text, and apply the playtest polish to the NPC Maker, stat block and site-wide inputs/scrollbars.

**Architecture:** Server-side root-cause fixes in `NpcGenerationEndpoints` (keep prior picks; enrich the draft with rule text) and one flag on `SpecialRuleDto`; everything else is client presentation in `WFRP.Web` through the one `StatBlock` renderer (AD-12) and shared icon/notice primitives.

**Tech Stack:** .NET 10 Minimal APIs + xUnit (`tests/WFRP.Api.Tests`), React 19 + TS + Tailwind 4 + Vitest/RTL (`src/WFRP.Web/tests`, colocated `*.test.tsx`).

**Spec:** `docs/superpowers/specs/2026-11-09-feedback-fixes-design.md`

## Global Constraints

- AD-12: one `StatBlock` renderer; fix shared issues there, never fork.
- AD-13: client never computes a rule value; AD-16: choice resolution only server-side.
- No hex/rgb/hsl literals outside `src/WFRP.Web/src/styles/tokens.css`; lint enforces it.
- No new npm/NuGet dependencies; icons are inline SVG using `currentColor`.
- Every icon-only button keeps an `aria-label` equal to its old text (`Randomise all`, `Pick {label}`, `Randomise {label}`, `Expand all`, `Collapse all`); disclosures keep `aria-expanded`; ≥44px hit target (`min-h-11 min-w-11`); AXE-clean.
- Motion only under `@media (prefers-reduced-motion: no-preference)`.
- `data/seed/*.seed.json` untouched.
- Commit after each task; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Test commands:
- API: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~<Name>"`
- Web: `cd src/WFRP.Web && npx vitest run <path>`; full: `npx vitest run`, `npm run lint`, `npm run build`

## Review Focus

- Picking a group, then rolling the Career choices dice → dice re-rolls every multi-option group (earlier picks NOT pinned). Test in Task 1.
- Changing career after picks → groups reset to the new career's (existing rule must still hold). Test in Task 1.
- Reopening `/npcs/:id` with a pick whose slug matches options in two groups (same talent in two "or" groups) → assigned to one group only, never both. Test in Task 5.
- Same talent from two sources (racial + random) in the preview → one entry, one disclosure, Expand all shows it once. Test in Task 4.
- Weapon with qualities but no description/special → still disclosable (qualities move into the panel); weapon with nothing → `Name: BS 42%`. Tests in Task 10.

---

### Task 1: Server keeps earlier career-choice picks

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs:686-702` (step 8)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`

**Interfaces:**
- Produces: `/api/npcs/generate` semantics — a request with `careerChoiceSelections` and no career change keeps every incoming `draft.careerChoiceGroups[].chosenSlug`, overlaid by the request's selections. A `steps: ["careerChoices"]` roll does not seed prior picks.

- [x] **Step 1: Write failing tests** (pattern of `ExplicitChoiceGroupPick_RecordsTheSlug_AndDropsUnresolvedCount`, career `outlaw`, human)
  - `TwoSequentialPicks_OnDifferentGroups_BothStayChosen`: seed; pick group A (first multi-option group); post again with the returned draft picking group B (another multi-option group, any kind). Assert A's `chosenSlug` unchanged and B's set; `unresolvedGroupCount == before - 2`. Pick groups/slugs dynamically from the seeded `careerChoiceGroups` (first two groups with `options.length > 1`, `options[0].slug`/`options[1].slug`) so the test doesn't hard-code seed data.
  - `RollingCareerChoices_AfterAPick_ReRollsEveryGroup`: seed, pick group A = its option[1]; post `steps: ["careerChoices"]` with a fixed die source if the test fixture supports one, else assert `unresolvedGroupCount == 0` (every group resolved by the roll).
  - `ChangingCareer_AfterPicks_ResetsGroups`: seed outlaw, pick A, post `careerSlug: "boatman"`; assert no group key/slug from outlaw survives (groups equal a fresh boatman seed's group count with `chosenSlug` null on multi-option groups).
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~NpcGenerationEndpointsTests"` — expect the first test to FAIL (A's `chosenSlug` null).
- [x] **Step 3: Implement.** Before calling `ResolveCareerChoicesAsync`, when `!steps.Contains("careerChoices")`, build the selection map from `draft.CareerChoiceGroups.Where(g => g.ChosenSlug is not null && g.Options.Count > 1)` as `$"{g.Kind}:{g.GroupIndex}" → g.ChosenSlug`, then overlay `request.CareerChoiceSelections`. Pass the merged map. Career change already empties `draft.CareerChoiceGroups` (line 679) so nothing stale seeds.
- [x] **Step 4: Run** same filter — all PASS, including existing `ChoiceGroupSelection_NotAmongAlternatives_Refuses`.
- [x] **Step 5: Commit** `fix(api): keep earlier career choice picks when picking another group`

### Task 2: Draft carries skill/talent rule text (`ruleTexts`)

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (`NpcDraftDto` init props; response assembly ~line 866)
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (`npcDraftSchema` ~419 and the second draft schema ~382 if it is the same shape)
- Test: `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs`

**Interfaces:**
- Produces (C#): `public sealed record NpcRuleTextDto(string Name, string Description);` and on `NpcDraftDto`: `public IReadOnlyDictionary<string, NpcRuleTextDto> RuleTexts { get; init; }` (default empty), keyed `"skill:{slug}"` / `"talent:{slug}"`. Covers every skill/talent slug in `RacialSkills`, `RacialTalents`, `RandomTalents`, `Entry.Skills/Talents`, and **every option** of every `skill`/`talent` career choice group. Rebuilt every response (client copy ignored). Uses `db.Skills`/`db.Talents` ignoring the book filter, same as the saved-character resolver path.
- Produces (TS): `ruleTexts: z.record(z.string(), z.object({ name: z.string(), description: z.string() })).default({})` on `npcDraftSchema`; `NpcDraft['ruleTexts']`.

- [x] **Step 1: Failing test** `Generate_ReturnsRuleTexts_ForRacialSkillsAndEveryChoiceOption`: seed human outlaw; assert `ruleTexts` has `skill:{racialSkills[0].skillSlug}` with non-empty `name`/`description`, and for every option of every skill/talent group a `"{kind}:{slug}"` key.
- [x] **Step 2: Run** — FAIL (property missing).
- [x] **Step 3: Implement** a private `static async Task<IReadOnlyDictionary<string, NpcRuleTextDto>> RuleTextsAsync(RulesDbContext db, NpcDraftDto draft, CancellationToken ct)` — two `WHERE Slug IN (...)` queries; set `RuleTexts` in the final `draft with { ... }`. Add the zod field.
- [x] **Step 4: Run** API filter + `npx vitest run tests/npc-maker` — PASS.
- [x] **Step 5: Commit** `feat(api): enrich NPC drafts with skill and talent rule text`

### Task 3: `SpecialRuleDto.HasTestBonuses`

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Rules/Dtos/StatBlockDtos.cs:38`, `src/WFRP.Api/Filtering/RulesEnrichment.cs:128`, any other `new SpecialRuleDto(` site (grep)
- Modify: `src/WFRP.Web/src/lib/schemas.ts:130` (`specialRuleSchema`), `src/WFRP.Web/src/features/stat-block/types.ts` (`EnrichedSpecialRule`), `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts`, `npcDraftAdapter.ts` `entryContent` mapping
- Test: existing statblock endpoint tests file under `tests/WFRP.Api.Tests` (grep `statblocks/`)

**Interfaces:**
- Produces: `SpecialRuleDto(string Slug, string Name, string Text, IReadOnlyList<TestLineDto> Lines, bool HasTestBonuses = false)`; TS `hasTestBonuses: z.boolean().default(false)`; `EnrichedSpecialRule.allBonusesApplied?: boolean` set by adapters as `hasTestBonuses && lines.length === 0` (display mapping, not rule maths: "every bonus folded into a skill" ⇔ the server surfaced no line for it).

- [x] **Step 1: Failing test** `StatBlockDetail_Gor_SilentAsTheBeasts_HasTestBonusesAndNoLines` (`GET /api/statblocks/gor`): rule `silent-as-the-beasts-of-the-woods` has `hasTestBonuses == true`, `lines` empty. Adapter test in `StatBlockAdapter.test.ts`: such a rule maps to `allBonusesApplied: true`; a rule with lines maps to `false`.
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement** `HasTestBonuses: x.SpecialRule.TestBonuses.Any()` (ensure the include/projection loads it), zod + adapters.
- [x] **Step 4: Run** — PASS.
- [x] **Step 5: Commit** `feat(api): flag special rules that carry test bonuses`

### Task 4: Live preview uses rule text; duplicates on Expand all

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` (`toStatBlockData` 131-200)
- Modify (if root cause is there): `src/WFRP.Web/src/features/stat-block/StatBlock.tsx` (`LabelRow` 96-160, `disclosableIds` 241)
- Test: `src/WFRP.Web/tests/npc-maker/npcDraftAdapter.test.ts`, `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`

**Interfaces:**
- Consumes: `NpcDraft['ruleTexts']` (Task 2).

- [x] **Step 1: Reproduce duplicates first.** Run the app (`run` skill / Testing mode: API `ASPNETCORE_ENVIRONMENT=Testing`, simulated login), build an NPC from scratch, Randomise all, click Expand all in the preview, note exactly what repeats. Suspects: (a) same slug in two talent sources → duplicate React key + same disclosure id; (b) `LabelRow` drops the `, ` after any slug in `openIds` even when the entry has no disclosure, so plain names run together; (c) a talent's `TestLineText` repeating the talent's own name. Record the finding in the commit message.
- [x] **Step 2: Failing tests.**
  - `toStatBlockData uses ruleTexts name and description for racial, random and chosen talents and skills` — a draft with `ruleTexts: { 'talent:acute-hearing': { name: 'Acute Hearing', description: 'X' }, ... }` → entry `name === 'Acute Hearing'`, `description === 'X'`.
  - `toStatBlockData lists a talent once when racial and random both hold it`.
  - In `StatBlock.test.tsx`: `Expand all shows each talent name exactly once` (render data with a duplicate-source talent and one description-less entry; click Expand all; `getAllByText('Acute Hearing')` length 1, and the plain entry still followed by `, `).
  - Plus a test pinning whatever Step 1 found, if not covered above.
- [x] **Step 3: Run** `npx vitest run tests/npc-maker/npcDraftAdapter.test.ts src/features/stat-block/StatBlock.test.tsx` — FAIL.
- [x] **Step 4: Implement**: lookup helper `ruleText(kind, slug)` falling back to `titleCase(slug)`/`''`; dedupe talents by slug (first source wins, `lines` kept); in `LabelRow` suppress the comma only when the entry actually rendered an open `Disclosure`; fix Step 1's cause in the shared component.
- [x] **Step 5: Run** — PASS; `npx vitest run` whole web suite green.
- [x] **Step 6: Commit** `fix(web): live preview shows rule text for every skill and talent, no duplicates on expand all`

### Task 5: Save keeps the NPC; reopen restores picks

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (state init ~199, reopen effect 203-213, `save.onSuccess` 254-258)
- Modify: `src/WFRP.Web/src/features/npc-maker/npcDraftAdapter.ts` (`fromCharacterDocument` 70-94; new helpers)
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`, `src/WFRP.Web/tests/npc-maker/npcDraftAdapter.test.ts`

**Interfaces:**
- Produces:
  - `navigate(`/npcs/${saved.id}`, { state: { draft, name } satisfies SavedNpcState })`, `type SavedNpcState = { draft: NpcDraft; name: string }` (exported from `NpcMakerBuilder.tsx`).
  - `fromCharacterDocument` additionally restores `racialSkills` (doc skills with `source` starting `race:`), `racialTalents` (talents `race:`), `randomTalents` (talents `source === 'table:2-4'`, expanded by `times`).
  - `export function careerPicksFromDocument(doc: Record<string, unknown>): { kind: 'skill' | 'talent' | 'trapping'; slug: string }[]` — skills/talents with `source` starting `career:`, trappings from `equipment.trappings`.
  - `export function selectionsForPicks(groups: NpcChoiceGroup[], picks: ReturnType<typeof careerPicksFromDocument>): Record<string, string>` — for each multi-option group, the first unused pick of the same kind among its options; a pick is used at most once.

- [x] **Step 1: Failing tests.**
  - Builder: `after Save the builder keeps the full draft instead of rebuilding it` — render `NpcMakerStart`-equivalent route `/npcs/new` with `initialDraft` holding a racial talent + a chosen career talent; stub `POST /api/characters` → `{ id: 'abc', ... }`, `GET /api/characters/abc` → a thin document; click Save; assert the preview still shows the racial talent and the chosen talent (use routes `/npcs/new` and `/npcs/:id` both registered — extend `renderWithProviders` usage as the existing tests do).
  - Adapter: `fromCharacterDocument restores racial skills/talents and random talents`; `selectionsForPicks assigns one pick to one group even when two groups offer it`.
  - Builder: `reopening a saved NPC re-resolves its career picks` — stub generate twice; assert the second generate body has `careerChoiceSelections` built from the doc.
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement.** Initial `draft`/`name` from `useLocation().state as SavedNpcState | null` when present; the reopen effect skips rehydration when state was carried (still uses `loadQuery.data.version` for If-Match). Otherwise rehydrate, then `generate.mutate({ draft: reopened }, { onSuccess: (d) => { const sel = selectionsForPicks(d.careerChoiceGroups, picks); if (Object.keys(sel).length) generate.mutate({ draft: d, careerChoiceSelections: sel }); } })` — replaces the `statBlockSlug`-only call.
- [x] **Step 4: Run** `npx vitest run tests/npc-maker` — PASS.
- [x] **Step 5: Manual check** in the running app: from scratch → Randomise all → pick two choices → Save → NPC unchanged; reload page → same picks. Confirm `POST /api/characters` returns 201 (no swallowed 400).
- [x] **Step 6: Commit** `fix(web): saving an NPC keeps it; reopening restores career picks`

### Task 6: Shared icons + icon-button style

**Files:**
- Create: `src/WFRP.Web/src/features/shared/icons.tsx`
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (add `.icon-button` in a `@layer components` block)
- Test: `src/WFRP.Web/src/features/shared/icons.test.tsx`

**Interfaces:**
- Produces: `export function DiceIcon(): JSX.Element` (the `⚄` glyph in an `aria-hidden` span, `text-[2.1rem] leading-none`), `PickIcon`, `ExpandAllIcon`, `CollapseAllIcon` — each `aria-hidden="true"` SVG, `width/height` 26 (pick) / 30 (stars), `stroke="currentColor"`. Shapes from mockup `.superpowers/brainstorm/111878-1794225051/content/icons.html`: Pick = option B (tick + three lines); Expand = option D out-arrows (8 arrows, `viewBox="-12 -12 24 24"`, circle r 2.6, arrow from r 2.6 to 10.5 with head at tip); Collapse = option D in-arrows (head at r 4.2). Use `<path>` per arrow generated with `[0,45,…,315].map(rot => <path transform={`rotate(${rot})`} …/>)` — no `<use href="#id">` (duplicate ids across instances).
- `.icon-button`: `inline-flex min-h-11 min-w-11 items-center justify-center rounded text-terracotta`; hover/focus-visible: `text-blood bg-parchment-mid`; under `prefers-reduced-motion: no-preference`: `transition` on color/transform, hover `scale(1.12)`, active `scale(.92) rotate(-12deg)`; `:disabled` → `text-ink-faint`, no hover change.

- [x] **Step 1: Failing test**: each icon renders an `aria-hidden` element; ExpandAllIcon renders 8 arrow paths.
- [x] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS; `npm run lint` (token lint) clean.
- [x] **Step 5: Commit** `feat(web): shared dice, pick and expand/collapse icons`

### Task 7: NPC Maker step rows and choice picker

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/StepRow.tsx`
- Test: `src/WFRP.Web/tests/npc-maker/StepRow.test.tsx`

**Interfaces:**
- Consumes: Task 6 icons/`.icon-button`; Task 2 `ruleTexts`.
- Produces: `ChoiceGroupPicker({ groups, ruleTexts, onPick })` — new prop `ruleTexts: NpcDraft['ruleTexts']`.

- [x] **Step 1: Failing tests.**
  - `Pick button is an icon with aria-label "Pick {label}"` (no visible text "Pick").
  - `ChoiceGroupPicker groups skill and talent choices under "Skills" and "Talents" headings`.
  - `each choice option has a disclosure with its rule text` — click the option's disclosure toggle (`aria-expanded` false→true) and see the description; picking the option is still a separate `role="radio"` button.
  - `"— pick one" uses the micro size` (class includes `text-[length:var(--fs-micro)]`).
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement.** Pick button → `.icon-button` + `<PickIcon/>`; dice button → `.icon-button` + `<DiceIcon/>`; widen last grid column to `56px`. Picker: render trapping groups under "Trappings" if any. Each option: the radio button (label) followed by a small disclosure caret button (`aria-expanded`, `aria-controls`, `aria-label="About {label}"`) toggling a panel with `ruleTexts[`${kind}:${slug}`].description` — reuse `Disclosure` from `stat-block/Disclosure.tsx` if its API allows a separate trigger; else a local button following its idiom. No disclosure when no rule text. Update `NpcMakerBuilder.tsx:533` to pass `ruleTexts={draft.ruleTexts}`; `CharacterBuilder.tsx` callers pass theirs or `{}`.
- [x] **Step 4: Run** `npx vitest run tests/npc-maker tests/character-builder` — PASS (update existing assertions that clicked text "Pick" to use the role/name).
- [x] **Step 5: Commit** `feat(web): icon step controls and described career choices`

### Task 8: NPC Maker builder polish

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx`, `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx`, `src/WFRP.Web/src/features/shared/InlineError.tsx` (`InlineFrame`)
- Modify: `src/WFRP.Api/Endpoints/Npcs/NpcStepOptions.cs:33`
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`, `NpcMakerStart.test.tsx`, API options test (grep `npcs/options`)

**Interfaces:**
- Produces: `NpcStepOptions.Sexes = ["male", "female"]`; `export function characteristicLabel(key: string): string` in `npcDraftAdapter.ts` → `"Toughness (T)"` for `T`, full map WS Weapon Skill, BS Ballistic Skill, S Strength, T Toughness, Ag Agility, Int Intelligence, WP Will Power, Fel Fellowship, A Attacks, W Wounds, M Movement, Mag Magic; unknown key returned as-is. `export function capitalise(s: string): string`.

- [x] **Step 1: Failing tests.**
  - API: options `sexes[0] == "male"`.
  - `no Start over button in the builder`; `NpcMakerBuilder` no longer takes `onStartOver`.
  - `Randomise all is an icon button named "Randomise all"` with no visible text.
  - `Save sits in the live preview panel` — `within(region 'Live preview' container).getByRole('button', { name: 'Save' })`.
  - `sex and race show capitalised` — step value `Male`, `Human`; options text `Male`, `Female`.
  - `Free Advance options read "Toughness (T)"` (option value stays `T`).
  - `Characteristics Apply sits on its own right-aligned row end` — the form's Apply button has `ml-auto` (layout class assertion is acceptable here; RTL can't measure).
  - `Shallya's Mercy offer is a notice with heading "Shallya's Mercy"` (`getByRole('heading', { name: "Shallya's Mercy" })` inside the `role="alert"`) and Accept is a real styled button (`bg-blood`).
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement.**
  - Remove builder Start-over block (292-296) and `onStartOver` prop; `NpcMakerStart` stops passing it (its own picker-page "Start over" stays — that page has no other way back).
  - Randomise all → `.icon-button` + `<DiceIcon/>`, `aria-label="Randomise all"`, larger (`text-[2.6rem]` on the glyph wrapper).
  - Save: move under the preview (`<div className="mt-3 flex justify-end">`), keep `disabled` logic and the ConflictBanner/InlineError for save next to it.
  - Values via `capitalise`; `RACE_LABELS` kept for races.
  - Free Advance `<option>` text `characteristicLabel(k)`.
  - CharacteristicsPicker: form `flex flex-wrap items-end gap-3 w-full`, Apply `ml-auto`.
  - `InlineFrame` (shared — this is "the alert message" site-wide): `border-2 border-blood bg-parchment-light px-4 py-3 text-[length:var(--fs-body)] font-semibold shadow` with a leading `!`-free bold first line; optional `title?: string` prop rendered as `<h2 className="font-display text-blood ...">`. Shallya offer uses `InlineFrame title="Shallya's Mercy"`, offer text, Accept as `min-h-11 border border-woodcut bg-blood px-3 text-parchment-light`.
- [x] **Step 4: Run** `npx vitest run` + API options test — PASS; AXE tests in the file still pass.
- [x] **Step 5: Commit** `feat(web): NPC Maker polish from 2026-11-09 feedback`

### Task 9: Template picker headings and descriptions

**Files:**
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerStart.tsx` (`StatBlockPicker` 55-80)
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerStart.test.tsx`

- [x] **Step 1: Failing test** `template list shows each template as a heading with its description` — stub `/api/statblocks?kind=NPC` with `{ name: 'Road Warden', description: 'Patrols the roads.' }`; `getByRole('heading', { name: 'Road Warden' })` and text `Patrols the roads.`; clicking the card (button named `Road Warden`) still loads it.
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement**: each item a `CARD`-styled button containing `<h2 className={CARD_TITLE}>` name + `<p>` description (when present). Applies to the bestiary-entry path too (same component).
- [x] **Step 4: Run** — PASS. **Step 5: Commit** `feat(web): NPC template picker shows headings and descriptions`

### Task 10: Stat block — icons, weapons, applied-bonus note, slaughter margin

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`, `src/WFRP.Web/src/features/stat-block/types.ts`, `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.ts`
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`, `src/WFRP.Web/src/features/bestiary/StatBlockAdapter.test.ts`

**Interfaces:**
- Consumes: Task 6 icons; Task 3 `allBonusesApplied`.
- Produces: `StatBlockData.slaughterMargin?: string` (adapter maps `slaughterMarginPrinted`).

- [x] **Step 1: Failing tests.**
  - `Expand all / Collapse all are icon buttons` — `getByRole('button', { name: 'Expand all' })` has no visible text; after click, name is `Collapse all`.
  - `a weapon with no description, special or qualities renders "Bow:" underlined` — text `Bow:` in an element with class `underline decoration-ink`; no disclosure button for it.
  - `a weapon's Special rule only appears inside its open panel` — not visible before toggle; after toggle panel shows description, each quality `Name: description`, and `Special: …` each in its own block element.
  - `a weapon with only qualities is disclosable`.
  - `a special rule with allBonusesApplied shows "Already included in skill values." in its panel`; one without doesn't.
  - `shows slaughter margin when present` — text `Slaughter Margin:` + `Challenging`; absent when undefined.
  - Print/export test (`BestiaryPrint.test.tsx`) still sees all panel content with every disclosure forced open.
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement.**
  - Toolbar button: `.icon-button`, `aria-label={allOpen ? 'Collapse all' : 'Expand all'}`, icon `allOpen ? <CollapseAllIcon/> : <ExpandAllIcon/>`; drop caret.
  - `WeaponRows`: disclosable when `description || specialRule || qualities?.length`; panel = description, then one `<div>` per quality `<i>{name}:</i> {description}`, then `<div><i>Special:</i> {specialRule}</div>`; remove the always-visible Special line; keep the qualities' names in the inline meta. Non-disclosable: `<span className="underline decoration-ink underline-offset-[0.15em]">{name}</span>:` then suffix.
  - `disclosableIds`: weapons filtered by the same disclosable predicate.
  - Special rule panel: append `<p className="mt-1 italic text-ink-muted">Already included in skill values.</p>` when `allBonusesApplied` (LabelRow gets it through `meta` for the Special Rules row).
  - Slaughter margin: a line `<b>Slaughter Margin:</b> {data.slaughterMargin}` directly under the secondary profile, same row style as Armour Points.
- [x] **Step 4: Run** `npx vitest run src/features/stat-block src/features/bestiary tests` — PASS.
- [x] **Step 5: Commit** `feat(web): stat block icon toggles, cleaner weapons, slaughter margin`

### Task 11: Site-wide scrollbars and inputs

**Files:**
- Modify: `src/WFRP.Web/src/styles/tailwind.css` (`@layer base`, line 68 block)
- Modify: inputs/selects that hard-code `min-h-11 border border-woodcut bg-parchment-light px-2` — `NpcMakerBuilder.tsx` (`PickSelect`, name, advances, characteristic inputs) and any others found by `grep -rn "border-woodcut bg-parchment-light" src` — strip the per-element look classes so the base style applies (keep width classes).
- Test: `src/WFRP.Web/tests/design-system/lint-tokens.test.ts` stays green; add `src/WFRP.Web/tests/design-system/base-inputs.test.ts` asserting `tailwind.css` contains rules for `input:not([type='checkbox']):not([type='radio'])`, `select`, `textarea` and `scrollbar-color`.

- [x] **Step 1: Failing test** (the CSS-content assertion above).
- [x] **Step 2: Run** — FAIL.
- [x] **Step 3: Implement** in `@layer base`:
  - `html { scrollbar-color: var(--woodcut) var(--band); scrollbar-width: thin; }`, `.bg-parchment *` / scrolling parchment panes: `scrollbar-color: var(--woodcut) var(--parchment-mid)`; `::-webkit-scrollbar { width: 10px; height: 10px }`, thumb `var(--woodcut)` rounded with 2px track-coloured border, track `var(--parchment-mid)`, thumb hover `var(--terracotta)`.
  - Text inputs/selects/textarea: `font: inherit; font-size: var(--fs-small); color: var(--ink); background: var(--parchment-light); border: 1px solid var(--woodcut); border-radius: 2px; padding: 0.25rem 0.5rem; min-height: 2.25rem;` focus-visible `outline: 2px solid var(--blood); outline-offset: 1px`. Keep the 44px target via the wrapping `label`/container `min-h-11` (already present on `PickSelect`'s wrapper and the name label) — verify each touched input sits in a `min-h-11` row.
- [x] **Step 4: Run** `npx vitest run` + `npm run lint` + `npm run build` — PASS; AXE tests green.
- [x] **Step 5: Manual look** in the app on `/npcs/new` and `/bestiary/<slug>`: scrollbars themed in both panes, inputs smaller, focus ring visible.
- [x] **Step 6: Commit** `feat(web): themed scrollbars and smaller parchment inputs`

### Task 12: Whole-branch verification

- [x] Run `dotnet test`, `cd src/WFRP.Web && npx vitest run && npm run lint && npm run build`. All green.
- [x] Walk the user's two repro paths in the running app (Randomise Boatman then change picks; hand-build Brute picking several options; Save; reload) and the bestiary Goblin/Gor pages. Note results.

# Advancement Tab (Advancement Plan 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Creation | Advancement tabs and toggleable preview on both builders, and everything inside the Advancement tab: the XP strip, the career path, the profile table, skill and talent chips, Special Training and Trappings. Each control drives one Plan 2 endpoint and reflects only what the server sent.

**Architecture:** One feature folder, `src/WFRP.Web/src/features/advancement/`, owns the tab: Zod schemas for Plan 2's wire shapes, one query (`GET /advancement`) and one action hook. Every action answers with the character plus the projection, and both go straight into the query cache. `CharacterBuilder` and `NpcMakerBuilder` mount the tab with `<AdvancementTab>`. `BuilderTabs` and `PreviewToggle` go in `features/shared/` because both builders use them. Three small server additions fill what the table, the chips and the dialogs need but Plan 2 does not send: profile rows, a wildcard flag and mastery labels, entry pick groups, and adding the starting career's trappings. They come first.

**Tech Stack:** React 19, TypeScript, TanStack Query 5, Zod 4, Tailwind 4 against `tokens.css`, Vitest + React Testing Library + vitest-axe; .NET 10 Minimal API + xUnit/Testcontainers for the three server tasks.

**Spec:** `docs/superpowers/specs/2026-11-17-advancement-design.md`. This plan covers goals 1–10, 14, 15 (the "Add {Career} trappings" button), 20 and 21, plus the client half of 11 and suggestions 1–11. Plans 1 and 2 (merged) cover the rest. Plan 2: `docs/superpowers/plans/2026-11-20-advancement-server.md`.

## Global Constraints

- AD-13: the client never decides legality, cost or what is open. Every enabled, dashed or ✓ state comes from the projection. Labels, costs and XP left come from the server. The client only adds the fixed copy below.
- AD-16: the client presents groups and collects picks; it never auto-picks.
- AD-12: the preview is the unmodified `StatBlock`.
- Site rules: WCAG AA, axe-clean, every button has a `Tooltip`. Statements and labels are capitalised. No colour literal outside `tokens.css`.
- Button scheme (`tests/design-system/button-scheme.test.ts`): pick one = `pill`, on/off = `aria-pressed`, open/close = `caret`. Buy/undo buttons are ≥ 24×24 CSS px. No horizontal scroll at 375px.
- Style per `.claude/skills/gardenofmorr-parchment-style/SKILL.md` (load it before writing any component).
- An unaffordable or blocked button is `aria-disabled="true"`, not `disabled`, so it keeps its tooltip and focus. Its click does nothing.
- Every state-changing call uses `apiPost`/`apiPut` from `lib/api-client.ts` (anti-forgery header included). A 409 shows `ConflictBanner`, whose Reload refetches the character and `/advancement`.
- Exact copy (verbatim from the spec):
  - "Save to start advancing"
  - "Pick your open Creation choices first."
  - "Save your Creation changes before buying advances."
  - "Your {career} purchases become permanent."
  - "Show the stat-block preview" / "Hide the stat-block preview"
  - "Needs {cost} XP, {available} available"
- Never touch `data/seed/*.seed.json`. Leave the untracked `Feedback.md`, `2026-11-13_Feedback.md`, `Advancement_Profile.png` alone.
- Commands, from the repo root:
  - .NET: `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~<Class>"`. Docker Desktop must be running. The first test of a run can hit a 5-minute host-start timeout; re-run before treating it as a failure.
  - Web: `npm --prefix src/WFRP.Web test -- --run <file>`, then `npm --prefix src/WFRP.Web run build`.
  - Contracts: `uv run --with pytest --with jsonschema --with referencing python -m pytest -q tools/contracts`.
- Branch `feat/advancement-tab` off `main`. Every commit ends `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Calls this plan makes (the user checks these)

1. **Award XP is one signed number box**, added to `xp.total` by `PUT`. A negative number corrects a mistake. The server's `xp_overspent` refuses going below Spent, and the client shows that refusal. No separate "set total" control.
2. **"Add {Career} trappings" is a new server action** (`POST /{id}/career/trappings`), not a client-built `PUT` as Plan 2 call 5 said. Resolving trapping picks into linked items is choice-group resolution, and AD-16 puts that on the server. `CareerTrappings.Add` already does it.
3. **The lock note comes from the server** (`AdvancementDto.LockNote`, also used by the `PUT` refusal). A pre-v4 paid lock gets its own text, "Creation steps are locked: XP was spent before purchases were logged.", instead of the misleading "Reset {career} to unlock." This settles the question left open after Plan 2.
4. **Saving a locked character saves the name only.** Save stays visible. It `PUT`s the stored document with the new name, so locked characters can be renamed again. This replaces Plan 2's stopgap of hiding Save on the NPC Maker.
5. **Locked Creation steps on the NPC page sit in a `<fieldset disabled>`**: native read-only, no per-control wiring.
6. **The NPC "Advances" box goes** (suggestion 11). The server's `advanceCount` input stays for now. Nothing sends it, so deleting it can wait for a cleanup.
7. **Live-region wording** (goal 21):
   - Buy: "Bought {label}. {available} XP left." (an NPC drops the XP sentence)
   - Undo: "Undid {label}. {xp} XP refunded."
   - Reset: "Reset {career}. {xp} XP refunded."
   - Finish: "Finished {career}."
   - Career entry: "Entered {career}."
   - " Needs GM approval." or " Special Training." is appended when the response flags it.
   - A refusal reads its server `message`.
8. **The phone table is a second markup of the same rows** (`sm:hidden` / `hidden sm:table`). `display: none` keeps the hidden copy out of the accessibility tree.

## Review Focus

1. **Double-click on +**: a second click while the first purchase is pending must not send a second request. Every action button is `aria-disabled` while any action is pending. Test: `ProfileTable.test.tsx` `ignores a second click while a purchase is pending`.
2. **The preview hidden at lg** must not be reachable by Tab or announced (anti-goal). Test: `PreviewToggle.test.tsx` `a hidden preview is removed, not just invisible`.
3. **An action response arriving after the user switched to Creation and edited** must not overwrite their unsaved steps. The steps rehydrate only when the Creation tab is clean. Test: `CharacterBuilder.test.tsx` `a purchase never overwrites unsaved Creation edits`.
4. **A wildcard skill ("Speak Language (any)") with blank text** is not sent. The Buy button in its spec prompt stays `aria-disabled` until text is typed. Test: `GroupChips.test.tsx` `a wildcard option asks for its specialisation before buying`.
5. **`localStorage` throwing (private mode)** leaves the preview at its default and the page working. Test: `PreviewToggle.test.tsx` `falls back to the default when storage throws`.

---

### Task 1: API — profile rows, lock note, wildcard flag, mastery labels

**Files:**
- Create: `src/WFRP.Api/Characters/ProfileTable.cs`
- Modify: `src/WFRP.Api/Endpoints/Characters/AdvancementDtos.cs`, `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs` (`Project`), `src/WFRP.Api/Endpoints/Characters/CharacterEndpoints.cs` (`CreationLockErrorAsync` uses the shared note)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterAdvancementEndpointsTests.cs`, `tests/WFRP.Api.Tests/Characters/CharacterLockTests.cs`

**Interfaces:**
- Produces:
  - `ProfileRowDto(string Key, int? Starting, string? StartingNote, int? Advance, int? Taken, int? Current)`.
  - `ProfileTable.Rows(JsonObject document, IReadOnlyDictionary<string, IReadOnlyList<ProfileBonus>> bonuses, IReadOnlyDictionary<string, string> talentNames, IReadOnlyDictionary<string, int> ceilings) : IReadOnlyList<ProfileRowDto>`.
    - 16 rows in order WS BS S T Ag Int WP Fel A W SB TB M Mag IP FP.
    - Starting: `StartingProfile.Apply` over `baseCharacteristics` with the held talents' bonuses (as `CharacterProfile.Current` does). SB/TB come from the starting S/T.
    - Current: Starting + `advances`. SB/TB come from the current S/T.
    - Advance: `ceilings[key] ?? 0`. Taken: `advances[key] ?? 0`. Both are null for SB TB IP FP.
    - StartingNote: "Includes {Talent} +{n}%" for Main keys, "+{n}" for the others, comma-joined; null with no bonus.
  - `ProfileTable.DraftRows(NpcCharacteristicsDto rolled, IEnumerable<HeldTalent> talents, IReadOnlyDictionary<string,int> advances, IReadOnlyDictionary<string,int> ceilings, ...)` is Task 2's. Share the row-building core between the two.
  - `AdvancementDto` gains `IReadOnlyList<ProfileRowDto> Profile`, `string? LockNote` and `bool StartingTrappingsMissing` (Task 3 fills it; `false` here).
    - Ceilings are `state.CurrentCareer.Scheme.Ceilings`, or `loaded.Current.CreatureBonus` for a creature career, keyed by `AdvanceKey.ToString()`.
  - `CharacteristicProgressDto` gains `int Step` (5 for Main keys, 1 otherwise; from `AdvanceKeys.StepFor`).
  - `OptionProgressDto` gains `bool NeedsSpec`: the option is an "any N" wildcard (`WildcardCount > 0`).
  - Skill labels: a skill the character knows reads "{name} +{m}%". `m` is the mastery the purchase reaches when `BuyKind` is mastery, else the held mastery. Nothing is added when `m` is 0.
  - `CreationLock.Note(int careerCount, int loggedCount, int xpSpent, int loggedXp, string careerName) : string?` in `src/WFRP.Rules/Advancement/CareerProgress.cs` beside `IsLocked`. It returns null when unlocked, otherwise one of:
    - "Creation steps are locked for good after a career change." (more than one career)
    - "Creation steps are locked while purchases exist. Reset {careerName} to unlock." (logged purchases)
    - "Creation steps are locked: XP was spent before purchases were logged." (otherwise)

    The `PUT` guard returns this text.

- [x] **Step 1: Write the failing tests**
  - `Advancement_ProfileRows_StartingCurrentAdvanceTaken`: Outlaw with `advances` WS 10, Int 5 (Free Advance), base WS 31. Expect the WS row to be Starting 31, Advance 10, Taken 10, Current 41. SB has Advance and Taken null. Expect 16 rows.
  - `Advancement_StartingNote_NamesTheTalent`: a character holding `very-strong`. Its S row has StartingNote "Includes Very Strong +5%" and Starting = base + 5.
  - `Advancement_CreatureCareer_ProfileShowsPackage`: an NPC entered into `brute` (as `ChangeCareer_NpcIntoCreatureCareer_AppliesPackage` does). The rows for the brute bonus keys have Advance = Taken = the bonus, and there are no buyable characteristics.
  - `Advancement_WildcardOption_NeedsSpec`: a career with a "(any)" skill option. That option has `needsSpec: true`; a fixed option has `false`.
  - `Advancement_KnownSkill_LabelShowsMastery`: in a second career offering a skill already held at mastery 0, the option's label ends " +10%" and `buyKind` is `mastery`.
  - `CharacterLockTests.Put_PreV4PaidCharacter_StaysLocked` also asserts the message "Creation steps are locked: XP was spent before purchases were logged.".
  - Rules: `CreationLock_Note_EachCase` in `tests/WFRP.Rules.Tests/CareerProgressTests.cs`.
- [x] **Step 2: Run them and confirm they fail.**
- [x] **Step 3: Implement** per Interfaces.
- [x] **Step 4: Run** `dotnet test tests/WFRP.Rules.Tests` and `dotnet test tests/WFRP.Api.Tests`; expect all green.
- [x] **Step 5: Commit** `feat(api): advancement projection carries profile rows, the lock note and wildcard flags`.

---

### Task 2: API — profile rows on unsaved drafts

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterGenerationEndpoints.cs` (`CharacterDraftDto`, near `:409`), `src/WFRP.Api/Endpoints/Npcs/NpcGenerationEndpoints.cs` (`NpcDraftDto`, near `:893`), `src/WFRP.Api/Characters/ProfileTable.cs`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterGenerationEndpointsTests.cs`, `tests/WFRP.Api.Tests/Npcs/NpcGenerationEndpointsTests.cs` (or the existing generate test file)

**Interfaces:**
- Consumes: `ProfileRowDto`, the row core from Task 1.
- Produces: both draft DTOs gain `IReadOnlyList<ProfileRowDto>? Profile`. It is null until a race is rolled.
  - Ceilings: the draft career's scheme (the `BuildCareerSchemeAsync` result already loaded there), or a creature career's bonus. Empty without a career.
  - Advances: the draft's `advances`.
  - It is computed in the same place as `Current`.

- [x] **Step 1: Write the failing tests**
  - `Generate_Draft_CarriesProfileRows`: generate a human Outlaw with Free Advance Int. The Int row has Advance 5, Taken 5, Current = Starting + 5; 16 rows.
  - `NpcGenerate_Draft_CarriesProfileRows`: the same for an NPC draft.
- [x] **Step 2: Run them and confirm they fail.**
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests`; expect all green.
- [x] **Step 5: Commit** `feat(api): drafts carry the profile table rows`.

---

### Task 3: API — entry pick groups, and adding the starting career's trappings

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs`, `src/WFRP.Api/Endpoints/Characters/AdvancementDtos.cs`
- Test: `tests/WFRP.Api.Tests/Characters/CharacterCareerChangeTests.cs`

**Interfaces:**
- Produces:
  - `EntryGroupDto(string Key, int Needed, IReadOnlyList<EntryOptionDto> Options)` and `EntryOptionDto(string Slug, string? Spec, string Label, bool NeedsSpec)`.
  - `GET /api/characters/{id}/career-options/{slug}/groups` returns `IReadOnlyList<EntryGroupDto>`: the groups entering `slug` needs picks for.
    - Every trapping group with more than one option (`trapping:{i}`).
    - For a creature career, also every skill group that is not a single fixed option (`skill:{i}`) and every talent group with more than one option (`talent:{i}`).
    - Owner-only; 404 for an unknown slug. The target loads with `AdvancementStateLoader.CareerAsync(..., saved: false, ...)`.
  - `POST /api/characters/{id}/career/trappings` with body `FinishRequest` (reusing `Picks`). It adds the **starting** career's trappings via the trapping half of `ResolveEntry` plus `CareerTrappings.Add`, then answers `AdvancementActionResponse` with `XpCost` 0.
    - Not blocked by the lock or by open creation choices (decided 7).
    - A missing pick refuses with `career-pick-missing`.
    - `RequireAuthorization`, `AntiforgeryEndpointFilter`, `DocumentGuards.SaveAsync`.
  - `AdvancementDto.StartingTrappingsMissing`: true when the character holds none of the starting career's trapping options (`CareerTrappings.Holds` over every option of every group) and the career has any.
  - Fix the stacked doc comments on `AdvancementActionResponse`/`CareerOptionDto` in `AdvancementDtos.cs`.

- [x] **Step 1: Write the failing tests**
  - `EntryGroups_Outrider_ListsTrappingAlternatives`: the keys are `trapping:0`, `trapping:2`; `trapping:0` offers the Bow/Crossbow/Bolts options.
  - `EntryGroups_CreatureCareer_ListsSkillAndTalentPicks`: for an NPC, `brute` lists its skill/talent groups with alternatives; wildcard options have `needsSpec: true`.
  - `AddStartingTrappings_AddsThemAndClearsTheFlag`: an Outlaw saved with no equipment has `startingTrappingsMissing: true`. Posting the picks adds the trappings, and the response has it `false`.
  - `AddStartingTrappings_Locked_StillWorks`: after one purchase it still returns 200.
- [x] **Step 2: Run them and confirm they fail.**
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests`; expect all green.
- [x] **Step 5: Commit** `feat(api): career entry pick groups and adding a starting career's trappings`.

---

### Task 4: Web — advancement schemas, query, action hook, announcer

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/schemas.ts`, `src/WFRP.Web/src/features/advancement/useAdvancement.ts`
- Modify: `src/WFRP.Web/src/lib/schemas.ts` (delete `advanceResponseSchema`; add `profile: z.array(profileRowSchema).nullable().default(null)` to `characterDraftSchema` and `npcDraftSchema`; `profileRowSchema` lives here so the draft schemas can use it)
- Test: `src/WFRP.Web/tests/advancement/useAdvancement.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–3 wire shapes. Field names are camelCase of the C# records.
- Produces:
  - Zod schemas `advancementSchema`, `advancementActionResponseSchema`, `careerOptionSchema`, `entryGroupSchema`, and `profileRowSchema` (in `lib/schemas.ts`), with types `Advancement`, `AdvancementActionResponse`, `CareerOption`, `EntryGroup`, `ProfileRow`.
  - `advancementKey(id: string) => ['character-advancement', id]`.
  - `useAdvancement(id: string | undefined)`: `useQuery` over `GET /api/characters/{id}/advancement`, `staleTime: 0`, enabled when `id` is set.
  - `useAdvancementAction(id: string, onDone: (r: AdvancementActionResponse, message: string) => void)` returns `{ run(path: string, body: object, message: (r) => string): void, pending: boolean, error: unknown, reset(): void }`.
    - `path` is relative to `/api/characters/{id}`.
    - On success it sets `['character', id]` to `r.character` and `advancementKey(id)` to `r.advancement`, invalidates `characterStatBlockKey(id)`, then calls `onDone` with the message.
    - `run` is a no-op while `pending`.
  - `useAnnouncer()` returns `{ message: string, announce(text: string): void, region: ReactNode }`. `region` is a `<p role="status" aria-live="polite" className="sr-only">`.
  - `useFieldPut(id: string, saved: CharacterResponse)` returns `{ save(edit: (doc) => doc): void, pending: boolean, error: unknown }`: a `useMutation` wrapper for the at-once `PUT`s (Award XP, Trappings, name when locked). It sends `edit(structuredClone(saved.document))` with `ifMatch: saved.version` and updates the same caches on success.

- [x] **Step 1: Write the failing tests**
  - `parses a recorded /advancement response`: fixture `src/WFRP.Web/src/features/advancement/__fixtures__/advancement.ts` (Outlaw, WS bought once). `advancementSchema.parse` succeeds and the WS `profile` row has `current` 46.
  - `an action writes the character and the projection into the cache and announces`: stub `fetch` for `POST …/advance`. After `run`, the query cache holds the new version and `onDone` receives "Bought WS +5%. 900 XP left.".
  - `ignores run while a request is pending`: two `run` calls send one request.
- [x] **Step 2: Run** `npm --prefix src/WFRP.Web test -- --run tests/advancement/useAdvancement.test.tsx`; expect FAIL.
- [x] **Step 3: Implement.** Delete `advanceResponseSchema` and its only user, `AdvancementPanel`'s mutation; Task 10 removes the panel itself. Keep the build green by pointing `AdvancementPanel` at `advancementActionResponseSchema` until then.
- [x] **Step 4: Run** the test file and `npm --prefix src/WFRP.Web run build`; expect PASS and a clean `tsc`.
- [x] **Step 5: Commit** `feat(web): advancement schemas, query and action hook`.

---

### Task 5: Web — Creation | Advancement tabs and the preview toggle

**Files:**
- Create: `src/WFRP.Web/src/features/shared/BuilderTabs.tsx`, `src/WFRP.Web/src/features/shared/PreviewToggle.tsx`
- Test: `src/WFRP.Web/src/features/shared/BuilderTabs.test.tsx`, `src/WFRP.Web/src/features/shared/PreviewToggle.test.tsx`

**Interfaces:**
- Produces:
  - `BuilderTabs({ label, tabs: { id: string; label: string; panel: ReactNode }[], selected: string, onSelect(id: string) })`.
    - WAI-ARIA APG tabs with automatic activation: `role="tablist"`, `role="tab"` + `aria-selected` + `aria-controls`, roving `tabIndex`, Left/Right wrap, Home/End.
    - Tabs carry the `pill` class. Every panel stays mounted; inactive ones get `hidden`.
  - `usePreviewShown(): [shown: boolean, setShown(v: boolean): void]`.
    - localStorage key `gom.preview`, values `"shown"`/`"hidden"`, every read and write in try/catch.
    - Default: shown when `matchMedia('(min-width: 1024px)').matches`, else hidden.
  - `PreviewToggle({ shown, onToggle, controls: string })`: a `caret` button labelled "Preview" with `aria-expanded={shown}`, `aria-controls={controls}` and the tooltip from Global Constraints.
  - `PreviewPane({ id, shown, onClose, children })`.
    - At `lg` it renders `children` in a pane when `shown`, else nothing.
    - Below `lg`, `shown` opens a full-screen native `<dialog>` (`showModal`, as `ExportDialog` does) with a Close button. Escape or Close calls `onClose` and returns focus to the toggle.
    - Use `matchMedia` for the breakpoint (one listener, cleaned up).
  - Layout contract for Task 10: the grid is `lg:grid-cols-2` only when the preview is shown at `lg`; otherwise the working side spans the full width.

- [x] **Step 1: Write the failing tests**
  - `BuilderTabs`: `arrow keys move and activate the tab`, `Home and End jump`, `both panels stay mounted; the inactive one is hidden`, and axe clean.
  - `PreviewToggle`:
    - `remembers the choice across mounts`
    - `falls back to the default when storage throws` (stub `localStorage.getItem`/`setItem` to throw)
    - `a hidden preview is removed, not just invisible`: at lg with `shown` false, `queryByRole('region', { name: 'Preview' })` is null and the preview's buttons are not focusable
    - `below lg it opens a dialog and Escape returns focus to the toggle`
    - axe clean
- [x] **Step 2: Run** both files; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** both files, then `npm --prefix src/WFRP.Web test -- --run tests/design-system/button-scheme.test.ts`; expect PASS.
- [x] **Step 5: Commit** `feat(web): builder tabs and the preview toggle`.

---

### Task 6: Web — the profile table

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/ProfileTable.tsx`
- Test: `src/WFRP.Web/src/features/advancement/ProfileTable.test.tsx`

**Interfaces:**
- Consumes: `ProfileRow`, `Advancement['characteristics']`, `useAdvancementAction.run`.
- Produces: `ProfileTable({ rows: ProfileRow[], buy?: { characteristics: Advancement['characteristics']; blocked: string | null; pending: boolean; run: (path, body, message) => void; xpAvailable: number | null } })`.
  - Without `buy` (an unsaved draft) it shows values only.
  - **Main** block and **Secondary** block, each with four rows: Starting, Advance, Taken, Current. Null renders "—".
  - The Starting cell with a `startingNote` is wrapped in a `Tooltip` carrying the note.
  - The Taken cell of a key in `characteristics` holds:
    - "+" when `canBuy`. It posts `/advance` with `{ kind: 'characteristic', key }`; message "Bought {key} +{step}{%|}. …".
    - "−" when `undoIndex` is not null. It posts `/purchases/{undoIndex}/undo`.
    - ✓ (text "At the ceiling", sr-only) when `taken >= ceiling`.
  - A "+" whose `affordable` is false is `aria-disabled` with the tooltip "Needs {cost} XP, {xpAvailable} available".
  - When `blocked` is set, every button is `aria-disabled` with `blocked` as its tooltip. `blocked` is the dirty note or "Pick your open Creation choices first.", decided by the caller.
  - While `pending`, every button is `aria-disabled`.
  - Below `sm`, the second markup has one row per key with columns Starting, Advance, Taken, Current and the buttons (Call 8).

- [x] **Step 1: Write the failing tests**
  - `renders Main and Secondary blocks with four rows; SB shows — in Advance and Taken`.
  - `+ buys one step and − undoes the latest`: assert the posted path and body.
  - `an unaffordable + is aria-disabled with the needs-XP tooltip`.
  - `blocked disables every button with the note as tooltip`.
  - `ignores a second click while a purchase is pending` (Review Focus 1).
  - `a draft table has no buttons`.
  - `the Starting tooltip names the talent`.
  - `axe clean at 375px and 1280px` (render inside a container of that width).
- [x] **Step 2: Run** the file; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the file; expect PASS.
- [x] **Step 5: Commit** `feat(web): the advancement profile table`.

---

### Task 7: Web — skill and talent chips, Special Training

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/GroupChips.tsx`, `src/WFRP.Web/src/features/advancement/SpecialTraining.tsx`
- Test: `src/WFRP.Web/src/features/advancement/GroupChips.test.tsx`, `src/WFRP.Web/src/features/advancement/SpecialTraining.test.tsx`

**Interfaces:**
- Consumes: `Advancement['skills' | 'talents' | 'specialTraining']`; the same `buy` props as Task 6; `GET /api/skills`, `GET /api/talents` (`rulesListSchema`, `staleTime: Infinity`, enabled only while the disclosure is open).
- Produces:
  - `GroupChips({ heading: 'Skills' | 'Talents', groups, buy? })`. One chip per group, with its options joined by "or".
    - `takenEarlier`: ✓ and the label, no button. Tooltip "Taken in an earlier career".
    - `takenThisCareer`: the label plus a × button posting `/purchases/{undoIndex}/undo`.
    - `open` with a `buyKind`: a + button posting `/advance` with `{ kind: buyKind === 'mastery' ? 'skillMastery' : buyKind, skillSlug|talentSlug, spec }`.
    - `closed`: the label muted, no button. Tooltip "Another option of this group is taken".
    - A `needsSpec` option's + opens an inline text input and a Buy button. Buy stays `aria-disabled` until the text is non-blank, then sends `spec`.
  - `SpecialTraining({ purchases, known: { skills: {slug, spec}[]; talents: Record<string, number> }, buy? })`.
    - A closed caret disclosure, "Special Training".
    - One search box over skills and talents. It excludes a non-grouped skill already known and a talent held `maxTimes` times (this filter only shortens the list; the server still decides).
    - Each result shows name, characteristic (skills), "200 XP" and Buy, posting `{ kind: 'specialTraining', specialTrainingKind, skillSlug|talentSlug, spec }`. A grouped skill (`isGrouped`) asks for its specialisation as above.
    - `purchases` render as chips with × undo and the tooltip "Bought as Special Training: outside this career, 200 XP".
    - `known` is read from the saved document by the caller.

- [x] **Step 1: Write the failing tests**
  - `GroupChips`:
    - `each status renders its look`
    - `+ buys and × undoes with the right body`
    - `a mastery option sends skillMastery`
    - `a wildcard option asks for its specialisation before buying` (Review Focus 4)
    - axe clean
  - `SpecialTraining`:
    - `closed by default and fetches nothing until opened`
    - `search excludes a known skill and a maxed talent`
    - `Buy sends a specialTraining purchase`
    - `bought items show as undoable chips`
    - axe clean
- [x] **Step 2: Run** both files; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** both files; expect PASS.
- [x] **Step 5: Commit** `feat(web): skill and talent chips and Special Training`.

---

### Task 8: Web — career path and the Finish, Change and Reset dialogs

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/CareerPath.tsx`, `src/WFRP.Web/src/features/advancement/CareerDialogs.tsx`, `src/WFRP.Web/src/features/advancement/PickGroups.tsx`
- Test: `src/WFRP.Web/src/features/advancement/CareerPath.test.tsx`, `src/WFRP.Web/src/features/advancement/CareerDialogs.test.tsx`

**Interfaces:**
- Consumes: `Advancement` (`history`, `taken`, `total`, `completed`, `finish`, `careerName`, `skills`, `talents`); `careerOptionSchema`, `entryGroupSchema`; `run`.
- Produces:
  - `CareerPath({ race: string, advancement, buy? })`.
    - An ordered list: "Born {Race}" ✓, then each earlier `history` item with ✓ "Completed" or "Left", then the current career with "{taken} of {total} taken" and `<progress value={taken} max={total}>` labelled by that text.
    - With `buy`, three buttons open the dialogs: **Finish career…**, **Change career…**, **Reset career…**. Each is `aria-disabled` under `blocked`, except Reset, which is never blocked by open creation choices (Plan 2 decided 17), only by `pending` and the dirty note.
  - `PickGroups({ groups: { key: string; needed: number; options: { slug: string; spec: string | null; label: string; needsSpec: boolean }[] }[], value: Record<string, {slug, spec}[]>, onChange })`. One fieldset per group: radio pills, or checkboxes when `needed > 1`, plus a text input for a `needsSpec` option. It never preselects (AD-16).
  - `FinishDialog`:
    - Shows "{advances} advances, {skills} skills, {talents} talents: {xp} XP" (NPC: no XP part).
    - Lists `PickGroups` for every unsatisfied group with more than one open option or a `needsSpec` option, built from `skills`/`talents` (keys `skill:{i}`/`talent:{i}`).
    - Confirm posts `/career/finish` with `{ picks }`. A refusal shows its message inside the dialog and keeps it open.
  - `ChangeDialog`:
    - Step 1 lists `GET /career-options` in three headed groups (Exits 100 XP, Other Basic careers 200 XP "needs GM approval", Creature careers), with a search box. A refused option is `aria-disabled` with its `refusal` as tooltip.
    - Step 2 (confirm) shows the cost, " Needs GM approval." when flagged, "Your {careerName} purchases become permanent.", the `trappingsGained` list and `PickGroups` from `GET /career-options/{slug}/groups`.
    - Confirm posts `/advance` with `{ kind: 'careerEntry', targetCareerSlug, picks }`.
  - `ResetDialog`: "Undo every {careerName} purchase and refund its XP?"; confirm posts `/career/reset`.
  - All three are native `<dialog>`s like `BackButton`'s, and focus returns to their trigger.

- [x] **Step 1: Write the failing tests**
  - `CareerPath`:
    - `lists Born, earlier careers with their status, and the current career's progress`
    - `Reset stays usable while creation choices are open; Finish and Change do not`
  - `CareerDialogs`:
    - `Finish shows the quote, asks every either/or pick and posts them in one request`
    - `Finish keeps the dialog open and shows the shortfall when XP is short`
    - `Change lists exits first, greys refused careers with the reason, and confirm states cost, GM note and permanence`
    - `Change collects trapping picks from the groups endpoint`
    - `Reset posts /career/reset`
    - axe clean with each dialog open
- [x] **Step 2: Run** both files; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** both files; expect PASS.
- [x] **Step 5: Commit** `feat(web): career path and the career dialogs`.

---

### Task 9: Web — XP strip and Trappings

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/XpStrip.tsx`, `src/WFRP.Web/src/features/advancement/TrappingsSection.tsx`
- Test: `src/WFRP.Web/src/features/advancement/XpStrip.test.tsx`, `src/WFRP.Web/src/features/advancement/TrappingsSection.test.tsx`

**Interfaces:**
- Consumes: `useFieldPut` (Task 4); `Advancement.xp`, `startingTrappingsMissing`, `careerName` of `history[0]`; `GET /api/trappings`, `/api/weapons`, `/api/armour` (`rulesListSchema`, `staleTime: Infinity`, enabled while the Add panel is open); `POST /career/trappings` and `GET /career-options/{startingSlug}/groups` (Task 3).
- Produces:
  - `XpStrip({ xp: { total; spent; available }, onAward(amount: number) })`.
    - Shows "Awarded {total}", "Spent {spent}", "Available {available}".
    - An "Award XP" number input (integer, may be negative, Call 1) and an Award button. It calls `onAward`; the caller saves via `useFieldPut` `xp.total + amount`.
    - Rendered for PCs only; never blocked.
  - `TrappingsSection({ document, onSave(edit: (doc) => doc), addStarting?: { careerName: string; run } })`.
    - One list of `equipment.weapons`, `equipment.armour`, `equipment.trappings` (with quantity) and `textTrappings` (with quantity). Names come from the server's stat block (`characterStatBlockToData` trappings/weapons/armour) passed in by the caller, so no slug is title-cased here.
    - Each row has Remove.
    - "Add" opens a panel. Either search over the three item lists and pick one, which adds `{weaponSlug, craftsmanship: 'Common', equipped: false}` / `{armourSlug, craftsmanship: 'Common'}` / `{trappingSlug, quantity}`. Or type text and a quantity, which adds a `textTrappings` row.
    - Every change saves at once through `onSave`. It works locked or unlocked and is never blocked.
    - When `addStarting` is given (`startingTrappingsMissing`), an "Add {careerName} trappings" button asks for any `PickGroups` picks, then posts `/career/trappings`.

- [x] **Step 1: Write the failing tests**
  - `XpStrip`:
    - `shows Awarded, Spent and Available`
    - `Award adds the typed amount`
    - `a server xp_overspent refusal is shown`: the caller renders `InlineError`; test via a small harness
  - `TrappingsSection`:
    - `lists every kind with quantity and removes one`
    - `adds a picked weapon`
    - `adds a text trapping with quantity`
    - `Add {Career} trappings posts the picks`
    - axe clean
- [x] **Step 2: Run** both files; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** both files; expect PASS.
- [x] **Step 5: Commit** `feat(web): XP strip and the Trappings section`.

---

### Task 10: Web — wire the Advancement tab into both builders

**Files:**
- Create: `src/WFRP.Web/src/features/advancement/AdvancementTab.tsx`
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` (delete `AdvancementPanel`, `ADVANCE_KEYS`, `PurchaseKind`), `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (delete the Advances box and its state; replace Plan 2's hidden-Save stopgap)
- Test: `src/WFRP.Web/tests/character-builder/CharacterBuilder.test.tsx`, `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: Tasks 4–9.
- Produces: `AdvancementTab({ id?: string, saved?: CharacterResponse, draftProfile: ProfileRow[] | null, race: string | null, dirty: boolean, statBlock?: StatBlockData, onConflictReload(): void })`.
  - **Unsaved** (`saved` undefined): `ProfileTable rows={draftProfile}` without `buy`, plus the note "Save to start advancing".
  - **Saved**, top to bottom: `XpStrip` (when `advancement.xp`), `CareerPath`, `ProfileTable`, `GroupChips` Skills, `GroupChips` Talents, `SpecialTraining`, `TrappingsSection`, the announcer region, `ConflictBanner`, and `InlineError` for refusals.
  - `blocked` is the first that applies: `dirty` gives "Save your Creation changes before buying advances."; `advancement.creationChoicesOpen` gives "Pick your open Creation choices first."; otherwise null.
  - Both builders:
    - `BuilderBar` gains `PreviewToggle`.
    - The body becomes `BuilderTabs` with "Creation" (today's steps column) and "Advancement".
    - The preview column becomes `PreviewPane`.
    - Default tab: Advancement when `saved` and `advancement.locked`, else Creation.
    - The lock note above the steps is `advancement.lockNote` (Call 3); the old fixed sentence goes.
    - The PC preview query runs only while the preview is shown (`useCharacterStatBlock(shown ? id : undefined)`) and refetches when shown again.
  - **Locked Save** (Call 4): Save stays visible. While locked it `PUT`s `{ ...saved.document, name }`, and the Name input stays editable.
  - **NPC Creation steps** sit in `<fieldset disabled={locked}>` (Call 5).
  - **Rehydrate** after an action only when `dirty` is false (Review Focus 3). Otherwise mark it pending and rehydrate on the next clean state.
  - Delete Plan 2's stopgap test expectation "offers no Save" and replace it with the locked-save test below.

- [x] **Step 1: Write the failing tests** (in the two builder test files):
  - `a new character shows Creation by default; the Advancement tab shows the draft table and "Save to start advancing"`.
  - `a locked character opens on Advancement and shows the server's lock note`.
  - `a locked character can be renamed: Save PUTs the stored document with the new name only`.
  - `a purchase never overwrites unsaved Creation edits` (Review Focus 3).
  - `dirty Creation steps block buying with the save-first note`.
  - `the NPC page has no Advances box; locked steps are disabled`.
  - `the preview toggle is in the bar on both pages`.
  - `axe clean on both tabs` for each builder.
- [x] **Step 2: Run** both files; expect FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** `npm --prefix src/WFRP.Web test` (whole suite) and `npm --prefix src/WFRP.Web run build`; expect all green, `tsc` clean, axe and button-scheme tests green. Then `dotnet test` once more.
- [x] **Step 5: Commit** `feat(web): the Advancement tab on the character and NPC pages`.

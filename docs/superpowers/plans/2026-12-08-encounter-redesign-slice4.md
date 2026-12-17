# Encounter redesign, slice 4: Add-combatants dialog (option A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Edit mode the GM opens an "Add combatants" `<dialog>`, picks saved characters, saved NPCs and bestiary entries (with copy counts) into an "Adding" basket while previewing each one's stat block, and commits the whole basket in one request. This replaces `AddCombatantPanel`.

**Architecture:** One new server route, `POST /api/encounters/{id}/combatants/batch`, adds every basket item in a single save, all or nothing. It shares one append helper with today's single-add route, so the reference checks (AD-11, via `CombatantResolver.ResolveAsync`), the duplicate-PC refusal, slot ids, continued copy lettering and `wounds` stay in one place. The client gets `AddCombatantsDialog`: a trigger button plus a modal built on the existing `BuilderTabs` (APG tabs, roving tabindex). Each tab follows CareerPicker's filter-combobox, listbox and preview layout, and the preview renders through the one `StatBlock` (AD-12). The basket is local state that lives only while the dialog is open. `EncounterRunner` changes only where the old panel was rendered.

**Tech Stack:** .NET 10 Minimal APIs, xUnit with the Postgres fixture; React 19, TanStack Query 5, Zod 4, Tailwind 4, Vitest, RTL, vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-08-encounter-manager-redesign-design.md` ("Edit mode", the Add combatants dialog paragraph; slice 4 in "Slices").

## Global Constraints

- Lands after slices 2 and 3. **The only change to `EncounterRunner.tsx` is replacing the `AddCombatantPanel` element (the `addPanel` const) with `AddCombatantsDialog` and its two props.** Keep the placement slice 2 left in place, and do not restyle or move anything else. Slice 2 is being planned in parallel and owns that file's layout.
- AD-11: every reference is checked on the server for every item. A character must be owned by the caller, a slug must resolve, and one bad item refuses the whole request with nothing saved. The server mints slot ids and `wounds`.
- AD-13: the client computes nothing. Copy counts are UI state only. Wounds, labels, ids and initiative all come from the server, and new combatants arrive with `initiative: null` (as today; entering Run rolls them).
- AD-12: the preview is `StatBlock`, fed by the existing adapters (`toStatBlockData` from `features/bestiary/StatBlockAdapter.ts`, `characterStatBlockToData` via `useCharacterStatBlock`). Never write a second renderer. Use the compact presentation slice 2 added to `StatBlock` (read `StatBlockProps` in `features/stat-block/StatBlock.tsx` and use it the way the Run stat block does). If slice 2 added none, use plain `<StatBlock data={…} />`.
- Book filter: the Bestiary tab lists `GET /api/statblocks?q=` (server-side `IBookFilter`; never filter books on the client). `booksExplicitlyEmpty` shows the existing copy: "No books are switched on." plus a "Choose books" link to `/settings`.
- Saved lists use `GET /api/characters?kind=pc|npc` under SavedList's key `['characters','list',kind]` with `staleTime: 0`. Search is a client-side name filter, as in `SavedList`.
- Duplicates (user decision 2026-12-08): the server refuses a saved **player character** that is already in the encounter, or that appears twice in one request, with `already_in_encounter`. Saved NPCs and bestiary entries may be added again. *Controller's interpretation:* the user's "characters only" means player characters. PC uses slice 1's test: a character whose `Kind` is not `"npc"` (null counts as PC).
- Copy lettering (user decision 2026-12-08): new copies continue the letters already in the encounter. With Bandit A and B present, adding Bandit ×2 gives C and D. This applies to both add routes, through the shared helper.
- Adding is Edit-only: the runner already renders the add UI only when `doc.mode === 'edit'`. Add no server mode gate (today's route has none).
- Copy counts are 1–20 (the server's `MaxCount`). A batch holds 1–50 items (`MaxBatchItems`, a sanity limit; `ponytail:` comment).
- A11y: AXE-clean; the tabs come from `BuilderTabs`. The dialog is a `<dialog>` opened with `showModal()`, labelled by its heading. Escape or Cancel closes it and returns focus to the trigger. The options listbox uses `aria-activedescendant`, as CareerPicker does. Every button sits in a `Tooltip`. Every `<button>` uses the `.btn`/`.icon-button`/`.pill` scheme (`button-scheme.test.ts`). Use no hex values, only token classes already used by CareerPicker; no new colour pairs.
- Copy (exact):
  - Trigger "Add combatants…" (tooltip "Pick characters, NPCs and bestiary entries to add"). Dialog heading "Add combatants". Tablist label "Combatant source". Tabs "Characters", "NPCs", "Bestiary".
  - Search labels: "Search characters", "Search NPCs", "Search the bestiary".
  - Basket heading "Adding"; empty basket text "Nothing picked yet."
  - Option notes: "In encounter", "Adding", "Can't be opened".
  - Basket buttons: "One fewer {name}" / "One more {name}" / "Remove {name}". Tooltips "One fewer copy" / "One more copy" / "Take this out of the basket".
  - Footer: "Cancel" (tooltip "Close without adding anything") and "Add {N}" (tooltip "Add everything in the basket to the encounter").
  - Runner announcement on success: "Added 1 combatant." / "Added {N} combatants."
  - Empty lists: "No saved characters", "No saved NPCs", "No matches".
- Commands:
  - API: `dotnet test tests/WFRP.Api.Tests --filter <Name>` (Postgres fixture as today).
  - Web, from `src/WFRP.Web`: `npx vitest run <path>`; the full run is `npx vitest run`, then `npm run build`.

## Review Focus

1. **One bad item in the basket** (a character deleted in another tab since the list loaded, or one with no Wounds). Expected: nothing is added; the error names the item (`field` `items[i].ref`); the dialog stays open with the basket intact and shows the error. Tests: Task 1 `Batch_OneBadItem_Is400NamingItsIndex_NothingSaved`; Task 2 `a failed Add keeps the dialog open, the basket intact, and shows the error`.
2. **Double-clicking "Add N", or Enter mashed on it.** Expected: exactly one request; the button is disabled while it is pending. Test: Task 2 `Add N sends one request even when clicked twice`.
3. **Pressing + or Enter repeatedly on a bestiary entry.** Expected: the count stops at 20 (+ disabled) and never sends `count > 20`; − is disabled at 1. Test: Task 2 `copies step between 1 and 20`.
4. **Escape after building a basket, then reopening.** Expected: an empty basket, an empty search, and focus back on the trigger after the close. Test: Task 2 `Escape discards the basket and returns focus to the trigger`.
5. **A PC already in the encounter, or already in the basket.** Expected: it cannot be added twice. The dialog shows "In encounter" or "Adding" and Enter or click does nothing; the server refuses it anyway (`already_in_encounter`). A saved NPC already in the encounter can be added again. Tests: Task 1 `Batch_PcAlreadyInEncounter_Is400AlreadyInEncounter`; Task 2 `a PC is added once; one already in the encounter cannot be added; an NPC can`.

---

### Task 1: Batch add-combatants route (API)

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs`:
  - Add the record beside `AddCombatantRequest`.
  - Map the route in `MapEncounterEndpoints`.
  - Extract the non-manual body of `AddCombatantAsync` (the count check through the append loop) into the shared helper.
  - Add `AddCombatantsAsync`.
- Create: `tests/WFRP.Api.Tests/Encounters/EncounterBatchAddTests.cs` (same fixture shape as `EncounterInitiativeTests`: `using static …EncounterEndpointsTests;`, its own copies of `SignInAsync`/`SignInWithCharactersAsync`)

**Interfaces:**
- Consumes:
  - `CombatantResolver.ResolveAsync(RollRef, string field, …)` (AD-11: owner-scoped characters, slugs must resolve).
  - `ToRollRef`, `ToStoredRef`, `SaveAddedAsync` and `MaxCount` (20), all already in `EncounterEndpoints`.
- Produces:
  - `public sealed record AddCombatantsRequest(IReadOnlyList<AddCombatantRequest>? Items);`. Items reuse `AddCombatantRequest`; `Label` is honoured as today; `Initiative` is ignored.
  - `POST /api/encounters/{id:guid}/combatants/batch` with `.AddEndpointFilter<AntiforgeryEndpointFilter>()`. It returns `200 EncounterResponseDto`, the same result union as `AddCombatantAsync`, and takes no `If-Match` (it appends, like the single add).
  - Shared helper: `private static async Task<ErrorEnvelope?> AppendResolvedAsync(JsonArray combatants, Func<int> nextSlot, AddCombatantRequest item, string fieldPrefix, Guid userId, AppDbContext appDb, RulesDbContext rulesDb, IBookFilter books, ILogger log, CancellationToken ct)`:
    - It appends `count` slots and returns null, or returns the refusal.
    - Fields are `{fieldPrefix}ref` and `{fieldPrefix}count`. The single route passes `""`, so the existing tests keep `field` `ref`/`count`. The batch passes `$"items[{i}]."`.
    - The caller maps the codes as today: `NewerVersionCode` → 409, everything else → 400.
    - **Duplicate PC:** after resolving a `character` ref, check whether the character is a PC (`Kind != "npc"`, read with the same `appDb.Characters` lookup slice 1's `EncounterInitiativeEndpoints` uses). If it is, and a slot already in `combatants` has `ref {type:"character", id}` equal to it, refuse with `already_in_encounter` (400, field `{fieldPrefix}ref`, message "{name} is already in this encounter."). Batch items are appended to the in-memory `combatants` as they go, so the same PC twice in one batch is caught by the same check. NPCs and stat blocks skip it.
    - **Labels:** the base is `Label` or the referent's name, as today. The helper finds the existing slots whose label is `base` or `base` + space + one letter (`^{Regex.Escape(base)}( [A-Z])?$`). A bare `base` counts as letter A and is never renamed. Let `next` be one past the highest letter in use, or 0 if none match.
      - If `next == 0` and `count == 1`, the label is `base` (unchanged from today).
      - Otherwise copy `n` is `base + " " + (char)('A' + next + n)`.
      - Examples: with Bandit A and B present, ×2 gives Bandit C and D. With a bare Bandit present, ×1 gives Bandit B.
      - Past Z, use the number instead (`Bandit 27`), with a `ponytail:` comment: 26+ copies of one name is not a real table.
  - Errors:
    - `invalid_batch` (400, field `items`): items null, empty, or more than `MaxBatchItems = 50`.
    - A `manual` item → `invalid_reference` (field `items[i].ref`). Manual entries keep their own route.
    - `already_in_encounter` (400, field `items[i].ref`; `ref` on the single route): a PC already in the encounter or earlier in the batch.
    - All other per-item codes are unchanged (`unresolved_reference`, `invalid_count`, `absent-characteristic`).
  - All items are appended in request order into the in-memory document, then one `SaveAddedAsync`. Any refusal returns before the save, so nothing persists.

- [x] **Step 1: Write failing tests** in `EncounterBatchAddTests`. Post to `$"/api/encounters/{id}/combatants/batch"`; build characters with `Character("Hero")` and `Character("Villain", kind: "npc")`.
  - `Batch_MixedCharacterNpcAndBestiary_AddsAllInOrder`: items `[{ref:{type:"character",id:hero}}, {ref:{type:"character",id:villain}}, {ref:{type:"statblock",slug:"bandit"},count:3}]`.
    - Combatant ids are `["c1","c2","c3","c4","c5"]`.
    - Labels are `["Hero","Villain","Bandit A","Bandit B","Bandit C"]`.
    - Every `initiative` is null; every resolution `status` is `"resolved"`.
    - The bandit slots have `wounds.max == 12`.
  - `Batch_OneBadItem_Is400NamingItsIndex_NothingSaved`: items `[bandit, {ref:{type:"statblock",slug:"no-such-beast"}}]`.
    - 400 with `code` `unresolved_reference` and `field` `items[1].ref`.
    - A GET then shows 0 combatants.
  - `Batch_ForeignCharacter_Is400Unresolved`: another user's character id → `unresolved_reference`, field `items[0].ref`.
  - `Batch_CountOutsideOneToTwenty_Is400` (theory 0, 21) → `invalid_count`, field `items[0].count`.
  - `Batch_ManualItem_Is400InvalidReference` → field `items[0].ref`.
  - `Batch_EmptyOrOverFifty_Is400InvalidBatch`: `items: []`, and 51 bandit items → `invalid_batch`, field `items`.
  - `Batch_PcAlreadyInEncounter_Is400AlreadyInEncounter`: add Hero with the single route, then batch `[bandit, Hero]` → 400 `already_in_encounter`, field `items[1].ref`; GET shows 1 combatant.
  - `Batch_SamePcTwice_Is400AlreadyInEncounter`: `[Hero, Hero]` → field `items[1].ref`; nothing saved.
  - `Batch_NpcAlreadyInEncounter_IsAddedAgain`: Villain (npc) present, then batch `[Villain]` → 200; labels `["Villain","Villain B"]`.
  - `Batch_CopiesContinueTheLetters`: batch `[bandit ×2]`, then batch `[bandit ×2]` → labels `["Bandit A","Bandit B","Bandit C","Bandit D"]`.
  - `Add_SingleRoute_CopiesContinueTheLetters_AndPcRefused`:
    - Single-route bandit ×1 gives "Bandit"; a second single-route bandit ×1 gives "Bandit B".
    - Single-route Hero twice: the second is 400 `already_in_encounter`, field `ref`.
  - `Batch_OtherUsersEncounter_Is404` → code `encounter_not_found`.
  - `Batch_WithoutAntiforgeryToken_Returns400_AndPersistsNothing`: mirror `CharacterEndpointsTests.Post_WithoutAntiforgeryToken_Returns400_AndPersistsNothing`.
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter EncounterBatchAddTests`. Expected: FAIL (404 route).
- [x] **Step 3: Implement** the Produces list. Do the extraction first and re-run `--filter "FullyQualifiedName~Encounters"` so the single-add tests prove that refactor alone, then add the batch route.
- [x] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Encounters"`, then the whole API suite. Expected: PASS.
- [x] **Step 5: Commit** `feat(api): batch add-combatants route; refuse duplicate PCs; copies continue lettering`.

### Task 2: `AddCombatantsDialog` component

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/AddCombatantsDialog.tsx`
- Test: `src/WFRP.Web/src/features/encounters/AddCombatantsDialog.test.tsx` (stub `HTMLDialogElement.prototype.showModal`/`close` as `CareerGraphPanel.test.tsx` does; stub `fetch` per URL as `AddCombatantPanel.test.tsx` does)

**Interfaces:**
- Consumes:
  - `BuilderTabs({ label, tabs, selected, onSelect })` from `features/shared/BuilderTabs.tsx`.
  - `useCharacterStatBlock(id)`, which returns `StatBlockData` through its `select`.
  - `statBlockDetailSchema` and `toStatBlockData` for `GET /api/statblocks/{slug}` under key `['statblock', slug]` (BestiaryDetail's key).
  - `characterSummarySchema`; `rulesListSchema(statBlockSummarySchema)` under `['statblocks', q]` with `placeholderData: keepPreviousData`.
  - `Tooltip`, `InlineError`, `LocalLoader`, `DeleteIcon`.
- Produces:
  - `export type AddCombatantItem = { ref: { type: 'character'; id: string } | { type: 'statblock'; slug: string }; count: number };`. Characters always have `count: 1`. Exported from this file; Task 3's writer imports it.
  - `export function AddCombatantsDialog({ heldCharacterIds, onAdd }: { heldCharacterIds: string[]; onAdd: (items: AddCombatantItem[]) => Promise<unknown> })`.
- Behaviour (the decisions the tests pin):
  - **Structure.** The trigger `.btn` opens the modal. The body mounts only while open (CareerPicker's `open` flag), so the basket, searches and highlight reset on every open. `onClose` focuses the trigger.
  - **Layout.** The tabs area and the basket sit side by side from `sm`, stacked below. Inside each tab: filter combobox on top, then listbox and preview side by side from `sm`, stacked below. Copy CareerPicker's combobox/listbox/`aria-activedescendant` wiring; do not refactor `CareerPicker`.
  - **Keyboard.** ArrowUp/Down move the highlight, and the preview follows. Enter or a click adds the highlighted entry to the basket. A bestiary entry already in the basket gets +1, capped at 20. Characters and NPCs sit in the basket once each.
  - **Disabled options.** An option is `aria-disabled="true"`, shows its note, and does not add when it is:
    - on the Characters tab (PCs only) with its id in `heldCharacterIds` ("In encounter");
    - a character or NPC already in the basket ("Adding");
    - a summary with `unreadable` set ("Can't be opened").
    An NPC already in the encounter stays addable; the server letters the copy.
  - **Initial state.** The tabs stay in the order Characters, NPCs, Bestiary, but the dialog opens on **Bestiary** (user decision), with its search input focused.
  - **Basket.** One row per item, in pick order: the name; for bestiary only, `.btn btn-sm` −/+ around a visible count `×{n}`; a Remove `.icon-button`. The count sits in an `aria-live="polite"` span.
  - **Commit.** "Add {N}" (`.btn btn-primary`, N = sum of counts) is disabled when N is 0 or a commit is pending. It calls `onAdd(items)` once:
    - On resolve: `dialog.close()`.
    - On reject: stay open, keep the basket, and render `<InlineError error={e} action="add combatants" />` in the footer.

- [x] **Step 1: Write failing tests:**
  - `opens on Bestiary with its search focused, tabs in order Characters, NPCs, Bestiary`: three `tab`s in that order; `aria-selected` on Bestiary; the other tabs have `tabIndex -1`; focus is on "Search the bestiary"; ArrowRight wraps to Characters.
  - `lists kind pc on Characters and kind npc on NPCs`: fetched URLs include `/api/characters?kind=pc` and `/api/characters?kind=npc`.
  - `search filters saved characters by name` / `bestiary search asks the server with q` (a URL containing `/api/statblocks?q=gob`).
  - `highlighting an entry previews its stat block`: on Bestiary, ArrowDown → `/api/statblocks/bandit` fetched and heading "Bandit" visible in the preview. On Characters → `/api/characters/p1/statblock` fetched.
  - `Enter or click puts the highlighted entry in the basket` → "Adding" region lists it; "Add 1" enabled.
  - `copies step between 1 and 20`: Enter twice on Bandit → `×2`. "One fewer Bandit" is disabled at 1, and after 19 clicks of "One more Bandit" the count is `×20` and that button is disabled.
  - `a PC is added once; one already in the encounter cannot be added; an NPC can`: `heldCharacterIds=['p2','n1']`.
    - Characters tab: p2's option has `aria-disabled="true"` and "In encounter". p1 added, then Enter again → still one row, and the option shows "Adding".
    - NPCs tab: n1 is not disabled; Enter adds it.
  - `an unreadable saved character is shown but cannot be added` ("Can't be opened").
  - `Add N sends the whole basket in one call and closes`: `onAdd` is called once with `[{ ref:{type:'character',id:'p1'}, count:1 }, { ref:{type:'statblock',slug:'bandit'}, count:3 }]`; the dialog then closes and the trigger has focus.
  - `Add N sends one request even when clicked twice` (`onAdd` returns a pending promise): two clicks → called once; the button is disabled.
  - `a failed Add keeps the dialog open, the basket intact, and shows the error` (`onAdd` rejects with `ApiError`).
  - `Escape discards the basket and returns focus to the trigger`: build a basket, close, reopen → "Nothing picked yet." and "Add 0" disabled.
  - `no books switched on says so on the Bestiary tab` (`booksExplicitlyEmpty: true` → "No books are switched on." and a "Choose books" link).
  - `has zero axe violations` when open on each tab with a two-item basket (`results.violations` equals `[]`).
- [x] **Step 2: Run** `npx vitest run src/features/encounters/AddCombatantsDialog.test.tsx`. Expected: FAIL (module missing).
- [x] **Step 3: Implement** `AddCombatantsDialog` per the behaviour list. A small `SourceTab` function in the same file serves all three tabs. Props: `{ searchLabel, items: { key, name, note, disabled }[], search, onSearch, busy, error, errorAction, emptyText, onAdd(key), preview(key) }`. Characters filter client-side; Bestiary passes `search` into the query key.
- [x] **Step 4: Run** the same file, then `npx vitest run tests/design-system`. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): add-combatants dialog with tabs, preview and Adding basket`.

### Task 3: Writer call, runner swap, old panel removed

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/useEncounter.ts` (add `addCombatants`, delete `addCombatant`)
- Modify: `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx` (the `addPanel` const and its import only)
- Delete: `src/WFRP.Web/src/features/encounters/AddCombatantPanel.tsx`, `src/WFRP.Web/src/features/encounters/AddCombatantPanel.test.tsx`
- Test: `src/WFRP.Web/src/features/encounters/useEncounter.test.tsx`, `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`

**Interfaces:**
- Consumes: Task 1 route; Task 2 `AddCombatantsDialog`, `AddCombatantItem`.
- Produces: `useEncounterWriter(id).addCombatants(items: AddCombatantItem[]): Promise<EncounterResponse>`. It runs through the existing serialised `mutation` and calls `apiPost(\`/api/encounters/${id}/combatants/batch\`, { items }, encounterResponseSchema)`, with no `If-Match` (as the old `addCombatant`).
- Runner swap (exact scope):
  - `addPanel` becomes `<AddCombatantsDialog heldCharacterIds={…} onAdd={…} />`.
  - `heldCharacterIds` is the `id` of every `doc.combatants` ref with `type === 'character'`. The dialog applies it on the Characters (PC) tab only.
  - `onAdd` is `(items) => writer.addCombatants(items).then(() => announce(<count copy>))`, where N is the sum of `count`. It must not catch: the dialog shows the refusal.
  - Nothing else in the file changes.

- [x] **Step 1: Write failing tests:**
  - `useEncounter.test.tsx` `addCombatants posts the items to /combatants/batch`: one POST to `/api/encounters/e1/combatants/batch` with body `{ items: [...] }`; the cache then holds the response.
  - In `EncounterRunner.test.tsx`, extend `stubApi`: `/api/characters?kind=` returns `[]` (today it matches only `endsWith('/api/characters')`), and `/combatants/batch` returns the encounter.
  - Re-point the tests that look up `heading 'Add combatants'` (empty-encounter order, with-combatants order, the Edit/Run visibility tests) to `button 'Add combatants…'`.
  - Delete `adding the first combatant keeps the add panel and its typed text in place`; the panel no longer exists.
  - Add `Add combatants commits through the batch route and announces it`: stub `/combatants/batch` to return the encounter plus one bandit. Open the dialog (it opens on Bestiary), ArrowDown, Enter on Bandit, click "Add 1" → one POST to `/combatants/batch`; live region "Added 1 combatant."
- [x] **Step 2: Run** `npx vitest run src/features/encounters/useEncounter.test.tsx src/features/encounters/EncounterRunner.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement** the Produces and swap. Delete both `AddCombatantPanel` files; `rg AddCombatantPanel src` then finds nothing.
- [x] **Step 4: Run** the full `npx vitest run`, then `npm run build`, then the API suite once more. Expected: all PASS, build clean.
- [x] **Step 5: Commit** `feat(web): Edit mode adds combatants through the dialog; AddCombatantPanel removed`.

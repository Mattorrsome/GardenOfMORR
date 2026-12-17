# Encounter Turn Order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep numbered combatants identifiable across saves and make turn order readable in every encounter.

**Architecture:** The API owns numbering and migrates older JSON documents in memory on read, persisting v3 on the next successful write. React preserves the validated document and scales the wound track using presentation data already in each row.

**Tech Stack:** .NET 10, System.Text.Json, PostgreSQL jsonb, xUnit, React 19, TypeScript, Zod 4, Tailwind 4, Vitest, Testing Library, Playwright and axe.

**Spec:** [Approved encounter design](../specs/2026-12-16-encounter-turn-order-design.md)

## Global Constraints

- Freeze v1 and v2. Preserve IDs, references, order, active turn, notes, wounds, log text and all existing authorization and concurrency checks.
- Exact trimmed names, case-sensitive. No manual events in numbering. Never recycle a number after a group empties.
- Use the existing palette and add flows. No rule changes, new dependencies, seed regeneration or unrelated feedback.
- Run commands from repo root. For each commit stage only the listed changes with `rtk git add -- <paths>` and commit by the same explicit paths.

## Review Focus

1. A stale editor cannot undo a concurrent addition or reset a counter.
2. An empty roster still remembers the highest issued number after reload.
3. Bare names, overlapping legacy positions, gaps and isolated suffixes migrate deterministically.
4. Punctuation and case in names survive parsing without merging distinct groups.
5. Long labels and three-digit wounds leave the remove button reachable on narrow screens.

---

## File map

Paths below use API = `src/WFRP.Api`, tests = `tests/WFRP.Api.Tests/Encounters`, web = `src/WFRP.Web/src/features/encounters`. Task 1 adds the document contract and pure transformations. Task 2 activates them across the API and web together. Task 3 owns the runner presentation.

### Task 1: Define and prove the v3 transformations

**Files:** Create `data/schema/encounter.v3.schema.json`, `tools/contracts/test_encounter_document_v3.py`, API `Encounters/EncounterNumbering.cs` and tests `EncounterNumberingTests.cs`. Modify tests `EncounterMigrationsTests.cs` and API `Encounters/EncounterMigrations.cs`.

**Interfaces:** Expose static `JsonNode EncounterMigrations.FromV1(JsonNode document)` and `FromV2(JsonNode document)` returning upgraded clones. Provide `static string EncounterNumbering.Allocate(JsonObject document, string baseName)` updating counters and any bare predecessor before the caller appends one slot.

- [x] **1. Add contract and xUnit cases.** Mirror the v2 contract test fixture for v3. Reject missing counters, negative or fractional counts, missing base names and unexpected fields. In the following cases compare projected labels in original array order.

```csharp
// Legacy_groups_keep_positions_and_resolve_collisions
// Input "Rat", "Rat A", "Rat C", "Rat 27", "Team A", manual "Rat B"
Assert.Equal(new[] { "Rat #1", "Rat #28", "Rat #3", "Rat #27", "Team A", "Rat B" }, labels);
Assert.Equal(28, migrated["nameCounters"]!["Rat"]!.GetValue<int>());
// Exact_names_are_independent, starting with an empty v3 document
Assert.Equal("A+B", EncounterNumbering.Allocate(doc, "A+B"));
Assert.Equal("a+b", EncounterNumbering.Allocate(doc, "a+b"));
```

- [x] **2. Prove red.** Run `rtk python -m pytest tools/contracts/test_encounter_document_v3.py -q` and `rtk dotnet test tests/WFRP.Api.Tests --filter FullyQualifiedName~EncounterNumbering`. Expect missing schema and missing transformation symbols.
- [x] **3. Create v3 from v2.** Require version 3, document `nameCounters` (object keyed by exact name with positive integer values), slot `baseName` (string, null for manual). Allow suffix space beyond the existing base label limit. Keep all other closed shapes.
- [x] **4. Implement migrations.** v1 lacks mode, phase and initiative. Default to edit/setup with null initiatives, preserving round and activeIndex. For v2 group by escaped exact base plus optional space and A–Z or decimal 27+. Only accept suffix evidence in groups of at least two non-manual slots. Reserve all known positions first, then assign collisions above the maximum in array order. Preserve lone labels verbatim with counter 1. Leave production registration to task 2.
- [x] **5. Implement Allocate.** First occurrence stores 1 and returns the bare name. On the second, relabel the surviving bare predecessor #1. Increment once per addition, returning the numbered label even when all prior members are gone. Guard overflow with a validation failure before saving.
- [x] **6. Repeat step 2.** Expect both suites green. Commit as `Define encounter v3 numbering and legacy transformations`.

### Task 2: Switch saves, additions and the web client to v3 together

**Files:** API `WFRP.Api.csproj`, `Encounters/{EncounterMigrations,EncounterSchemaValidator,EncounterInvariants}.cs`, `Endpoints/Encounters/{EncounterEndpoints,EncounterInitiativeEndpoints}.cs`. Tests `Encounter{Migrations,Endpoints,BatchAdd,Initiative}Tests.cs`. Web `schemas.ts`, `{EncounterRunner,InitiativeList,InitiativeDialog,CombatantPanel,useEncounter}.test.tsx`, `encounterOps.test.ts`.

**Interfaces:** Register task 1 transforms in the existing migration chain. Use `EncounterNumbering.Allocate(document, baseLabel)` inside `AppendResolvedAsync`. Web `encounterDocumentSchema` produces `schemaVersion: 3`, `nameCounters: Record<string, number>` and slots with `baseName: string | null`.

- [x] **1. Pin integration behavior.** Use existing authenticated fixtures. Replace legacy letter expectations. Add cases for batch vs successive additions, deleting #3 then all survivors by PUT, reloading and adding again, and tampered counters. Retain missing-step tests using unregistered test versions isolated from production registrations.

```csharp
// Batch_and_successive_adds_agree
Assert.Equal(new[] { "Goblin #1", "Goblin #2", "Goblin #3" }, labels);
// Empty_roster_remembers_after_reload
Assert.Equal("Goblin #4", nextLabel);
// Stale_and_tampered_edits_leave_document_unchanged
Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
Assert.Equal(HttpStatusCode.BadRequest, tampered.StatusCode);
Assert.True(JsonNode.DeepEquals(before, after));
```

- [x] **2. Pin migration and client round trips.** Load persisted v1 and v2 fixtures through GET, then save through PUT, add, initiative and damage paths in separate cases. Assert `Assert.Equal(3, saved.SchemaVersion)` and unchanged unrelated fields including log history. Assert newer versions still conflict. In `useEncounter.test.tsx` check the outgoing edit after removing the last row with `expect(body).toMatchObject({schemaVersion: 3, nameCounters: {Goblin: 3}, combatants: []})`.
- [x] **3. Prove red.** Run `rtk dotnet test tests/WFRP.Api.Tests --filter FullyQualifiedName~Encounter` and from `src/WFRP.Web` run `rtk npx vitest run src/features/encounters`. Expect v2 responses, letter labels or rejected v3 fixtures.
- [x] **4. Activate v3.** Embed and load the new schema, advance CurrentVersion and register both transforms by default. Create empty counters on POST. Project the migrated version on GET without writing. Keep row version metadata aligned with document schema on every successful write, including damage and initiative. Retain edit conflict handling.
- [x] **5. Replace the letter scan.** Pass the owning document into the resolved append path for single and batch adds. Use the existing trimmed label fallback. Store baseName and allocate per slot. Manual additions store null and bypass allocation. Preserve atomic failure for invalid batch members.
- [x] **6. Protect PUT.** Compare against the migrated stored document by slot ID. Permit removals and existing mutable fields, preserve server-issued counters and surviving base names and labels. Reject fabricated numbered slots, counter rollback and invalid manual/base combinations through existing error envelopes. Retain reference validation and If-Match conflict precedence for stale writes.
- [x] **7. Update Zod and typed fixtures.** Require literal 3, a positive integer record and nullable baseName. Confirm removal and ordinary edits preserve the whole counter map.
- [x] **8. Repeat step 3 and run** `rtk npm --prefix src/WFRP.Web run build`. Expect all green. Commit as `Persist stable combatant numbering across encounter edits and reloads`.

### Task 3: Apply the approved turn order layout

**Files:** Web `InitiativeList.tsx`, `EncounterRunner.tsx`, `AddCombatantsDialog.tsx`, `InitiativeList.test.tsx`, `EncounterRunner.test.tsx`.

**Interfaces:** Keep existing component props, including `HealthBar({ current, max }: { current: number; max: number })`. Use task 2 slot fixtures.

- [x] **1. Add rendering tests.** In InitiativeList tests vary the wounds on the existing mk fixture. Replace the manual tag expectation while retaining selection and active turn assertions.

```tsx
// scales_track_independently_of_fill
it.each([[0,0,30,0],[2,1,30,50],[5,5,30,100],[30,15,65,50],[55,0,100,0],[100,50,100,50]])(
  'max %i current %i', (max,current,width,fill) => {
    const slot = {...mk('a','Goblin',5), wounds: {current,max}}
    const {container} = render(<InitiativeList {...base({combatants:[slot]})} />)
    const bar = container.querySelector('[data-health-bar]')!
    expect(bar).toHaveStyle({width: width + '%'})
    expect(bar.firstElementChild).toHaveStyle({width: fill + '%'})
  })
```

- [x] **2. Cover manual removal.** In the existing runner removal flow assert `expect(screen.queryByText(/^manual$/i)).not.toBeInTheDocument()`. Activate remove by keyboard, cancel and check the event remains, then confirm and check only that event disappears.
- [x] **3. Prove red.** From `src/WFRP.Web` run `rtk npx vitest run InitiativeList EncounterRunner`. Expect missing track widths and visible manual badge.
- [x] **4. Size the track.** In HealthBar set width to `30 + (Math.min(55, Math.max(5, max)) - 5) * 70 / 50` percent. Preserve the clamped inner fill and visible numbers. Give the track its own flexible column and reserve a consistent numeric column independent of name length.
- [x] **5. Adjust the list and triggers.** Share a minimum row height with the four-row minimum in CSS, allowing taller wrapped rows. Stretch both add triggers through their wrappers. Keep the removal control at the right with a small inset. Move italics onto manual names only. Remove the badge. Keep existing dialogs, mode visibility and focus behavior.
- [x] **6. Repeat step 3 and the web build.** Expect green.
- [x] **7. Browser verification.** At 375 and 1280 CSS pixels check empty, one and four rows, a long name and 100/100 wounds. Verify equal trigger/list widths, reachable right-aligned controls, upright dialog and keyboard focus return. Run axe on the runner and confirmation dialog with zero violations. With the test user inspect [Smelly Swamp](http://localhost:5109/encounters/afd6c4c5-3d0f-4a3c-8e5e-6508c54095d6) without changing it. If unavailable record the limitation and use a disposable equivalent.
- [x] **8. Commit** as `Scale wound tracks and align turn order controls`.

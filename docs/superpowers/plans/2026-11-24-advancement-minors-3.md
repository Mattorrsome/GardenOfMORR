# Advancement Minors 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the minors deferred from the advancement-minors-2 final review.

**Architecture:**
- There is one code change, a `JsonObject` guard in the groups handler. Everything else is tests and tidying.
- Most new tests pin behaviour that already works, so they pass on first run.
- For each of those, the plan names a **mutation**: a temporary edit that breaks the code so the test fails. Revert it after watching the failure. This stands in for the RED step.

**Tech Stack:** .NET 10 Minimal API and xUnit; React 19, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-24-advancement-minors-3-design.md`

## Global Constraints

- AD-3: no exception may surface as a 500.
- AD-10: the book-filter exemption stays narrow.
- Web output stays AXE-clean.
- Never regenerate `data/seed/*.seed.json`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run the full API suite in the background with `DOTNET_HOST_FACTORY_RESOLVER_DEFAULT_TIMEOUT_IN_SECONDS=1200`. It takes about 30 minutes, and the controller runs it.

## Review Focus

1. **A `careerHistory` that is not an array** (an object or a string): the groups route returns 200. Task 1's `is JsonArray` pattern already covers this. No extra test is needed beyond Goal 2's missing-key case, which uses the same branch.
2. **A refused purchase that returns a 409 rather than a 400** re-enables Save the same way. Task 3 tests the 400 path. Both settle the mutation, so one test pins the mechanism.
3. **Resizing below lg after a choice was saved at lg**: the stored value stays untouched. This is covered by Plan 2's 'below lg a toggle leaves the remembered choice alone' together with Task 2's resize test.
4. **The extracted test helper keeps each test's own reply bodies.** The helper takes the held handler as a parameter, so no test changes what it asserts. Task 3's review checks the diff for unchanged assertions.
5. **No test leaks state.** The new `matchMedia` stub must not leak `matches` across tests. The `afterEach(vi.unstubAllGlobals)` already in the file covers that.

---

### Task 1: API — the groups handler ignores a malformed first career entry

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs` (the groups handler, `starting`, ~line 220)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterAdvancementEndpointsTests.cs` (next to `CareerGroups_NoCareerHistory_Ok`)

- [ ] **Step 1: Write the tests**
  - `CareerGroups_MalformedFirstCareerEntry_Ok`:
    - Arrange: `BareCharacter("Malformed", careerHistory: new JsonArray("outlaw"))`.
    - Act: `GET /api/characters/{id}/career-options/outlaw/groups`.
    - Assert: `HttpStatusCode.OK`.
  - `CareerGroups_MissingCareerHistory_Ok`:
    - Arrange: `BareCharacter("NoKey")`, then `doc.Remove("careerHistory")` before creating.
    - Act and assert: the same route returns OK.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CareerGroups_"`.
  - Expected: the Malformed test FAILS with a 500 (`InvalidOperationException`). The MissingCareerHistory test PASSES.
  - Fallback: if the create step for either document is refused (a 400 at write), that document is unreachable. Delete that test, keep the other, and report the refusal body. The controller ledgers it.
- [ ] **Step 3: Implement** the guard:
  `owned!.Document["careerHistory"] is JsonArray { Count: > 0 } h && h[0] is JsonObject first ? first["careerSlug"]?.GetValue<string>() : null`.
- [ ] **Step 4: Run** the same filter. Expected: all PASS.
  - Mutation for MissingCareerHistory: temporarily change the guard to `owned!.Document["careerHistory"]![0]...`. Expected: FAIL. Then revert.
- [ ] **Step 5: Commit** `fix(api): the groups route ignores a malformed first career entry`

### Task 2: Web — pin the preview's storage edges

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/PreviewToggle.tsx` (the doc comment only)
- Test: `src/WFRP.Web/src/features/shared/PreviewToggle.test.tsx`

**Interfaces:**
- Produces, test-local only: `stubMatchMedia(wide: boolean): { set(wide: boolean): void }`.
  - Each `matchMedia(q)` call returns an object whose `matches` reads the current value.
  - `set` changes that value for later calls.
  - Existing callers ignore the return value.

- [ ] **Step 1: Write the tests**
  - `below lg, blocked storage never throws on a toggle`:
    - Setup: `stubMatchMedia(false)`. Spy `Storage.prototype.setItem` and `getItem` to throw.
    - Act: render the Harness, open with the toggle, close with the dialog's Close button.
    - Assert: the toggle's `aria-expanded` is `'false'`, and nothing threw.
  - `resizing to lg mid-session, then toggling, remembers the choice`:
    - Setup: `const media = stubMatchMedia(false)`.
    - Act: render, then `media.set(true)`, then click the toggle.
    - Assert: `localStorage.getItem('gom.preview')` is `'shown'`.
    - The state starts `false`, because the window was below lg at mount, so one click shows the preview.
- [ ] **Step 2: Run** `npx vitest run src/features/shared/PreviewToggle.test.tsx` from `src/WFRP.Web`.
  Expected: PASS, because these tests pin existing behaviour.
  - Mutations, each reverted after watching it fail:
    - In `setShown`, read the lg match once at mount (a `useState`/`useRef` initial) instead of calling `media()`. Expected: the resize test FAILS.
    - In `setShown`, delete both the early `return` and the `try/catch`. Expected: the blocked-storage test FAILS.
- [ ] **Step 3: Reflow** the `usePreviewShown` doc comment so no line is a ragged fragment. Keep the wording.
- [ ] **Step 4: Run** the file again. Expected: 9/9 PASS.
- [ ] **Step 5: Commit** `test(web): pin the preview's blocked-storage and resize edges`

### Task 3: Web — one held-write stub per builder test file; a refused buy re-enables Save

**Files:**
- Test: `src/WFRP.Web/tests/character-builder/CharacterBuilder.test.tsx`
  - The tests 'Creation steps are read-only while a purchase is in flight' (~698) and 'Save is disabled while a purchase is in flight' (~730).
- Test: `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`
  - The describe 'an unlocked saved NPC mid-write' (~413, ~451).

**Interfaces:**
- PC, local to the describe: `stubHeldAdvance(document: Record<string, unknown>): { release: (reply: unknown) => void; refuse: (status: number, body: unknown) => void; calls: Call[] }`.
  - It holds `POST /advance` until `release` or `refuse` is called.
  - Every other route matches the current inline stub exactly.
- NPC, local to the describe: `stubHeldPut(): { release: () => void }`.
  - It holds the `PUT /api/characters/{npcId}`.
  - Every other route matches the current inline stub exactly.

- [ ] **Step 1: Refactor.** Replace each copied inline stub with the helper. Test names and assertions stay unchanged.
- [ ] **Step 2: Run** both files. Expected: all PASS, with the same counts as before.
- [ ] **Step 3: Write the test** `a refused purchase re-enables Save` (PC):
  - Act: hold `/advance`, click Buy BS +5%.
  - Assert: `Save` is disabled.
  - Act: `refuse(400, { code: 'insufficient-xp', message: 'Not enough XP.', field: 'xp' })`.
  - Assert: `waitFor` that Save is enabled, and the refusal text 'Not enough XP.' is shown.
- [ ] **Step 4: Run** the PC file. Expected: PASS.
  - Mutation: make the PC builder's `writing` stay true after an error. For example, temporarily replace it with a `useRef` set on mutate and never cleared. Expected: FAIL. Then revert.
- [ ] **Step 5: Run** `npm --prefix src/WFRP.Web test -- --run` (about 20 minutes), then `npm --prefix src/WFRP.Web run build`. Expected: all pass, and the build is clean.
- [ ] **Step 6: Commit** `test(web): shared held-write stubs; a refused purchase re-enables Save`

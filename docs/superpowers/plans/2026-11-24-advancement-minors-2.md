# Advancement Minors 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the four minors deferred from the advancement-minors final review.

**Architecture:** Each fix goes in at its root cause, and each has one test that fails first:
- two API guards;
- one hook change in `usePreviewShown`;
- one extra `disabled` term on each builder's Save.

**Tech Stack:** .NET 10 Minimal APIs and xUnit; React 19, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-24-advancement-minors-2-design.md`

## Global Constraints

- AD-3: no refusal or exception may surface as a 500.
- AD-10: the book-filter exemption stays narrow.
- Web output is AXE-clean and meets WCAG AA. Every button has a tooltip.
- Never regenerate `data/seed/*.seed.json`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run the API suite in the background with `DOTNET_HOST_FACTORY_RESOLVER_DEFAULT_TIMEOUT_IN_SECONDS=1200`. It takes about 25 minutes.

## Review Focus

1. **A locked row renamed while a write is in flight.** Its Save is disabled too, because it uses the same flag. Covered by Task 3's PC test, since the flag is shared.
2. **A refused write (400/409).** Save re-enables once the mutation settles. The signal is the one Plan 1 pinned with 'a refused buy re-enables every action'. Task 3 asserts the release path.
3. **Storage blocked below lg.** Toggling must not throw. The existing 'falls back to the default when storage throws' test covers lg. Task 2's new test runs below lg and needs no storage spy, because nothing is written.
4. **An empty `careerHistory` on the other career routes.** These already refuse via the loader's `no_current_career`, which is a 400. No change.
5. **Resizing to lg mid-session and then toggling.** The choice is saved again, because the check is read at each toggle, not once at mount. Task 2 implements it that way.

---

### Task 1: API — no-career groups and duplicate lore labels

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs` (the `career-options/{slug}/groups` handler, `starting`)
- Modify: `src/WFRP.Api/Characters/AdvancementStateLoader.cs` (`FactsAsync`, the `loreLabels` build)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterAdvancementEndpointsTests.cs`, and the new file `tests/WFRP.Api.Tests/Characters/AdvancementStateLoaderTests.cs`

**Interfaces:**
- Produces: `internal static Dictionary<string, string> AdvancementStateLoader.LoreLabels(IEnumerable<(string Slug, string Name, string? Spec)> loreSkills)`. Keys are `SkillKey(new SkillRef(Slug, Spec))`. The value is `Name`, or `Name (Spec)` when there is a spec. On a duplicate key, the first entry wins.

- [x] **Step 1: Write the failing tests**
  - `CareerGroups_NoCareerHistory_Ok`:
    - Arrange: `CreateCharacterAsync(fixture, "groups-no-career", BareCharacter("NoCareer", careerHistory: new JsonArray()))`.
    - Act: `GET /api/characters/{id}/career-options/outlaw/groups`.
    - Assert: `HttpStatusCode.OK`. With Core enabled, outlaw resolves on the normal path.
  - `LoreLabels_SharedLoreSkill_FirstWins` (plain `[Fact]`, no fixture):
    - Input: `[("academic-knowledge", "Academic Knowledge", "Magic"), ("academic-knowledge", "Academic Knowledge", "Magic")]`.
    - Assert: a single entry, with value `"Academic Knowledge (Magic)"`.
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~CareerGroups_NoCareerHistory_Ok|FullyQualifiedName~LoreLabels_SharedLoreSkill_FirstWins"`.
  Expected: FAIL. The first gets a 500 (`ArgumentOutOfRangeException`); the second does not compile, because `LoreLabels` is missing.
- [x] **Step 3: Implement**
  - In the groups handler, read the starting career with the idiom from `CharacterEndpoints.cs:529`, using index `[0]`:
    `owned!.Document["careerHistory"] is JsonArray { Count: > 0 } h ? h[0]?["careerSlug"]?.GetValue<string>() : null`.
  - Add `LoreLabels`, built with `TryAdd`. `FactsAsync` calls it.
- [x] **Step 4: Run** the same filter.
  Expected: PASS. Then run the full API suite in the background.
  Expected: all pass.
- [x] **Step 5: Commit** `fix(api): groups for a careerless character and duplicate lore labels never 500`

### Task 2: Web — the preview choice is saved at lg and up only

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/PreviewToggle.tsx` (`usePreviewShown`, `setShown`)
- Test: `src/WFRP.Web/src/features/shared/PreviewToggle.test.tsx`

- [x] **Step 1: Write the failing test** `below lg a toggle leaves the remembered choice alone`:
  - Setup: `stubMatchMedia(false)`, and set `localStorage['gom.preview']` to `'shown'`.
  - Act: render `<Harness />`, click the toggle to open, then click again to close.
  - Assert: `localStorage.getItem('gom.preview')` is `'shown'`.
- [x] **Step 2: Run** `npx vitest run src/features/shared/PreviewToggle.test.tsx` from `src/WFRP.Web`.
  Expected: FAIL, because the value is `'hidden'`.
- [x] **Step 3: Implement**
  - `setShown` always sets state.
  - It writes `localStorage` only when `media()?.matches !== false`, checked at call time.
  - Update the hook's doc comment to say so.
- [x] **Step 4: Run** the file.
  Expected: PASS, including 'remembers the choice across mounts'.
- [x] **Step 5: Commit** `fix(web): the preview choice is remembered at lg and up only`

### Task 3: Web — Save waits for an in-flight advancement write

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` (Save `disabled`)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (Save `disabled`)
- Test: `src/WFRP.Web/tests/character-builder/CharacterBuilder.test.tsx`, `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: the `writing` constant each builder already has (`useAdvancementWriting(isExistingId ? id : undefined)`).

- [x] **Step 1: Write the failing tests**
  - PC, `Save is disabled while a purchase is in flight`:
    - Setup: copy the stub from 'Creation steps are read-only while a purchase is in flight'. Hold `/advance`, then click Buy BS +5%.
    - Assert: `Save` is disabled.
    - Then release the held write and assert Save becomes enabled (`waitFor`).
  - NPC, `Save is disabled while a trapping save is in flight`:
    - Setup: in the 'an unlocked saved NPC mid-write' describe, use the same stub. Hold the PUT, then add the text trapping.
    - Assert: `Save` is disabled.
    - Then release the held write and assert Save becomes enabled.
- [x] **Step 2: Run** both builder test files with `-t "Save is disabled while"`.
  Expected: FAIL, because Save is enabled.
- [x] **Step 3: Implement**: add `|| writing` to each Save button's `disabled` expression.
- [x] **Step 4: Run** `npm --prefix src/WFRP.Web test -- --run`.
  Expected: all pass. Then run `npm --prefix src/WFRP.Web run build`.
  Expected: clean.
- [x] **Step 5: Commit** `fix(web): Save waits for an in-flight advancement write`

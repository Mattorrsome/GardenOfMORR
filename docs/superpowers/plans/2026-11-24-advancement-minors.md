# Advancement Minors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the minor findings left by the Plan 2 and Plan 3 final reviews (M-5 excepted).

**Architecture:** Server first: `WFRP.Rules` (Finish, career entry, the Arcane Lore groups in the
projection), then `WFRP.Api` (reload check, starting-career groups). Then web: one "advancement write
in flight" signal (a TanStack mutation key read with `useIsMutating`) drives every action button, the
career dialog triggers and the Creation steps; three small component fixes follow.

**Tech Stack:** .NET 10, xUnit; React 19, TanStack Query 5, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-11-24-advancement-minors-design.md` (parent:
`docs/superpowers/specs/2026-11-17-advancement-design.md`).

## Global Constraints

- Spine AD-3 (refusals are `RuleRefusal`s in the error envelope, never a 500), AD-10 (book-filter
  exemption only through the saved-character path), AD-13 (server decides), AD-16 (never auto-pick).
- AXE-clean, WCAG AA; every button keeps its `btn`/`pill`/`icon-button`/`caret` class and a tooltip.
- Action buttons go `aria-disabled` (keep focus and tooltip); form steps use `disabled` as today.
- Never regenerate `data/seed/*.seed.json`.
- Axe assertion form: `expect((await axe(container)).violations).toEqual([])`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Undo an Arcane Lore skill after mastering it too** (learn, then master): the chip's undo removes the
   latest purchase (mastery) first, then the learn. Test: Task 1 `Progress_ArcaneLore_UndoIndexIsLatest`.
2. **A refused or conflicting write** (400/409) must clear the in-flight signal, so buttons and Creation
   steps re-enable. Test: Task 3 `a refused buy re-enables every action`.
3. **An Arcane Lore skill the current career also offers** shows once (in its career group), not twice.
   Test: Task 1 `Progress_ArcaneLore_SkipsSkillsTheCareerOffers`.
4. **The starting-career exemption is narrow**: another career from a disabled book still 404s on
   `career-options/{slug}/groups`. Test: Task 2 `CareerGroups_OtherCareerFromDisabledBook_NotFound`.
5. **A wildcard text typed before its option is picked** is used when the option is then picked.
   Test: Task 5 `typing a wildcard text keeps the pick, and picking it later uses the text`.

---

### Task 1: Rules — Finish (M-1, M-2), career re-entry (M-3), Arcane Lore groups

**Files:**
- Modify: `src/WFRP.Rules/Advancement/CareerProgress.cs` (`Finish`, `Progress.Of`)
- Modify: `src/WFRP.Rules/Advancement/Advancement.cs` (`EnterCareer`)
- Test: `tests/WFRP.Rules.Tests/CareerProgressTests.cs`, `tests/WFRP.Rules.Tests/AdvancementTests.cs`

**Interfaces:**
- Produces: `CareerProgress.Skills` gains one group per Arcane Lore skill the current career's skill
  groups don't offer, key `skill:arcane:{n}` (n = 0.., ordered by skill slug then spec), `Satisfied: false`,
  `Needed: 0`, one option built by the existing `SkillOption(skill, groupSatisfied: false)`. `Needed: 0`
  keeps them out of the progress totals and Finish (which walks `career.SkillGroups`, not the projection).
- Produces: refusal codes `finish-pick-invalid` (field = the group key) and `career-already-current`
  (field `targetCareerSlug`).

- [ ] **Step 1: Write the failing tests**
  - `Finish_TwoTalentGroupsSharingATalent_BuysItOnce`: a career with talent groups `[a, b]` and `[a, c]`,
    picks `talent:0 = a`, `talent:1 = c` → success, bought talents `a` and `c` (today: the second group is
    filtered against the starting talents and `a` is bought twice → `talent-already-held`).
    Also `talent:1 = a` → success with `a` bought once (group 1 satisfied by group 0's buy).
  - `Finish_PickNotInGroup_Refused`: `skill:0` pick naming a skill only group 1 offers →
    `finish-pick-invalid`, field `skill:0`, nothing bought; same for `talent:0` naming another group's talent.
  - `Finish_ArcaneLoreSkillAsGroupPick_Refused`: `skill:0` pick naming the character's Arcane Lore skill
    (not in group 0) → `finish-pick-invalid`.
  - `EnterCareer_CurrentCareer_Refused`: `CareerEntry` whose target slug equals `CurrentCareer.Slug` →
    `career-already-current`, field `targetCareerSlug`, no xp charged.
  - `Progress_ArcaneLore_AddsAGroupPerLoreSkill`: a character with `arcane-lore-fire` (lore skill
    `the-lore-of-fire` in `ArcaneLoreSkills`), current career not offering it → `Skills` has a group key
    `skill:arcane:0`, `Needed` 0, one option `Open`, `BuyKind` Skill.
  - `Progress_ArcaneLore_UndoIndexIsLatest` (Review Focus 1): after learning then mastering it in this
    career → option `TakenThisCareer` with `UndoIndex` = the mastery purchase's index.
  - `Progress_ArcaneLore_SkipsSkillsTheCareerOffers` (Review Focus 3): the current career's group 0
    offers the lore skill → no `skill:arcane:*` group.
- [ ] **Step 2: Run** `dotnet test tests/WFRP.Rules.Tests --filter "Finish_|EnterCareer_CurrentCareer|Progress_ArcaneLore"` — expect FAIL.
- [ ] **Step 3: Implement**
  - Finish talent loop: filter with `current.Character.Talents` (the lazy `Where` sees the state each buy leaves).
  - Finish: before buying, a skill pick must satisfy `group.Options.Any(o => Groups.Matches(o, skillRef))`;
    a talent pick must be in `group.Options`; else
    `Refuse("finish-pick-invalid", "That choice is not one of this group's options.", groupKey)`.
  - `EnterCareer`: first check, `target.Slug == character.CurrentCareer.Slug` →
    `Refuse("career-already-current", $"{target.Name} is already the current career.", "targetCareerSlug")`.
  - `Progress.Of`: append the Arcane Lore groups after `skills` is built and after the totals are summed.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Rules.Tests` — expect all PASS.
- [ ] **Step 5: Commit** `fix(rules): Finish judges picks against their groups and the talents it bought; refuse re-entering the current career; Arcane Lore skills get their own groups`

### Task 2: API — reload check (M-6), starting-career groups ignore the book filter, Arcane Lore labels

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Characters/CharacterAdvancementEndpoints.cs` (`SaveAndRespondAsync`,
  `career-options/{slug}/groups`, `Project`'s `skillOptions` lookup)
- Test: `tests/WFRP.Api.Tests/Characters/CharacterAdvancementEndpointsTests.cs`, `CharacterCareerChangeTests.cs`

**Interfaces:**
- Consumes: Task 1's `skill:arcane:{n}` groups and refusal codes.
- Produces: `/advancement` `skills[]` may hold `skill:arcane:{n}` groups (labels from `SkillLabel`).

- [ ] **Step 1: Write the failing tests**
  - `CareerGroups_StartingCareerFromDisabledBook_Ok`: the user's book settings disable the starting
    career's book → `GET career-options/{startingSlug}/groups` is 200 with its trapping groups.
  - `CareerGroups_OtherCareerFromDisabledBook_NotFound` (Review Focus 4): another career from that
    book → 404.
  - `Advancement_ArcaneLoreGroup_Projected`: a saved PC with `arcane-lore-fire` → 200; `skills` has a
    `skill:arcane:0` group whose option label is the skill's display name from the rules DB, not its slug — today
    `skillOptions[g.Key]` throws `KeyNotFoundException` → 500.
  - `Advance_CareerEntry_CurrentCareer_400`: `/advance` `careerEntry` to the current career → 400
    `career-already-current`.
- [ ] **Step 2: Run** the four by name — expect FAIL (200/404/500/200 respectively wrong).
- [ ] **Step 3: Implement**
  - Groups endpoint: `saved: slug == <starting career slug from the owned document's careerHistory[0]>`
    — the existing `CareerAsync(saved: true)` path is the centralised exemption (AD-10).
  - `Project`: `skillOptions.GetValueOrDefault(g.Key, [])`.
  - `SaveAndRespondAsync`: `if (!reloaded.IsSuccess) return TypedResults.BadRequest(ToError(reloaded.Refusal!));`
    No test (unreachable while the rules DB is immutable); ledger it as a ruling.
- [ ] **Step 4: Run** `dotnet test tests/WFRP.Api.Tests` (set
  `DOTNET_HOST_FACTORY_RESOLVER_DEFAULT_TIMEOUT_IN_SECONDS=1200`) — expect all PASS.
- [ ] **Step 5: Commit** `fix(api): starting-career groups ignore the book filter; project Arcane Lore groups; check the reload`

### Task 3: Web — one in-flight signal for every advancement write

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/useAdvancement.tsx`, `ActionButton.tsx`,
  `AdvancementTab.tsx`, `CareerDialogs.tsx`, `GroupChips.tsx`
- Test: `src/WFRP.Web/tests/advancement/useAdvancement.test.tsx`, `src/WFRP.Web/src/features/advancement/CareerDialogs.test.tsx`

**Interfaces:**
- Produces: `advancementWriteKey(id: string) => ['advancement-write', id] as const` (exported from
  `useAdvancement.tsx`), set as `mutationKey` on `useAdvancementAction` and `useFieldPut`.
- Produces: `useAdvancementWriting(id: string | undefined): boolean` = `useIsMutating({ mutationKey:
  advancementWriteKey(id) }) > 0` (false when `id` is undefined).
- Produces: `RunAction = (path, body, message, onSuccess?: () => void) => void`; `run` passes
  `onSuccess` to `mutation.mutate(vars, { onSuccess })`.
- `AdvancementTab`: `buy.pending` = `useAdvancementWriting(id)` (replaces `action.pending`), so XP Award,
  Trappings add/remove and every career dialog trigger are `aria-disabled` while any write is in flight.
  `XpStrip`'s Award and `TrappingsSection`'s Remove/Add buttons take the same `pending`.

- [ ] **Step 1: Write the failing tests**
  - `useAdvancement.test.tsx` `a field PUT in flight marks the character as writing`: start a held
    `useFieldPut` save → `useAdvancementWriting(id)` is true; release → false.
  - `CareerDialogs.test.tsx` `a dialog closed with Escape while posting cannot be re-sent`: open Finish,
    confirm (POST held), press Escape → the Finish trigger is `aria-disabled`; clicking it opens nothing
    and sends no second POST; release → trigger usable.
  - `useAdvancement.test.tsx` `a refused buy re-enables every action` (Review Focus 2): a 400 from
    `/advance` → `useAdvancementWriting` back to false.
  - `useAdvancement.test.tsx` `run calls its onSuccess only on success`.
- [ ] **Step 2: Run** `npm --prefix src/WFRP.Web test -- --run tests/advancement src/features/advancement` — expect FAIL.
- [ ] **Step 3: Implement** per Interfaces. `GroupChips.buyOption` passes `() => setAsking(null)` as
  `onSuccess` and no longer calls `setAsking(null)` at click time (design goal 9).
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `fix(web): one in-flight signal covers buys, XP, trappings and the career dialogs`

### Task 4: Web — Creation steps locked while a write is in flight

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx`,
  `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx`
- Test: `src/WFRP.Web/tests/character-builder/CharacterBuilder.test.tsx`, `src/WFRP.Web/tests/npc-maker/NpcMakerBuilder.test.tsx`

**Interfaces:**
- Consumes: Task 3's `useAdvancementWriting(id)`.
- PC: `const writing = useAdvancementWriting(isExistingId ? id : undefined)`; `PcSteps edit={locked ||
  writing ? undefined : edit}`; Randomise all hidden or disabled the same way.
- NPC: the steps' `<fieldset disabled={locked || writing}>`; Randomise all likewise.

- [ ] **Step 1: Write the failing tests**
  - PC `Creation steps are read-only while a purchase is in flight`: hold `/advance`, click Buy, switch to
    Creation → no `Randomise Wounds & Fate` button usable; release → it is back. (Replaces the Plan 3
    test "a purchase landing after the user switched to Creation and edited keeps the edited step",
    whose edit is now impossible — delete that test.)
  - NPC `the steps are disabled while a trapping save is in flight`: unlocked saved NPC, hold the PUT,
    Advancement → add a text trapping, Creation → `Randomise Sex` disabled; release → enabled.
- [ ] **Step 2: Run** both builder test files — expect FAIL.
- [ ] **Step 3: Implement** per Interfaces.
- [ ] **Step 4: Run** `npm --prefix src/WFRP.Web test -- --run` — expect all PASS.
- [ ] **Step 5: Commit** `fix(web): Creation steps lock while an advancement write is in flight`

### Task 5: Web — wildcard text never switches the pick

**Files:**
- Modify: `src/WFRP.Web/src/features/advancement/PickGroups.tsx` (`type`)
- Test: `src/WFRP.Web/src/features/advancement/CareerDialogs.test.tsx` (PickGroups is exercised there)

- [ ] **Step 1: Write the failing test** `typing a wildcard text keeps the pick, and picking it later
  uses the text` (Review Focus 5): a pick-one group "Speak Language (any one) or Dodge Blow", Dodge Blow
  picked, type "Reikspiel" in the wildcard box → Dodge Blow still checked; pick the wildcard → the
  confirm POST's pick is `{ slug: 'speak-language', spec: 'Reikspiel' }`.
- [ ] **Step 2: Run** — expect FAIL (typing switched the pick).
- [ ] **Step 3: Implement** `type`: always store the text; call `setGroup` only when `isPicked(g.key, o)`.
- [ ] **Step 4: Run** the file — expect PASS.
- [ ] **Step 5: Commit** `fix(web): typing a wildcard specialisation never switches the pick`

### Task 6: Web — remembered preview applies at lg and up only

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/PreviewToggle.tsx` (`usePreviewShown`)
- Test: `src/WFRP.Web/src/features/shared/PreviewToggle.test.tsx`

- [ ] **Step 1: Write the failing test** `below lg a remembered "shown" still starts closed`: stub
  `matchMedia` to not match lg, `localStorage['gom.preview'] = 'shown'` → hook returns false. Keep
  `remembers the choice across mounts` passing at lg.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: initial state is `false` when `media()` exists and does not match; otherwise
  the stored choice, then the media default. Toggling below lg still writes the choice.
- [ ] **Step 4: Run** `npm --prefix src/WFRP.Web test -- --run` — expect all PASS; `npm --prefix src/WFRP.Web run build` clean.
- [ ] **Step 5: Commit** `fix(web): a remembered open preview applies at lg and up only`

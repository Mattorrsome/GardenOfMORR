# Consistency polish — NPC Maker, Character Builder, Careers (2026-11-13 feedback, part 1 of 4)

Source: `2026-11-13_Feedback.md`. This is the first of four separate pieces of work, done in order,
each with its own spec, plan, branch, review and Chrome check:

1. **Consistency polish** (this document)
2. Saved library — `/npcs` and `/characters` list pages, load/edit, image + plain-text export
3. Advancement + saved-page restyle — the A+C career path (timeline + profile table + chips)
4. EU accessibility audit (EN 301 549 / WCAG 2.1 AA) and fixes

## Intent

The NPC Maker and the PC Character Builder look and read differently for the same things: the PC
builder shows raw lowercase slugs ("male", "wood-elf", "applied — human"), cannot hand-pick sex,
race or starting career, and its preview has no skill/talent rule text. Stale-step messages
("Race changed from human to wood-elf on Table 2-1/2-2/2-3/2-5") are unhelpful. Skill and talent
rule text is reachable in some places and not others. The user wants one consistent look and voice
across the site, written down so it stays that way.

## Decided by the user

- **NPC and PC builders stay separate** — they follow different rules in practice. Frontend
  styles and components may be shared.
- Sex and race displayed capitalised, as are resolved/status texts.
- PC builder can choose race, sex and starting career, the same way as the NPC builder.
- PC preview shows skill and talent disclosures, the same as the NPC preview.
- Stale text becomes **"Choice Invalid due to Changes"**, followed by the established options to
  re-roll or pick.
- Racial skills & talents step: capitalised "Applied"/"Resolved" and race ("Human"), and it lists
  the racial skills and talents.
- A documented rule: statements and notifications are capitalised.
- Preview (stat block) shows tooltip descriptions too.
- `/careers` detail: skills and talents get a description disclosure and a hover tooltip.
- Every button has a tooltip.
- After building, check the live site in Chrome for styling errors.

## Goals

1. **Capitalisation everywhere a person reads it.** Sex, race, career and status words are shown
   capitalised in both builders, their previews and step values; wire values stay lowercase
   (`2026-11-09-feedback-fixes-design.md` already says "Display-only; wire values stay lowercase").
   Concretely (file refs from survey):
   - PC Sex/Race step values (`CharacterBuilder.tsx:364,371`) use the NPC builder's display
     helpers (`capitalise`, `RACE_LABELS`).
   - Racial skills & talents value `applied — {race}` (NPC `:503`, PC `:405`) becomes
     `Applied — Human`.
   - Career choices value `resolved` / `N unresolved` (NPC `:559`, PC `:424`) becomes
     `Resolved` / `N Unresolved`.
   - PC Shallya's Mercy raw key (`:346`) uses `characteristicLabel` like the NPC builder (`:384`).
   - Race pill fallback `RACE_LABELS[r] ?? r` (`:427`) falls back to `titleCase(r)`.
   - StatBlock "from a disabled book" → "From a disabled book" (matches EXPERIENCE.md:88).
2. **Stale steps: one message, real actions.** Server `MarkStale` reasons for race change (NPC
   `NpcGenerationEndpoints.cs:263`, PC `CharacterGenerationEndpoints.cs:129`) and vampire
   bloodline change (`:320`) become `Choice Invalid due to Changes`. Client fallback `'Race
   changed.'` (NPC `:440,458,487,515`, PC `:382,391,400,417`) becomes the same text. Every stale
   step row shows, under the message, the step's real options as visible buttons: **Re-roll**
   (always, where the step has dice) and **Pick** (where the step has a picker — opens the same
   picker disclosure). Today only Career has an inline action.
   The NPC career override notice ("Overridden — rolled X on Table 2-5: Starting Career." + "Restore
   roll") is a different situation (a deliberate override, not an invalid choice) and stays,
   capitalised as it already is.
3. **Racial skills & talents step lists them.** The step shows `Applied — Human` and, beneath,
   the racial skill names and racial talent names with the rule-text tooltip (existing
   `RuleTextNames` from `StepRow.tsx`, data already in `draft.ruleTexts`). Both builders.
4. **PC builder picks sex, race, starting career.** Add Pick disclosures to those three PC steps
   using the same components as the NPC builder: sex and race pills (`PickPills`), starting career
   select (`PickSelect` with the starting-careers optgroup). The PC generate request already accepts
   `Sex`, `Race`, `CareerSlug` (`CharacterGenerationEndpoints.cs:61-63`). Picking posts through the
   PC generate endpoint, which keeps the PC rules (no other PC steps gain pickers in this piece).
5. **PC preview has rule text.** `characterDraftAdapter.ts` uses the server's `draft.ruleTexts`
   for skill/talent `description` and name (today hard-coded `''` and `titleCase(slug)`), so skills
   and talents become disclosures exactly as in the NPC preview (`npcDraftAdapter.ts:207-268`).
6. **Stat block tooltips.** The shared `StatBlock` `LabelRow` (`StatBlock.tsx:122-169`) wraps a
   disclosure's name button in `Tooltip` with the entry's description, so hovering a skill or talent
   name in any stat block shows its rule text; clicking still opens the disclosure. AD-12: this is
   the one stat block, so bestiary, encounters and both previews all gain it; print/export are
   unaffected (tooltips render only while hovered/focused).
7. **/careers skill & talent descriptions.** Career detail API DTOs gain a `Description` for each
   skill option and talent option (server enrichment, AD-13; Zod schemas `schemas.ts:185-200`
   updated). `CareerDetail.tsx` renders each skill/talent as the same disclosure + tooltip pattern
   as the stat block (`LabelRow` look), instead of plain text.
8. **Every button has a tooltip.** All ~61 `<button>` sites in `src/WFRP.Web/src` get the shared
   `Tooltip`:
   - Icon-only buttons (7 sites: Pick, Randomise, About caret, Randomise all ×2, Expand/Collapse
     all, condition remove) — tooltip text = their accessible name ("Randomise Sex").
   - Text buttons — tooltip text says what happens, not a repeat of the label ("Save" → "Save this
     character to your account").
   - Links styled as buttons count once restyled in later pieces; plain links are out of scope.
   A small `IconButton`-style wrapper is acceptable if it removes repetition; no new dependency.
9. **Shared frontend components.** `PickPills` (and `PickSelect`) move from `NpcMakerBuilder.tsx`
   to `src/features/shared/` now that a second feature uses them (AGENTS.md: promote on second use).
   Display helpers (`capitalise`, `RACE_LABELS`, `characteristicLabel`) move alongside if both
   builders need them.
10. **Documentation.**
    - `EXPERIENCE.md` § Voice and Tone (next to :92): new rule — *statements, statuses and
      notifications start with a capital letter; game names (races, careers, skills, talents) take
      the book's capitalisation; wire values stay lowercase and never reach the screen raw.* Add a
      Do/Don't example (`Applied — Human` / `applied — human`) and reference it from the State
      Patterns "Stale" row, which now reads "Choice Invalid due to Changes" + Re-roll / Pick.
    - `EXPERIENCE.md` step-row section: the racial step lists names; the PC builder has Sex, Race,
      Starting career pickers.
    - `DESIGN.md` § buttons: every button carries a tooltip; pills are the picker for short fixed
      lists (sex, race).
    - The parchment-style skill gets one line pointing at the tooltip and pill components.
11. **Chrome check.** After the branch passes tests, build, run the Testing API, sign in via
    `/__test/simulate-login`, and walk `/npcs/new`, `/characters/new`, a saved character, `/careers`
    and a career detail, `/bestiary/:slug` in Chrome at desktop and 375px, looking for overflow,
    clipped tooltips, misaligned rows and contrast problems. Fix what's found on the same branch.

## Non-goals

- Merging the NPC and PC builders, or giving the PC builder NPC-only steps/pickers beyond sex,
  race and starting career (characteristics, wounds/fate, random talents, Free Advance pickers stay
  NPC-only here).
- The saved-character page layout, export buttons, advancement UI (piece 3). Its current
  `AdvancementPanel` strings ("xp available", "Skill slug") are replaced there, not polished here.
- List/load/edit pages and new export formats (piece 2).
- The accessibility audit (piece 4) — this piece stays axe-clean as usual but doesn't audit.
- Regenerating seed files.

## Anti-goals

- Client-side rule computation (AD-13): every description and name comes from the server.
- A second stat-block implementation (AD-12).
- Tooltips that hide information only available on hover: the disclosure (click) stays the
  primary way to read rule text; tooltips are a shortcut.
- Changing wire values to capitalised.

## Constraints

- AD-12, AD-13, AD-16 (spine); no colour literals outside `tokens.css`; WCAG AA, axe-clean.
- Tooltip is WCAG 1.4.13-compliant already (hoverable, dismissible, persistent); reuse it.
- TDD for all behaviour; the Testing API locks build output — stop it before `dotnet test`; run
  vitest and dotnet test sequentially.

## Approaches

- **Chosen: four sequential specs** (this is part 1). Each piece gets a working, reviewed result;
  polish first because pills, tooltips and the capitalisation rule are what the later pieces build
  on.
- Rejected: one combined spec/branch — huge diff, nothing usable until the end, mistakes in the
  shared pieces spread.
- Rejected: one merged NPC/PC builder with a mode switch — the user says PCs and NPCs follow
  different rules in practice.

## Answered by the user after the builder check

- **PC starting careers = the race's Table 2-5 starting careers only.** A PC can never have a
  creature career. The PC Starting career picker lists only the race's Table 2-5 careers, and the
  PC generate endpoint refuses (AD-3 error envelope, 400, field `careerSlug`) a `CareerSlug` that
  is not one of the draft race's starting careers — which also covers creature careers. Tests
  cover: valid starting career accepted, non-starting basic career refused, creature career
  refused.
- **Disabled buttons:** the tooltip says what the button does (same text as when enabled), not why
  it is disabled. Disabled buttons need a hoverable/focusable wrapper so the tooltip still shows.

## Calls made after the builder check (mine — check these)

- **PC career override notice:** the PC builder gets the same "Overridden — rolled X on Table 2-5:
  Starting Career." notice and "Restore roll" action as the NPC builder (the PC draft already
  carries `rolledCareerSlug`).
- **Tooltip scope:** every `<button>` kind is in scope — icon buttons, text buttons, pills,
  choice-group options, stat-block disclosure names, header/nav buttons.
- **Screen-reader noise:** `Tooltip` gains a way to be visual-only (no `aria-describedby`). Used
  where the text repeats something already announced: icon-button tooltips (= accessible name) and
  stat-block rule-text tooltips (the disclosure is the accessible way to read rule text).
  Announced tooltips stay for text buttons whose tooltip adds information.
- **/careers descriptions:** `TalentRef` (shared by `talent` and `from`) gains `description`, so
  every entry in a choose-N list gets its own disclosure + tooltip. A wildcard family ("any N")
  shows no description. Specialised or grouped skills ("Academic Knowledge (any)") use the base
  skill's description.

## Left to the builder

- Exact tooltip wording for each text button (one short line, says what happens).
- Whether the Re-roll/Pick actions on a stale row reuse StepRow's existing `stale.onRestore` slot
  or add a second slot.
- Where the PC builder gets its sex/race/starting-career option lists: reuse an existing options
  endpoint if it already returns them for a PC context without NPC-only assumptions, otherwise add
  a thin PC options endpoint over the same loader.
- Grouping of the work into plan tasks.

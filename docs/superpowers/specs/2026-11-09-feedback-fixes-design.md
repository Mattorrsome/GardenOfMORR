# 2026-11-09 feedback fixes — design

Source: `2026-11-09_Feedback.md` (user playtest of `/npcs/new` and `/bestiary`). Two real bugs
plus a batch of polish across the NPC Maker, the bestiary stat block and site-wide styling.

## Intent

The user built NPCs (randomised a Boatman then changed picks; built a Brute by hand) and hit
broken career choices and a Save that appeared to wipe the NPC. The rest is making the NPC Maker
and stat block read like a finished rules tool: icons instead of text buttons, proper casing,
rule text available behind every name, important prompts that can't be missed.

**Success:** the user can build an NPC from scratch, pick every career "or" choice, save, and see
the same NPC afterwards; every talent/skill in the live preview opens to its rule text; the
bestiary block shows slaughter margin and cleaner weapon lines.

**Anti-goals:** no client-side rules computation (AD-13/AD-16 still hold — choice resolution and
values stay server-side); no new dependencies (icons are inline SVG); no colour literals outside
`tokens.css`; nothing that breaks AXE/WCAG AA (44px targets, `aria-label` on every icon button,
`aria-expanded` disclosures).

## Batch 1 — NPC Maker bugs

### 1a. Career choice picks overwrite each other (root cause found)
`NpcMakerBuilder.tsx:536` sends only the clicked group's selection; server
`NpcGenerationEndpoints.cs:687-701` then re-resolves **all** groups from `request.CareerChoiceSelections`
alone, so every previously chosen group (with >1 alternative) falls back to unresolved.
**Fix (server, root cause):** when re-resolving without a career change, seed the selection map
from the incoming draft's existing `CareerChoiceGroups[].ChosenSlug` (key `kind:groupIndex`),
overlaid by the request's selections. A career change still clears (existing rule, line 674).
A dice roll on the careerChoices step (`steps` contains `careerChoices`) re-rolls all — keep
current behaviour (explicit selections still win per `ChoiceGroupResolution`; the existing picks
should NOT be seeded on a re-roll, or the dice would do nothing). API test: two sequential picks
on different groups both stay chosen.

### 1b. Save appears to reset the NPC
After Save, `navigate('/npcs/{id}')` switches route from `NpcMakerStart` (`/npcs/new`) to
`NpcMakerBuilder` (`/npcs/:id`), remounting the builder, which rehydrates via the lossy
`fromCharacterDocument` (`npcDraftAdapter.ts:70`): racial skills/talents, random talents and
career choice groups are dropped, and no generate call refills them.
**Fix:**
- Carry the in-memory draft across the navigation (router `state`), and have the `/npcs/:id`
  builder prefer it over rehydration when present (`draft` + `name`). Reload/reopen later still
  goes through `fromCharacterDocument`.
- Improve reopen: rebuild career choice selections from the document's career-sourced
  skills/talents and call generate once on load (like the existing `statBlockSlug` path) so the
  server refills choice groups, racial lines and derived values. Builder decides the exact
  document→selection mapping; anything not mappable stays unresolved (legitimate state, AD-16).
- Verify during implementation that the save request itself succeeds (no 400 swallowed); if it
  does fail, the inline error must show — that's existing behaviour, just confirm.

### 1c. Live preview talents/skills lack disclosures; Expand all shows duplicates
`toStatBlockData` sets `description: ''` for every draft-sourced skill/talent, so `LabelRow`
renders plain spans (only talents with `talentLines` get a disclosure).
**Fix:** the generate response carries enrichment (AD-13 — the API projects/enriches) — a
slug→{name, description} lookup for every skill/talent the draft references, including all
career choice options. `toStatBlockData` uses real names/descriptions instead of `titleCase`.
**Duplicates on Expand all:** not yet root-caused. Suspects: the same slug appearing twice in
`talents` (racial + random + chosen, or entry + racial) giving duplicate React keys / disclosure
ids, and `LabelRow` dropping the separating comma for entries in `openIds` even when they have
no disclosure. Builder must reproduce in a test first, fix in `StatBlock`/`toStatBlockData`
(shared component — fix once, AD-12), then dedupe by slug where the same talent comes from two
sources.

## Batch 2 — NPC Maker polish

- **Remove "Start over"** button (`NpcMakerBuilder.tsx:292-296`; keep `onStartOver` plumbing
  only if still used elsewhere, else delete).
- **Randomise all** → large dice icon button (`aria-label="Randomise all"`), same dice glyph as
  step rows.
- **Step-row dice** (`StepRow.tsx`): bigger (~34px glyph), hover = blood colour + parchment-mid
  background + slight scale; active = press/rotate. Use tokens; respect
  `prefers-reduced-motion` (no transform).
- **"Pick" text → list-with-tick icon** (option B from mockup: tick + three lines, inline SVG,
  `currentColor`, ~26px). Keep `aria-label="Pick {label}"` and `aria-expanded`.
- **Capitalise selections**: sex/race values display Title Case ("Male", "Human") in step value
  and dropdown options. Display-only; wire values stay lowercase.
- **"Male" first** in the Sex dropdown: `NpcStepOptions.Sexes` order → `["male", "female"]`.
- **Save button**: move to bottom-right of the live preview block.
- **Free Advance options**: "Toughness (T)" — full characteristic name + abbreviation in
  brackets. Skills/other keys unchanged.
- **Characteristics Apply button**: same line as its inputs, right-aligned.
- **Shallya's Mercy offer and the alert message**: make unmissable — boxed panel, thicker
  blood-red left/whole border, bold heading, slightly larger text, action buttons styled as real
  buttons. Exact look is builder's call within the parchment style skill. ("Alert message" = the
  other `role="alert"` notices in the builder.)
- **Career choices picker**: separate "Skills" and "Talents" headings; each option gets a
  disclosure showing its rule text (same `Disclosure` component as the bestiary — descriptions
  come from the 1c lookup); "— pick one" text smaller (`--fs-micro`).
- **Template picker** ("From a NPC template"): each template card shows the name as a heading
  and its `description` (from `StatBlockSummaryDto.Description`) below it.

## Batch 3 — Bestiary stat block (shared `StatBlock`, so NPC preview gets it too)

- **Expand all / Collapse all** → chaos-star icons (option D): 8 arrows on a small circle,
  arrows pointing out = expand, pointing in = collapse. Inline SVG, `currentColor`, hover/click
  feedback like the dice, `aria-label`s keep the old text.
- **Weapon with no disclosure**: name followed by a colon (`Bow: BS 42%`), name underlined in
  ink (black). Disclosable weapons unchanged.
- **Weapon "Special"**: no longer a separate always-visible line; it goes inside the weapon's
  disclosure panel with the other properties. Each rule/property in the panel on its own line.
  A weapon with a special rule therefore becomes disclosable.
- **Applied special-rule bonuses**: a special rule whose `testBonuses` have no condition (e.g.
  Silent as the Beasts of the Woods: +20 Silent Move, +10 Concealment) gets a note in its panel:
  "Already included in skill values." Conditional bonuses get no note. Needs the API to send
  a boolean on the special-rule DTO meaning "every bonus of this rule was folded into a skill
  value" — not merely "no condition": `TestTotals` only folds an unconditional bonus into a
  skill the creature has; otherwise (and for characteristic bonuses) it surfaces as a separate
  line in the panel, and the note must not appear. (Builder-check finding; today only
  `silent-as-the-beasts-of-the-woods` qualifies, on Bestigor/Gor/Ungor/Bray.)
- **Slaughter margin**: show `slaughterMarginPrinted` (e.g. "Challenging") on the stat block when
  present. Placement builder's call (near the name/header line).

## Batch 4 — Whole site

- **Scrollbars**: themed via CSS (`scrollbar-color` / `::-webkit-scrollbar*`) using tokens —
  woodcut/parchment-shade thumb on parchment/dark track as appropriate.
- **Inputs**: slightly smaller visible box, themed (woodcut border, parchment-light fill, ink
  text, blood focus ring). Keep ≥44px hit area (padding/label wrapping), keep visible focus.
  One shared style (global CSS layer or shared class), not per-input edits where avoidable.

## Constraints

- AD-12 single stat-block renderer; AD-13 no client rule maths; AD-16 choice resolution only in
  `WFRP.Rules`/API.
- Tokens only; parchment-style skill governs look.
- TDD: each bug gets a failing test first (xUnit for 1a/server enrichment, Vitest for client).
- Seeds untouched.

## Left to the builder

Exact SVG paths, spacing, Shallya/alert panel styling, slaughter-margin placement, document→
selection mapping detail for reopen, enrichment DTO shape.

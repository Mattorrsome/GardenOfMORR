---
name: WFRP 2e Toolkit
status: final
sources:
  - ../../../specs/spec-wfrp2e-toolkit/SPEC.md
  - ../../../specs/spec-wfrp2e-toolkit/frontend.md
  - ../../../specs/spec-wfrp2e-toolkit/rules-engine.md
  - ../../../specs/spec-wfrp2e-toolkit/api-surface.md
updated: 2026-09-01
---

# WFRP 2e Toolkit — Experience Spine

> How it works. Visual identity lives in `DESIGN.md`; tokens are referenced here by name as `{path.to.token}`. This spine wins on conflict with any mock, wireframe, or import.

## Foundation

Single-surface responsive web, desktop and tablet. React 19 + Vite + TypeScript, Tailwind v4 + shadcn/ui — components owned and restyled rather than adopted, because the visual identity is a reproduction of a printed book and almost nothing survives a default. `DESIGN.md` is the visual identity reference and names the override surface; this spine is the experience.

Private and allowlisted. A valid Google or Discord sign-in is necessary but not sufficient — there is no open registration, no public browsing, and the site is served `noindex, nofollow`. One consequence shapes every empty state below: **there are no first-run marketing surfaces.** Everyone arriving here was added by hand and already knows what this is.

**The product is one screen reused.** The NPC Maker is the MVP and the original vision; the Character Builder and bestiary detail are derived from its state, and the encounter runner reuses its stat-block presentation with a state model of its own. Get the build-steps pane and the enriched preview right and most of the product is built.

## The Enrichment Contract

The reason this exists. In the source book every skill, talent, weapon and spell inside a stat block is a bare name pointing elsewhere, and bestiary entries cross-reference other entries by page. Nothing is usable as it stands; the GM's real work is dereferencing by hand, mid-session.

> **No name is ever a dead end.**

Binding rules:

1. **Every name is a control.** Skills, talents, weapons, armour, special rules and spells, everywhere they appear — stat blocks, career detail, encounter combatants, choice-group pickers.
2. **It answers in place.** Activating a name opens its text inline beneath it, pushing content down. No navigation, no modal, no side panel, no tooltip. The reader never loses their position.
3. **The answer is complete.** Skills carry characteristic, specialisation, mastery, effective value and description; weapons carry damage, qualities *with quality text*, and reload; spells carry CN, casting time and description. A response containing a `See X for rules` pointer string is a bug, not a state.
4. **Closed is the default.** Nothing opens on its own. The compact block is the reading state; disclosure is the answering state.
5. **Print and export force everything open** — see *Print and Export*.

Rule 3 is an API obligation, not a UI one. The UI never makes twelve calls to assemble what one response should carry.

## Offers, Never Applies

The GM runs the game. The app tracks it and rolls on request.

This is a scope decision, not a limitation, and it is absolute: no automated turn resolution, no enforced action economy, no rules engine vetoing a GM's decision. Every consequence the rules produce is surfaced as an **offer** the GM accepts, edits, or ignores.

| The app may | The app must never |
|---|---|
| Roll and show the full working | Apply the result on its own |
| Offer a critical roll when damage exceeds remaining wounds | Deduct the wounds itself |
| Offer +1 Insanity Point after a Critical Hit or a failed Terror Test | Add the point without a click |
| Compute a legal advance and its cost | Refuse a Special Training purchase — flag it, permit it |
| Flag a step as unresolved | Block the user from moving on |

**Wounds are directly editable at all times, and nothing is computed behind the GM's back.**

## Information Architecture

| Surface | Reached from | Purpose |
|---|---|---|
| Dashboard `/` | Sign-in, wordmark | Recent characters, quick actions. Straight into "new NPC" |
| NPC Maker start `/npcs/new` | Dashboard, `g n` | The four entry paths (scratch, NPC template, bestiary entry, vampire); Back to NPCs. A pick page's Back returns to the four cards. The chosen path is not carried into the builder as a label |
| NPC Maker `/npcs/:id` | Entry choice, dashboard | Step stack + live enriched preview |
| Character Builder `/characters/new`, `/characters/:id` | Dashboard | Full PC creation and ongoing advancement |
| Bestiary `/bestiary` | Nav, `g b` | Stat-block browser: search, kind/faction facets |
| Bestiary detail `/bestiary/:slug` | Bestiary row | One stat block, read-only, fully disclosable |
| Career viewer `/careers` | Nav, `g c` | Filterable list plus the exit graph |
| Career detail `/careers/:slug` | List row, graph node | Advance scheme, choice groups, entries and exits |
| Encounter runner `/encounters/:id` | Dashboard | Group tracker with a well-informed dice roller |
| Settings `/settings` | Avatar menu | Active source books, account, theme |

Tables over cards throughout: a GM comparing six goblins wants rows. The saved character and NPC lists are tables too: Name (a link to edit), Race, Career, Edited, and icon row actions (Edit, Export, Delete); On a phone Race and Edited drop out and Career moves under the Name, so the three icons always fit.

**One top bar on every create/edit page** (character and NPC, new and saved): Back icon, Name, the page's own actions, Save last; it stays in view on desktop while the page and panes scroll, and wraps with the page on a phone. Back returns to the saved list, asking "Discard unsaved changes?" only when there are some (Escape keeps you on the page). A locked character keeps Back and Export; Save is hidden.

→ Composition reference: [`mockups/key-npc-maker.html`](mockups/key-npc-maker.html), [`mockups/key-stat-block.html`](mockups/key-stat-block.html), [`mockups/key-encounter-runner.html`](mockups/key-encounter-runner.html). **This spine wins on conflict.** Every other surface is built from the spine tables and `DESIGN.md` tokens alone — a deliberate choice, not an oversight.

**Surface closure.** Every stated need lands somewhere: *build an NPC fast* → NPC Maker; *read a creature without looking things up* → bestiary detail; *build and advance a PC* → Character Builder; *find a career path* → career viewer; *run the fight* → encounter runner; *own only the books I own* → settings. Every surface is reachable from the dashboard or the nav in one step.

## Voice and Tone

Microcopy. Brand voice lives in `DESIGN.md` § Brand & Style.

The register is a **rules reference, not a companion.** The book is dry, precise and slightly grim; nothing here should be chirpy. Never congratulate the user. Never apologise on the app's behalf.

| Do | Don't |
|---|---|
| "Randomise all" | "Let's roll some dice! 🎲" |
| "2 choice groups unresolved" | "Oops! Something's missing" |
| "Outlaw Chief is not an exit from Outlaw. Enter as a basic career for 200 xp?" | "That career isn't available" |
| "From a disabled book (NDM)" | "This content is locked" |
| "No path from Rat Catcher to Witch Hunter." | "Sorry, we couldn't find anything!" |
| "8 damage against 5 wounds. Roll a critical?" | "Ouch! Your character is hurt" |

Statements, statuses and notifications start with a capital letter; game names (races, careers, skills, talents) take the book's capitalisation; wire values stay lowercase and never reach the screen raw. Do `Applied — Human`, `Resolved`, `3 Unresolved`; don't `applied — human`, `resolved`, `3 unresolved`.

Game terms take the book's capitalisation exactly: Insanity Point, Fate Point, Critical Hit, Ulric's Fury, Slaughter Margin, Special Training, Free Advance. Table citations always carry number **and** title — never a bare number.

## Component Patterns

Behaviour only; visual specs are in `DESIGN.md` § Components.

### disclosure

The core interaction. Renders as `{components.disclosure}`. Closed, partly open and fully open states: [`mockups/key-stat-block.html`](mockups/key-stat-block.html).

- Trigger is the name itself, not a separate icon. The whole name is the hit target, sized for touch.
- Activating opens the panel **in place**; content below moves down. Scroll position of the trigger itself does not change.
- Independent state per name. Opening one never closes another — a GM comparing two talents keeps both open.
- Open/closed state is **ephemeral**: per view, not persisted, not saved to the character document, not shared by link. [ASSUMPTION — derived from the document storing slugs and deltas only; not explicitly confirmed.]
- An "expand all / collapse all" control sits at the head of any block with more than three disclosable names.
- Keyboard: `Enter` or `Space` on a focused name toggles it. It is a `button` with `aria-expanded`, not a `div`.

### stat-block

- One component, four contexts: NPC Maker preview, Character Builder preview, bestiary detail, encounter combatant. **Two implementations is exactly the drift the single-renderer rule exists to prevent.**
- The preview in a builder is *the same component* that prints and exports — same content, same markup, differing only in forced disclosure state.
- Absent characteristics render as an en dash. Never `0`, never blank, in DOM text and in the serialised value alike.
- Content from a book the user has since disabled still renders, flagged "From a disabled book (CODE)". Disabling a book hides content from *pickers*; it never corrupts a saved record.

### step-row

Rendered in [`mockups/key-npc-maker.html`](mockups/key-npc-maker.html), including the stale-step and unresolved-choice states.

- All nine generation steps visible at once in a scrollable stack. No wizard, no gating, no step locking, no greyed-out steps.
- Every step carries its own dice control. "Randomise all" sits at the top of the stack.
- Overriding one step never silently re-rolls another. Where a step genuinely invalidates a later one — changing race invalidates a starting career rolled on the old race's column — the app **flags** the downstream step as stale and offers to re-roll it. It does not re-roll on its own. A stale row reads `Choice Invalid due to Changes` with text buttons `Re-roll` (when the step has dice) and `Pick` (when it has a picker; opens it). A step-specific restore replaces them: an overridden starting career reads `Overridden — rolled X on Table 2-5: Starting Career.` with `Restore roll`.
- Racial skills and talents (step 6) are automatic and have no dice control; they show what was applied and why, listing the `Skills:` and `Talents:` names with rule-text tooltips.
- The Character Builder picks Sex and Race with pills and Starting career with a dropdown listing only the race's Table 2-5 careers (the server refuses others). Choosing one carries the same override notice as the NPC Maker.
- Every button has a tooltip. Icon buttons: visual-only, text equals the accessible name. Text buttons: announced, one line saying what happens. Pills and options: visual-only. Disabled buttons still show what they do. Short fixed lists (sex, race) are pills; longer lists are a select. Tooltips float above everything (dialogs included), flip above their button when there is no room below, stay whole inside the screen, and never move the layout.
- One look per kind of control (DESIGN.md `button-primary`): pick one = pill, on/off = a button with an On state, open/close = a caret, anything else = a plain button.

### entry-card

Four paths, no default and no recommended one. Choosing enters the builder. Changing path afterwards means starting over — accepted, and stated on the page rather than discovered. Card text is capitalised ("From a NPC Template", "Pick a Template"). The page opens with a styled lead ("Create a New Warhammer Fantasy Roleplay Second Edition NPC") and its question ("How would you like to start?"). The builder shows nothing about which path started it.

### career-graph

Nodes and edges arrive from the API already formed; the client only lays out. Selecting a node highlights its entries and exits. "Path from X to Y" returns a shortest path over exit edges, and reports plainly when none exists.

## State Patterns

| State | Behaviour |
|---|---|
| **Loading (rules data)** | Rules are immutable within a deployment and cached with `staleTime: Infinity`. After first load there is effectively no loading state. First load shows the block skeleton in `{colors.parchment-shade}`, never a spinner over parchment |
| **Loading (roll)** | Rolls are stateless and cheap. The result region shows the previous result until the new one lands; no flash to empty |
| **Empty — dashboard** | "No characters yet." plus the four entry cards. No onboarding tour: everyone here was added by hand |
| **Empty — search/facet** | "No stat blocks match." plus the active facets as removable chips. Never a dead end with no way back |
| **Empty — career path** | "No path from X to Y." Stated as a fact about the game, not as a failure |
| **Unresolved** | A choice group with no option picked marks in `{colors.blood}` and counts in the step row ("2 Unresolved"). It **never blocks** save, preview, print or export — an NPC with an open choice is a legitimate thing to take to the table |
| **Stale** | A step invalidated by an upstream override marks stale (`Choice Invalid due to Changes`) and offers `Re-roll` / `Pick`. It keeps its current value until the GM acts |
| **Disabled-book content** | Renders normally, flagged inline. Never hidden, never broken |
| **Validation failure (advance)** | The engine's own words, with the rule and the cost: "Skill mastery caps at +20%." The purchase is refused; nothing else changes |
| **Special Training** | Permitted and flagged, never gated. "Outside your career scheme — 200 xp." |
| **Error (API)** | Zod validates every response at the boundary, so a seed regression surfaces as a named validation error rather than a blank screen. The message names what failed to parse |
| **Rate limited** | Generation and slaughter-margin endpoints are limited. "Simulation limit reached. Try again in N seconds." — never a silent failure |
| **Damage exceeds remaining wounds** | The app offers a critical roll — full effect or Sudden Death — and never deducts on its own. Damage exactly equal to remaining wounds is not a critical: the combatant sits at 0 and nothing is offered. Wounds floor at 0; once there, any further damage exceeds 0 and always crits. See [`mockups/key-encounter-runner.html`](mockups/key-encounter-runner.html) |
| **Slaughter margin** | Printed and computed values sit side by side, the computed one labelled an estimate. `Impossible` reads as a structural fact, not a score |

## Interaction Primitives

| Primitive | Behaviour |
|---|---|
| **Disclose** | Click/tap a name, or `Enter`/`Space` when focused. Toggles in place. Never navigates |
| **Randomise (one step)** | Dice control on the row. Re-rolls that step only. Flags downstream steps stale rather than cascading |
| **Randomise all** | One control, whole stack. Produces a **legal** character: every choice group resolved to exactly one option, racial skills and talents applied, Free Advance within the starting career's scheme |
| **Override** | Any step, any time, any order. Typing or picking replaces the rolled value. No confirmation |
| **Roll** | Returns the full working — dice shown, target, degrees of success or failure, hit location, damage before and after TB + AP. **Never a bare number**; the GM is adjudicating and will frequently overrule it |
| **Edit wounds** | Direct numeric entry, always available, no confirmation, no derived recalculation fighting the GM |
| **Advance** | Select stat/skill/talent/career; the cost shows before commitment; illegal purchases are refused with the rule quoted |
| **Print / export** | Forces every disclosure open. See below |

**Navigation shortcuts** (`g` then a letter): `g n` new NPC, `g b` bestiary, `g c` careers, `g s` settings. **Encounter runner** is fully keyboard-operable: next turn, roll, apply damage, edit wounds, all without the mouse.

## Print and Export

Print is a first-class deliverable, not an afterthought. GMs print stat blocks.

- **Every disclosure is forced open**, regardless of screen state. A printed compact block is exactly the book being escaped: names, no descriptions, nothing usable as is. Accepted cost: one NPC may run two or three sheets.
- Applies identically to `@media print`, `export.pdf` and `export.md`.
- `export.pdf` renders the **same print view** the browser prints, via Playwright. One renderer, so PDF and paper cannot drift.
- Clean black-on-white: parchment and slab fills drop out, the stat-block black bar becomes a 1px rule with black-on-white text, no chrome.
- A page break falls **between** stat blocks — never one stat block forced per page.
- The stat block's name keeps its size when on-screen headings shrink (`--fs-label`), so print, PDF and PNG do not change with the screen type scale.
- **The export dialog** (from a saved-list row's icon, a saved character or NPC, a bestiary entry) picks a format with pills, then Copy or Download in a footer that never moves. Copy stays in place for PDF but is disabled, its tooltip saying "PDF can only be downloaded". The dialog never scrolls and nothing in it shifts on hover or on changing format.

Print column beside the three screen states: [`mockups/key-stat-block.html`](mockups/key-stat-block.html).

> **Two spec statements this supersedes.** `SPEC.md` CAP-5 requires the preview be "byte-identical to what prints and exports"; identity is of *component and content*, not rendered bytes, because print forces disclosures open. `SPEC.md` CAP-18 and `frontend.md` say "one stat block per page break"; a fully expanded NPC runs 2–3 sheets, so the rule is a page break between stat blocks. Both are wording corrections to carry upstream.

## Accessibility Floor

Behavioural. Contrast and colour rules live in `DESIGN.md`.

- **Never colour alone.** Wound state, critical state and unresolved steps always carry a number or an icon as well as `{colors.blood}`.
- **Every roll result is announced** to a screen-reader live region (`aria-live="polite"`), including the working — dice, target, degrees, location, damage before and after reduction.
- **Disclosures are real buttons** with `aria-expanded`, in the tab order, operable by `Enter` and `Space`. The panel follows its trigger in the DOM so it reads in order.
- **The encounter runner is fully keyboard-operable** — every action reachable without a pointer.
- **Focus is visible everywhere**: 2px `{components.focus-ring.color}` at 2px offset, the one value that contrasts adequately on parchment *and* slab *and* the grey stat-block cell.
- **Touch targets** are sized for a tablet at a table, including disclosure triggers — which rules out hover as a disclosure mechanism entirely.
- **The en dash is semantic.** An absent characteristic is announced as absent, not read as a hyphen or skipped.
- Tables carry real headers and scope; wide ones scroll inside their own container so the page body never scrolls sideways.

## Responsive and Platform

Desktop and tablet are both first-class; this gets used at the table, not only at a desk.

| Breakpoint | Behaviour |
|---|---|
| Desktop | NPC Maker is two panes: step stack left, live preview right, both scrolling independently |
| Tablet | Two panes hold as long as the preview keeps its natural stat-block width; otherwise the preview moves below the stack and a sticky control jumps between them |
| Below tablet | The **encounter runner degrades to a single-combatant focus view** rather than a squeezed table. Other surfaces stack single-column. Rendered in [`mockups/key-encounter-runner.html`](mockups/key-encounter-runner.html) |

Any table wider than its container scrolls inside `overflow-x: auto`. The page body never scrolls sideways at any width.

## Key Flows

### Matthew needs a bandit chief in two minutes

Thursday night, mid-session. The players have gone somewhere Matthew did not prep, and there is a table waiting on him.

1. He opens the NPC Maker and picks **From scratch**.
2. **Randomise all.** A whole legal Human NPC lands at once — characteristics, wounds, fate, starting career, choice groups resolved.
3. The career rolled Outlaw. He wants Outlaw Chief. He overrides step 7 and leaves the other eight alone.
4. He types `3` into the advance count. The engine spends three advances legally against the career scheme.
5. The preview on the right is already complete. Every skill, talent and weapon carries its text. **There is nothing to look up.**
6. **Climax.** He swaps the hand weapon for a halberd, and the damage on screen changes by itself. He never opened a book.
7. He names it, saves it, reads the stat block off the screen, and keeps playing.

Step 6 is the whole product in one gesture: the character document stores no damage value at all, so nothing can go stale, and the number that changed was computed from a slug.

### Matthew preps a printed encounter the night before

Not under time pressure, and the output is paper.

1. Bestiary → filters to Undead → opens Skeleton.
2. Every special rule is a name he does not have memorised. He opens *Mindless* and *Shambling*; both answer in place, and the block keeps its shape.
3. He notices Skeleton shows `–` for Int, WP and Fel while the Zombie he looked at earlier showed `0%` BS. That distinction is why he stopped trusting his own notes.
4. **Print.** Every disclosure opens itself for the printout — including the ones he never touched on screen. Three sheets, no dead ends.
5. At the table on Thursday the paper answers every question without the book on the floor beside him.

### Matthew runs the fight

1. Loads the saved bandit chief and four bandits into an encounter.
2. Clicks the chief's halberd. The app rolls WS, reverses the digits for hit location on that creature's table, rolls damage including Ulric's Fury, and shows the result before and after TB + AP — **as a suggestion**.
3. He disagrees about cover, edits the wounds directly, and moves on. The app does not argue.
4. A bandit on 5 wounds takes 8 damage — it exceeds what is left, so the app **offers** a critical roll: full effect, or Sudden Death. He takes Sudden Death.
5. The critical lands. The app **offers** the resulting Insanity Point on the character who took it. He declines; it was an NPC and it does not matter.
6. Everything rolled is in the log, alongside two lines he typed himself.

## Open Questions

Carried from `Style.md` § 6, narrowed by this run:

1. **Font licensing** — ship Libre Caslon Text + Cinzel Decorative (both SIL OFL), or stay on system serifs? Unresolved.
2. **Texture** — CSS-generated parchment noise, or one self-authored tileable asset? Affects the weight budget. Unresolved.
3. **Density** — *resolved by this run*: table-forward for data, prose-forward for disclosed text. Recorded in `DESIGN.md` § Layout & Spacing.
4. **Source-book theming** — should NDM / OWB content carry a visual tint, or stay identical to Core? Unresolved. Note that "from a disabled book" already needs a non-colour treatment, so any tint must not be the only signal.

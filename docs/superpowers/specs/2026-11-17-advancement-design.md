# Advancement — career path, profile table, careers, trappings (2026-11-13 feedback part 3; job 2 of the 2026-11-15 feedback)

Source: `2026-11-13_Feedback.md` (untracked, repo root):

> Main and secondary profile when creating and editing pc/npc should show Starting / advance and
> Current and available entries. to see how much a character has advanced and what is still
> available. (`Advancement_Profile.png` gives a rough example.)
>
> when creating and editing pc/npc should be able to advance through career or click button to finish
> career and then selected a new one. can keep doing. add trapping of new career when selected.
>
> show current Career as well as trappings. also finished careers.

Job 1 (look and feel, `2026-11-15-look-and-feel-design.md`) is merged; this job builds on its button
scheme, `BuilderBar`, `Tooltip` and dialogs. The EU accessibility audit (part 4) follows this job.

## Intent

A character's growth is invisible today. The saved-PC page has a dropdown of purchase kinds and
typed slugs; a PC cannot even earn XP, so nothing paid can be bought. The NPC page has an
"Advances" number that silently fills the career's scheme in a fixed order. The user wants to see,
for PCs and NPCs alike, how far a character has advanced and what is still open, to buy the next
advance in one click, to finish a career and move to the next one as many times as they like, and
to keep the character's trappings in step with its careers. It should behave like advancement at the
table: the current career is a draft you can take back; moving on commits it.

## Decided by the user

1. **Layout A + C** (mockup `.superpowers/brainstorm/1933-1794570938/content/advancement-layouts.html`):
   a career-path timeline (finished careers, the current one with progress, the next step) above a
   career sheet (profile table plus skill and talent chips) for the current career.
2. **Profile table as in `Advancement_Profile.png`**: a Main block (WS BS S T Ag Int WP Fel) and a
   Secondary block (A W SB TB M Mag IP FP), with four rows: **Starting, Advance** (what the current
   career allows), **Taken** (total advance above Starting), **Current**. What is still open is the
   gap between Advance and Taken. SB, TB, IP and FP show "—" in Advance and Taken (never buyable).
3. **Finish career = buy everything the current career still offers** in one action (option A), then
   pick the next career. **Change career is available at any time** (leaving early is legal).
4. **Creation steps can be re-rolled and changed only until the first purchase.** (Today's lock.)
5. **Every XP spend is recorded against the career it was made in.** The **current** career can be
   rolled back: undo one purchase, or reset the whole career to its start, refunding the XP. Resetting
   the starting career back to nothing reopens the creation steps.
6. **Changing career commits every earlier career** — its purchases can never be undone afterwards.
7. **Trappings can be added and removed at any time**, independent of XP and the lock.
8. **Accepted suggestions (all eleven):**
   1. Undo a single purchase in the current career (− on a table cell, × on a chip) plus Reset career.
   2. Confirm before a career change: cost, a "needs GM approval" note for a non-exit Basic career,
      and "Your {career} purchases become permanent."
   3. Finish career shows its total first ("6 advances, 2 skills, 1 talent: 900 XP") and asks any
      either/or picks in the same dialog; one request; if XP is short it buys nothing and says how
      much more is needed.
   4. The four-row table (item 2).
   5. An XP strip: Awarded (with an Award XP box), Spent, Available. A button the character cannot
      afford is dashed (the `aria-disabled` look) with a tooltip like "Needs 100 XP, 40 available".
   6. Three chip looks: taken in an earlier career (✓, locked), taken in this career (× undo), open
      (+ buy).
   7. A career is marked completed automatically once everything in it is taken.
   8. Every purchase response returns the updated character **and** what can be bought next — one
      round trip per click; the client never works out legality (AD-13).
   9. A new, unsaved character shows the table (Free Advance included); buy buttons appear only after
      the first Save, with the note "Save to start advancing". No surprise saves.
   10. The lock note names the way back: "Creation steps are locked while purchases exist. Reset
       {career} to unlock." After a career change: locked for good.
   11. NPCs follow the same rules with no XP: no XP strip, purchases are free, the "Advances" box goes.
9. **Also accepted (proposed, not objected to):** Award XP adds to the total; the total can be lowered
   to correct a mistake but never below Spent. The career picker lists exits first (100 XP), then
   other Basic careers (200 XP, "needs GM approval"); Advanced non-exits are not offered. Entering a
   career adds its trappings as text, skipping any already held. The stat block (preview, print,
   exports) gains a Career line with the current and finished careers; text trappings join its
   Trappings line (they already do — see Current state).
10. **Career entry refuses** a race-restricted career for the wrong race and a requires-insanity
    career (Flagellant) for a character with no insanity. Shown greyed with the reason as a tooltip
    ("Dwarf only", "Needs an insanity").
11. **Creature careers are never available to a PC** (kept as today). An NPC's picker also lists
    creature careers; vampire-only ones only for a vampire.
12. **Skill mastery rule:** mastery exists only when a later career's scheme offers a skill the
    character already has: 100 XP buys it a second time (+10%) and a third time (+20%, the cap). The
    engine today allows mastery of any known skill; it must refuse one the current career does not
    offer.
13. **The out-of-career purchase section is called "Special Training"**: any skill or talent the
    current career does not offer, 200 XP, flagged (permitted, marked "Special Training").
14. **Page layout: two tabs, Creation | Advancement**, with a **toggleable preview**. Accepted UX:
    - One "Preview" button in the `BuilderBar` (same place on both builders), open/close look
      (caret), `aria-expanded` + `aria-controls`, tooltip "Show the stat-block preview" / "Hide the
      stat-block preview".
    - At `lg` and up, hiding the preview gives the working side the full width; showing it restores
      two columns.
    - Below `lg` the same button opens the preview full-screen in a native `<dialog>` (as the export
      dialog does); Escape or Close returns focus to the button.
    - The choice is remembered per viewer in `localStorage` (try/catch), one setting shared by both
      builders. Default: shown at `lg`, closed below.
    - The PC preview (server-rendered) is not fetched while hidden and refreshes when shown.
    - Tabs follow the WAI-ARIA APG tabs pattern with automatic activation (Left/Right arrows, Home/End;
      both panels stay mounted). They look like the site's pills (the "pick one" look).
    - Default tab: Creation for a new or still-editable character; Advancement once purchases exist.
    - Switching tabs never loses edits; Back keeps its Discard prompt.
    - On phones (below `sm`, 640px) the profile table is transposed: one row per characteristic,
      columns Starting, Advance, Taken, Current, and the buy/undo buttons.
15. **Approach 1** (below): one server action per button.

After the builder check (2026-11-17):

16. **Creature careers keep the 2026-11-06 flat bonus** (option B). A creature career's advances are a
    fixed package applied in full on entry, as today: nothing to buy, undo or reset in it. The table
    shows its bonus in Advance and Taken with no "+"; its skills and talents arrive with it (choice
    groups picked when entering). Special Training stays available.
17. **Buying is blocked while a creation choice is still open** (option C). Every purchase, Finish
    career and Change career is disabled, with the note "Pick your open Creation choices first.", until
    every creation choice group is resolved. Save, preview, print, export, trappings and Award XP are
    never blocked.
18. **Starting-career trappings are added at creation** (option A), "or" picks asked in the
    career-choices step; already-saved characters get an "Add {Career} trappings" button in the
    Trappings section. **Career trappings are also linked to items** where a matching item exists;
    the ones with no matching item stay text.
21. **Links reach trapping, weapon and armour items** (option A). A rough name match of the 421
    career trapping options finds 62 trapping, 84 weapon and 1 armour match; about 274 need a hand
    match ("Light Armour (Leather Jack)" → the leather jack; "Crossbow with 10 bolts" → crossbow +
    bolts) or stay text ("Row Boat", "Cart"). One option may link to several items (an armour set).
    Linked weapons and armour go into the character's `equipment.weapons` / `equipment.armour`, so
    the stat block shows their damage and armour points. The match list is approved by the user before
    any seed edit.
22. **Talents that modify the Starting Profile are applied** (option A), in plan 1. The ten are
    Coolheaded (WP +5), Fleet Footed (M +1), Hardy (W +1), Lightning Reflexes (Ag +5), Marksman
    (BS +5), Savvy (Int +5), Suave (Fel +5), Very Resilient (T +5), Very Strong (S +5), Warrior Born
    (WS +5). No code applies them today, at creation or on purchase; the bonus lives only in each
    talent's description text.
19. **Missing race limits are fixed by hand in `data/seed/career.seed.json`** in this job: every
    career note is read, the proposed `raceRestriction` changes are listed for the user's approval,
    then hand-edited (never regenerated) and the rules DB rebuilt. **Answer (2026-11-17, option A):**
    `raceRestriction` today is Table 2-5's *starting*-career dashes, which starting lists already read
    directly. It becomes the career's own **entry** limit: only the nine careers whose note states one
    (envoy, fieldwarden, hedge-wizard → human + wood-elf, kithband-warrior, runebearer, troll-slayer,
    daemon-slayer, ghost-strider, giant-slayer); null on every other career. List and trapping matches:
    `docs/superpowers/plans/2026-11-17-career-data-review.md` (approved). Seed edits are made by a
    one-off script from fixed tables kept in the ingest parsers (approved as a "hand edit"); ingest is
    never re-run.
20. **The Arcane Lore exception stays** (option A, `Sources/Magic.md` "Arcane Lores"): once a
    character knows an Arcane Lore, its lore skill can be bought at any time for 100 XP as if it were
    in the current career, up to three times for mastery (data: `Lore.LoreSkill`).

## Current state (survey, 2026-11-17)

- **Rules engine** — `src/WFRP.Rules/Advancement/Advancement.cs`: `AdvancementEngine.Advance(state,
  purchase)` over seven `AdvancePurchase` kinds (`AdvancePurchase.cs`): characteristic 100, skill 100,
  mastery 100 (+10, cap 20), talent 100, career entry (exit 100 / Basic non-exit 200 + GM flag /
  Advanced non-exit refused), Special Training 200 (flagged), Free Advance 0. Legality is
  total-advance against the current career's ceiling; schemes never stack; headroom never resets
  (`rules-engine.md` §3, `docs/specs/spec-wfrp2e-toolkit/rules-engine.md:50-99`). `PurchaseMastery`
  checks only the cap, not the career. `EnterCareer` checks no race or insanity requirement. XP is
  always charged. `NpcAdvanceSpending` fills ceilings in enum order for NPC generation.
- **API** — `POST /api/characters/{id}/advance` (`CharacterEndpoints.cs:272`): one purchase, builds
  the current `CareerSummary` from `db.Careers` only (so an NPC whose current career is a creature
  career cannot advance), applies via `ApplyOutcome` (`:930`), saves with the `xmin` token (no
  If-Match). Career entry appends `{careerSlug, completed:false, advancesTaken:{}}`; it neither marks
  the previous career completed nor adds trappings. `ComputeTrappingsHeldAsync` (`:777`) checks
  linked trapping rows only. `PUT /{id}` replaces the whole document; nothing server-side enforces
  the creation lock.
- **Saved character, schema v3** (`data/schema/character.v3.schema.json`): `baseCharacteristics`
  (Starting), `advances` (total above Starting, sparse), `careerHistory[]` (`careerSlug`,
  `completed`, `advancesTaken` — provenance only), `freeAdvance`, `skills[]` (`skillSlug`, `spec`,
  `mastery`, `source`), `talents[]` (`talentSlug`, `times`, `source`), `equipment.trappings[]`
  (linked `trappingSlug` + `quantity`), optional `textTrappings[]` (`text` + `quantity`), `xp`
  (`total`, `spent`). Migration on read via `CharacterMigrations.Register` (AD-6).
- **Career data** — 113 careers. `raceRestriction` (race slugs) and `requiresInsanity` exist on the
  row and are displayed, never checked. **None of the 421 career trapping options links to a trapping
  row** — all are text ("Shield", "Crossbow (10 Bolts)"); so the "trappings held" entry check never
  fires today. Creature careers are a separate table with their own exits.
- **Creature careers vs PCs** — kept out at three points: the PC creation picker/generator reads
  `db.Careers` only; `/advance` resolves targets in `db.Careers` only; the write validator refuses a
  PC document holding one (`creature_career_not_for_pc`, `CharacterReferenceValidator.cs:48`, test
  `CharacterEndpointsTests.cs:809`).
- **PC page** — `CharacterBuilder.tsx`: `AdvancementPanel` (`:43`) = purchase-kind `<select>`,
  characteristic `<select>`, typed skill/talent/career slugs, disabled while the steps are dirty
  ("Save your step changes before buying advances."). XP total is 0 at creation and kept on save
  (`characterDraftAdapter.ts:181,226`); nothing raises it. `isCreationLocked` (`:212`) is client-only:
  locked when `xp.spent > 0`, more than one career, or a non-Free-Advance key in the first career's
  `advancesTaken`.
- **NPC page** — `NpcMakerBuilder.tsx`: "Advances" number input (`:366`) → `POST /api/npcs/generate`
  with `advanceCount` → `NpcAdvanceSpending`. The NPC is built client-side and saved by `PUT` /
  `POST` of the whole document; no lock.
- **Layout** — both builders: `BuilderBar` (sticky at `lg`), then `grid-cols-1 lg:grid-cols-2`, each
  pane `lg:max-h-[80vh] lg:overflow-y-auto`. Below `lg` the preview stacks under the steps.
- **Stat block** — no career line. `CharacterStatBlockProjection.cs:190` already appends
  `textTrappings` to Trappings. Print, `export.md` (`CharacterMarkdownWriter.cs`), `.txt`, `.pdf`,
  `.png` all derive from the one stat block (AD-12).

## Goals

1. **Advancement tab** on `/characters/:id`, `/characters/new`, `/npcs/:id`, `/npcs/new`, holding,
   top to bottom: XP strip (PC only), career path, profile table, skill chips, talent chips, Special
   Training (closed disclosure), Trappings. Replaces `AdvancementPanel` and the NPC "Advances" box.
2. **Career path**: "Born {Race}" ✓; each earlier career with ✓ Completed or "Left"; the current
   career with progress ("7 of 12 taken" plus a bar) and three buttons — **Finish career…**,
   **Change career…**, **Reset career…** (each opens a confirm dialog).
3. **Profile table** (decided 2, 14): "+" on every cell with headroom (buys one step: +5% Main, +1
   Secondary), "−" on every cell where the current career bought a step (undoes the most recent such
   step), ✓ on cells at the ceiling. Earlier careers' steps are visible only as part of Taken.
4. **Chips**: one per skill group and talent group of the current career. A group with alternatives
   shows them joined by "or"; buying one closes the group. A skill already known shows as mastery
   ("Gossip +10%") when decided 12 allows it, ✓ when at the cap or when known and mastery is not
   offered (the starting career). Wildcards / "any" specialisations ask for the pick or the text.
5. **Finish career**: dialog lists every open item with its cost and total, collects every pick, buys
   all in one request; all-or-nothing on XP. Does not buy mastery (optional, not needed to complete).
6. **Change career**: dialog listing exits (100 XP) first, then other Basic careers (200 XP, "needs
   GM approval"), searchable; refused ones greyed with the reason (decided 10); confirm states the cost,
   the GM note and the commit; collects picks for trapping groups with alternatives; on success adds
   the new career's trappings — linked items into equipment, the rest as text (goals 15–16; skipping
   text already held, case-insensitive; duplicates per the call below) — and marks the left
   career completed if everything in it was taken (else it shows "Left").
7. **Undo / Reset**: undo one purchase of the current career (any order — purchases inside one career
   do not depend on each other: a career offers each skill once, characteristic steps are fungible);
   Reset career undoes all of them. The entry into the current career is not undone (it is the
   commit point). Resetting the starting career to nothing unlocks the creation steps.
8. **Special Training**: closed disclosure; one search box over all skills and talents in the enabled
   books, excluding skills already known and talents at their `maxTimes`; each result shows name,
   characteristic, "200 XP", Buy. Bought items join the current career's chips marked "Special
   Training" with an explaining tooltip, undoable like any current-career purchase.
9. **XP (PC only)**: strip with Awarded, Spent, Available; Award XP box adds to the total (saves at
   once); the total can be set lower, never below Spent.
10. **Trappings**: one list of the character's weapons, armour, linked trappings and text trappings,
    each with quantity (where the item has one) and Remove. Add either picks from the item lists
    (search over trapping, weapon and armour items in the enabled books) or takes text and a quantity.
    Saves at once. Works locked or unlocked.
11. **Lock** (decided 4, 5, 6): creation steps are editable while the character has no logged
    purchase and only one career. The lock is enforced by the server too: once locked, `PUT` must leave
    the creation and purchase fields unchanged — `kind`, `race`, `sex`, `baseCharacteristics`,
    `advances`, `careerHistory`, `freeAdvance`, `skills`, `talents`, `shallyaMercyUsed`, `xp.spent` —
    and a change to any of them is refused with rule text. Everything else stays editable by `PUT`
    (name, notes, `state`, `insanities` and `injuries` that story 22 applies via the PUT, equipment,
    `textTrappings`, spells, `xp.total` never below `xp.spent`). A deny-list, not an allow-list
    (builder check). Lock note per suggestion 10.
12. **Rules engine changes**: mastery requires the current career to offer the skill (and allows one
    mastery step per career held); career entry refuses wrong race and missing insanity; NPCs are
    charged nothing; pure functions for "what is open in the current career" (drives the table,
    chips, progress, Finish and completion), for Finish career, and for undo/reset legality.
13. **Saved character v4**: each `careerHistory[]` entry gains `purchases[]`, in order, each naming what
    was bought (kind, key / skill + spec / talent / Special Training) and its XP cost. Migration
    v3→v4: every career gets `purchases: []`, except an NPC whose starting career is a normal career:
    its characteristic advances above its Free Advance become 0-XP characteristic purchases, so an
    existing NPC can be reset. A creature career's flat bonus is never converted (decided 16).
    A saved character that is locked **and** has an open creation choice (possible for such a
    migrated NPC) gets out by Reset career, which unlocks Creation.
14. **Open creation choices block buying** (decided 17): the "what is open" projection reports them;
    every buy control is `aria-disabled` with the tooltip and note "Pick your open Creation choices
    first."
15. **Starting-career trappings at creation** (decided 18): the career-choices step lists the career's
    trapping groups (an "or" group asks for a pick); the chosen ones are saved as linked items where
    linked, text otherwise. The Trappings section shows "Add {Career} trappings" for a saved
    character holding none of its starting career's trappings.
16. **Career trapping links** (decided 18): career trapping options in `career.seed.json` (and
    `creature_career.seed.json`) gain links to matching trapping, weapon and armour items (decided
    21), hand-edited from a match list the user approves first; unmatched ones stay text. This needs
    new link fields: the seed schemas (`career.seed.schema.json`, `creature_career.seed.schema.json`),
    `tools/build-rulesdb`, the rules DB tables and the EF entities (`CareerTrappingOption` /
    `CreatureCareerTrappingOption` link one trapping today; an option must link zero or more items of
    the three kinds). Linked items land in the character's equipment; `ComputeTrappingsHeldAsync` then
    fires for linked ones, and the Change career confirm lists what will be gained instead of showing a
    "trappings incomplete" flag.
17. **Race limits in the seed** (decided 19) — listed, approved, hand-edited, rules DB rebuilt.
18. **Arcane Lore exception** (decided 20) in the engine's offered-skills check.
19. **Stat block Career line**: current career, then earlier careers marked completed or left —
    in preview, print and every export format.
20. **Tabs and preview toggle** exactly as decided 14.
21. **Every action announces its result** in a polite live region ("Bought WS +5%. 200 XP left.";
    refusals read their rule text).
22. **Starting Profile talents** (decided 22): the ten talent rows in `data/seed/talent.seed.json`
    gain a structured Starting Profile bonus (hand edit; seed schema, `tools/build-rulesdb`, rules DB
    and EF entity follow). `WFRP.Rules` derives Starting = `baseCharacteristics` + the bonuses of those
    talents the character holds — computed, never stored, so `baseCharacteristics` keeps the rolled
    value and undoing or resetting a purchase of one removes its bonus with no extra bookkeeping.
    Current = Starting + advances everywhere the profile is read (stat block, encounter combatants,
    skill test totals, exports, both builders' previews, the new table). Talents that came with a
    bestiary entry (`statBlockSlug`) are skipped: its printed profile already includes them. The
    Starting cell's tooltip names the source ("Includes Very Strong +5%"). Saved characters already
    holding one of these talents show the bonus on their next read — correct by the rules, and called
    out in plan 1's final report to the user.

## Calls made (mine — check these)

- **Mastery is one step per career held**: a later career offering a known skill lets you buy it
  once (+10%); reaching +20% needs a second such career. The starting career offers no mastery
  (creation granted its skills). Read from decided 12; correct if a single career may sell both steps.
- **NPC career changes follow the PC rules** (exit / Basic non-exit with GM note / Advanced non-exit
  refused / race / insanity), only free. A GM building an NPC might want any career; if so, NPCs
  would skip the entry rules instead.
- **Reset career keeps the career** and does not refund the entry cost; there is no "undo career
  change". The Change career confirm (suggestion 2) is the guard.
- **Undo "−" on a table cell removes the most recent step bought in that characteristic in this
  career**; chips undo their own purchase.
- **Advancement actions are disabled while the Creation tab has unsaved changes** (today's guard,
  reworded "Save your Creation changes before buying advances."). Advancement actions save at once;
  the Save button's tooltip says it saves Creation changes and the name.
- **Completed** = every characteristic at the career's ceiling, every skill group and talent group
  satisfied (a skill already known counts). A career left early shows "Left".
- **Pre-v4 paid purchases** (a PC with `xp.spent` above the logged total; none expected since PCs
  could not earn XP) count as permanent and keep the lock on.
- **Any item gained twice is added once** (user, 2026-11-17): two careers both giving a Shield, a
  Healing Draught or the same text trapping leave one, quantity unchanged. Quantities change only by
  hand in the Trappings section.
- **Career line format**: "Career: Sergeant · Earlier: Mercenary (Completed), Rat Catcher (Left)".
- **Tabs styled as pills** (the "pick one" look) with tab semantics.
- **The Free Advance counts as a creation choice** for decided 17: buying stays blocked until it is
  picked.
- **An NPC entering a creature career** (decided 16): creature careers are listed after normal careers
  under "Creature careers", entered free, with no exit or tier rule (they have none); vampire-only
  ones only for a vampire. The package (bonus, skill and talent picks, trappings) is applied on entry.

## Non-goals

- Money editing.
- An XP history view beyond the per-career purchase lists; undo across careers.
- A GM-approval workflow (the note is all).
- Encounter runner changes; the EU accessibility audit (part 4) — but nothing here may make
  accessibility worse.
- Changing creation steps after the first purchase (decided 4).

## Anti-goals

- Any way to change or undo an earlier career's purchases after a career change.
- The client deciding legality, cost or what is open (AD-13) — buttons only reflect what the server
  sent.
- A purchase silently dropped or kept when it no longer fits.
- Horizontal scroll at 375px; a buy button smaller than 24×24 CSS px (WCAG 2.5.8).
- A hidden preview still announced or reachable by Tab.
- A creature career reaching a PC by any path.

## Constraints

- Spine: AD-1 (Rules has no references), AD-3 (refusals are values → one error envelope), AD-6
  (migrate on read, schema files are the shapes), AD-11 (validate every reference at write), AD-12
  (one stat block), AD-13 (API projects, never calculates), AD-16 (the client presents choice groups
  and collects picks; it never resolves them).
- The v4 schema file joins `data/schema/`; the contract tests under `tools/contracts/` pin the shapes.
  They are Python: run them and the rules DB build with `uv run` (README; bare `python` on this
  machine is the Microsoft Store alias, but `uv` and Python 3.14 are installed).
- Never regenerate `data/seed/*.seed.json` from `Sources/`.
- Site rules: WCAG AA and axe-clean; every button has a tooltip; statements and labels capitalised;
  no colour literal outside `tokens.css`; the button scheme (`tests/design-system/button-scheme.test.ts`):
  pick one = pill, on/off = `aria-pressed`, open/close = caret, focus = 2px blood outline.
- Anti-forgery on every state-changing endpoint; owner-only access; `xmin` concurrency (a race is a
  409 handled by `ConflictBanner`).

## Approaches

1. **One server action per button (chosen).** `POST /{id}/advance` gains purchase logging, NPC-free
   charging and the new refusals; new actions for undo one, reset career, finish career, and the
   trappings and XP edits; career entry takes trapping picks and adds trappings. Every response is the
   character plus "what is open next". Builds on the existing endpoint, tests and error envelope;
   about five new endpoints; Advancement actions save at once while Creation keeps its Save button.
2. **One command endpoint** taking `{action, …}` — same logic behind one route; loses per-action
   typing in the OpenAPI document; no real saving. Rejected.
3. **Edit locally, check on Save** — one Save for everything, but the client must still ask the
   server what is open after each click, the server must replay the log (the snapshot/replay design
   the user rejected), and long unsaved sessions risk conflicts. Rejected.

## Left to the builder

- Endpoint routes, DTO names and the exact `purchases[]` item shape (keep it enough to undo exactly).
- How "what is open" is shaped on the wire (one projection serving table, chips, progress, Finish).
- Whether undo is addressed by purchase index or id.
- Component split inside the Advancement tab; whether the career picker reuses `/careers` data.
- The progress bar element (`<progress>` or a styled meter) as long as it is accessible.
- Test layout, as long as every rule above has a test that fails without it.

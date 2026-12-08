# Encounter manager redesign (2026-12-08)

Source: `2026-12-08_Feedback.md` ("Encounter manager ux and ui is abysmal. Re-examine, redesign.")
and the brainstorming conversation of 2026-12-08. Mockups: `.superpowers/brainstorm/2480-1796726416/content/`
(`run-layout-v2.html`, `add-dialog.html`, option A). The global blue-button restyle in the same
feedback file is a **separate job**, not part of this design.

## Intent

The GM runs WFRP2e fights at the table from `/encounters/:id`. Today one long page mixes set-up
(adding combatants) with play (turns, rolls, damage), rolls go through a separate roll panel, the
stat block hides behind a disclosure per row, and the log sits at the bottom of a long scroll. The
GM wants a page that reads like a combat tracker: who acts next on the left, the acting creature's
stats in front of them, one click to roll, the log always in view. Prior art the user pointed at:
freshcutgrass.app/encounter-manager (deck-style add dialog, cards).

## Goals

1. Two modes, **Edit** and **Run**, toggled by buttons beside the title. The mode is saved with the encounter.
2. **Initiative**: rolled server-side, editable before round 1, sorted list on the left in Run.
3. **Manual initiative entries** (events, traps, reinforcements) shown visually distinct.
4. **Compact stat block** of the selected entry; skills and weapons are clickable and roll.
5. **Roll dialogs** for skill tests (difficulty) and attacks (target, aim, charge, called shot).
6. **Hit-location dialog** per combatant (its own table plus AP per location).
7. **Log always visible**, docked at the bottom, collapsible, with history on expand.
8. **Add-combatants dialog** with Characters / NPCs / Bestiary tabs, preview, and an "Adding" basket.
9. Health shown in **red**.

## Non-goals

- The global parchment-to-blue button restyle (separate small job, colour picked from examples).
- Changes to the encounter list page (`/encounters`) beyond what the new document shape forces.
- Fortune re-roll inside the roll dialog (the user did not pick it; existing Fortune controls stay).
- New rules beyond aim / charge / called shot / difficulty and initiative.

## Anti-goals (a failure even if it works)

- Any rule value computed in the client (AD-13): initiative, test targets, degrees, damage, AP all come from the server.
- Colour as the only cue: wound state keeps text + icon; manual entries keep a "manual" tag and italics; the active turn keeps its bar; the selected entry keeps `aria-current`/ring plus selection text for screen readers.
- Editing `encounter.v1.schema.json` (AD-6: a new version is a new schema file).
- Deleting anything other than v1 encounters, or deleting without the user's per-environment confirmation.
- Damage applied without the GM confirming it.

## Constraints

- Spine: AD-1 (rules in `WFRP.Rules`), AD-3 (refusals as `Result`/envelope), AD-6 (versioned schemas,
  migrate on read), AD-11 (validate every reference at the write boundary), AD-12 (one stat-block
  component), AD-13 (API never calculates), AD-15 (Postgres migrations are an explicit deploy step).
- Accessibility: AXE-clean, WCAG AA 4.5:1, every disclosure a real button with `aria-expanded`, dialogs are `<dialog>` with focus management, keyboard shortcuts kept (n next turn, r roll, / log).
- Styling: `tokens.css` only, button scheme (`.btn`, `.icon-button`, `.pill`), parchment-style skill.
- Seeds are not regenerated (`data/seed/*` hand edits only, if any are needed — none expected).

## Approaches considered

1. **In slices on the current page (picked).** Four slices, each shipped and reviewed before the
   next: (1) document v2 + initiative + setting + modes; (2) layout; (3) click-to-roll; (4) add dialog.
   More review rounds and a part-old/part-new page between slices, but the data-shape change is
   reviewed on its own before UI is stacked on it.
2. **One rewrite, delivered whole.** Fewer stops; one huge change touching saved data, roll routes
   and the whole page, with format mistakes surfacing late.
3. **New page alongside, swap at the end.** Rejected: two runners reading one document type must both
   understand v1 and v2; double work for no gain.

User picked 1 because slice 1 changes how encounters are saved and deserves its own review.

## Design

### Document: `encounter.v2.schema.json`

New schema file beside `data/schema/encounter.v1.schema.json`, same conventions (every key required,
nulls for absence, `additionalProperties: false`). Changes from v1:

- `schemaVersion: 2`.
- `mode: "edit" | "run"`.
- `phase: "setup" | "combat"` — `setup` means initiative is being reviewed before round 1;
  `combat` means rounds are running. Switching mode never changes `phase`, `round`, `activeIndex`,
  wounds, conditions or initiative.
- Each combatant gains `initiative: integer | null` (null = not yet rolled/entered, e.g. a PC when
  players roll their own).
- `ref` gains a third shape `{ type: "manual" }` for GM-entered entries. A manual entry has a
  `label`, `initiative` and `notes`; its `wounds`, `conditions`, `criticalValue` are inert
  (wounds `{0,0}`, empty conditions, 0). Builder may instead model manual entries as a separate
  array if that keeps the schema cleaner — the requirement is: they sit in the initiative order,
  carry no reference, and are distinguishable.
- `combatants` order **is** the turn order, kept sorted by initiative by the server whenever
  initiative changes (see tie rule). `activeIndex` follows the active combatant through re-sorts.

**No v1 → v2 migration (user decision).** Existing v1 encounters are **deleted**, not upgraded. No
migration step is registered in `EncounterMigrations`; the server writes and reads v2 only. The
deletion is a one-off, explicit step (a Postgres migration/script run as a deploy step per AD-15,
removing encounter rows whose `schemaVersion` is 1), run locally and in production. It is
irreversible; the user confirms each environment before it runs. `encounter.v1.schema.json` stays in
the repo untouched (AD-6). New encounters start `mode = "edit"`, `phase = "setup"`, `round = 0`
(or 1; builder's call), no combatants.

**Ordering and ties (Claude's call):** sorting is done by the server, never the client. The sort is
stable: entries already in order keep their relative order. A d10 roll-off happens only when a tie
first arises (on a roll, a newcomer, or a GM edit that creates it), and its result is expressed by
the stored order alone — no extra tiebreak field. The server enforces "combatants non-increasing by
initiative, nulls only in setup" as a document invariant on every write. Initiative changes therefore
go through dedicated server routes (roll / set / start / enter-Run), not the whole-document PUT;
route names are the builder's.

### Initiative (WFRP.Rules)

- Initiative = Agility + 1d10, rolled once at the start of combat.
- **Ties:** higher Agility first; still tied → re-roll between the tied entries until resolved (or a
  deterministic d10 roll-off). Manual entries have no Agility; they sort after equal-initiative
  combatants. *(Proposed by Claude as the WFRP2e rule; user did not object.)*
- **Who is auto-rolled:** NPCs (saved characters with `kind: "npc"`) and bestiary stat blocks — always.
  PCs (`kind: "pc"`) — auto-rolled unless the user setting **"Players roll their own initiative"** is
  on, in which case their initiative is `null` until the GM types it.
- **When rolled:** on entering Run while `phase = "setup"` for every combatant with `initiative = null`
  that is auto-rolled; and for any combatant added later (in Edit, mid-fight) when Run is next entered.
  Newcomers slot into the order without changing whose turn it is. A newcomer whose initiative must
  be typed (a PC while "Players roll their own initiative" is on) blocks Run behind a small dialog
  "Initiative for Hans?" until the GM enters it, so a null never sits in a running fight.
  *(Claude's call.)*
- **Fortune "Extra 1d10 on Initiative"** (existing `FortuneControl`): the server rolls a d10, adds it
  to that character's stored initiative, re-sorts (stable), and logs the spend and the roll.
  *(Claude's call.)*
- **Setup step:** in `phase = "setup"`, Run shows the initiative list with an editable number per entry
  (re-sorts as the GM edits), "+ Add entry…" for manual entries, and a **Start round 1** button that
  sets `phase = "combat"`, `round = 1`, `activeIndex = 0`. Start is blocked while any non-manual entry
  has `initiative = null`, with a named message. Initiative stays editable after Start (GM fix-ups),
  re-sorting without moving the active turn. *(Claude's call: the user said "before combat"; allowing
  later edits is a superset.)*
- Rolls are server-side; the roll value and Agility appear in the log ("Goblin 1 initiative: Ag 25 + 7 = 32").

### User setting

- `playersRollInitiative: boolean`, default `false`, per user, stored server-side (new column on
  `AppUser` or a small user-settings table; Postgres migration as an explicit deploy step, AD-15).
- Exposed on the existing `/settings` page (today Book settings) as a labelled checkbox with a
  one-line explanation. API under the existing `/api/settings` group.

### Edit mode

- Rename the encounter (inline title edit), open the **Add combatants** dialog, remove combatants
  (existing `ConfirmDialog`). No rolling, no turn controls, no damage.
- If the removed combatant holds the active turn, the turn passes to the next in order.
- **Add combatants dialog (mockup option A):** `<dialog>`, tabs **Characters** (saved `kind: "pc"`),
  **NPCs** (saved `kind: "npc"`), **Bestiary** (stat blocks, book filter applies). Each tab: search
  box, list, preview pane showing the highlighted entry's compact stat block. Right side: "Adding"
  basket — bestiary entries have −/+ copy counts (1–20, as today); characters/NPCs appear once each.
  Footer button "Add N" commits the basket in one request; close/Escape discards it. Reuses the
  CareerPicker's two-pane dialog pattern where it fits. Server mints ids and validates every
  reference (AD-11), as today.

### Run mode layout (mockup `run-layout-v2.html`, option B)

- **Top bar:** title, "Round N", Edit / Run toggle (`aria-pressed`), **Next turn** (disabled in setup).
- **Left column — initiative list:** one row per entry, highest first: initiative number, name, red
  health bar (wounds current/max; `aria-hidden` bar with the numbers as text elsewhere). Active turn:
  dark left bar + `aria-current="true"`. Selected (being viewed): blue ring. Manual entries: shaded
  background, italic, "manual" tag. "+ Add entry…" at the bottom (name + initiative, inline form).
  Clicking a row selects it; the active combatant is selected by default and on Next turn.
- **Middle — compact stat block** of the selected entry, via the one `StatBlock` component (AD-12)
  in a compact presentation like the NPC Maker / Character Builder previews. Name line: name, wounds
  in red with state text + icon (existing `woundStateDisplay`), Critical Value when > 0, and a ⌖
  `.icon-button` opening the hit-location dialog. Then profile row, **clickable skills**, **clickable
  weapons**, armour, conditions (editable chips as today), notes, Fortune controls for characters,
  editable wounds. For a manual entry: its name, notes, remove.
- **Bottom — log bar,** docked (sticky) to the bottom of the viewport. Collapsed: latest line + log
  entry input. "▴ Show history" (`aria-expanded`) expands to a scrollable panel of recent lines,
  newest first. Manual lines keep their "manual" tag.
- **Narrow screens (< tablet):** list becomes a select/dropdown above the stat block; log bar stays
  docked. *(Claude's call.)*
- **Health in red:** wound bars and the wounds figure use `--blood` / `--blood-dark` on parchment
  (both pass AA for text on `--parchment`; builder verifies with the existing contrast test).
- The separate damage form and RollPanel are replaced by the dialogs below; the existing
  CriticalOffer and Fortune flows are kept and re-homed in the stat block area.

### Roll dialogs

All sums server-side; dialogs collect choices only. Results go to the log and a "Latest" announcement
(existing live region).

- **Skill click → Skill test dialog:** heading "Perception test, Hans (Int 34, trained: target 34)";
  difficulty radio group: Very Easy +30, Easy +20, Routine +10, **Average +0 (default)**,
  Challenging −10, Hard −20, Very Hard −30; **Roll** has initial focus so Enter rolls. Server refuses
  an untrained Advanced skill (existing `SkillTest.Test` refusal) and the dialog shows the rule text.
  *(Very Easy +30 included by Claude as a WFRP2e difficulty; user did not object.)*
- **Weapon click → Attack dialog:** target select (other non-manual combatants), checkboxes **Aim**
  (+10), **Charge** (+10, melee weapons only), **Called shot** (−20, with a location select from the
  target's hit-location table). Aim and Charge are mutually exclusive; Called shot combines with
  either. **Roll** focused. On a hit the server rolls damage, reduces by the target's TB and that
  location's AP, offers a critical when due; the result shows the full working with an
  **Apply damage** button (never automatic). Called shot uses the chosen location instead of rolling.
- **Server work:** a new skill-test roll route (calls `SkillTest.Test`, resolves the combatant's skill
  and characteristic via `CombatantResolver`); `AttackRequest` gains `aim`, `charge`, `calledShot`
  and `calledLocation`, implemented in `WFRP.Rules` (modifier sums and the fixed location), not in
  the endpoint. **No rate limiting** on the new route, matching the existing roll routes
  (`Program.cs`: roll routes are deliberately unlimited, DW-71 won't-do — the GM rolls rapidly mid-fight).
- **Fortune "Re-roll a failed test"** (existing `FortuneControl`, today wired to `RollPanel`): the
  runner keeps the last skill-test or attack request per combatant; on a failed result for a
  character with Fortune left, the control re-sends that request with the same choices.
  *(Claude's call. Distinct from the non-goal: no Fortune option inside the dialogs themselves.)*

### Hit-location dialog

⌖ on the name line opens a `<dialog>` titled "<name>: hit locations" with a table: roll range,
location, AP at that location. The resolution per combatant gains the hit-location table code (stat
block's `HitLocationTableCode`; characters use `CombatantResolver.CharacterHitLocationTable`); the
dialog loads the table from the existing tables route and AP from the resolved combatant.

## Slices (delivery order)

1. **Document v2 + initiative + setting + modes:** v2 schema, one-off v1 deletion step, invariants/validator,
   server initiative rolling + tie rule in `WFRP.Rules`, setup/start, setting + migration + Settings UI,
   Edit/Run toggle on the existing page (old layout otherwise), manual entries in the list.
2. **Run layout:** left list, compact stat block, ⌖ dialog, docked log bar, red health, narrow layout.
3. **Click-to-roll:** skill-test route, attack options, both dialogs, damage confirm, removal of RollPanel/damage form.
4. **Add-combatants dialog** (option A) replacing `AddCombatantPanel`.

Each slice: tests green (xUnit, Vitest, AXE), reviewed, merged before the next starts.

## Left to the builder

- Exact v2 shape of manual entries (third `ref` type vs separate array), within the requirements above.
- Where `playersRollInitiative` is stored (AppUser column vs settings table).
- Compact `StatBlock` presentation details (prop vs wrapper), within AD-12.
- Route names and DTO shapes for the new skill-test route and attack options.
- Component breakdown and file names under `features/encounters/`.

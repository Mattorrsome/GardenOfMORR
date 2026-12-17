# Encounter redesign, slice 2 — Run layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The encounter page becomes a combat tracker: initiative list on the left, the selected entry's compact stat block in the middle (with a ⌖ hit-location dialog), a log bar docked to the bottom of the viewport, health in red, and a select instead of the list on narrow screens.

**Architecture:** Pure re-layout of `features/encounters/` plus one API addition. The server adds each combatant's hit-location table (code + rows with AP per location, computed by `WFRP.Rules.Combat.HitLocation.ArmourAt`) to the resolution it already projects. The runner owns one piece of new state, the selected combatant id; `InitiativeList` selects, `CombatantPanel` shows the selection through the one `StatBlock` (AD-12), which gains optional per-skill and per-weapon click callbacks that slice 3 fills in. `RollPanel`, the damage form, `CriticalOffer` and Fortune move into the panel unchanged; `CombatantRow` and its per-row stat-block disclosure are deleted.

**Tech Stack:** .NET 10 Minimal APIs, xUnit (Postgres fixture); React 19, TanStack Query 5, Zod 4, Tailwind 4, Vitest + RTL + vitest-axe.

**Spec:** `docs/superpowers/specs/2026-12-08-encounter-manager-redesign-design.md` (sections "Run mode layout", "Hit-location dialog", slice 2 of "Slices").

## Global Constraints

- AD-12: one `StatBlock` component. The compact presentation is the `CombatantPanel` wrapper (its own name line, then `<StatBlock showName={false} …>`); no second stat-block renderer, no copied profile table.
- AD-13: the client never calculates or sorts. Turn order is `doc.combatants` as served; AP per location comes from the server. Allowed display-only work: reversing the log for newest-first, the bar width `current / max`, roll-range padding (`01`, `00` for 100; the client's job per `rules-engine.md:177`).
- Hit-location rows come from `MechanicsTables.EntriesAsync`: a mechanics table, already exempt from the book filter (`IgnoreQueryFilters`), so the rows resolve whichever books are on. They travel inside the resolution with AP per location because AP at a location is a rule derivation (AD-13); the client never fetches `/api/tables/{code}` for them. Table codes and seed attribution are untouched (`CombatantResolver.CharacterHitLocationTable` stays `"OWB:AP-1"`).
- No rate limiting on anything here (DW-71). No new routes: the API change rides the existing encounter GET/write responses.
- RollPanel, the damage form, CriticalOffer and FortuneControl keep their behaviour and tests; they only move. Slice 3 replaces RollPanel and the damage form.
- AXE-clean, WCAG AA; every button in a `Tooltip` (`announce={false}` for icon buttons); `.btn` / `.icon-button` scheme (`tests/design-system/button-scheme.test.ts`); no hex outside `tokens.css`; every disclosure a real button with a caret and `aria-expanded`.
- Never colour alone: active turn = dark left bar + `aria-current="true"` + "Active turn:" text; selected = gold row fill + 2px ink outline + screen-reader text "(viewing)"; manual = italic + shading + "manual" tag; wound state = text + icon.
- Gold: AGENTS.md makes `--gold` display-only (the h1 title fill exception). The selected row's `--gold` background under `--ink` text is a second, user-approved use (2026-12-08). Never gold text (the `gold-usage` guard already bans `text-gold` and permits `bg-gold`), never a bare gold edge (gold fails 3:1 on parchment, hence the ink outline). Note the second use in the `--gold` comment in `tokens.css`. No new colour token.
- Health in red: wound figures `text-blood-dark`; bars `bg-blood` fill, `border-blood-dark` frame, `bg-parchment` track; bars are `aria-hidden`.
- Keyboard shortcuts stay: `n` next turn, `r` roll (focuses `[data-roll-primary]`), `d` damage amount, `w` the viewed combatant's wounds input, `/` log entry. They stay off while a `dialog[open]` exists or focus is in a field.
- Copy (exact): list `aria-label` "Turn order"; select label "Combatant"; disclosure "Add entry…"; ⌖ `aria-label` "Hit locations for {label}"; dialog title "{label}: hit locations"; table headers "Roll", "Location", "AP"; dialog button "Close"; log toggle "Show history" / "Hide history"; empty log "No log entries yet."; skill roll button `aria-label` "Test {skill display name}"; weapon roll button `aria-label` "Attack with {weapon name}".
- Commands: API `dotnet test tests/WFRP.Api.Tests --filter <Name>`; web from `src/WFRP.Web`: `npx vitest run <path>`, full `npx vitest run`, `npm run build`.

## Review Focus

1. The GM views a combatant, then removes it (Edit drop, or a manual entry's Remove) → the panel falls back to the active turn's combatant, never blank or crashing. (Task 7 test `dropping the viewed combatant shows the active one`.)
2. A character combatant while the GM's book selection excludes OWB (where `OWB:AP-1` is attributed) → the ⌖ dialog still lists six locations. `MechanicsTables` already guarantees this; the test pins it against a regression. (Task 1 test `Get_HitLocationTable_IgnoresBookFilter`.)
3. The GM views a non-active combatant, then presses Next turn (button or `n`) → the panel jumps to the new active combatant. (Task 7 test `Next turn moves the view to the new active combatant`.)
4. The GM edits the viewed combatant's initiative so the server re-sorts it → it stays viewed (selection is by id, never index). (Task 7 test `a re-sort keeps the viewed combatant`.)
5. A combatant whose referent was deleted (`status: "unresolved"`) is viewed → the panel says why, has no ⌖ and no stat block, wounds stay editable. (Task 5 test `unresolved: explains, no hit-location button, wounds editable`.)

---

### Task 1: Hit-location table on the combatant resolution (API + client schema)

**Files:**
- Modify: `src/WFRP.Api/Endpoints/Encounters/EncounterEndpoints.cs` (DTOs at top; `ProjectAsync`'s `tables` cache)
- Modify: `src/WFRP.Web/src/features/encounters/schemas.ts`
- Test: `tests/WFRP.Api.Tests/Encounters/EncounterEndpointsTests.cs`
- Modify (fixtures only): `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx` (`resolved()`, `unresolved`, `manualResolution` gain the two fields)

**Interfaces:**
- Consumes: `CombatantResolver.ResolveAsync` → `CombatProfile.HitLocationTableCode` and `CombatProfile.Armour` (characters already carry `CombatantResolver.CharacterHitLocationTable`); `MechanicsTables.EntriesAsync(db, code, null, ct)`; `HitLocation.ArmourAt(string location, IEnumerable<LocationArmour>)`.
- Produces:
  - `public sealed record HitLocationRowDto(int RollMin, int RollMax, string Location, int ArmourPoints);`
  - `CombatantResolutionDto` gains two trailing optional parameters after `HitLocations`: `string? HitLocationTableCode = null, IReadOnlyList<HitLocationRowDto>? HitLocationTable = null`. Resolved: both set, rows in table order (not de-duplicated). Manual and unresolved: both null. `HitLocations` stays as is (the damage form still reads it).
  - Client: `hitLocationRowSchema = z.object({ rollMin: z.number(), rollMax: z.number(), location: z.string(), armourPoints: z.number() })`, `export type HitLocationRow`; `resolutionSchema` gains `hitLocationTableCode: z.string().nullable()`, `hitLocationTable: z.array(hitLocationRowSchema).nullable()`.

- [x] **Step 1: Failing API tests:**
  - `Get_StatBlockCombatant_HasHitLocationTableWithArmour` — bandit: `hitLocationTableCode == "OWB:AP-1"`, 6 rows, row 0 `{rollMin 1, rollMax 15, location "Head", armourPoints 1}` (the bandit's head AP, as `Damage_…Head` already relies on), last row `rollMax 100`.
  - `Get_CharacterCombatant_HasHitLocationTableWithArmour` — `Character("Hero", armour: "leather-jerkin")`: code `"OWB:AP-1"`; row `Body` has `armourPoints 1`; row `Head` has `0`.
  - `Get_StatBlockCombatant_HitLocationTableIsItsOwn` — centigor: code `"OWB:AP-5"`, 8 rows, locations equal the existing `Get_StatBlockCombatant_HasItsOwnHitLocations` list.
  - `Get_HitLocationTable_IgnoresBookFilter` — `PUT /api/settings/books` with only `WFRPCore` enabled (pattern from `CharacterAdvancementEndpointsTests.Advancement_CareerFromADisabledBook_StillLoadsAndBuys`), then a character combatant still has 6 rows.
  - `Get_ManualSlot_ResolvesAsManual` and any test asserting an unresolved slot's null fields: add `"hitLocationTableCode"`, `"hitLocationTable"` to the asserted-null fields.
- [x] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~EncounterEndpointsTests"`. Expected: FAIL (properties missing).
- [x] **Step 3: Implement.** In `ProjectAsync`, cache `MechanicsTables.EntriesAsync` results per table code (replace the `tables` string cache); build `HitLocations` (distinct `Result`, as today) and `HitLocationTable` (`ArmourAt(e.Result, profile.Armour)` per entry) from the same entries.
- [x] **Step 4: Run** same filter. Expected: PASS.
- [x] **Step 5: Client schema.** Add the Zod fields; give `resolved()` in `EncounterRunner.test.tsx` `hitLocationTableCode: 'OWB:AP-1'` and the six biped rows (Head 1–15 AP 0, Right Arm 16–35, Left Arm 36–55, Body 56–80 AP 1, Right Leg 81–90, Left Leg 91–100); `unresolved` and `manualResolution` get both null. Run `npx vitest run src/features/encounters`. Expected: PASS.
- [x] **Step 6: Commit** `feat(encounters): hit-location table with armour per location on each resolution`.

### Task 2: `StatBlock` roll hooks for skills and weapons

**Files:**
- Modify: `src/WFRP.Web/src/features/stat-block/StatBlock.tsx`
- Test: `src/WFRP.Web/src/features/stat-block/StatBlock.test.tsx`

**Interfaces:**
- Produces (slice 3 passes these; slice 2 passes nothing):
  - `StatBlockProps` gains `onSkillClick?: (skill: EnrichedSkill) => void` and `onWeaponClick?: (weapon: EnrichedWeapon) => void`.
  - Absent → render exactly as today (skill total inside the disclosure trigger, weapon `WS 41%` as text).
  - Present → the skill's total (`{effectiveValue}%`, or "Test" when the server sent none) becomes a `.btn btn-sm` button, `aria-label` "Test {skillDisplayName(name, specialisation)}", in a `Tooltip` "Roll a {display name} test", placed **after** the disclosure trigger, never inside it. A weapon's attack fragment (`WS 41%` / `BS 30%`, or "Attack" when the weapon has no class) becomes a `.btn btn-sm` button, `aria-label` "Attack with {name}", `Tooltip` "Roll an attack with {name}", in the weapon line's `suffix` (already outside the trigger). Print and export pass no callbacks, so they render unchanged.

- [x] **Step 1: Failing tests** in a `describe('roll hooks')`:
  - `without callbacks there are no roll buttons` — bandit fixture: `queryByRole('button', { name: /^Test / })` and `/^Attack with /` are null.
  - `a skill total calls onSkillClick with that skill` — `vi.fn()`; click `Test {first bandit skill name}`; called once with `expect.objectContaining({ slug: bandit.skills[0].slug })`.
  - `two specialisations of one skill are separate buttons` — Speak Language Reikspiel / Breton → two buttons, each passes its own `specialisation`.
  - `a weapon attack calls onWeaponClick with that weapon` — `weaponData({})`: click `Attack with Sword` → called with `objectContaining({ slug: 'w:x' })`; the button's text is `WS {bandit ws}%`.
  - `roll buttons are never inside a disclosure trigger` — every `[id^="disclosure-trigger-"]` has no descendant `button`.
  - `is axe clean with callbacks`, and `expectEveryButtonHasTooltip`.
- [x] **Step 2: Run** `npx vitest run src/features/stat-block`. Expected: FAIL.
- [x] **Step 3: Implement.** `LabelRow` gains an `after?: (entry) => ReactNode` slot rendered after the `Disclosure` (or plain name); `StatBlock` uses `after` instead of `trailing` for the skill total when `onSkillClick` is set. `WeaponRows` takes `onWeaponClick` and swaps the attack `<span>` for the button.
- [x] **Step 4: Run** `npx vitest run src/features/stat-block tests/design-system`. Expected: PASS (existing tests unchanged).
- [x] **Step 5: Commit** `feat(web): optional per-skill and per-weapon roll callbacks on StatBlock`.

### Task 3: `InitiativeList` with the gold selected row

**Files:**
- Modify: `src/WFRP.Web/src/styles/tokens.css` (the `--gold` comment only, naming the selected-row background as its second use; no value change, no new token)
- Modify: `tests/design-system/contrast.test.ts` (pairs and one non-text check)
- Create: `src/WFRP.Web/src/features/encounters/InitiativeList.tsx`
- Test: `src/WFRP.Web/src/features/encounters/InitiativeList.test.tsx`

**Interfaces:**
- Consumes: `ManualEntryForm` (unchanged), `Combatant`.
- Produces:
  ```ts
  export interface InitiativeListProps {
    combatants: Combatant[];            // server order, rendered as-is
    mode: 'edit' | 'run';
    activeId: string | null;            // null unless phase === 'combat'
    selectedId: string | null;
    narrow: boolean;                    // true below tablet: a select instead of the list
    onSelect: (id: string) => void;
    onInitiative: (id: string, value: number) => Promise<boolean>; // resolves whether the server accepted it
    onAddManual: (label: string, initiative: number) => Promise<boolean>;
  }
  export function InitiativeList(props: InitiativeListProps): JSX.Element;
  export function InitiativeField(props: { combatant: Combatant; mode: 'edit' | 'run'; onInitiative: (value: number) => Promise<boolean> }): JSX.Element; // moved verbatim from CombatantRow.tsx
  export function HealthBar(props: { current: number; max: number }): JSX.Element; // aria-hidden red bar
  ```
- Wide rendering: `<ol aria-label="Turn order">`; per `<li>`: `aria-current="true"` + `data-active` when `id === activeId` (dark `border-l-4 border-l-ink`, `bg-slab-light`); `data-selected` when `id === selectedId`: `bg-gold text-ink outline-2 outline-ink -outline-offset-2` (the ink outline carries the 3:1 edge gold cannot). The gold fill overrides `bg-slab-light` and `bg-parchment-mid`. The active row's `border-l-ink` bar and a manual row's italics and "manual" tag stay, so active and manual still read on a gold row; only the manual shading gives way. The row's select button is `.btn bg-transparent`, so the row fill shows through. Contents: `InitiativeField` (editable in Run, plain number in Edit), then a `.btn` select button (full width, left-aligned) containing the label, `HealthBar` for non-manual entries, and `sr-only` text: "Active turn:" prefix when active, "{current} of {max} wounds" for non-manual, " (viewing)" when selected. Manual rows: `bg-parchment-mid italic`, "manual" tag, no bar. Below the list in Run: an "Add entry…" caret disclosure (`aria-expanded`) revealing `ManualEntryForm`.
- Narrow rendering: `<label>Combatant <select>` with one option per combatant, value = id, text `{initiative ?? '–'} {label}`, plus " (manual)" and " (active turn)" where they apply; `onChange` → `onSelect`. The "Add entry…" disclosure follows in Run.

- [x] **Step 1: Failing tests:**
  - contrast: add `['ink', 'slab-light']` (active row) and `['ink', 'gold']` (selected row text); new `it('selected-row ink outline is at least 3:1 on parchment')`: `contrastRatio(tokens.ink, tokens.parchment) >= 3`, and the same against `parchment-light`.
  - `the selected row is gold with an ink outline, and still shows the active bar and manual tag`: a row both selected and active keeps `aria-current` and `data-active`; a selected manual row keeps italic and its tag.
  - `renders rows in the given order with their initiative` (no sorting: feed `[5, 20]`, expect `5` first).
  - `marks the active row with aria-current and the selected row with (viewing) text`.
  - `clicking a row's button calls onSelect with its id`.
  - `a manual row is italic, tagged manual and has no health bar`.
  - `health bar is aria-hidden and red, and the row says the wounds as text` — bar has `aria-hidden="true"` and class `bg-blood`; button name contains "5 of 12 wounds".
  - `Add entry… is a closed caret disclosure that reveals the manual form` (absent in Edit).
  - `narrow: a Combatant select lists every entry and selects on change`.
  - `is axe clean, wide and narrow`; `expectEveryButtonHasTooltip`.
- [x] **Step 2: Run** `npx vitest run src/features/encounters/InitiativeList.test.tsx tests/design-system/contrast.test.ts`. Expected: FAIL.
- [x] **Step 3: Implement** the `--gold` comment and the component. `InitiativeField` moves here unchanged (its blank/refusal handling and 0–999 bounds are already tested through the runner).
- [x] **Step 4: Run** same plus `npx vitest run tests/design-system`. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): initiative list with red health bars, active bar and gold selected row`.

### Task 4: `HitLocationDialog`

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/HitLocationDialog.tsx`
- Test: `src/WFRP.Web/src/features/encounters/HitLocationDialog.test.tsx`

**Interfaces:**
- Consumes: Task 1 `HitLocationRow`.
- Produces:
  ```ts
  export function rollRange(min: number, max: number): string; // two-digit pad, 100 → "00", en dash: (1,15) → "01–15", (91,100) → "91–00", (100,100) → "00"
  export function HitLocationDialog(props: {
    label: string;
    rows: HitLocationRow[];
    trigger: (open: () => void) => ReactElement; // ConfirmDialog's pattern: remembers the opener, focus returns on close
  }): JSX.Element;
  ```
  `<dialog aria-labelledby>` styled like `ConfirmDialog`; `<h2>` "{label}: hit locations"; a table with headers "Roll", "Location", "AP", one row per entry in served order; "Close" `.btn` in a `Tooltip`. Escape closes (native).

- [x] **Step 1: Failing tests:** `rollRange` cases above; `lists every row with its roll range, location and AP` (biped fixture, Body AP 1); `close returns focus to the trigger`; `is axe clean when open`; every button has a tooltip.
- [x] **Step 2: Run** `npx vitest run src/features/encounters/HitLocationDialog.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** same. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): hit-location dialog with armour per location`.

### Task 5: `CombatantPanel` — the stat-block area

**Files:**
- Create: `src/WFRP.Web/src/features/encounters/CombatantPanel.tsx` (takes over `woundStateDisplay`, `WoundsReadout`, conditions, notes, wounds input and drop from `CombatantRow.tsx`)
- Test: `src/WFRP.Web/src/features/encounters/CombatantPanel.test.tsx`

**Interfaces:**
- Consumes: Task 2 `StatBlock` props, Task 3 `InitiativeField`, Task 4 `HitLocationDialog`, `toStatBlockData`, `characterStatBlockToData`, `ConfirmDialog`.
- Produces:
  ```ts
  export const woundStateDisplay: Record<WoundState, { label: string; icon: string }>; // moved unchanged
  export function WoundsReadout(props: { combatant: Combatant; state: WoundState }): JSX.Element; // text only now: no bar; figures, icon, label and Critical Value in text-blood-dark
  export interface CombatantPanelProps {
    combatant: Combatant;
    resolution: Resolution | undefined;
    mode: 'edit' | 'run';
    isActive: boolean;
    showInitiative: boolean;            // true on narrow screens, where the list is a select
    onChange: (patch: Partial<Combatant>) => void;
    onInitiative: (value: number) => Promise<boolean>;
    onDrop: () => void;
    onSkillClick?: (skill: EnrichedSkill) => void;   // slice 3: open the Skill test dialog
    onWeaponClick?: (weapon: EnrichedWeapon) => void; // slice 3: open the Attack dialog
    children?: ReactNode;               // Run-mode tools under the stat block (RollPanel, damage form, CriticalOffer)
  }
  export function CombatantPanel(props: CombatantPanelProps): JSX.Element;
  ```
- Layout, top to bottom, inside `<section aria-labelledby>`: name line `<h2>` "{label}" ("Active turn:" small prefix when active, "manual" tag for manual) followed by `WoundsReadout` and the ⌖ `.icon-button` (`HitLocationDialog` trigger; only when `resolution.status === 'resolved'` and `hitLocationTable` is non-null); `InitiativeField` when `showInitiative`; the unresolved and disabled-book notes (copy as today); `<StatBlock data={…} showName={false} onSkillClick onWeaponClick />` when resolved; wounds input (`data-wounds-input={id}`, label "Wounds for {label}"); conditions chips; notes; `children`; Remove (`ConfirmDialog`, "Drop {label}", in Edit or for a manual entry). Manual: name line, initiative (narrow), notes, Remove only.

- [x] **Step 1: Failing tests:**
  - `shows the stat block open, with no stat-block disclosure` — no button named /^Stat block for/; profile table caption "Main Profile" present.
  - `wounds are red text with state label and icon` — `Bandit A` LightlyWounded: text "5 / 12", "Lightly Wounded", icon; readout has `text-blood-dark`.
  - `shows Critical Value only when above 0`.
  - `⌖ opens the hit-location dialog for this combatant` — click "Hit locations for Bandit A" → dialog named "Bandit A: hit locations".
  - `unresolved: explains, no hit-location button, wounds editable` (Review Focus 5).
  - `manual: name, notes and Remove only` — no wounds input, no ⌖, no "Main Profile".
  - `passes onSkillClick and onWeaponClick through to the stat block` — with a `vi.fn()`, a `Test …` button exists and fires it.
  - `initiative input only when showInitiative`.
  - `wounds edit commits on blur; conditions add and remove` (move the existing assertions from the runner tests if they live there).
  - `is axe clean` for resolved, unresolved and manual; `expectEveryButtonHasTooltip`.
- [x] **Step 2: Run** `npx vitest run src/features/encounters/CombatantPanel.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement.** Copy-move from `CombatantRow.tsx`; do not delete `CombatantRow.tsx` yet (Task 7 does, with its last import).
- [x] **Step 4: Run** same. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): combatant panel, the compact stat-block area`.

### Task 6: Docked log bar

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/EncounterLog.tsx` (same export name and props)
- Test: `src/WFRP.Web/src/features/encounters/EncounterLog.test.tsx` (create)

**Interfaces:**
- Produces: `EncounterLog({ log: LogLine[]; onAdd: (text: string) => void })` — unchanged signature. A `<section aria-labelledby>` with `sticky bottom-0 z-10 border-t border-woodcut bg-parchment-light`; header line: "Log" heading, the latest line (or "No log entries yet."), and a caret `.btn` "Show history" / "Hide history" (`aria-expanded`, `aria-controls`, closed by default). The history panel (`hidden` when closed) is an `<ol>` of all lines, newest first, in a `max-h-[40vh] overflow-y-auto` region with `tabIndex={0}` and an `aria-label` "Log history" (axe `scrollable-region-focusable`). The entry form (`data-log-input`, "Log entry", "Add to log") is always visible. Manual lines keep their "manual" tag in both the latest line and the history. No extra live region (the runner's "Latest" region already announces).

- [x] **Step 1: Failing tests:** `collapsed shows only the latest line and the entry input`; `empty log says No log entries yet.`; `Show history expands newest first and flips the label`; `a manual line keeps its manual tag`; `adds a trimmed entry and clears the input; blank adds nothing`; `is sticky at the bottom` (class `sticky` and `bottom-0`); `is axe clean collapsed and expanded`; tooltips.
- [x] **Step 2: Run** `npx vitest run src/features/encounters/EncounterLog.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** same. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): log bar docked to the bottom, history on expand`.

### Task 7: Runner layout, selection and narrow screens

**Files:**
- Modify: `src/WFRP.Web/src/features/encounters/EncounterRunner.tsx`
- Delete: `src/WFRP.Web/src/features/encounters/CombatantRow.tsx`
- Test: `src/WFRP.Web/src/features/encounters/EncounterRunner.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 5, 6.
- Produces (slice 3 builds on these names):
  - Selection state in `Runner`: `const [selectedId, setSelectedId] = useState<string | null>(null);` and, derived during render, `const selected: Combatant | null = doc.combatants.find((c) => c.id === selectedId) ?? active ?? null;` where `active = doc.combatants[doc.activeIndex]`. No effect, no stored copy: a dropped selection falls back to the active combatant, a re-sort keeps it by id.
  - `const advance = () => { setSelectedId(null); void writer.edit(nextTurn); };` used by the Next turn button and the `n` shortcut.
  - `<InitiativeList combatants={doc.combatants} mode={doc.mode} activeId={doc.phase === 'combat' ? active?.id ?? null : null} selectedId={selected?.id ?? null} narrow={!wide} onSelect={setSelectedId} onInitiative={(id, v) => attempt(writer.setInitiative(id, v))} onAddManual={(l, i) => attempt(writer.addManual(l, i))} />`
  - Rendered only when `selected` is non-null: `<CombatantPanel combatant={selected} resolution={encounter.resolutions[selected.id]} mode={doc.mode} isActive={doc.phase === 'combat' && active?.id === selected.id} showInitiative={!wide} onChange onInitiative onDrop>{running && non-manual ? <>RollPanel, damage form</> : null}{CriticalOffer}</CombatantPanel>` — no `onSkillClick`/`onWeaponClick` in slice 2.
- Layout: top bar (h1, Edit/Run toggles, round/setup line, Run: **Next turn** disabled in setup + **Start round 1** in setup, Edit: rename); then the Latest/conflict/error block as today; then `grid gap-3 md:grid-cols-[minmax(12rem,16rem)_1fr]` with `InitiativeList` left and `CombatantPanel` right (narrow: one column, select above the panel); then `AddCombatantPanel` in Edit (keep the `addFirst` rule); `EncounterLog` last, inside the section, so it docks. Previous/Next combatant buttons are removed (the select replaces them). Keys line: `n` and `r`/`d` listed only when running.
- `w` focuses `input[data-wounds-input]` (the viewed combatant's; only one is rendered now).

- [x] **Step 1: Update and add failing tests** in `EncounterRunner.test.tsx`:
  - Replace `shows a single-combatant focus view below tablet` with `narrow: a Combatant select above the stat block, no list`; replace `keeps stat blocks closed until the disclosure button is pressed` with `shows the active combatant's stat block by default`.
  - `clicking a row shows that combatant without changing the turn` — no PUT sent.
  - `Next turn moves the view to the new active combatant` (Review Focus 3) — select Bandit C, click Next turn → panel heading "Bandit B"; same via `n`.
  - `dropping the viewed combatant shows the active one` (Review Focus 1).
  - `a re-sort keeps the viewed combatant` (Review Focus 4) — view Bandit B, initiative route returns an order with Bandit B first → panel still "Bandit B".
  - `Next turn is disabled in setup; Start round 1 sits beside it`.
  - `empty encounter: list empty, no panel, log bar present`.
  - `r` / `d` / `w` / `/` shortcut test: `w` now focuses "Wounds for {viewed label}".
  - Update every test that clicked "Roll for this one" to click the list row instead; keep the damage, hit-location select, RollPanel, Fortune, initiative and manual-entry tests passing against the new layout (a manual entry is added via "Add entry…" first).
  - `is axe clean` in Edit, setup, combat (wide) and combat (narrow).
- [x] **Step 2: Run** `npx vitest run src/features/encounters/EncounterRunner.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement** the layout; delete `CombatantRow.tsx`.
- [x] **Step 4: Run** full `npx vitest run`, `npm run build`, and `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Encounters"`. Expected: PASS, build clean.
- [x] **Step 5: Commit** `feat(web): encounter run layout: initiative list, combatant panel, docked log, narrow select`.

---

## Notes for slice 3

- Fill `CombatantPanel`'s `onSkillClick` / `onWeaponClick` from `Runner` (the combatant is `selected`); remove the RollPanel and damage form from the panel's `children`. FortuneControl lives inside RollPanel today, so slice 3 must re-home it into `CombatantPanel` when RollPanel goes. `Resolution.hitLocations` can go once the damage form is gone (`hitLocationTable` covers the called-shot location select).

# Look and feel — saved-list tables, one button scheme, export dialog, tooltips, builder top bar, headers (2026-11-15 feedback, job 1 of 2)

Source: the user's 2026-11-15 feedback on `/characters`, `/npcs` and the create/edit pages. It splits
into two jobs, done in this order, each with its own spec, plan, branch, review and Chrome check:

1. **Look and feel** (this document) — web client only.
2. Advancement — the A+C career path (timeline + Starting/Advance/Current table + chips), finishing
   careers, for PCs and NPCs. This is part 3 of the 2026-11-13 feedback, never built; its mockup is
   `.superpowers/brainstorm/1933-1794570938/content/advancement-layouts.html`.

The EU accessibility audit (part 4 of the 2026-11-13 feedback) still follows after both.

## Intent

The site reads as several hands' work. Some buttons are slabs, some look like links. The saved lists
are plain lines of links where "click the name to edit" is not obvious. The Export dialog jumps and
grows a scrollbar when a tooltip opens. The character and NPC create/edit pages put Save and Export
in different places. Headers are large and intro text is unstyled. The user wants one consistent
scheme so the same thing looks and sits the same everywhere, and so the advancement screens (job 2)
are built on finished pieces.

## Decided by the user

Mockups are in `.superpowers/brainstorm/763-1794769145/content/`. Read them; the option letters
below refer to them.

1. **Saved lists are tables with icon buttons per row** — edit, export, delete, each with a tooltip
   (`saved-list-table.html`, option B).
2. **Buttons use the Slab look everywhere** (`button-scheme.html`, option A). Rule: anything that
   *does* something looks like a button; only in-text navigation stays an underlined link.
3. **Export dialog: format pills, then Copy or Download** (`export-dialog.html`, option A). For PDF
   the Copy button stays in place and greys out.
4. **Create/edit pages get one bar across the top** (`builder-page-layout.html`, option A): Back,
   Name, Randomise All on the left; Export and Save on the right. Same on the character and NPC
   pages, new and saved.
5. **Back is an icon button** (`header-sizes.html`, top strip).
6. **No "New Character" title** on the new-character page, to match the NPC side and save space.
7. **The path label is removed.** On `/npcs/new`, "As PC from Scratch" / "From Scratch as A Vampire"
   (and the template / bestiary equivalents) no longer appear once a start is picked.
8. **Headers about 25% smaller** (`header-sizes.html`, option B): at desktop width the title goes
   80 → 60px, section header 41 → 31px, sub-header 26 → 22px. Body text unchanged.
9. **Intro text is styled, not plain** ("Create a New Warhammer Fantasy Roleplay Second Edition NPC",
   "How would you like to start?") — `builder-page-layout.html`, "Start page text proposed".
10. **Tooltips are positioned dynamically across the site**, so they stop breaking layouts.
11. **One look per kind of control** (`choice-buttons.html`, "my mix", asked after the builder
    check): pick one of several = pill (option B); switch on or off = Slab button with an "on"
    state (option C); open or close = arrow; everything else = plain Slab button.

Accepted when proposed (no objection): Back returns to the saved list; it asks before discarding
unsaved changes.

## Current state (survey, 2026-11-15)

- **Saved lists** — `src/WFRP.Web/src/features/library/SavedList.tsx` renders a `<ul>`; each row is
  a name `<Link>`, "Race · Career", "Edited …", an `ExportDialog` and a link-styled "Delete {name}"
  button. `characterSummarySchema` already carries `race`, `careerName`, `updatedUtc`, `unreadable`.
- **Buttons** — about 70 `<button>` elements in 23 files, each with a hand-written class string
  (roughly ten variants). Link-styled buttons (`text-terracotta underline`) in about nine places
  ("Export", "Delete …", "Start over", "Accept", …). One shared class exists:
  `.icon-button` in `src/styles/tailwind.css` (`@layer components`), a borderless terracotta icon
  (the step rows' dice and quill "Pick" icons use it). Buttons have no keyboard-focus style of
  their own today; the blood outline is on inputs only.
- **Export dialog** — `features/shared/ExportDialog.tsx`: radios in a fieldset; the Copy button
  unmounts when PDF is chosen, so the footer shifts; tooltips render inside the dialog's flow, so
  opening one makes the dialog scroll. The bestiary's "Include descriptions for" tick boxes render
  below Format.
- **Tooltip** — `features/shared/Tooltip.tsx`: box is `absolute left-0 top-full` inside the trigger's
  wrapper, with a shift-left correction only. It sits inside whatever clips or scrolls around it.
- **Builders** — `CharacterBuilder.tsx`: Name and Save top-left of the steps column; Export and a
  "Print view" link above the preview. `NpcMakerBuilder.tsx`: Name top-left; Export and Save
  bottom-right under the preview, and an "Advances" number input on the Name row. Both have an
  `sr-only` `<h1>`. `CharacterBuilderStart.tsx` wraps the builder in `mx-auto max-w-3xl` and adds a
  visible `<h1>New Character</h1>`; the saved-character page and the NPC builder have no wrapper.
  Save is hidden on a character whose creation steps are locked (advancement started).
- **NPC start** — `NpcMakerStart.tsx`: two plain `<p>` intro lines above four entry cards; the
  template / bestiary pick pages show "{card title}. Start over" (a link-styled button);
  `NpcMakerBuilder` shows the `entryLabel` line.
- **Unsaved changes** — the PC builder tracks `dirty`; the NPC builder does not. The app uses
  `<BrowserRouter>`, so React Router's `useBlocker` is unavailable.
- **Type scale** — `tokens.css`: `--fs-display: clamp(1.75rem, 6vw, 4rem)`,
  `--fs-h2: clamp(1.6rem, 1.2rem + 1.2vw, 2.1rem)`, `--fs-h3: 1.3rem`. The root font size is
  `--fs-body` (17.6–20.8px), so 4rem is about 80px on a desktop. `--fs-h3` also sizes things that
  are not sub-headers: the site header's breadcrumb and menu glyph, card titles, facet labels, the
  inline error title and the stat block's name (which print, PDF and PNG render).

## Goals

1. **One button scheme (Slab).** Shared classes in `tailwind.css` `@layer components`, beside
   `.icon-button`, built only from tokens:
   - **Ordinary** — woodcut border, `parchment-mid` fill, ink label in the body font; darker
     (`parchment-shade`) on hover.
   - **Main action** — `blood-dark` fill, parchment label. One per bar or dialog (Save, Download,
     New Character, the confirming button of a confirm dialog).
   - **Delete trigger** — parchment fill, `blood-dark` label and border.
   - **Icon** — a square 44px slab holding one icon. `.icon-button` is restyled to this, so every
     existing icon button (the step rows' dice and quill icons included) picks it up. Ordinary and
     delete variants. The dice glyph shrinks to fit the slab, and Randomise All's die becomes the
     same size as the others.
   - **Small inline** — the ordinary button at reduced height, for a button inside a sentence
     ("Accept", "Restore roll").
   - **On** — for on/off switches (`aria-pressed`): ink fill, parchment label, blood left edge and
     a tick (`aria-hidden`), the pressed-toggle look the parchment-style skill already documents.
     Off is the ordinary button.
   - **Disabled** — `slab-light` fill, `ink-faint` label, dashed border; identical for `disabled`
     and `aria-disabled="true"`. Never colour alone: the dashed border is the second cue.
   - **Keyboard focus** — a blood outline on every variant, the same one inputs have (new for
     buttons).
   - 44px minimum target on every variant except small inline (WCAG 2.5.8 inline exception, as the
     stat-block triggers already use).
   Every `<button>` on the site, and every link that is a call to action (New Character, New NPC),
   uses these classes. No button keeps a hand-written look.
2. **Nothing that acts looks like a link.** Every link-styled button becomes a scheme button.
   Underlined terracotta text is left for navigation inside text (a career name linking to its
   page, "Print View").
   Controls that are not plain buttons each get exactly one look:
   - **Pick one of several** (`role="radio"`) — the pill that `PickPills` draws for Sex and Race.
     The career-choice options in both builders (`ChoiceOption` in `npc-maker/StepRow.tsx`, today
     underlined text) become pills; the "or" between them and the "— pick one" hint stay.
   - **On/off switch** (`aria-pressed`) — a scheme button with the On state: the filter switches
     on the Bestiary and Careers lists (`RulesListPage.tsx`) and "Roll for this one" in the
     encounter runner. The removable filter chips ("value ×") become small inline buttons.
   - **Open/close** (`aria-expanded`) — the existing caret disclosure. The encounter runner's
     "Stat block for …" (today underlined, no caret) becomes one.
3. **A check that the scheme cannot drift.** One test under `tests/design-system/` fails when a
   `<button>` in `src/` carries neither a scheme class, nor the pill or disclosure look, nor one
   of the exempt patterns in "Calls made" 1.
4. **Saved lists are tables.** `/characters` and `/npcs` render a real `<table>`:
   - Columns: Name, Race, Career, Edited, Actions. Header band and rules from the table tokens;
     alternate rows shaded.
   - Name is the row header and stays a link to the edit page.
   - Actions: three icon buttons — Edit (pencil; navigates to the edit page), Export (download
     arrow; opens the Export dialog), Delete (bin; delete variant; opens the existing confirm
     dialog). Each has a tooltip and an accessible name that includes the row's name
     ("Edit Blip", "Export Blip", "Delete Blip").
   - A row that can't be opened shows its name as plain text, the existing "Can't open — …"
     reason in the Career cell, and Delete only.
   - A missing race or career shows "—".
   - Below 640px the Race and Edited columns are hidden; no horizontal scroll at 375px.
   - Search box and the "New Character" / "New NPC" main-action button sit above the table, as
     now. Empty state as now, restyled.
5. **Export dialog.** Same component for every caller (saved lists, both builders, bestiary):
   - Format is chosen with the shared `PickPills` (label "Format"), not radios.
   - Footer is always Cancel, Copy, Download, in that order. With PDF chosen, Copy stays mounted,
     is `aria-disabled`, and its tooltip says why ("PDF can only be downloaded").
   - Changing format, hovering or focusing any control, and status messages appearing never move,
     resize or scroll the dialog. No scrollbar at any width from 375px up.
   - The bestiary's "Include descriptions for" tick boxes stay where they are, below Format.
   - The trigger is the worded ordinary button "Export" by default; the saved-list rows use an
     icon trigger.
   - Everything it does today is kept: clipboard-in-gesture handling, busy state, server error
     messages, focus returning to the trigger on close.
6. **Tooltips place themselves.** One change in `Tooltip.tsx`, inherited by every tooltip:
   - The box takes no part in the layout of any ancestor: opening it never changes a scroll area,
     adds a scrollbar or moves content.
   - It opens below the trigger, flips above when there is no room below, and shifts sideways to
     stay at least 8px inside the viewport.
   - It is not clipped by a scrolling pane, the page scroll or a dialog, and shows above an open
     modal dialog.
   - Kept: opens on hover and keyboard focus only (not on a press), Escape closes it, it stays open
     while the pointer is over it, `aria-describedby` when `announce`, the `className` override.
7. **One top bar on both create/edit pages.** A shared bar above the two panes on
   `/characters/new`, `/characters/:id`, `/npcs/new` (once in the builder) and `/npcs/:id`:
   - Left: Back (icon), Name (label + input), Randomise All (icon).
   - Right: Export (only once saved, as now), Save (main action; hidden on a locked character,
     as now). The saved character's "Print View" link sits left of Export.
   - Save, conflict and roll errors show directly under the bar on both pages.
   - Each builder keeps its own save, export and lock logic; only the placement is shared.
   - On a desktop (the two-pane layout) the bar is always in view: it sticks to the top of the
     window while the page or the panes scroll, on an opaque parchment fill with a rule beneath.
8. **Back.** Icon button, tooltip and accessible name "Back to Characters" / "Back to NPCs"; goes
   to `/characters` or `/npcs`. With unsaved changes it first opens a confirm dialog — "Discard
   unsaved changes?" with "Keep Editing" and "Discard" — and leaves only on Discard. The NPC
   builder gains the unsaved-changes tracking the PC builder already has.
9. **Titles and labels removed.** `CharacterBuilderStart` no longer shows "New Character" and
   drops its narrow wrapper, so a new character's page is laid out like a saved one's. The NPC
   builder no longer shows the path label, for any of the four paths; the four start cards and
   what they do are unchanged.
10. **Headers about 25% smaller.** In `tokens.css`, at a 1400px-wide window: title ≈ 60px, section
    header ≈ 31px, sub-header ≈ 22px, scaling down on narrower screens by the same factor. Proposed
    values: `--fs-display: clamp(1.3rem, 4.5vw, 3rem)`, `--fs-h2: clamp(1.2rem, 0.9rem + 0.9vw,
    1.55rem)`, `--fs-h3: 1.1rem`. The shrink reaches page headings and things styled as headings
    (card titles, facet labels, the inline error title). The stat block — and so print, PDF and
    PNG — and the site header keep today's sizes.
11. **Styled intro text.** On the NPC start page the first line becomes a centred italic lead and
    "How would you like to start?" a centred small-caps display line in `blood-dark` between two
    short rules. Both come from shared classes, so any other page's intro line can use them.
12. **Documentation matches.** `.claude/skills/gardenofmorr-parchment-style/SKILL.md` describes the
    button scheme, the table row actions, tooltip behaviour and the new sizes. `DESIGN.md` /
    `EXPERIENCE.md` are updated where they describe the pieces changed here (buttons, export
    dialog, NPC Maker start and its entry label, the builder layout).

## Calls made (mine — check these)

1. **Exempt from the button scheme, unchanged:** the entry cards and card-style list items (a
   whole card is the target), the site header's navigation and menu, and the stat block's inline
   skill, talent and rule names. Existing caret disclosures ("Show details", the career choices'
   "About …") and existing pills keep their look; goal 2 only moves more controls onto them.
2. **The dialog's format pills look like the builders' pills** (rounded, blood fill when chosen),
   because they are the same component — not the square ink-filled ones drawn in the mockup.
3. **The pick pages lose their label line too.** On the template and bestiary pick pages, the
   "{title}. Start over" line is replaced by a Back icon button ("Back to Start Options") that
   returns to the four cards. The four-card start page gets a Back icon to `/npcs`.
4. **From a new NPC's builder, Back goes to `/npcs`**, not to the four cards.
5. **The bar is pinned on a desktop, not on a phone.** On a phone the page scrolls as one column
   and the bar scrolls with it (wrapping to two lines), rather than taking a fixed strip of a
   small screen.
6. **When a character's creation steps are locked**, the bar keeps Back and Export. Save stays
   hidden, as today: saving there would rebuild the character from its creation steps and wipe
   bought advances. Name and Randomise All follow today's lock behaviour and the lock note stays
   above the steps.
7. **The confirming button of a confirm dialog is the main-action style** (Delete, Discard); the
   outlined delete style is for the trigger that opens it.
8. **Capitalisation rule applied to what is touched:** "New Character", "From a NPC Template",
   "From a Bestiary Entry", "9 Steps", "Pick a Template", "Pick a Creature", "Print View".
9. **Only the NPC start page gets the lead style.** No other page has a plain intro sentence under
   its title (the career page's first paragraph is rule text; the encounter runner's is a status
   line), so nothing else changes.
10. **Unsaved means edited since the last save or load.** A new, untouched draft is not unsaved.
11. **The NPC "Advances" box stays at the top of the steps column**, not in the bar: the bar is the
    same on both pages, and advancement is reworked in job 2.
12. **Header shrink stops at the stat block and the site header** (goal 10), so exports and print
    do not change and the site header is not restyled.

## Non-goals

- Advancement UI, career path, Starting/Advance/Current table (job 2).
- The EU accessibility audit (part 4). Nothing here may make accessibility worse.
- Sortable columns, a card/grid view, bulk actions, paging.
- A warning on the browser's own Back button or on closing the tab.
- Any API, rules-engine or database change. This is client-only.
- Restyling the stat block, entry cards or the site header, or changing what a pill or a caret
  disclosure itself looks like.
- Layout changes to the encounter runner, bestiary or careers pages beyond their buttons taking the
  scheme.

## Anti-goals

- A second button look anywhere, or a button that looks like a link.
- Anything moving, resizing or scrolling because a tooltip opened or a format was picked.
- Losing unsaved work through the Back button without being asked.
- An icon-only button without a tooltip and an accessible name.
- A new dependency (component library, positioning library).
- A colour literal outside `tokens.css`; state shown by colour alone.

## Constraints

- AD-12 (one stat-block renderer) and AD-13 (the client never calculates) are untouched.
- Colours only from tokens; every new text/background pair is added to
  `tests/design-system/contrast.test.ts` and passes WCAG AA 4.5:1.
- Every button has a tooltip (`Tooltip`, visual-only for icon buttons); statements, statuses and
  notifications are capitalised (parchment-style skill).
- Axe-clean; no horizontal scroll at 375px; keyboard reachable in visual order; focus returns to
  the trigger when a dialog closes.
- Existing tests are updated, not deleted. Components are tested by role and label.
- jsdom has no layout, so tooltip placement, "nothing moves" and the 375px checks are verified in
  Chrome against the running app, and the plan says where.
- The print views are unaffected.

## Approaches

**Buttons**
- **Chosen: shared style classes.** The site already has one (`.icon-button`), and a class works on
  a real button and on a link such as "New Character" alike. Every page changes by swapping a class
  string.
- A React `<Button>` component with variants: type-checked, but links that look like buttons need a
  second wrapper, and it touches the same 23 files for the same result.
- Leave the utility strings and document the recipe: nothing stops the next variant appearing,
  which is how the site got here.

**Tooltips**
- **Chosen: measure and place.** The tooltip already measures itself; it is extended to position
  against the viewport and flip. Works in every browser the site supports.
- The browser's built-in anchor positioning: least code, but older Safari and Firefox would show
  tooltips in the wrong place.
- A positioning library: a new dependency for about thirty lines of work.

**Scope**
- **Chosen: one spec, one branch.** Every item leans on the button scheme, so splitting them means
  restyling the same buttons twice.
- One spec per item: six small reviews, each blocked on the scheme landing first.

The user handed over the how; these are my picks, stated to them before this document.

## Left to the builder

- Class names, exact padding, the small-inline height, dialog width, hover details, whether
  `.icon-button` keeps its press animation.
- The four new icons (pencil, download, bin, back arrow), following `features/shared/icons.tsx`.
- How the tooltip gets above a modal dialog and escapes clipping. A fixed-position box measured from
  the trigger is the starting point; the Popover API (`popover="manual"`) is the fallback if an
  ancestor defeats it. Whether it repositions or closes on scroll and resize.
- How the button-scheme check recognises scheme and exempt buttons (a source scan like
  `gold-usage.test.ts` is enough).
- The shared bar's name and file, and how each builder hands it its controls.
- The exact `clamp()` numbers, provided the goal-10 sizes are met; whether the title's 3px outline
  needs thinning at the smaller size.
- The order of work, provided the button scheme lands before the pieces that use it.

# UI feedback batch — design (2026-12-01)

Small change, front-end plus one API writer. Approved 2026-12-01.

## Intent

Friendlier, steadier UI from a hands-on pass over the local app: no tooltip flashing as the pointer
crosses the page, no content jumping under the reader, controls that look and sit where expected.

## Goals

1. **Tooltip hover delay.** `Tooltip` (`src/WFRP.Web/src/features/shared/Tooltip.tsx`) opens on
   hover only after a ~500 ms pause; leaving before that cancels it. Keyboard focus still opens at
   once; Escape and hover-onto-the-box (WCAG 1.4.13) behave as today. One change, every tooltip.
2. **New NPC / New Character tooltip.** The "New …" link in `features/library/SavedList.tsx`
   gets a `Tooltip` ("Start a new NPC" / "Start a new character").
3. **Builder bar padding.** `BuilderBar` (`features/shared/BuilderBar.tsx`) gets horizontal
   padding at both ends so Back and Save do not sit on the group's edge. Shared by the NPC and
   character pages.
4. **Red glyph on hover.** `.icon-button:not(:disabled):hover` colours its glyph `--blood-dark`
   (icons use `currentColor`; ≈5:1 on `--parchment-shade`, so AA holds for text glyphs too).
   Covers Back, pick/edit, Export, Randomise and every other icon button.
5. **Wider NPC Maker.** The `NPC Maker` section (`features/npc-maker/NpcMakerBuilder.tsx`) widens
   into `main`'s 7% side padding at `lg` and up only. Other pages unchanged.
6. **No creature description in exports.** `StatBlockMarkdownWriter` drops the creature
   `Description` paragraph. PNG and character exports already omit it. Skill/talent rule text is
   untouched (still opt-in in the export dialog).
7. **Rules list clear + no-match** (`features/shared/RulesListPage.tsx`, used by Careers and
   Bestiary):
   - "Clear {facet}" and "Clear all filters" become ✕ icon buttons (with tooltips and
     `aria-label`s), at the far right of the box's title row.
   - One facet (Careers: Type): that facet's ✕ clears the facet **and** the search; no separate
     clear-all.
   - Several facets (Bestiary: Faction, Kind): each facet's ✕ clears that facet; a clear-all ✕ at
     the far right of the Search title row clears every facet and the search.
   - A ✕ shows only when there is something for it to clear.
   - The no-match text ("No careers match.") moves out of the results area into the Search title
     row, right-aligned, small italic `--blood-dark` with a ⚠ glyph (not colour alone), announced
     politely. The results area no longer changes height between match / no match text.
8. **Careers tabs.** `/careers` uses the existing `BuilderTabs` (APG tabs, panels stay mounted):
   **Careers** (search, Type, table) and **Exit graph** (the existing `CareerGraphPanel` content).
   The open tab lives in the URL (`?tab=graph`; absent = Careers) alongside the graph's existing
   `career`/`to` params, so Back, reload, shared links and the graph's own career links keep the
   tab. The graph no longer sits below the list.

## Non-goals

- Backfilling career trappings into characters saved before 2026-11-17 (e.g. "Blip") — left as
  old test data by decision.
- Pagination of the career list (tabs chosen instead).
- The site-wide friendliness audit — its own job, after this batch.

## Constraints

- AXE-clean, WCAG AA, no colour-only state; every button keeps a tooltip
  (`expectEveryButtonHasTooltip`).
- No hex literals outside `tokens.css`; reuse `Tooltip`, `BuilderTabs`, `.icon-button`, existing
  icons (add a ✕ icon to `shared/icons.tsx` if none exists).
- AD-12: one stat-block renderer — untouched here.

## Approaches considered (exit graph)

1. Move "Path to" onto each career's detail page — steady, but splits the feature from the list.
2. **Tabs on `/careers` — chosen** by the user: one page, graph out of the list's flow.
3. Paginate the list — graph still shifts on short pages, scanning harder.

## Left to the builder

Exact delay value (~500 ms), padding size, the `lg` widening amount, ✕ icon drawing, tooltip
copy for the ✕ buttons, and test shape (fake timers for the delay; RTL by role/label).

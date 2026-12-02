# UX audit batch 2 — unsaved-work guard (SH1) (2026-12-02)

Web only. Audit finding SH1 (High): unsaved builder work is lost without a warning.

## Intent

At the table people swipe back on a phone by reflex. An NPC or character with unsaved changes must
never vanish on one gesture. Every way of leaving asks first; only an explicit "Discard" leaves.

## Today

- Only the builder's ← `BackButton` asks ("Discard unsaved changes?" `<dialog>`, `shared/BuilderBar.tsx`).
- `App.tsx` uses `BrowserRouter`, which has no navigation blocker, so browser Back, phone
  swipe-back, header/nav links and the global `g n` shortcut (`GoShortcuts`) leave silently.
- No `beforeunload` anywhere: tab close / reload lose work.
- `/npcs/new` (`NpcMakerStart`) holds a never-saved seeded draft in React state and renders
  `NpcMakerBuilder` inline — one Back loses a whole rolled NPC.
- Encounters write each action immediately — no unsaved state, out of scope.

## Approaches

1. **Data router + `useBlocker` (chosen by user).** Move routes to `createBrowserRouter` /
   `RouterProvider` (React Router 7, already installed) with a layout route holding `GoShortcuts`,
   `SiteHeader`, `<main>` and footer around an `<Outlet>`. Builders block navigation while dirty
   and show one shared confirm dialog. Covers Back, swipe-back, links, `g n`, and the ← button.
   Cost: every route touched once.
2. Keep `BrowserRouter`; add `beforeunload` and disable `g n` while dirty. Rejected: browser Back
   and swipe-back — the worst case — stay unguarded.

## Design

- **Router:** `App.tsx` builds the same route table with `createBrowserRouter`; paths and elements
  unchanged; `QueryClientProvider` stays outside `RouterProvider`. Same markup/classes in the layout.
- **One hook, `useUnsavedGuard(dirty: boolean)`** (shared): `useBlocker` while `dirty`, plus a
  `beforeunload` listener while `dirty` (browser's own "Leave site?" prompt — a page can't style
  it). Returns what the dialog needs.
- **One dialog:** the existing "Discard unsaved changes?" `<dialog>` (Keep Editing / Discard,
  same copy, styling, Tooltips, focus return) moves out of `BackButton` into a shared component
  driven by the blocker: Keep Editing → `blocker.reset()`, Discard → `blocker.proceed()`.
- **← BackButton** becomes a plain navigate; the blocker asks. Its `dirty` prop goes away.
- **Used by:** `CharacterBuilder` (`dirty`), `NpcMakerBuilder` (`dirty`, including the inline
  render from `/npcs/new` — a seeded never-saved draft counts as dirty).
- **Own navigations never blocked:** Save (e.g. `/npcs/new` → `/npcs/:id` after first save),
  Delete, and the builder's other self-navigations must not trigger the dialog.

## Constraints

AXE-clean, WCAG AA; every button in a `Tooltip`; dialog keeps focus management (focus returns to
the page); no hex outside `tokens.css`; batch-1 sizing (`.btn`, no bare `min-h-11`). Existing
route behaviour, `GoShortcuts` and print routes unchanged apart from the guard.

## Left to the builder

How to exempt own navigations (e.g. `shouldBlock` comparing locations, or clearing dirty before
navigate), test shapes (RTL with `createMemoryRouter` for blocker tests: Back/link/`g n` while
dirty shows dialog, Keep stays, Discard leaves, clean draft leaves without asking; a
`beforeunload` test that `preventDefault` is called only while dirty).

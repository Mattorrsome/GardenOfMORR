# UX audit batch 2 — unsaved-work guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every way of leaving a builder with unsaved work (browser Back, swipe-back, links, `g n`, ←, tab close/reload) asks first.

**Architecture:** Move `App.tsx` from `BrowserRouter` to `createBrowserRouter` + `RouterProvider` so React Router 7's `useBlocker` works. One shared hook `useUnsavedGuard` (blocker + `beforeunload`) and one shared dialog `UnsavedChangesDialog` (the existing "Discard unsaved changes?" dialog lifted out of `BackButton`). Both builders call the hook.

**Tech Stack:** React 19, React Router 7 (installed), Vitest + RTL, Tailwind 4.1.

**Spec:** `docs/superpowers/specs/2026-12-02-ux-audit-batch-2-unsaved-guard-design.md`

## Global Constraints

- Web only (`src/WFRP.Web`). No new dependency.
- AXE-clean, WCAG AA; every button in a `Tooltip`; dialog focus returns to the page on close.
- Dialog copy unchanged: "Discard unsaved changes?", buttons "Keep Editing" (tooltip "Stay on this page") and "Discard" (tooltip "Leave without saving"), existing dialog classes unchanged.
- No hex outside `tokens.css`; batch-1 sizing (`.btn`, `.icon-button`, `control-h`; no bare `min-h-11` in `src/features`).
- Route paths, elements, layout markup/classes unchanged.
- Run tests from `src/WFRP.Web`: `npx vitest run <path>`; full: `npx vitest run` (expect 681+ passing).

## Review Focus

1. Save of a new NPC (`/npcs/new` → `/npcs/:id`) or new character (`/characters/new` → `/characters/:id`) must navigate without the dialog — `setDirty(false)` has not re-rendered when `navigate` runs. (Task 3 test.)
2. A seeded never-saved NPC on `/npcs/new` (rolled, not edited after) is guarded even though `dirty` is still false. (Task 3 test.)
3. `wrongKind` redirect (`replace: true`) on load must not be blocked (dirty is false then — keep it so).
4. Clean draft: ← and links leave with no dialog. (Task 2 + 3 tests.)
5. `beforeunload` listener removed once clean / unmounted — no prompt after save. (Task 2 test.)

---

### Task 1: Data router

**Files:**
- Modify: `src/WFRP.Web/src/App.tsx` (App component, imports)
- Modify: `src/WFRP.Web/src/test/renderWithProviders.tsx`
- Modify: `src/WFRP.Web/tests/app/GoShortcuts.test.tsx`
- Modify: the three `MemoryRouter` tests if they need `useBlocker` later (`settings/BookSettings.test.tsx`, `shared/RulesListPage.test.tsx`, `shared/RulesQueryBoundary.test.tsx`) — only if they break; they don't render builders.

**Interfaces:**
- Produces: `App` renders `<QueryClientProvider><RouterProvider router={router} /></QueryClientProvider>`; `router = createBrowserRouter([{ element: <Layout />, children: [...same routes...] }])` at module scope. `Layout` = current `GoShortcuts` + `SiteHeader` + wrapper div/`<main>` with `<Outlet />` + footer, same classes. `renderWithProviders` keeps its signature and builds `createMemoryRouter([{ path, element: ui }, ...extraRoutes], { initialEntries: [route] })` inside `RouterProvider`.

- [ ] **Step 1:** Convert `renderWithProviders` to `createMemoryRouter` + `RouterProvider` (same props, same return). Convert `GoShortcuts.test.tsx` the same way.
- [ ] **Step 2:** Convert `App.tsx` as above. Unmatched `*` route stays last.
- [ ] **Step 3:** Run `npx vitest run` — expect all pass (no behaviour change). Fix any test that relied on `MemoryRouter` specifics.
- [ ] **Step 4:** `npm run build` — expect success.
- [ ] **Step 5:** Commit `refactor(web): data router (createBrowserRouter) so navigation can be blocked`.

### Task 2: `useUnsavedGuard` + `UnsavedChangesDialog`; plain ← button

**Files:**
- Create: `src/WFRP.Web/src/features/shared/useUnsavedGuard.tsx`
- Modify: `src/WFRP.Web/src/features/shared/BuilderBar.tsx` (`BackButton`: drop `dirty` prop and dialog; click = `onBack()`)
- Test: `src/WFRP.Web/tests/shared/useUnsavedGuard.test.tsx`; update `src/WFRP.Web/src/features/shared/BuilderBar.test.tsx` (remove dirty-dialog tests — they move to the new test)

**Interfaces:**
- Produces:
  - `useUnsavedGuard(guarded: boolean): { dialog: ReactElement; skipGuard: () => void }`
    - `useBlocker` blocks when `guarded && !skip.current` and the next location differs from the current (pathname+search).
    - While `guarded`, a `window` `beforeunload` listener calls `e.preventDefault()`; removed when not guarded or unmounted.
    - `skipGuard()` sets a ref so the very next navigation passes (for the builder's own Save navigate); reset after that navigation.
    - `dialog` = `<UnsavedChangesDialog blocker={blocker} />`: opens via `showModal()` when `blocker.state === 'blocked'`; Keep Editing → `blocker.reset()` + close; Discard → `blocker.proceed()`; Escape/close → `reset()`. Copy/classes per Global Constraints.
  - `BackButton({ label, onBack })` — no `dirty`.

- [ ] **Step 1: Failing tests** (`useUnsavedGuard.test.tsx`, harness: a test component calling the hook with a `guarded` prop, rendering `dialog`, a `<Link to="/other">` and a "Save" button that calls `skipGuard()` then `navigate('/saved')`, via `renderWithProviders` with `extraRoutes` for `/other` and `/saved`):
  - `guarded=false`: click link → `/other` content shown, no dialog.
  - `guarded=true`: click link → dialog with text "Discard unsaved changes?" open; still on page.
  - Keep Editing → dialog closed, still on page.
  - Discard → `/other` content shown.
  - `guarded=true`, Save button → `/saved` shown, no dialog.
  - `beforeunload`: dispatch `new Event('beforeunload', { cancelable: true })` on window → `defaultPrevented` true when guarded, false when not; false after unmount.
  - dialog is axe-clean (`vitest-axe`, as other tests do).
- [ ] **Step 2:** Run — FAIL (module missing).
- [ ] **Step 3:** Implement hook + dialog; strip `BackButton` to a plain button.
- [ ] **Step 4:** Run the new test and `BuilderBar.test.tsx` — PASS. (Builders still pass `dirty` → TS error expected until Task 3; if the build check blocks, remove the `dirty` prop at the two call sites in this task, nothing else.)
- [ ] **Step 5:** Commit `feat(web): useUnsavedGuard -- block in-app navigation and tab close while unsaved`.

### Task 3: Wire both builders

**Files:**
- Modify: `src/WFRP.Web/src/features/character-builder/CharacterBuilder.tsx` (BackButton ~267, save `onSuccess` ~191)
- Modify: `src/WFRP.Web/src/features/npc-maker/NpcMakerBuilder.tsx` (BackButton ~597, save `onSuccess` ~313)
- Modify: `src/WFRP.Web/src/App.tsx` comment in `GoShortcuts` only if it mentions no blocker; `BuilderBar.tsx` doc comment (no longer "no navigation blocker").
- Test: `tests/character-builder/CharacterBuilder.test.tsx`, `tests/npc-maker/NpcMakerBuilder.test.tsx`, `tests/npc-maker/NpcMakerStart.test.tsx`

**Interfaces:**
- Consumes: `useUnsavedGuard(guarded)` → `{ dialog, skipGuard }` from Task 2.
- Guard value in both builders: `dirty || (!saved && !draftIsEmpty)` — i.e. edited since load/save, or a new never-saved draft with content (covers the seeded NPC from `/npcs/new`). Use each file's existing names for "saved"/"is existing id" and the empty-draft check (`NpcMakerBuilder` has `draftIsEmpty`; add the same one-line check in `CharacterBuilder` if absent).
- Call `skipGuard()` immediately before each save-driven `navigate` (`created` in CharacterBuilder, `navigate('/npcs/${saved.id}', …)` in NpcMakerBuilder). Render `{dialog}` once in each builder.

- [ ] **Step 1: Failing tests:**
  - NpcMakerBuilder: edit a step (dirty) then click ← "Back to NPCs" → dialog "Discard unsaved changes?" shown; Discard → `/npcs` route rendered.
  - NpcMakerBuilder: clean saved NPC, click ← → `/npcs` with no dialog.
  - NpcMakerStart: seed a draft (existing test path for picking an entry path), click ← → dialog shown.
  - NpcMakerBuilder new draft: Save → lands on `/npcs/:id` with no dialog (mock API as existing save tests do).
  - CharacterBuilder: same four, for "Back to Characters" / `/characters` / create → `/characters/:id`.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Wire as in Interfaces; update the doc comments.
- [ ] **Step 4:** `npx vitest run` — all pass; `npm run build` — success.
- [ ] **Step 5:** Commit `feat(web): builders warn before leaving unsaved work (Back, links, g n, tab close)`.

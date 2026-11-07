# Spinners and Error Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every bare "Loading…" line and one-line error on the site with a themed hourglass spinner (page or local) and one error component (page or inline), and give sign-in failures real pages.

**Architecture:** A handful of shared presentation components in `src/WFRP.Web/src/features/shared/` (hourglass, page loader, local loader, error panel, inline error, sign-in links) plus one delay hook in `src/lib/`. `RulesQueryBoundary` switches to them, so ~10 pages convert at once; the remaining hand-rolled spots are converted one by one from the inventory below. "Never both" is structural: the page loader *replaces* a page's body, and local loaders only exist inside a rendered body. One API change: an `OnRemoteFailure` handler on both OAuth providers.

**Tech Stack:** React 19, TanStack Query 5, Tailwind 4 (token utilities), inline SVG + CSS keyframes, Vitest + RTL + vitest-axe; ASP.NET Core 10 auth events, xUnit.

**Spec:** `docs/superpowers/specs/2026-11-07-spinners-and-error-pages-design.md`

## Global Constraints

- Presentation only: no rule value computed client-side (AD-13/AD-16 untouched).
- WCAG AA, axe-clean. Spinner art `aria-hidden`; status text in `role="status"` ("Loading…" page, "Updating…" local). Errors `role="alert"`. Page errors focus their heading via `usePageHeading`.
- `prefers-reduced-motion: reduce` → no turning, draining or fading: still hourglass + status word. All animation CSS lives inside `@media (prefers-reduced-motion: no-preference)`.
- No hex/rgb/hsl outside `tokens.css`. SVG colours via token utilities (`fill-blood-dark`, `fill-gold`, `fill-band`, `stroke-woodcut`, `fill-blood`) — never a `fill="var(--x)"` attribute (presentation attributes don't resolve vars reliably) and never `text-gold` (gold-usage guard). Gold here is decorative fill on `aria-hidden` art, not text.
- No new dependency.
- Spinner timing: show after **200ms**; once shown, stay at least **300ms**. Fades **250ms** opacity.
- Error copy, keyed exactly (spec):
  - `general` — title "Something went wrong"; text supplied by the caller ("We couldn't load this NPC.").
  - `not-found` — title "Not found"; text "There's nothing at this address."
  - `not-authorized` — title "You can't sign in"; text "This account isn't on the list for GardenOfMORR. Ask the site owner to add you."
  - `sign-in-failed` — title "Sign-in didn't finish"; text "Google or Discord didn't complete the sign-in. Try again."
  - signed-out inline — "You're signed out. Sign in in the new tab, then come back here and save again — nothing on this page is lost."
- Routes: `/auth/not-authorized`, `/auth/sign-in-failed`. Sign-in URLs `/api/auth/login/google`, `/api/auth/login/discord`.
- Print pages: spinner/error chrome `print:hidden`; `data-print-ready` behaviour unchanged.
- Stage files by explicit path. Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Fast load** (<200ms): no spinner ever appears, nothing flashes — pinned in Task 2 (`useDelayedFlag` tests).
2. **Keep-previous refetch on a list filter** (Bestiary/Career list): old rows stay, dim, "Updating…" — not a page spinner and not an empty list — pinned in Task 4.
3. **A 404 for a page's own data** (deleted NPC id, bad slug): Not found panel with no Try again; any other error gets Try again that actually refetches — pinned in Task 4 and Task 5.
4. **Signed out mid-save** (401 `signed_out`): inline signed-out message with sign-in links opening in a new tab (`target="_blank"`, `rel="noopener"`), draft still on screen — pinned in Task 3 and Task 6.
5. **Cancelled / failed OAuth callback** on either provider: lands on `/auth/sign-in-failed`, not a 500 — pinned in Task 1.

## File map

| File | Responsibility |
| --- | --- |
| `src/WFRP.Api/Auth/AllowlistValidation.cs` | add `OnRemoteFailure` handler (`HandleRemoteFailureAsync`) shared by both providers |
| `src/WFRP.Api/Program.cs`, `src/WFRP.Api/Auth/DiscordAuthenticationExtensions.cs` | wire it |
| `src/WFRP.Web/src/lib/useDelayedFlag.ts` | 200ms show delay / 300ms minimum |
| `src/WFRP.Web/src/features/shared/Hourglass.tsx` | the SVG art, two sizes |
| `src/WFRP.Web/src/features/shared/PageLoader.tsx` | global spinner + `FadeIn` wrapper |
| `src/WFRP.Web/src/features/shared/LocalLoader.tsx` | dim-in-place region loader |
| `src/WFRP.Web/src/features/shared/errorCopy.ts` | the one place error title/text/image live |
| `src/WFRP.Web/src/features/shared/ErrorPanel.tsx` | page-size error |
| `src/WFRP.Web/src/features/shared/InlineError.tsx` | inline error (+ signed-out variant) and the shared inline frame |
| `src/WFRP.Web/src/features/shared/SignInLinks.tsx` | Google/Discord links, extracted from `SiteHeader` |
| `src/WFRP.Web/src/styles/tailwind.css` | keyframes + `.hourglass-*`, `.fade-in` classes under the motion media query |

---

### Task 1: OAuth provider failures redirect to `/auth/sign-in-failed`

**Files:**
- Modify: `src/WFRP.Api/Auth/AllowlistValidation.cs`, `src/WFRP.Api/Program.cs:130-145`, `src/WFRP.Api/Auth/DiscordAuthenticationExtensions.cs:37-58`
- Test: `tests/WFRP.Api.Tests/AllowlistTests.cs`

**Interfaces:**
- Produces: `public static Task HandleRemoteFailureAsync(RemoteFailureContext ctx)` in `AllowlistValidation` — logs one stdout JSON line `{"event":"signin_failed","provider":<scheme>,"reason":<failure message>}` (no email/identity, AD-15/story 10), redirects to `/auth/sign-in-failed`, calls `ctx.HandleResponse()`.

- [ ] **Step 1: Write the failing tests**

```csharp
[Theory]
[InlineData("/signin-google")]
[InlineData("/signin-discord")]
public async Task OAuthCallbackFailure_RedirectsToSignInFailedPage(string callback)
{
    await using var factory = new ApiFactory(fixture.ConnectionString);
    var client = factory.CreateAuthClient(); // no auto-redirect
    // No state/correlation cookie: the remote handler fails exactly as a cancelled or forged callback does.
    var response = await client.GetAsync($"{callback}?error=access_denied");
    Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
    Assert.Equal("/auth/sign-in-failed", response.Headers.Location!.OriginalString);
    Assert.False(response.Headers.Contains("Set-Cookie") && response.Headers.GetValues("Set-Cookie").Any(c => c.Contains("Session")));
}
```

- [ ] **Step 2: Run** `dotnet test tests/WFRP.Api.Tests --filter OAuthCallbackFailure` — Expected: FAIL (500 / unhandled remote failure, not a redirect).
- [ ] **Step 3: Implement** `HandleRemoteFailureAsync` and assign it to `options.Events.OnRemoteFailure` for Google and in Discord's `OAuthEvents` initializer. Allowlist refusal stays in `OnTicketReceived` → `/auth/not-authorized`, unchanged.
- [ ] **Step 4: Run** the filter again — Expected: PASS 2/2; then `dotnet test tests/WFRP.Api.Tests --filter "FullyQualifiedName~Allowlist|FullyQualifiedName~FirstLogin"` — Expected: all pass.
- [ ] **Step 5: Commit** — `fix(auth): a failed or cancelled Google/Discord sign-in lands on /auth/sign-in-failed`

---

### Task 2: Hourglass, page loader, local loader

**Files:**
- Create: `src/WFRP.Web/src/lib/useDelayedFlag.ts`, `src/WFRP.Web/src/features/shared/Hourglass.tsx`, `PageLoader.tsx`, `LocalLoader.tsx`
- Modify: `src/WFRP.Web/src/styles/tailwind.css`
- Test: `src/WFRP.Web/src/lib/useDelayedFlag.test.ts`, `src/WFRP.Web/src/features/shared/Loaders.test.tsx`

**Interfaces:**
- Produces:
  - `useDelayedFlag(active: boolean, delayMs = 200, minMs = 300): boolean`
  - `Hourglass({ size }: { size: 'page' | 'local' }): JSX.Element` — `aria-hidden` SVG, viewBox `0 0 80 160`, page ≈96px tall, local ≈22px. Geometry from mockup `hourglass-v3` (in `.superpowers/brainstorm/92655-1794060135/content/hourglass-v3.html`): caps `fill-blood-dark`; skull top and bottom (bottom rotated 180°) `fill-blood-dark` with gold eye sockets, `fill-band` pupils, gold nose and teeth; glass outline `stroke-woodcut`; sand `fill-blood` clipped to the glass interior with a `useId()`-based clipPath id. Classes `hourglass-turn`, `hourglass-drain`, `hourglass-fill`, `hourglass-stream` drive the 2.4s cycle (drain/fill 0–75%, turn 75–100%).
  - `PageLoader({ label = 'Loading…' }: { label?: string })` — renders nothing until `useDelayedFlag(true)` flips; then centred page hourglass + `<p role="status">{label}</p>`; `print:hidden`.
  - `FadeIn({ children })` — wraps content in `<div className="fade-in">` (opacity 0→1, 250ms, motion-safe only).
  - `LocalLoader({ busy, children, label = 'Updating…' }: { busy: boolean; children: ReactNode; label?: string })` — `relative` wrapper with `aria-busy={busy}`; children always rendered (height kept); when the delayed flag is on, children get `opacity-40` (transitioned) and a corner local hourglass + `<span role="status">{label}</span>`.

- [ ] **Step 1: Write the failing tests** (fake timers)
  - `useDelayedFlag`: active for 150ms then inactive → never true; active 250ms → true at 200ms; goes inactive at 210ms → stays true until 500ms (200+300), false after.
  - `PageLoader`: nothing with role status before 200ms; `getByRole('status')` has text "Loading…" after 200ms; axe clean.
  - `LocalLoader busy`: children text present throughout; after 200ms `getByRole('status')` "Updating…" and container `aria-busy="true"`; `busy=false` → no status; axe clean.
  - `Hourglass`: root svg has `aria-hidden="true"`; two instances on one page have different clipPath ids.
- [ ] **Step 2: Run** `cd src/WFRP.Web && npx vitest run src/lib/useDelayedFlag.test.ts src/features/shared/Loaders.test.tsx` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the hook, components and CSS (keyframes + classes only inside `@media (prefers-reduced-motion: no-preference)`; outside it the hourglass is static with top bulb full).
- [ ] **Step 4: Run** the same tests — Expected: PASS; `npm test` (includes `lint-tokens`, gold-usage, contrast) — Expected: all pass.
- [ ] **Step 5: Commit** — `feat(web): hourglass page and local loaders`

---

### Task 3: Error copy, error panel, inline error, sign-in links

**Files:**
- Create: `src/WFRP.Web/src/features/shared/errorCopy.ts`, `ErrorPanel.tsx`, `InlineError.tsx`, `SignInLinks.tsx`
- Modify: `src/WFRP.Web/src/features/shared/SiteHeader.tsx` (use `SignInLinks`), `src/WFRP.Web/src/features/shared/ConflictBanner.tsx` (use `InlineFrame`)
- Test: `src/WFRP.Web/src/features/shared/Errors.test.tsx`

**Interfaces:**
- Produces:
  - `type ErrorKind = 'general' | 'not-found' | 'not-authorized' | 'sign-in-failed'`
  - `ERROR_COPY: Record<ErrorKind, { title: string; text: string; image: string | null }>` (texts from Global Constraints; `general.text` is a fallback "Something went wrong loading this page."; all `image: null` for now).
  - `ErrorPanel({ kind, text, code, onRetry, headingLevel = 1 }: { kind: ErrorKind; text?: string; code?: string; onRetry?: () => void; headingLevel?: 1 | 2 })` — `role="alert"` section; picture slot (`image ? <img alt="">` : dashed placeholder box, `aria-hidden`); heading (`h1` focused via `usePageHeading(title)` when `headingLevel === 1`, else `h2`); text (`text ?? copy.text`); buttons: **Try again** when `onRetry`, **Back to home** (`Link to="/"`) always; `sign-in-failed` also renders `<SignInLinks />`; small "Error code: {code}" line when `code`.
  - `errorCode(error: unknown): string` — `ApiError.code`, else `Error.name`, else `'Error'` (moved from `RulesQueryBoundary`).
  - `isNotFound(error: unknown): boolean` — `ApiError` with status 404.
  - `InlineFrame({ children })` — the shared inline look (`border-l-2 border-blood bg-parchment-light px-3 py-2`, `role="alert"`).
  - `InlineError({ error, action }: { error: unknown; action: string })` — renders nothing when `error` is null/undefined; `ApiError` status 401 → signed-out text + `<SignInLinks newTab />`; otherwise "Couldn't {action}: {message}" where message is `error` itself when it is a string, else `Error.message`.
  - `SignInLinks({ newTab = false, className }: { newTab?: boolean; className?: string })` — two `<a>`s to the login URLs; `newTab` adds `target="_blank" rel="noopener"`.

- [ ] **Step 1: Write the failing tests**
  - `ErrorPanel kind="not-found"` without `onRetry`: heading "Not found", no "Try again" button, "Back to home" link to `/`.
  - `ErrorPanel kind="general" text="We couldn't load this NPC." code="npc_gone" onRetry={fn}`: clicking "Try again" calls `fn`; "Error code: npc_gone" shown.
  - `ErrorPanel kind="sign-in-failed"`: links "Sign in with Google" → `/api/auth/login/google`, Discord likewise.
  - `InlineError error={new ApiError(401,'signed_out','…')} action="save"`: text contains "You're signed out"; both links have `target="_blank"` and `rel="noopener"`.
  - `InlineError error="Out of fortune" action="roll"`: "Couldn't roll: Out of fortune".
  - `InlineError error={null}`: renders nothing.
  - axe clean for each.
- [ ] **Step 2: Run** `npx vitest run src/features/shared/Errors.test.tsx` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement**; swap `SiteHeader`'s two anchors for `<SignInLinks className={menuLink} />`; `ConflictBanner` wraps its content in `InlineFrame`.
- [ ] **Step 4: Run** the test file plus `src/features/shared/SiteHeader.test.tsx` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(web): error panel, inline error and shared sign-in links`

---

### Task 4: Boundary, Not found and sign-in routes

**Files:**
- Modify: `src/WFRP.Web/src/features/shared/RulesQueryBoundary.tsx`, `src/WFRP.Web/src/App.tsx`
- Test: `src/WFRP.Web/src/features/shared/RulesQueryBoundary.test.tsx` (create), `src/WFRP.Web/tests/app/Routes.test.tsx` (create); update any existing test asserting the old `code: message` alert or "Loading…" paragraph.

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `RulesQueryBoundary` same props (`query`, `title?`, `children`). Behaviour: `isPending` → `<PageLoader />`; `isError` → `<ErrorPanel kind={isNotFound ? 'not-found' : 'general'} code={errorCode(e)} text={message} onRetry={isNotFound ? undefined : () => void query.refetch()} headingLevel={title ? 1 : 2} />` (message = server/shape error message as today, else general copy); success → `<FadeIn><LocalLoader busy={query.isPlaceholderData}>{children(data)}</LocalLoader></FadeIn>`.
- Covers: BestiaryDetail, BestiaryList, CareerDetail, CareerGraphPanel (×2), CareerList, EncounterList, EncounterRunner, NpcMakerStart, BookSettings.

- [ ] **Step 1: Write the failing tests**
  - pending query → after 200ms `role="status"` "Loading…"; no "Updating…" present (never both).
  - 404 `ApiError` → heading "Not found", no Try again.
  - 500 `ApiError('boom_code', …)` → "Error code: boom_code"; Try again triggers a second fetch (count the stubbed `fetch` calls).
  - success with `isPlaceholderData` true → old children visible, `aria-busy="true"`, after 200ms "Updating…".
  - Routes: `/auth/not-authorized` → heading "You can't sign in"; `/auth/sign-in-failed` → heading "Sign-in didn't finish" + both sign-in links; `/no/such/page` → heading "Not found".
- [ ] **Step 2: Run** `npx vitest run src/features/shared/RulesQueryBoundary.test.tsx tests/app/Routes.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement**; in `App.tsx` replace `NotFound` body with `<ErrorPanel kind="not-found" />` and add the two `/auth/*` routes rendering `<ErrorPanel kind="not-authorized" />` / `<ErrorPanel kind="sign-in-failed" />`.
- [ ] **Step 4: Run** `npx vitest run` — Expected: all pass (fix existing assertions on old copy; behaviour, not wording, is what they guard).
- [ ] **Step 5: Commit** — `feat(web): pages load behind the hourglass and fail onto the error panel; sign-in error pages`

---

### Task 5: Hand-rolled page loads, previews and panels

**Files (inventory — every spot, with its class):**

| Spot | Class | Becomes |
| --- | --- | --- |
| `npc-maker/NpcMakerBuilder.tsx:252-258` load of existing NPC | page | `PageLoader` / `ErrorPanel` (`not-found` on 404, else `general` "We couldn't load this NPC." + retry) |
| `NpcMakerBuilder` first `optionsQuery` load (`isPending`, before any data) | page | `PageLoader` (keepPreviousData keeps later loads local) |
| `NpcMakerBuilder` preview while `generate.isPending` | local | `LocalLoader busy` around the stat-block preview |
| `character-builder/CharacterBuilder.tsx:254-260` load of existing character | page | as NPC, "We couldn't load this character." |
| `CharacterBuilder.tsx:286-288` preview pending/error | local | `LocalLoader busy={previewQuery.isFetching}` around the preview; error → `InlineError action="load the preview"` |
| `CharacterBuilder` preview while `generate.isPending` | local | same `LocalLoader` (busy = preview fetching or generate pending) |
| `bestiary/BestiaryPrint.tsx:36-37` | page | `PageLoader` / `ErrorPanel` "We couldn't load this stat block." (`print:hidden`) |
| `character-builder/CharacterPrint.tsx:36-37` | page | `PageLoader` / `ErrorPanel` "We couldn't load this character for printing." |
| `encounters/AddCombatantPanel.tsx` characters + blocks lists | local | `LocalLoader busy={isPending}` around each list (with a min height); errors → `InlineError action="load characters"` / `"load stat blocks"` |

Not changed, on purpose: `SiteHeader` `me` query (header stays, spec); `shared/BookCode.tsx` (falls back to the bare code — no visible load); `booksQuery.isPending` only disabling Save.

**Interfaces:** Consumes Tasks 2–3.

- [ ] **Step 1: Write the failing tests** (extend each feature's existing test file)
  - NpcMakerBuilder `/npcs/:id` with characters endpoint 404 → heading "Not found"; with 500 → "We couldn't load this NPC." and Try again refetches.
  - NpcMakerBuilder: `generate` held pending (unresolved promise) → after 200ms preview region `aria-busy="true"` and "Updating…", preview content still present.
  - CharacterBuilder: existing-character 500 → "We couldn't load this character."; preview pending → "Updating…" not "Loading preview…".
  - BestiaryPrint / CharacterPrint: error → error panel text above; `data-print-ready="false"` unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/npc-maker tests/character-builder src/features/bestiary src/features/encounters` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** each row of the inventory.
- [ ] **Step 4: Run** `npx vitest run` — Expected: all pass.
- [ ] **Step 5: Commit** — `feat(web): builders, previews, print pages and panels use the loaders and error panel`

---

### Task 6: Inline action failures

**Files (inventory):**

| Spot | Becomes |
| --- | --- |
| `auth/CompleteProfile.tsx:49-52` submit | `InlineError error={submit.error} action="save your profile"` |
| `CharacterBuilder.tsx:176-180` advance | `InlineError action="advance"` (Conflict still via `ConflictBanner`) |
| `CharacterBuilder.tsx:334-335` save / generate | `InlineError action="save"` / `action="roll"` |
| `NpcMakerBuilder.tsx:327-328` save / generate | same |
| `encounters/EncounterList.tsx:51` create | `InlineError action="create the encounter"` |
| `encounters/EncounterRunner.tsx:184-188` writer error | `InlineError action="save that change"` |
| `encounters/CriticalOffer.tsx:67`, `encounters/RollPanel.tsx:173` | store the caught error (`unknown`) instead of its message string; `InlineError action="roll"` |
| `npc-maker/NpcMakerStart.tsx:76` `pickError`, `:170-174` `vampireError` | store the caught error; `InlineError action="start this NPC"` / `"generate a vampire"` |
| `settings/BookSettings.tsx:62-64` | `InlineError action="save"` |

Not changed: Shallya's Mercy offer box (a prompt, not an error) — it may adopt `InlineFrame`'s look only if it has no `role="alert"` change in meaning; leave it as is.

**Interfaces:** Consumes Task 3 (`InlineError`, `InlineFrame`).

- [ ] **Step 1: Write the failing tests**
  - NpcMakerBuilder: save returns 401 with no body → "You're signed out" shown, the name input still holds the typed name, sign-in links `target="_blank"`.
  - CharacterBuilder: same 401 on save.
  - RollPanel: a failing roll shows "Couldn't roll: …" inside an element with `role="alert"`.
- [ ] **Step 2: Run** `npx vitest run tests/npc-maker tests/character-builder src/features/encounters` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** each row.
- [ ] **Step 4: Run** full web suite `npm test` and `npm run build` — Expected: pass; then a final sweep `grep -rn "Loading…\|Couldn&apos;t" src --include=*.tsx` shows hits only inside `features/shared/` (PageLoader, InlineError) — no feature file keeps its own loading line or error sentence.
- [ ] **Step 5: Commit** — `feat(web): every inline action failure uses the inline error, signed-out opens sign-in in a new tab`

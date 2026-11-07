# Spinners and error pages — design

Feedback piece 6 (`2026-11-03_Feedback.md`, "Whole site"):

> add spinner for content loading. have global spinner and specific spinner for page. have page spinner and content fade in/out gracefully and are never shown together.
>
> Have an error page or component for when there is an error with data. give placeholder for now. expect different text or image. for now do a general error and a sign in error.

## Intent

Loading and failure should look deliberate and on-theme, not like a bare "Loading…" line or a one-line red sentence. Two loading behaviours with different jobs, and one error component that later takes the owner's own art and wording.

## Current state (2026-11-07)

- `RulesQueryBoundary` (`src/WFRP.Web/src/features/shared/`) renders `<p>Loading…</p>` while pending and `<p role="alert">code: message</p>` on error; ~10 pages use it. ~13 other places check `isPending`/`isLoading` by hand.
- Page-level failures elsewhere are one-liners: "Couldn't load this NPC.", "Couldn't load this character.", print pages likewise.
- Inline action failures: "Couldn't save: …", "Couldn't roll: …" in builders, encounters, settings.
- `NotFound` in `App.tsx` is a heading plus a link.
- The API redirects an allowlist refusal to `/auth/not-authorized` — **no web route exists, so it shows Not found.**
- No `OnRemoteFailure` handler on Google/Discord: a failed or cancelled provider login ends on a server error, not a page.
- `api-client.ts` turns a bare 401 into `ApiError(401, 'signed_out', …)`.

## Decided (by the owner)

### Loading

- **Global spinner** — for content a page needs before it can function (the page's own data: the NPC, the career, the options it builds from). The site header stays; the scroll area shows one large spinner; content fades in only when everything the page needs has arrived.
- **Local loader** — for a page that already works when part of it changes (pick a career, re-roll, change a filter). The changing region keeps its height (no jump, no flicker), the old content dims, a small spinner shows in the region's corner, new content fades in.
- **Never both at once.** While the global spinner is up, no local loader shows.
- **Spinner art: hourglass, "blood & gold" (mockup `hourglass-v3`).** Blood-dark (`--blood-dark`) caps and a skull on top and bottom cap, each skull with gold (`--gold`) eye sockets with dark (`--band`) pupils, gold nose and gold teeth; glass outline in `--woodcut`; sand in `--blood`, **clipped to the glass interior** — top bulb drains from its surface into the neck, thin stream through the neck, bottom bulb fills from the base, then the hourglass turns over (180°) and repeats. Bottom skull is drawn upside down so it is upright after the turn. Same drawing at two sizes: page (~96px tall) and local (~22px, beside the word "updating").

### Errors

One error component, two sizes, with a **placeholder picture slot** (the owner will supply different images and wording per error later; each error's title, text and picture must be easy to change in one place).

- **Page size** — replaces the content when the page has nothing to show:
  - **General error** — the page's own data didn't load / the API failed. Title "Something went wrong", a line naming what failed ("We couldn't load this NPC."), buttons **Try again** (refetch) and **Back to home**, and a small error code line (the server's `ErrorEnvelope.Code`, or the response-shape error name) for debugging.
  - **Not found** — the `*` route and API 404s use this same look.
  - **Sign-in: not on the list** — new route `/auth/not-authorized`. "You can't sign in" / this account isn't on the list for GardenOfMORR, ask the site owner to add you. Button: Back to home.
  - **Sign-in: login didn't finish** — Google/Discord failed or was cancelled. "Sign-in didn't finish", with Sign in with Google / Sign in with Discord buttons and Back to home. Needs the API to send provider failures to a web route (`OnRemoteFailure` → e.g. `/auth/sign-in-failed`) instead of erroring.
- **Inline size** — the page still works, one action failed:
  - **Signed out mid-action** (401 `signed_out` on save/roll/etc.) — "You're signed out. Sign in, then save again — nothing on this page is lost." with both sign-in buttons. **Sign-in opens in a new tab** so the unsaved work in this tab survives; after signing in there, the person returns and saves again.
  - **Other action failures** ("Couldn't save: …", "Couldn't roll: …") — restyled into the inline error look; behaviour unchanged.

## Constraints

- AD-12/AD-13/AD-16 untouched — this is presentation only; no rule values computed client-side.
- WCAG AA, axe-clean. Spinners are `aria-hidden` artwork with a text status for assistive tech (`role="status"`, "Loading…" / "Updating…"); errors use `role="alert"`; page errors move focus to their heading like other pages (`usePageHeading`).
- `prefers-reduced-motion: reduce` → no turning, no draining, no fades: a still hourglass plus the word "Loading…"/"Updating…" (owner-agreed, Claude's call originally).
- No hex outside `tokens.css`; artwork colours come from tokens. The parchment-style skill governs look.
- No new dependency (CSS animation + inline SVG is enough).
- Print/export pages (`/…/print`) keep working; spinners and error chrome must not appear in print output once loaded.

## Non-goals

- Final error artwork and final wording (placeholders now).
- Offline/retry-with-backoff logic, toasts, a global error-reporting service (AD-15: logs only).
- Changing what any endpoint returns, beyond the OAuth failure redirect.

## Left to the builder (Claude's calls, flagged)

- **Delay before showing a spinner:** ~200ms, so fast loads show no spinner and nothing flashes. Once shown, keep it a minimum time (~300ms) so it doesn't blink.
- **Fade length:** ~200–250ms opacity transition.
- How "never both" is enforced (e.g. one place decides: global wins, local suppressed while a page-level load is pending) and how pages declare "needed to function" vs "local change" — likely the page-level path goes through `RulesQueryBoundary`/a page boundary, and local regions use a small wrapper that keeps the previous content (`placeholderData: keepPreviousData` or equivalent) while refetching.
- Which existing one-liners become page errors vs inline errors: rule of thumb — a failure that leaves the page with nothing to show is a page error; a failed action on a working page is inline.
- Route name for the provider-failure page (`/auth/sign-in-failed` suggested).

## Scope (owner, after builder check)

**Every** loading and error spot on the site converts — the `RulesQueryBoundary` pages, the ~13 hand-rolled `isPending`/`isLoading` checks, every page-level "Couldn't load …" one-liner and every inline action failure. Nothing is left on the old "Loading…" line or bare red sentence. The plan lists each spot and classes it page (global spinner / page error) or local (local loader / inline error) by the rule of thumb above.

## Settled after builder check (Claude's calls)

- **Which failures go to sign-in-failed:** every `OnRemoteFailure` (cancelled/`access_denied`, correlation/state errors, provider outage) on both Google and Discord. The allowlist refusal is decided in `OnTicketReceived` (a *successful* provider login) and keeps its own redirect to `/auth/not-authorized`, so the two never mix.
- **New-tab sign-in landing:** no return target; the new tab lands on home as today. The inline message itself says to come back to this tab and save again — no extra route.
- **Error wording/pictures "in one place":** one typed TS map (`errorKey → { title, text, image }`); a rebuild to change it is fine.
- **API 404 for a page's own data** (deleted NPC id, unknown slug): Not found look, no Try again button.

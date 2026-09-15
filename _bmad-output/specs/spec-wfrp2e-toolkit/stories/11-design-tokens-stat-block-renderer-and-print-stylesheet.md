---
title: 'Story 11 — Design tokens, stat-block renderer and print stylesheet'
type: 'feature'
created: '2026-09-15'
status: 'ready'
baseline_commit: '0325dc431c8be409c514864eedee9ea0bda69587'
review_loop_iteration: 0
context:
  - '{project-root}/Sources/Style.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/DESIGN.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/EXPERIENCE.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-GardenOfMORR-2026-09-01/mockups/key-stat-block.html'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/frontend.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/api-surface.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/verification.md'
  - '{project-root}/_bmad-output/specs/spec-wfrp2e-toolkit/stack.md'
  - '{project-root}/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `WFRP.Web` does not exist. This story stands up the React project and delivers the one piece of vocabulary every later screen depends on: `tokens.css`, the two design-token themes, and the stat-block/disclosure component pair that `DESIGN.md` calls "the most important component... reused across every surface in the product" and AD-12 requires to be a **single implementation** shared by the NPC Maker preview, Character Builder preview, bestiary detail and encounter combatant. Nothing calls the real API yet — that is story 13 — so this story's component is built and tested entirely against **local fixture data** shaped exactly like `api-surface.md`'s enrichment contract, ready for story 12+ to wire a real fetch behind.

The book's core failure is that every skill, talent, weapon and spell in a printed stat block is a bare name pointing elsewhere. `EXPERIENCE.md`'s Enrichment Contract — "no name is ever a dead end" — is why the **disclosure** component carries as much design weight as the stat block itself: it is the one piece of interaction vocabulary the source book cannot supply, and it is what turns enriched API data into something a GM can actually use at the table without a second reference open.

**Approach:** `src/WFRP.Web/`, Vite + React 19 + TypeScript, Tailwind v4 via the official `@tailwindcss/vite` plugin (CSS-first configuration — no `tailwind.config.js`). `tokens.css` carries every colour, type and spacing value from `Style.md` §1.2/§2.2–2.3 verbatim as CSS custom properties; Tailwind's default colour palette is wiped (`--color-*: initial` in a `@theme` block) and re-populated from those tokens, so an unnamed colour has nowhere to come from. A committed build-time lint script fails on any hex literal, `rgb(` or `hsl(` outside `tokens.css`. The `StatBlock` and `Disclosure` components are built once, take enriched data as props (no fetching, no server state — that arrives with TanStack Query in story 13+), and are proven against three fixtures lifted directly from the ratified mockup: Bandit (the disclosure states), Skeleton and Zombie (the en-dash-versus-zero pair `verification.md` §5 names explicitly). The print stylesheet uses Tailwind's `print:` variant to force every disclosure open and strip parchment/slab fills to clean black-on-white, satisfying `EXPERIENCE.md`'s "every disclosure is forced open regardless of screen state" without any JavaScript branching on print.

This story does **not** call `GET /api/statblocks/{slug}` (story 12/13's job, once the API and bestiary browse exist), does not build `export.pdf`/`export.md` (story 24, Playwright over this same print view — AD-12), does not build the NPC Maker's step-row or entry-card components (story 17), and does not build the actual `@media print` page-break/Playwright pipeline beyond the CSS itself.

## Boundaries & Constraints

**Always:**
- **`tokens.css` lives at `src/WFRP.Web/src/styles/tokens.css`** (the exact path `frontend.md` §5 names) and is the **only** file allowed to contain a hex literal, `rgb(`, or `hsl(`. Every other file — component, other CSS, Tailwind config — references a token, never a raw value. A committed script (`scripts/lint-tokens.mjs` or equivalent, wired into `npm run build` and `npm test`) scans the repo and fails on any violation. This is `verification.md` §5's first bullet, built as an enforced gate, not a lint suggestion.
- **Light palette on bare `:root`; dark redefined under `@media (prefers-color-scheme: dark)` guarded by `:root:not([data-theme="light"])`, and again under `:root[data-theme="dark"]`.** No token gets its only definition inside a media query — copy `Style.md` §4's block structure exactly, including the light-is-default posture (the source book has no dark ground anywhere).
- **Tailwind's default colour palette is disabled** via `@theme { --color-*: initial; ... }` in the Tailwind entry CSS, then re-populated by mapping each Tailwind colour name to its `tokens.css` custom property (e.g. `--color-parchment: var(--parchment)`), so `bg-parchment`/`text-ink`/`border-woodcut` etc. resolve to the measured palette and nothing else exists to reach for.
- **Fonts are self-hosted, subset WOFF2, no third-party CDN** (`frontend.md` §5 Fonts). Fetch **Libre Caslon Text** and **Cinzel Decorative** (both SIL OFL) from Google Fonts, subset to the Latin glyphs the app actually uses (`pyftsubset` or `glyphhanger`, whichever the implementer finds cleanest — this is a build-time asset step, not a runtime dependency), and ship the `.woff2` files under `src/WFRP.Web/public/fonts/`. Record the OFL licence text alongside them. `--font-ui` may fall back to a neutral sans if Caslon proves too fragile at small UI sizes; `--font-body` may not.
- **`Disclosure` is a real `<button>` with `aria-expanded`, never a `div` with a click handler.** This gets `Enter`/`Space` activation for free from native button semantics — do not add custom key handling to reproduce what the element already does. The trigger is the whole name, sized for touch (`EXPERIENCE.md` § disclosure). Closed is the default; nothing auto-opens; state is independent per name (a `Set<string>` of open ids, not a single boolean). An "expand all / collapse all" control appears at the head of any block with more than three disclosable names.
- **The panel is always in the DOM, never conditionally mounted/unmounted**, with its open/closed visual state driven by a CSS class synced to `aria-expanded` (not `hidden`/`display:none` toggled in JS). This is the mechanism that makes the print rule below a pure CSS override rather than a second render path — see Design Notes.
- **`print:` Tailwind variants force every disclosure panel visible and strip parchment/slab backgrounds to white, regardless of the component's `aria-expanded` state**, satisfying `EXPERIENCE.md`'s "every disclosure is forced open regardless of screen state." The stat-block black header bar becomes a 1px black rule with black-on-white text in print (`frontend.md` §Density/print). `page-break-inside: avoid` (or the modern `break-inside: avoid`) on the stat-block container, and page breaks fall **between** stat blocks, never forced one-per-page.
- **An absent characteristic renders as an en dash (`–`) and is announced as absent, not read as a hyphen or skipped** — use `<span aria-label="absent">–</span>` or equivalent, never `0`, never blank. `characteristic: number | null` in the component's props, matching AD-14's nullable-end-to-end rule; the component must not coalesce `null` to `0` anywhere in the render path. Prove this with the Skeleton (Int/WP/Fel absent) versus Zombie (`0%` BS, Int absent) fixture pair from the mockup — same numbers, same shape as `mockups/key-stat-block.html`'s legend.
- **Content from a book the caller has flagged disabled still renders**, marked inline ("from a disabled book (CODE)") — accept an optional `disabledBookCode?: string` prop per referenced entity and render the flag; never hide the content and never break the layout. The actual book-filter wiring is story 12/13's; this story only needs the component to accept and display the flag.
- **Wound/critical state is never conveyed by colour alone** — not applicable to this story's static bestiary-style stat block (no wounds bar here yet, that's the encounter combatant variant), but any state indicator this story does add (e.g. "unresolved"/"disabled book") always carries text, not colour alone.
- **Every foreground/background token pair meets WCAG AA (4.5:1) in both themes, `--gold` excepted; `--gold`'s absence from every non-`h1` rule is asserted by test.** This is `verification.md` §5's second bullet — a computed-contrast test over the actual token values, not a spot-check.
- **`WFRP.sln`-equivalent for the frontend**: `src/WFRP.Web/package.json` pins exact dependency versions (no floating `^`/`~` ranges left to drift silently against `stack.md`'s pinned React 19 / Tailwind 4.1.x / current TanStack-Query-and-Zod-when-they-land stack); Node engines field matches whatever LTS Node this repo's tooling already uses.

**Ask First:**
- Whether to wire `shadcn/ui` in this story at all. Nothing in this story's scope needs an interactive primitive shadcn provides (no dialog, no dropdown, no combobox) — the stat block and disclosure are book-specific components with almost no surviving default per `EXPERIENCE.md`'s own words ("components owned and restyled rather than adopted... almost nothing survives a default"). Default to **not** installing it in this story; flag if the human wants the copy-in scaffolding present now for later stories to build into.
- Whether the React Compiler is enabled in the Vite config. `AGENTS.md` says to confirm it's actually wired before relying on it — this story's components are small and static enough that manual memoization is unnecessary either way. Default to **not** enabling it speculatively; a later story can turn it on once there's a real profiling reason.

**Never:** a fetch call, TanStack Query, or any network dependency anywhere in this story (no API exists yet — story 13); `export.pdf`/`export.md` generation or the Playwright pipeline (story 24); the NPC Maker step-row, entry-card, or career-graph components (stories 12/17); a second stat-block implementation for print, "for now it's simpler" — print is the same component, same markup, CSS-forced open, per AD-12; a hardcoded hex/`rgb`/`hsl` anywhere outside `tokens.css`; coalescing an absent characteristic to `0` or blank; a third-party font CDN.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Notes |
|---|---|---|---|
| Closed stat block | Bandit fixture, no interaction | Compact table + bold-label lists, no panels visible | Matches mockup state 1 |
| Open one disclosure | click/`Enter` on "Concealment +10%" | That panel opens in place; content below shifts down; trigger `aria-expanded="true"` | Independent of other names |
| Open a second, different disclosure | click "Rover" while "Concealment" stays open | Both panels open simultaneously | Independent state per name — mockup state 2 |
| Expand all | click "expand all" on a block with >3 names | Every panel opens; control relabels "collapse all" | |
| Absent characteristic | `characteristic: null` (Skeleton Int/WP/Fel) | Renders `–`, `aria-label="absent"`, DOM text is literally `–` not `0` | |
| Zero characteristic | `characteristic: 0` (Zombie BS) | Renders `0%`, distinct from the `null` case | Same component, same props shape, different value |
| Disabled-book content | `disabledBookCode: "NDM"` on a skill | Renders normally plus an inline "from a disabled book (NDM)" flag | Never hidden |
| Print media | `window.matchMedia('print')` / `@media print` | Every panel visible regardless of `aria-expanded`; parchment/slab backgrounds white; header bar is a 1px rule | CSS-only, no re-render |
| Hex outside tokens.css | a component file with `background: #E9DCB7` | `npm run build` (and the standalone lint script) fails | The enforcement gate itself |
| Contrast check | every declared token pair, both themes | all ≥ 4.5:1 except `--gold` | Computed, not eyeballed |
| Gold usage check | scan compiled/source CSS for `--gold` as a `color` outside an `h1` rule | fails if found | The one deliberate floor exception, guarded |

## Code Map

**New in `src/WFRP.Web/`:**
- `package.json`, `vite.config.ts`, `tsconfig.json` — Vite + React 19 + TS scaffold, `@tailwindcss/vite` plugin.
- `src/styles/tokens.css` — every `Style.md` §1.2/§2.2–2.3 token, light + dark, structured per the Boundaries rule above.
- `src/styles/tailwind.css` (or the Vite entry CSS) — `@import "tailwindcss";` plus the `@theme { --color-*: initial; ... }` re-mapping to `tokens.css` custom properties, and font-face declarations for the two subset WOFF2 families.
- `public/fonts/` — subset `LibreCaslonText-*.woff2`, `CinzelDecorative-*.woff2`, licence text.
- `src/features/stat-block/StatBlock.tsx` — the single renderer: header bars, characteristic tables (absent-as-en-dash), and the six labelled sections (Skills/Talents/Special Rules/Armour/Armour Points/Weapons) per `Style.md` §3.2.
- `src/features/stat-block/Disclosure.tsx` — the trigger/panel pair described above.
- `src/features/stat-block/types.ts` — prop shapes mirroring `api-surface.md`'s enrichment contract (`{ slug, name, specialisation?, characteristic, mastery?, effectiveValue?, description }` for skills; damage/qualities/reload for weapons; etc.), `characteristic: number | null` throughout.
- `src/features/stat-block/__fixtures__/bandit.ts`, `skeleton-zombie.ts` — the exact numbers from `mockups/key-stat-block.html`.
- `src/features/stat-block/*.test.tsx` — the tests in Tasks below.
- `scripts/lint-tokens.mjs` — the hex/`rgb`/`hsl`-outside-`tokens.css` scanner, wired into `package.json`'s `build` and `test` scripts.
- `src/styles/contrast.ts` (or `tests/design-system/contrast.test.ts`'s own inline helper) — a WCAG relative-luminance/contrast-ratio function over the token values, no external dependency needed for a formula this small.

**Updated:** repo root — no `WFRP.sln` entry needed (frontend is a separate toolchain), but add `src/WFRP.Web/` to `.gitignore` patterns for `node_modules/`, `dist/` if not already covered.

## Tasks & Acceptance

**Execution:**
- [ ] Vite + React 19 + TS scaffold; `@tailwindcss/vite` wired; no `tailwind.config.js`
- [ ] `tokens.css` — full light + dark palette, exact structure (bare `:root`, media-guarded, explicit-toggle-guarded)
- [ ] Tailwind `@theme` re-mapping — default palette wiped, every token name reachable as a Tailwind colour utility
- [ ] Font subsetting build step + self-hosted WOFF2 + `@font-face` declarations
- [ ] `scripts/lint-tokens.mjs`, wired into `build`/`test`, with a failing-case test fixture proving it actually catches a violation
- [ ] `Disclosure.tsx` — button semantics, independent per-name state, expand-all/collapse-all
- [ ] `StatBlock.tsx` — header bars, characteristic tables with en-dash handling, six labelled sections, disabled-book flag rendering
- [ ] Print styles (`print:` Tailwind variants) — forced-open panels, white background, 1px header rule, `break-inside: avoid`
- [ ] Contrast test over every token pair, both themes, `--gold` exempted and its non-`h1` absence asserted
- [ ] Stat-block snapshot/DOM test: Bandit closed/partial/full-disclosure states; Skeleton-vs-Zombie en-dash distinction
- [ ] Accessibility test (axe-core based, e.g. `vitest-axe`) over the rendered `StatBlock` in at least one open and one closed state

**Acceptance Criteria:**
- Given the Bandit fixture rendered closed, the DOM shows the compact table and bold-label lists with no panel content visible, and every disclosure trigger has `aria-expanded="false"`.
- Given a click or `Enter`/`Space` on a disclosure trigger, its panel opens in place, its `aria-expanded` becomes `true`, and every other trigger's state is unaffected.
- Given the Skeleton fixture (`Int`/`WP`/`Fel` = `null`) and the Zombie fixture (`BS` = `0`, `Int` = `null`), the rendered DOM text distinguishes `–` from `0%` for every cell, matching `mockups/key-stat-block.html`'s legend exactly.
- Given a component file containing a raw hex/`rgb`/`hsl` value outside `tokens.css`, `npm run build` fails and names the offending file.
- Given every token pair declared in `tokens.css` in both the light and dark palette, a computed WCAG contrast test passes at ≥ 4.5:1 for every pair except one naming `--gold`, and a separate assertion confirms `--gold` is used as a `color` only inside an `h1` rule.
- Given the rendered `StatBlock` at a media width simulating print, every disclosure panel is visible regardless of its `aria-expanded` state, and the header bar renders as a 1px rule rather than a filled black bar.
- Given the rendered `StatBlock` (open and closed states), an axe-core scan reports zero violations.
- `npm run build` and `npm test` both succeed cleanly from a fresh `npm ci`.

## Design Notes

**Why the panel is always in the DOM rather than conditionally rendered.** `EXPERIENCE.md`'s accessibility floor already requires "the panel follows its trigger in the DOM so it reads in order" — but the deeper reason to keep it mounted at all times, visibility-only toggled via a CSS class, is that it turns "force every disclosure open on print" into a pure CSS override (`print:block` beating whatever screen-state class is active) instead of a second code path that re-renders the tree with every panel force-opened. One render function, one set of markup, and the print rule is "this CSS wins in this media context" rather than "this component branches on a `forPrint` prop" — which is exactly the kind of drift AD-12 exists to prevent, just at the CSS layer instead of the component layer.

**Why fonts are subset rather than shipped whole.** Both families are open licence (SIL OFL) and self-hostable, resolving `Style.md` §6's open question in favour of shipping them (decided this session, see `_bmad-output/specs/.../frontend.md` §5's "no third-party font CDN" — self-hosting was always required once fonts ship at all, the open question was only *whether* to ship them yet). Subsetting to the glyphs actually used keeps the two-family, WOFF2, self-hosted combination from costing more page weight than the parchment texture it sits on top of.

**Why `shadcn/ui` is deferred rather than scaffolded now.** `AGENTS.md` names shadcn as "base primitives... copy-in, not a black-box dependency, so they compose into the one stat-block renderer" — but that composition only matters once a story needs an actual shadcn primitive (a dialog, a combobox, a dropdown). Nothing in this story's scope is one of those; the stat block and disclosure are bespoke, book-specific components with no shadcn equivalent to restyle. Installing the scaffolding now with nothing using it is exactly the "no unrequested abstractions" pattern this project's own conventions warn against.

**Why the API enrichment shape is mirrored in `types.ts` even though nothing fetches yet.** `api-surface.md` already fixes what a stat block's `skills[]`/`weapons[]`/etc. look like once the real endpoint exists (story 13). Typing `StatBlock`'s props against that shape now — rather than an ad hoc shape convenient for today's three fixtures — means story 12/13's integration is "pass the real response in", not "reshape the component's props to match what the API actually sends."

## Verification

**Commands:**
- `npm ci && npm run build` (from `src/WFRP.Web/`) — expected: clean build, token-lint script passes, no hex/`rgb`/`hsl` outside `tokens.css`.
- `npm test` — expected: all Vitest suites pass, including the contrast test, the gold-usage-guard test, the Skeleton/Zombie snapshot test, and the axe-core scan.
- Manual: open the built app, resize to print preview / use the browser's print dialog, confirm every disclosure renders open and the stat block reads as clean black-on-white.

## Suggested Review Order

**Start here — the enforcement gates, since they're what keeps this story's guarantees from rotting**
- `scripts/lint-tokens.mjs` and its own failing-case test; the contrast test and the `--gold`-outside-`h1` guard.

**The rules detail wearing styling clothes**
- The Skeleton-vs-Zombie en-dash test — confirm `null` never becomes `0` anywhere in the render path, DOM text included.

**The interaction vocabulary the book cannot supply**
- `Disclosure.tsx` — real `<button>`, `aria-expanded`, independent per-name state, panel always mounted.

**The trick that makes print free**
- The `print:` variant CSS forcing every panel open via the always-mounted-panel pattern — confirm there is no second render path for print.

**Boundary hygiene**
- No fetch/TanStack Query anywhere in this story; `types.ts` matches `api-surface.md`'s enrichment shape; no `shadcn/ui` dependency unless the human asked for it in this pass.

**Deferred, not built here**
- Real API wiring (story 13), `export.pdf`/`export.md` and the Playwright print pipeline (story 24), NPC Maker step-row/entry-card (story 17), bestiary browse calling the real endpoint (story 12).

</frozen-after-approval>

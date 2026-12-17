# Blue buttons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ordinary `.btn` and `.icon-button` buttons change from parchment to a deep blue (#34508c) with parchment-light text.

**Architecture:** Three new colour tokens are mapped into the Tailwind theme, and the two button rules in `tailwind.css` switch to them. All other button states keep their current look.

**Tech Stack:** Tailwind CSS 4.1 (`@theme`, `@apply`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-blue-buttons-design.md`

## Global Constraints

- No hex outside `src/WFRP.Web/src/styles/tokens.css`. New values, verbatim: `--button: #34508c`, `--button-hover: #415fa4`, `--button-edge: #22355e`.
- Text on the blue uses the existing `--parchment-light`.
- WCAG AA 4.5:1 for every text pair. Axe-clean.
- Do not change `.btn-primary`, `.btn-danger`, `[aria-pressed='true']`, the disabled states, `.pill`, or the focus outline.
- Web commands, run from `src/WFRP.Web`: `npx vitest run <path>`, `npm run build`.

## Review Focus

1. Hovering an icon button: the glyph must stay readable on the blue. Today it turns `blood-dark`, which fails contrast on #34508c. Covered in Task 1, Step 3.
2. A `.btn-primary` or `.btn-danger` must not inherit the blue. Their own fill must still win, because those rules come after `.btn`. Covered by the Task 1 rule-order assertion.
3. A pressed (`aria-pressed='true'`) button must stay ink-filled. Its hover is already excluded from the hover rule. Check that the selector stays unchanged.

---

### Task 1: Blue button tokens and scheme

**Files:**
- Modify: `src/WFRP.Web/src/styles/tokens.css`: add the three tokens after `--blood-dark`.
- Modify: `src/WFRP.Web/src/styles/tailwind.css`:
  - the `@theme` colour list (lines ~16-41): add `--color-button`, `--color-button-hover` and `--color-button-edge`, each a `var(--…)`.
  - the `.btn, .icon-button` base rule (~line 365): `border-woodcut bg-parchment-mid text-ink` becomes `border-button-edge bg-button text-parchment-light`.
  - the hover rule (~line 374): `bg-parchment-shade` becomes `bg-button-hover`.
  - the icon-button hover glyph (~line 378): `text-blood-dark` becomes `text-parchment-light`.
  - the scheme comment (~line 344): one line noting the blue (2026-12-08 feedback).
- Modify: `.claude/skills/gardenofmorr-parchment-style/SKILL.md`: one line in its colour notes saying ordinary buttons are blue `--button` with parchment-light text.
- Test: `src/WFRP.Web/tests/design-system/contrast.test.ts`

- [x] **Step 1: Write the failing test.** Add two entries to `PAIRS` under the button-scheme comment:

```ts
  ['parchment-light', 'button'], // btn and icon-button (2026-12-08 blue)
  ['parchment-light', 'button-hover'], // btn and icon-button hover
```

- [x] **Step 2: Run it.** `npx vitest run tests/design-system/contrast.test.ts`. Expected: FAIL with "token --button missing".

- [x] **Step 3: Add the tokens and edit the rules** as listed under Files. Change nothing else in those rules.

- [x] **Step 4: Run the tests.**
  - `npx vitest run tests/design-system` should pass. The one exception is the base-inputs failure "gives every button state a second cue", which fails on main too and is not ours.
  - `npx vitest run src/features/encounters src/features/settings` should pass. These axe-check pages with buttons.
  - `npm run build` should be clean.

- [x] **Step 5: Commit.**

```bash
git add src/WFRP.Web/src/styles/tokens.css src/WFRP.Web/src/styles/tailwind.css src/WFRP.Web/tests/design-system/contrast.test.ts .claude/skills/gardenofmorr-parchment-style/SKILL.md
git commit -m "style(web): blue ordinary buttons (#34508c, parchment-light text)"
```

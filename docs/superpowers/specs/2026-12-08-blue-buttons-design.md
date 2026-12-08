# Blue buttons (2026-12-08)

## Intent

Feedback 2026-12-08: "make parchment coloured buttons a blue like #415fa4 with white text. give examples
to pick." Three options were shown side by side; the user picked **B — deeper blue #34508c**.

## Design

- **Tokens** (`src/WFRP.Web/src/styles/tokens.css`), mapped in `tailwind.css` `@theme` like the rest:
  - `--button: #34508c` (fill)
  - `--button-hover: #415fa4` (hover fill)
  - `--button-edge: #22355e` (border)
  - Text uses the existing `--parchment-light`; no new white token.
- **Scope:** `.btn` and `.icon-button` get the blue fill, parchment-light text and the button-edge
  border. Hover changes the fill to `--button-hover`.
- **Icon-button hover:** today the glyph turns `blood-dark` on hover. On blue that fails contrast, so
  the glyph stays parchment-light and only the fill changes. The grow/twist motion is kept.
- **Unchanged:**
  - `.btn-primary` (blood)
  - `.btn-danger` (parchment with blood text)
  - `aria-pressed` On (ink fill, tick, blood left bar)
  - disabled (dashed, slab-light)
  - `.pill`
  - the blood focus outline
  - buttons exempt from the scheme (`button-scheme.test.ts` EXEMPT)

## Approaches

- **A:** exactly #415fa4, hover darker.
- **B:** #34508c, hover #415fa4. **Picked.**
- **C:** #415fa4 on text buttons only; icon buttons stay parchment.

## Constraints

- No colour literal outside `tokens.css`.
- WCAG AA 4.5:1 for each text pair. Parchment-light on #34508c is about 7.5:1, and on #415fa4 about 5.9:1.
- Axe-clean.

## Tests

- `tests/design-system/contrast.test.ts` gains parchment-light on `--button` and on `--button-hover`.
- Run the existing button-scheme and base-inputs tests. base-inputs has one failure that predates
  this change.

## Left to the builder

- Wording of the one-line note in `.claude/skills/gardenofmorr-parchment-style/SKILL.md`.

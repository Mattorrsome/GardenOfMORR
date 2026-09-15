import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/styles/contrast';
import { getDarkTokens, getLightTokens } from './parse-tokens';

/**
 * The declared foreground/background token pairs actually used together in
 * the app's rendered surfaces (Style.md §1.4's own contrast table, plus the
 * table-cell and slab surfaces the stat-block/callout components render
 * text on). `--gold` is the one deliberate exemption (verification.md §5) —
 * it is display-only and legal solely as an h1 wordmark with a keyline
 * stroke, checked below rather than against this floor.
 */
const PAIRS: [foreground: string, background: string][] = [
  ['ink', 'parchment'],
  ['ink-muted', 'parchment'],
  ['blood', 'parchment'],
  ['terracotta', 'parchment'],
  ['table-header-fg', 'table-header-bg'],
  ['ink', 'table-cell-bg'],
  ['ink', 'slab'],
  ['gold', 'parchment'],
];

const AA_NORMAL_TEXT = 4.5;

describe.each([
  ['light', getLightTokens()] as const,
  ['dark', getDarkTokens()] as const,
])('WCAG AA contrast — %s palette', (paletteName, tokens) => {
  it.each(PAIRS)('%s on %s', (fg, bg) => {
    const fgHex = tokens[fg];
    const bgHex = tokens[bg];
    expect(fgHex, `token --${fg} missing from the ${paletteName} palette`).toBeDefined();
    expect(bgHex, `token --${bg} missing from the ${paletteName} palette`).toBeDefined();

    const ratio = contrastRatio(fgHex, bgHex);

    // --gold on parchment is the one named exemption from the floor. In the
    // light palette it measures ~1.4:1 and is genuinely display-only; the
    // dark "candlelit" palette happens to lift it above the floor too
    // (Style.md §4: "it finally works as text here"), so this only ever
    // relaxes the assertion, never disables it.
    if (fg === 'gold' && bg === 'parchment' && paletteName === 'light') {
      expect(ratio).toBeLessThan(AA_NORMAL_TEXT);
      return;
    }

    expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});

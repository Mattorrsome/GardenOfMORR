import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../src/styles/contrast';
import { getTokens, readTokensCss } from './parse-tokens';

/**
 * The declared foreground/background token pairs actually used together in
 * the app's rendered surfaces. One palette serves both OS themes (the
 * parchment scroll is an image on a dark page), so there is one set to check.
 * `--gold` is the one deliberate exemption (verification.md §5): display-only,
 * legal solely as the h1 title fill with its blood outline.
 */
const PAIRS: [foreground: string, background: string][] = [
  ['ink', 'parchment'],
  ['ink', 'parchment-light'],
  ['ink', 'parchment-mid'],
  ['ink-muted', 'parchment'],
  ['ink-muted', 'parchment-light'],
  ['ink-faint', 'parchment'],
  ['blood', 'parchment'],
  ['terracotta', 'parchment'],
  ['parchment', 'terracotta'],
  ['parchment', 'ink'],
  ['band-ink', 'band'],
  ['success-on-band', 'band'], // toast tick and border
  ['blood-on-band', 'band'], // toast warning, Error: label and border
  ['table-header-fg', 'table-header-bg'],
  ['ink', 'table-cell-bg'],
  ['ink', 'table-cell-alt'],
  ['ink', 'slab'],
  ['ink', 'slab-light'], // initiative list, active row
  ['ink', 'gold'], // initiative list, selected row
  // The button scheme (2026-11-15 look and feel).
  ['parchment', 'blood-dark'], // btn-primary; btn-danger hover
  ['parchment', 'blood'], // btn-primary hover
  ['parchment-light', 'ink-muted'], // selected pill
  ['blood-dark', 'parchment'], // btn-danger; lead-ask line
  ['parchment-light', 'button'], // btn and icon-button (2026-12-08 blue)
  ['parchment-light', 'button-hover'], // btn and icon-button hover
  ['button', 'parchment'], // text-button, add-button
  ['button', 'parchment-light'], // add-box
  ['blood', 'parchment-light'], // choice-button in dialogs
  ['ink', 'parchment-shade'], // career picker group header
  ['ink-faint', 'slab-light'], // disabled
  // Saved-list table rows (shaded alternate rows).
  ['ink-muted', 'table-cell-alt'], // Edited date
  ['terracotta', 'table-cell-alt'], // name link
];

const AA_NORMAL_TEXT = 4.5;

describe('WCAG AA contrast', () => {
  const tokens = getTokens();

  it.each(PAIRS)('%s on %s', (fg, bg) => {
    expect(tokens[fg], `token --${fg} missing`).toBeDefined();
    expect(tokens[bg], `token --${bg} missing`).toBeDefined();
    expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  it('gold stays display-only (below the floor on parchment)', () => {
    expect(contrastRatio(tokens.gold, tokens.parchment)).toBeLessThan(AA_NORMAL_TEXT);
  });

  // WCAG 1.4.11: non-text UI (checkbox/radio border and mark) needs 3:1.
  it('checkbox/radio border and mark (blood-dark) on parchment is at least 3:1', () => {
    expect(contrastRatio(tokens['blood-dark'], tokens.parchment)).toBeGreaterThanOrEqual(3);
  });

  // WCAG 1.4.11: the selected row's ink outline is the 3:1 edge its gold fill cannot give.
  it('selected-row ink outline is at least 3:1 on parchment', () => {
    expect(contrastRatio(tokens.ink, tokens.parchment)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(tokens.ink, tokens['parchment-light'])).toBeGreaterThanOrEqual(3);
  });

  it('declares the cross-pattee mask token', () => {
    expect(readTokensCss()).toMatch(/--cross-pattee:\s*url\(/);
  });
});

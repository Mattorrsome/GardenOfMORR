import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'styles', 'tailwind.css'), 'utf8');

describe('site-wide base styles (2026-11-09 feedback)', () => {
  it('styles text inputs, selects and textareas once, in the base layer', () => {
    expect(css).toContain("input:not([type='checkbox']):not([type='radio'])");
    expect(css).toMatch(/\n\s*select,?\s/);
    expect(css).toMatch(/\n\s*textarea\s*[,{]/);
  });

  it('themes the scrollbars', () => {
    expect(css).toContain('scrollbar-color');
    expect(css).toContain('::-webkit-scrollbar-thumb');
  });

  // WCAG 1.4.1: a button's state is never colour alone (2026-11-15 button scheme).
  it('gives every button state a second cue: inverted selected pill, ticked On button, dashed disabled', () => {
    // The chosen pill inverts (dark fill, light text) instead of the old text stroke (user's call
    // 2026-12-02; ink-muted fill per 2026-12-09 feedback). Never font-weight: a bolder font widens the pill and nudges its neighbours.
    expect(css).toMatch(/\.pill\[aria-checked='true'\]\s*\{[^}]*bg-ink-muted text-parchment-light/);
    expect(css).not.toMatch(/\.pill\[aria-checked='true'\]\s*\{[^}]*font-bold/);
    // Forced colours drop both fills, leaving only a hairline stroke: the chosen pill takes the
    // system Highlight instead (final review 2026-11-17).
    expect(css).toMatch(/@media \(forced-colors: active\)\s*\{[^@]*\.pill\[aria-checked='true'\]\s*\{[^}]*background:\s*Highlight/);
    expect(css).toMatch(/\.btn\[aria-pressed='true'\]::before\s*\{[^}]*content:\s*'\\2713'/);
    expect(css).toMatch(/\.icon-button\[aria-disabled='true'\]\s*\{[^}]*border-dashed/);
  });

  it('glyph buttons: bare, 24px target, red remove, faded when unusable', () => {
    expect(css).toMatch(/\.step-button,\s*\.remove-button,\s*\.add-button\s*\{[^}]*min-h-6[^}]*min-w-6/);
    expect(css).toMatch(/\.step-button:focus-visible,\s*\.remove-button:focus-visible\s*\{[^}]*outline/);
    expect(css).toMatch(/\.remove-button\s*\{[^}]*text-blood\b/);
    expect(css).toMatch(/\.remove-button:not\(\[aria-disabled='true'\]\):hover\s*\{[^}]*text-blood-dark/);
    expect(css).toMatch(/\.step-button\[aria-disabled='true'\],\s*\.remove-button\[aria-disabled='true'\]\s*\{[^}]*opacity-50[^}]*cursor-not-allowed/);
  });

  it('keeps scrollbars thin (2026-11-12 feedback): 6px in Chromium, which ignores ::-webkit-scrollbar once scrollbar-width is set', () => {
    expect(css).toMatch(/::-webkit-scrollbar\s*\{\s*width:\s*6px;\s*height:\s*6px;/);
    expect(css).toMatch(/@supports not selector\(::-webkit-scrollbar\)\s*\{[^}]*scrollbar-width:\s*thin/);
  });
});

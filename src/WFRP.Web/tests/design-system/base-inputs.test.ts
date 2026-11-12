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

  it('keeps scrollbars thin (2026-11-12 feedback): 6px in Chromium, which ignores ::-webkit-scrollbar once scrollbar-width is set', () => {
    expect(css).toMatch(/::-webkit-scrollbar\s*\{\s*width:\s*6px;\s*height:\s*6px;/);
    expect(css).toMatch(/@supports not selector\(::-webkit-scrollbar\)\s*\{[^}]*scrollbar-width:\s*thin/);
  });
});

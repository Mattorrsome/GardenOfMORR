import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const css = readFileSync(join(srcRoot, 'styles', 'tailwind.css'), 'utf8').replace(/\r\n/g, '\n'); // CRLF checkouts (core.autocrlf)

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} rule`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}
function collect(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collect(full, out);
    else if (full.endsWith('.tsx') && !full.includes('.test.')) out.push(full);
  }
  return out;
}

describe('control size: 44px by default, compact with a fine pointer', () => {
  it('.btn and .icon-button', () => {
    const b = block('.btn,\n  .icon-button');
    expect(b).toContain('min-h-11');
    expect(b).toContain('pointer-fine:min-h-8');
  });
  it('.icon-button width', () => {
    expect(css).toMatch(/\.icon-button \{\s*@apply min-w-11 pointer-fine:min-w-8/);
  });
  it('.pill', () => {
    const b = block('.pill');
    expect(b).toContain('min-h-11');
    expect(b).toContain('pointer-fine:min-h-7');
  });
  it('base field rule: 44px by default, 32px with a fine pointer', () => {
    expect(block("input:not([type='checkbox']):not([type='radio']),\nselect,\ntextarea")).toContain('min-height: 2.75rem');
    expect(css).toMatch(/@media \(pointer: fine\) \{\s*input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\),\s*select,\s*textarea \{\s*min-height: 2rem;/);
  });
  it('site menu button follows the same rule', () => {
    expect(readFileSync(join(srcRoot, 'features', 'shared', 'SiteHeader.tsx'), 'utf8')).toContain('min-w-11 pointer-fine:min-w-8');
  });
  it('.corner-close is 44px, 32px fine', () => {
    const b = block('.corner-close');
    expect(b).toContain('size-11');
    expect(b).toContain('pointer-fine:size-8');
  });
  it('control-h utility', () => {
    const b = block('@utility control-h');
    expect(b).toContain('min-h-11');
    expect(b).toContain('pointer-fine:min-h-8');
  });
  it('no component styles a control with a bare min-h-11', () => {
    const bad = collect(join(srcRoot, 'features')).filter((f) => /\bmin-h-11\b/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});

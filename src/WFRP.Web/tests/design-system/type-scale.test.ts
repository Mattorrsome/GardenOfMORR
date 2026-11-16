import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readTokensCss } from './parse-tokens';

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const css = readTokensCss();
const read = (rel: string) => readFileSync(join(srcRoot, rel), 'utf8');

/** Headings about a quarter smaller (2026-11-15 feedback, option B); the stat block (so print,
 * PDF and PNG) and the site header keep today's size via `--fs-label`. */
describe('type scale', () => {
  it('heading scale is the 2026-11-15 one', () => {
    expect(css).toMatch(/--fs-display:\s*clamp\(1\.3rem,\s*4\.5vw,\s*3rem\)/);
    expect(css).toMatch(/--fs-h2:\s*clamp\(1\.2rem,\s*0\.9rem \+ 0\.9vw,\s*1\.55rem\)/);
    expect(css).toMatch(/--fs-h3:\s*1\.1rem/);
    expect(css).toMatch(/--fs-label:\s*1\.3rem/);
  });

  it('the stat block and the site header keep their size', () => {
    expect(read('features/stat-block/StatBlock.tsx')).not.toMatch(/--fs-h3/);
    expect(read('features/shared/SiteHeader.tsx')).not.toMatch(/--fs-h3/);
  });
});

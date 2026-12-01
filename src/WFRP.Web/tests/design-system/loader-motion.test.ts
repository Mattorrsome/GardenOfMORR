import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'styles', 'tailwind.css'), 'utf8');

describe('loader motion', () => {
  it('spins the Chaos star about its own centre', () => {
    expect(css).toMatch(/\.chaos-star-spin\s*\{[^}]*animation:[^;}]*chaos-star-spin[^;}]*linear infinite/);
    expect(css).toMatch(/\.chaos-star-spin\s*\{[^}]*transform-box:\s*fill-box/);
    expect(css).toMatch(/\.chaos-star-spin\s*\{[^}]*transform-origin:\s*center/);
    expect(css).toMatch(/@keyframes chaos-star-spin\s*\{[^]*rotate\(360deg\)/);
  });

  it('stops spinning under reduced motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.chaos-star-spin\s*\{\s*animation:\s*none/);
  });

  it('has no hourglass rules left', () => {
    expect(css).not.toContain('hourglass');
  });
});

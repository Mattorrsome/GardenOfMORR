import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(testDir, '..', '..', 'src');

function collectFiles(dir: string, extensions: string[], out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectFiles(full, extensions, out);
    } else if (extensions.some((ext) => full.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

/**
 * `--gold` is ~1.4:1 on parchment (see contrast.test.ts) — legal solely as
 * the h1 display wordmark with a dark stroke, never as a general text
 * colour (Style.md §1.3/§3.4, verification.md §5). This is the guard for
 * the one place the AA floor is deliberately broken.
 */
describe('gold usage guard', () => {
  it('is used as a `color` only inside an h1 rule', () => {
    const offenders: string[] = [];

    for (const file of collectFiles(srcRoot, ['.css'])) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); // comments aren't selectors
      const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
      let match: RegExpExecArray | null;
      while ((match = ruleRegex.exec(css))) {
        const [, selector, body] = match;
        if (!/color\s*:\s*var\(\s*--gold\s*\)/.test(body)) continue;
        const selectors = selector.split(',').map((s) => s.trim());
        const allH1 = selectors.every((s) => /^h1(\b|[:\s])/.test(s) || s === 'h1');
        if (!allH1) {
          offenders.push(`${file}: selector "${selector.trim()}" sets color: var(--gold)`);
        }
      }
    }

    for (const file of collectFiles(srcRoot, ['.tsx', '.ts'])) {
      const text = readFileSync(file, 'utf8');
      if (/\btext-gold\b/.test(text) || /text-\[[^\]]*--gold[^\]]*\]/.test(text)) {
        offenders.push(`${file}: uses gold as a text-colour utility outside the h1 rule`);
      }
    }

    expect(offenders).toEqual([]);
  });
});

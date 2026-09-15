import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanForTokenViolations } from '../../scripts/lint-tokens.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(testDir, '..', '..');

describe('lint-tokens', () => {
  it('catches a hex/rgb() literal outside tokens.css — the failing-case fixture', () => {
    const fixtureRoot = join(projectRoot, 'tests', 'fixtures', 'token-violation');
    const violations = scanForTokenViolations(fixtureRoot, { allowedRelativePath: 'nowhere.css' });

    expect(violations.length).toBeGreaterThanOrEqual(2);
    expect(violations.some((v) => v.match.startsWith('#'))).toBe(true);
    expect(violations.some((v) => v.match.startsWith('rgb('))).toBe(true);
  });

  it('the enforced gate (src/) is clean outside tokens.css', () => {
    const srcRoot = join(projectRoot, 'src');
    const violations = scanForTokenViolations(srcRoot, { allowedRelativePath: join('styles', 'tokens.css') });

    expect(violations).toEqual([]);
  });

  it('does not flag tokens.css itself', () => {
    const srcRoot = join(projectRoot, 'src');
    const allowedRelativePath = join('styles', 'tokens.css');
    const violations = scanForTokenViolations(srcRoot, { allowedRelativePath });

    expect(violations.some((v) => v.file.split(/[\\/]/).join('/') === allowedRelativePath.split(/[\\/]/).join('/'))).toBe(false);
  });
});

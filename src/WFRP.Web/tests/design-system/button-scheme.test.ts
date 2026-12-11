import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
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

/** A scheme class written in the button's own class string (tailwind.css `@layer components`). */
const SCHEME = /["'`\s](btn|icon-button|pill|step-button|remove-button)["'`\s]/;
/** A caret disclosure: the trigger holds a `.caret` glyph. */
const CARET = /className="caret/;
/** Buttons that are deliberately not scheme buttons: a whole card is the target, or it is the
 * site header's own menu (2026-11-15 look-and-feel spec, "Calls made" 1). */
const EXEMPT: Record<string, number> = {
  'features/npc-maker/NpcMakerStart.tsx': 2, // entry card, stat-block card title
  'features/shared/SiteHeader.tsx': 2, // menu toggle, sign-out menu item
  'features/careers/CareerPicker.tsx': 1, // the picker dialog's round corner Close (2026-12-07 feedback)
};

/**
 * One button look site-wide (2026-11-15 feedback: "some buttons look like buttons, others like
 * links"). Every `<button>` in `src/` must carry a scheme class, be a pill, or be a caret
 * disclosure. A class kept in a constant (`className={btn}`) does not count, on purpose: the
 * scheme lives in the stylesheet, not in per-file strings.
 */
describe('button scheme guard', () => {
  it('every <button> is a scheme button, a pill or a caret disclosure', () => {
    const problems: string[] = [];
    for (const file of collectFiles(srcRoot, ['.tsx']).filter((f) => !f.endsWith('.test.tsx'))) {
      const rel = relative(srcRoot, file).replaceAll('\\', '/');
      // Comments mention "<button>" in prose; strip them so they don't open a match.
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      const blocks = source.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
      const strays = blocks.filter((b) => !SCHEME.test(b) && !CARET.test(b));
      const allowed = EXEMPT[rel] ?? 0;
      if (strays.length !== allowed) {
        problems.push(`${rel}: ${strays.length} unstyled button(s), ${allowed} allowed\n${strays.map((b) => `    ${b.split('\n')[0].trim()}`).join('\n')}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

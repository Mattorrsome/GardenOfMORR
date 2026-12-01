import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const feat = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'features');

describe('builders scroll once, with the page', () => {
  for (const file of ['character-builder/CharacterBuilder.tsx', 'npc-maker/NpcMakerBuilder.tsx']) {
    it(`${file} has no inner scroll box`, () => {
      const text = readFileSync(join(feat, file), 'utf8');
      expect(text).not.toContain('max-h-[80vh]');
      expect(text).not.toContain('overflow-y-auto');
    });
  }
});

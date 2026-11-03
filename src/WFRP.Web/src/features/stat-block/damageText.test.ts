import { expect, it } from 'vitest';
import { damageText } from './damageText';

it.each([
  [3, 'SB', '1d10+3'],
  [0, 'SB-4', '1d10'],
  [-2, 'SB-4', '1d10-2'],
  [null, 'SB', '1d10+SB'],
] as const)('damageText(%s, %s) = %s', (damage, formula, expected) => {
  expect(damageText(damage, formula)).toBe(expected);
});

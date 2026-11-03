import { expect, it } from 'vitest';
import type { StatBlockDetail } from '../../lib/schemas';
import { toStatBlockData } from './StatBlockAdapter';

it('natural weapon reads as its own plain name with the creature\'s damage', () => {
  const data = toStatBlockData({
    weapons: [
      {
        groupIndex: 0, slug: 'horns', name: 'Horns', class: 'Melee', damageFormula: 'SB-1', damage: -1, specialRule: null,
        range: null, reload: null, twoHanded: false, quantity: null, note: null, qualities: [], displayName: 'Horns',
      },
    ],
    characteristics: {}, skills: [], talents: [], armour: [], trappings: [], specialRules: [], lores: [], spells: [],
  } as unknown as StatBlockDetail);

  expect(data.weapons[0]).toMatchObject({ name: 'Horns', damage: -1, damageFormula: 'SB-1' });
  expect(data.weapons[0].description).toBeUndefined();
});

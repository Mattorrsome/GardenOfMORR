import type { CharacterStatBlock } from '../../../lib/schemas';

/** The `/statblock` wire shape for a caster: two spells, an insanity with a source, both arms lost, two trappings, money. */
export function casterStatBlock(overrides: Partial<CharacterStatBlock> = {}): CharacterStatBlock {
  return {
    id: 'char-1',
    name: 'Grethe Vogel',
    characteristics: {
      ws: 41, bs: 28, s: 30, t: 34, ag: 38, int: 29, wp: 31, fel: 27,
      a: 1, w: 14, sb: 3, tb: 3, m: 4, mag: 1, ip: 0, fp: 2,
    },
    skills: [
      {
        slug: 'concealment', name: 'Concealment', specialisation: null, characteristic: 'Ag', mastery: 10,
        effectiveValue: 48, description: 'Hide yourself or an object.', disabledBookCode: null, bonus: 10,
      },
    ],
    talents: [
      { slug: 'rover', name: 'Rover', times: 2, description: 'At home in the wild.', disabledBookCode: null, lines: [] },
      { slug: 'focussed-strike', name: 'Focussed Strike', times: 1, description: 'Aimed strikes.', disabledBookCode: 'NDM', lines: [] },
    ],
    weapons: [
      {
        slug: 'buckler', name: 'Buckler', class: 'Melee', damageFormula: 'SB-4', damage: -1, specialRule: null, range: null, reload: null,
        twoHanded: false, craftsmanship: 'Best', equipped: true, disabledBookCode: null,
        qualities: [{ slug: 'defensive', name: 'Defensive', description: 'Parries well.', book: 'WFRPCore' }],
      },
    ],
    armour: [
      {
        slug: 'leather-jack', name: 'Leather Jack', type: 'Light', locationsCovered: 'Body, Arms',
        armourPoints: 1, craftsmanship: 'Common', disabledBookCode: null,
      },
    ],
    spells: [
      {
        slug: 'magic-dart', name: 'Magic Dart', castingNumber: 6, castingTime: 'Half action', range: null,
        target: null, duration: null, ingredient: 'A small dart', ingredientBonus: 1,
        description: 'Throw a dart of magical force.', disabledBookCode: null,
      },
      {
        slug: 'sleep', name: 'Sleep', castingNumber: 6, castingTime: 'Half action', range: null,
        target: null, duration: null, ingredient: null, ingredientBonus: null,
        description: 'Touch an opponent to slumber.', disabledBookCode: null,
      },
    ],
    trappings: [
      { slug: 'rags', name: 'Rags', quantity: 2, disabledBookCode: null },
      { slug: 'rope', name: 'Rope', quantity: 1, disabledBookCode: null },
    ],
    money: { gc: 3, s: 5, p: 0 },
    insanities: [
      {
        slug: 'the-beast-within', name: 'The Beast Within', description: 'Incapable of guilt.',
        gainedFrom: 'Saw the Ruinous Powers', disabledBookCode: null,
      },
    ],
    injuries: [
      {
        slug: 'lost-arm', name: 'Lost Arm', description: 'Cannot wield two-handed weapons.',
        location: 'Arm', disabledBookCode: null,
      },
      {
        slug: 'lost-arm', name: 'Lost Arm', description: 'Cannot wield two-handed weapons.',
        location: 'Arm', disabledBookCode: null,
      },
    ],
    specialRules: [],
    lores: [],
    ...overrides,
  };
}

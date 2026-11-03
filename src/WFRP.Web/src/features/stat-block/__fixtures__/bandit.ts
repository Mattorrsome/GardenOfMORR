import type { StatBlockData } from '../types';

/** Numbers and copy lifted verbatim from mockups/key-stat-block.html, card 1/2/3. */
export const bandit: StatBlockData = {
  slug: 'bandit',
  name: 'Bandit',
  mainProfile: { ws: 33, bs: 33, s: 31, t: 32, ag: 33, int: 30, wp: 29, fel: 28 },
  secondaryProfile: { a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0 },
  skills: [
    {
      slug: 'skill:concealment',
      name: 'Concealment',
      specialisation: '+10%',
      characteristic: 'Agility',
      mastery: 'Basic',
      effectiveValue: 43,
      description: "Hide from view. Opposed by the observer's Perception test.",
    },
    {
      slug: 'skill:perception',
      name: 'Perception',
      characteristic: 'Intelligence',
      mastery: 'Basic',
      effectiveValue: 30,
      description: 'Notice details, spot ambushes, find what is out of place.',
    },
    {
      slug: 'skill:silent-move',
      name: 'Silent Move',
      specialisation: '+10%',
      characteristic: 'Agility',
      mastery: 'Basic',
      effectiveValue: 43,
      description: 'Move without being heard. Opposed by Perception.',
    },
  ],
  talents: [
    {
      slug: 'talent:rover',
      name: 'Rover',
      description:
        '+10% to Concealment and Silent Move tests when outdoors and not within a city.',
    },
  ],
  specialRules: [],
  armour: [
    {
      slug: 'armour:leather-jack',
      name: 'Leather jack',
    },
  ],
  weapons: [
    {
      slug: 'weapon:hand-weapon',
      name: 'Hand Weapon',
      damage: 3,
      damageFormula: 'SB',
      description: 'Damage SB = 3',
    },
    {
      slug: 'weapon:bow',
      name: 'Bow',
      damage: 3,
      damageFormula: 'SB',
      range: '24/48',
      reload: 'Half Action',
      description: 'Damage SB = 3 · Range 24/48 · Reload half action',
    },
  ],
};

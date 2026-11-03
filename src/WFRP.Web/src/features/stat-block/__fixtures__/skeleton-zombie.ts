import type { StatBlockData } from '../types';

/**
 * The en-dash-versus-zero pair, verbatim from mockups/key-stat-block.html's
 * legend. Skeleton: Int/WP/Fel absent (null) — cannot ever test. Zombie: BS
 * is a genuine zero — always fails, but can be asked to test. Same shape,
 * different value; the renderer must never coalesce one into the other.
 */
export const skeleton: StatBlockData = {
  slug: 'skeleton',
  name: 'Skeleton',
  mainProfile: { ws: 25, bs: 0, s: 30, t: 30, ag: 20, int: null, wp: null, fel: null },
  secondaryProfile: { a: 1, w: 10, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0 },
  skills: [],
  talents: [],
  specialRules: [
    {
      slug: 'rule:mindless',
      name: 'Mindless',
      description: 'Cannot use Int, WP or Fel based skills. Immune to Fear and Terror caused by other Undead.',
    },
  ],
  armour: [],
  weapons: [
    {
      slug: 'weapon:hand-weapon',
      name: 'Hand Weapon',
      damage: 3,
      damageFormula: 'SB',
      description: 'Damage SB = 3',
    },
  ],
};

export const zombie: StatBlockData = {
  slug: 'zombie',
  name: 'Zombie',
  mainProfile: { ws: 25, bs: 0, s: 30, t: 35, ag: 15, int: null, wp: 10, fel: 10 },
  secondaryProfile: { a: 1, w: 15, sb: 3, tb: 3, m: 3, mag: 0, ip: 0, fp: 0 },
  skills: [],
  talents: [],
  specialRules: [
    {
      slug: 'rule:mindless',
      name: 'Mindless',
      description: 'Cannot use Int based skills. Immune to Fear and Terror caused by other Undead.',
    },
    {
      slug: 'rule:shambling',
      name: 'Shambling',
      description: 'Always strikes last in combat, regardless of Agility or surprise.',
    },
  ],
  armour: [],
  weapons: [
    {
      slug: 'weapon:hand-weapon',
      name: 'Hand Weapon',
      damage: 3,
      damageFormula: 'SB',
      description: 'Damage SB = 3',
    },
  ],
};

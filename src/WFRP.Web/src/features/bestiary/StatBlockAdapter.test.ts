import { describe, expect, it } from 'vitest';
import type { StatBlockDetail } from '../../lib/schemas';
import { toStatBlockData } from './StatBlockAdapter';

const zeroCharacteristics = {
  ws: null, bs: null, s: null, t: null, ag: null, int: null, wp: null, fel: null,
  a: null, w: null, sb: null, tb: null, m: null, mag: null, ip: null, fp: null,
};

/** A minimal, fully-populated `StatBlockDetail` — tests override just the field(s) under test. */
function buildDetail(overrides: Partial<StatBlockDetail> = {}): StatBlockDetail {
  return {
    slug: 'test-creature',
    name: 'Test Creature',
    kind: 'Human',
    description: null,
    faction: null,
    race: null,
    career: null,
    slaughterMarginPrinted: null,
    hitLocationTableCode: 'standard',
    book: 'WFRPCore',
    characteristics: zeroCharacteristics,
    skills: [],
    talents: [],
    weapons: [],
    armour: [],
    trappings: [],
    specialRules: [],
    lores: [],
    spells: [],
    ...overrides,
  };
}

describe('toStatBlockData — skills', () => {
  it('formats mastery as a +N% bonus', () => {
    const data = toStatBlockData(
      buildDetail({
        skills: [
          {
            groupIndex: 0, slug: 'concealment', name: 'Concealment', specialisation: null,
            characteristic: 'Agility', mastery: 20, effectiveValue: 50, description: 'Hide.', bonus: 20,
          },
        ],
      }),
    );

    expect(data.skills[0].mastery).toBe('+20%');
  });

  it('formats a mastery of 0 the same way, rather than omitting it', () => {
    const data = toStatBlockData(
      buildDetail({
        skills: [
          {
            groupIndex: 0, slug: 'perception', name: 'Perception', specialisation: null,
            characteristic: 'Intelligence', mastery: 0, effectiveValue: 30, description: 'Notice.', bonus: 0,
          },
        ],
      }),
    );

    expect(data.skills[0].mastery).toBe('+0%');
  });
});

describe('toStatBlockData — weapons', () => {
  it('names a weapon by the server\'s displayName, and leaves it plain when it has no qualities', () => {
    const data = toStatBlockData(
      buildDetail({
        weapons: [
          {
            groupIndex: 0, slug: 'hand-weapon', name: 'Hand Weapon (sword etc.)', class: 'Melee', damageFormula: 'SB', damage: 3, specialRule: null,
            range: null, reload: null, twoHanded: false, quantity: null, note: 'Sword', qualities: [], displayName: 'Hand Weapon (Sword)',
          },
        ],
      }),
    );

    expect(data.weapons[0].name).toBe('Hand Weapon (Sword)');
    expect(data.weapons[0].description).toBeUndefined();
  });

  it('carries qualities for the renderer to list, not folded into the description', () => {
    const data = toStatBlockData(
      buildDetail({
        weapons: [
          {
            groupIndex: 0, slug: 'sword', name: 'Sword', class: 'Melee', damageFormula: 'SB+2', damage: 3, specialRule: null,
            range: null, reload: null, twoHanded: false, quantity: 1, note: null, displayName: 'Sword',
            qualities: [{ slug: 'fast', name: 'Fast', description: 'Strikes first.', book: 'WFRPCore' }],
          },
        ],
      }),
    );

    expect(data.weapons[0].description).toBeUndefined();
    expect(data.weapons[0].qualities).toEqual([{ name: 'Fast', description: 'Strikes first.' }]);
  });

  it('omits the description entirely when there is no note and no qualities', () => {
    const data = toStatBlockData(
      buildDetail({
        weapons: [
          {
            groupIndex: 0, slug: 'club', name: 'Club', class: 'Melee', damageFormula: 'SB', damage: 3, specialRule: null,
            range: null, reload: null, twoHanded: false, quantity: 1, note: null, qualities: [], displayName: 'Club',
          },
        ],
      }),
    );

    expect(data.weapons[0].description).toBeUndefined();
  });

  it('joins multiple qualities in order, the note naming the weapon rather than describing it', () => {
    const data = toStatBlockData(
      buildDetail({
        weapons: [
          {
            groupIndex: 0, slug: 'axe', name: 'Axe', class: 'Melee', damageFormula: 'SB+3', damage: 3, specialRule: null,
            range: null, reload: null, twoHanded: true, quantity: 1, note: 'Heavy.', displayName: 'Axe (Heavy.)',
            qualities: [
              { slug: 'impact', name: 'Impact', description: 'Stuns.', book: 'WFRPCore' },
              { slug: 'slow', name: 'Slow', description: 'Acts last.', book: 'WFRPCore' },
            ],
          },
        ],
      }),
    );

    expect(data.weapons[0].name).toBe('Axe (Heavy.)');
    expect(data.weapons[0].description).toBeUndefined();
    expect(data.weapons[0].qualities!.map((q) => q.name)).toEqual(['Impact', 'Slow']);
  });
});

describe('toStatBlockData — special rules', () => {
  it('maps a special rule\'s `text` to the renderer\'s `description`', () => {
    const data = toStatBlockData(
      buildDetail({
        specialRules: [{ slug: 'mindless', name: 'Mindless', text: 'Cannot use Int-based skills.', lines: [], hasTestBonuses: false }],
      }),
    );

    expect(data.specialRules[0]).toEqual({
      slug: 'mindless',
      name: 'Mindless',
      description: 'Cannot use Int-based skills.',
      lines: [],
      allBonusesApplied: false,
    });
  });

  it('a rule whose bonuses all folded into skills (bonuses, no lines) is allBonusesApplied', () => {
    const data = toStatBlockData(
      buildDetail({
        specialRules: [{ slug: 'silent', name: 'Silent', text: '+20% Silent Move.', lines: [], hasTestBonuses: true }],
      }),
    );

    expect(data.specialRules[0].allBonusesApplied).toBe(true);
  });

  it('a rule with a surfaced line is not allBonusesApplied', () => {
    const line = { skill: null, characteristic: 'WS', halved: false, bonus: 5, total: 30, condition: 'vs Dwarfs' };
    const data = toStatBlockData(
      buildDetail({
        specialRules: [{ slug: 'night-goblins', name: 'Night Goblins', text: '+5 WS vs Dwarfs.', lines: [line], hasTestBonuses: true }],
      }),
    );

    expect(data.specialRules[0].allBonusesApplied).toBe(false);
  });
});

describe('toStatBlockData — compact card fields', () => {
  it('carries the server-built identity and maps trappings (text, quantity defaulting to 1)', () => {
    const data = toStatBlockData(
      buildDetail({
        identity: 'Human, Watchman',
        trappings: [{ text: 'Lantern', trapping: null, quantity: null }, { text: 'Rations', trapping: null, quantity: 3 }],
      }),
    );

    expect(data.identity).toBe('Human, Watchman');
    expect(data.trappings?.map((t) => [t.name, t.quantity])).toEqual([['Lantern', 1], ['Rations', 3]]);
    expect(new Set(data.trappings?.map((t) => t.slug)).size).toBe(2);
  });

  it('identity is absent when the server sent none', () => {
    expect(toStatBlockData(buildDetail()).identity).toBeUndefined();
  });
});

describe('toStatBlockData — lores and spells (story 30b)', () => {
  const spell = (slug: string, name: string, lore: string) => ({
    slug, name, lore, castingNumber: 5, castingTime: 'Half action', range: '24 yards', target: null,
    duration: null, ingredient: null, ingredientBonus: null, description: `${name} text.`,
  });

  it('flattens the single spells, then each lore\'s spells, into one row per spell led by its lore name', () => {
    const data = toStatBlockData(
      buildDetail({
        lores: [
          {
            slug: 'the-lore-of-necromancy', name: 'The Lore of Necromancy',
            spells: [spell('hand-of-dust', 'Hand of Dust', 'The Lore of Necromancy'), spell('death-dealer', 'Death Dealer', 'The Lore of Necromancy')],
          },
          { slug: 'wfrpcore:petty-magic-arcane', name: 'Petty Magic (Arcane)', spells: [spell('sleep', 'Sleep', 'Petty Magic (Arcane)')] },
        ],
        spells: [spell('dispel', 'Dispel', 'Lesser Magic')],
      }),
    );

    expect(data.spells?.map((s) => s.name)).toEqual(['Dispel', 'Hand of Dust', 'Death Dealer', 'Sleep']);
    expect(data.spells?.[1]).toEqual({
      slug: 'hand-of-dust',
      name: 'Hand of Dust',
      description: 'Hand of Dust text.',
      details: 'The Lore of Necromancy · CN 5 · Casting time Half action · Range 24 yards',
      castingNumber: 5,
    });
    expect(data.spells?.[0].details?.startsWith('Lesser Magic · ')).toBe(true);
  });

  it('gives a non-caster an empty spell list', () => {
    expect(toStatBlockData(buildDetail()).spells).toEqual([]);
  });
});

describe('toStatBlockData — characteristics (AD-14 en-dash/null preservation)', () => {
  it('passes a null characteristic through as null, never coalescing to 0 or a default', () => {
    const data = toStatBlockData(
      buildDetail({ characteristics: { ...zeroCharacteristics, ws: 25, bs: 0, int: null } }),
    );

    expect(data.mainProfile.ws).toBe(25);
    expect(data.mainProfile.bs).toBe(0); // genuine zero, not absent
    expect(data.mainProfile.int).toBeNull(); // absent, not zero
  });
});

describe('toStatBlockData — armour points', () => {
  it('sums AP across every armour row per location', () => {
    const data = toStatBlockData(
      buildDetail({
        armour: [
          { armourText: 'Leather Jack', apHead: 0, apArms: 1, apBody: 1, apLegs: 0 },
          { armourText: 'Leather Skullcap', apHead: 1, apArms: 0, apBody: 0, apLegs: 0 },
        ],
      }),
    );

    expect(data.armourPoints).toBe('Head 1 · Arms 1 · Body 1 · Legs 0');
  });

  it('omits armourPoints entirely when the creature has no armour rows', () => {
    const data = toStatBlockData(buildDetail());
    expect(data.armourPoints).toBeUndefined();
  });
});

describe('toStatBlockData — slaughter margin', () => {
  it('maps the printed slaughter margin', () => {
    expect(toStatBlockData(buildDetail({ slaughterMarginPrinted: 'Challenging' })).slaughterMargin).toBe('Challenging');
    expect(toStatBlockData(buildDetail({})).slaughterMargin).toBeUndefined();
  });
});

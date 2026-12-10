import { describe, expect, it } from 'vitest';
import { characterStatBlockToData } from '../../src/features/character-builder/characterStatBlockAdapter';
import { casterStatBlock } from '../../src/features/stat-block/__fixtures__/characterStatBlock';

describe('characterStatBlockToData', () => {
  it('passes the server-derived profile through untouched (no client arithmetic)', () => {
    const data = characterStatBlockToData(casterStatBlock());

    expect(data.mainProfile.ws).toBe(41);
    expect(data.mainProfile.ag).toBe(38);
    expect(data.secondaryProfile.sb).toBe(3);
    expect(data.skills[0]).toMatchObject({ slug: 'concealment', mastery: '+10%', effectiveValue: 48, characteristic: 'Ag' });
  });

  it('keeps a characteristic the character does not possess null, and its skill value absent, never 0', () => {
    const base = casterStatBlock();
    const data = characterStatBlockToData({
      ...base,
      characteristics: { ...base.characteristics, int: null, mag: null },
      skills: [{ ...base.skills[0], effectiveValue: null, mastery: 0 }],
    });

    expect(data.mainProfile.int).toBeNull();
    expect(data.secondaryProfile.mag).toBeNull();
    expect(data.skills[0].effectiveValue).toBeUndefined();
    expect(data.skills[0].mastery).toBeUndefined();
  });

  it('carries descriptions, talent counts and the disabled-book flag', () => {
    const data = characterStatBlockToData(casterStatBlock());

    expect(data.talents[0]).toMatchObject({ name: 'Rover ×2', description: 'At home in the wild.' });
    expect(data.talents[1]).toMatchObject({ slug: 'focussed-strike', disabledBookCode: 'NDM' });
    expect(data.talents[0].disabledBookCode).toBeUndefined();
  });

  it('maps weapons with qualities and craftsmanship, and armour with a composed description', () => {
    const data = characterStatBlockToData(casterStatBlock());

    expect(data.weapons[0]).toMatchObject({
      name: 'Buckler (Best)', damage: -1, damageFormula: 'SB-4',
    });
    // Qualities are listed by the renderer, not also folded into the description (shown twice otherwise).
    expect(data.weapons[0].description).toBeUndefined();
    expect(data.weapons[0].qualities).toEqual([{ name: 'Defensive', description: 'Parries well.' }]);
    expect(data.armour[0].description).toBe('Light. Covers Body, Arms. Armour Points 1');
  });

  it('maps the four saved-character sections', () => {
    const data = characterStatBlockToData(casterStatBlock());

    expect(data.spells).toHaveLength(2);
    expect(data.spells![0].details).toBe('CN 6 · Casting time Half action · Ingredient A small dart (+1)');
    expect(data.insanities![0]).toMatchObject({ name: 'The Beast Within', details: 'Gained from: Saw the Ruinous Powers' });
    expect(data.trappings).toEqual([
      { slug: 'rags', name: 'Rags', quantity: 2 },
      { slug: 'rope', name: 'Rope', quantity: 1 },
    ]);
    expect(data.money).toEqual({ gc: 3, s: 5, p: 0 });
  });

  it('maps injuries with the location as details, giving a repeated injury (both arms) its own id', () => {
    const data = characterStatBlockToData(casterStatBlock());

    expect(data.injuries).toEqual([
      { slug: 'lost-arm', name: 'Lost Arm', description: 'Cannot wield two-handed weapons.', details: 'Location: Arm' },
      { slug: 'lost-arm-2', name: 'Lost Arm', description: 'Cannot wield two-handed weapons.', details: 'Location: Arm' },
    ]);
  });

  it('gives every row a unique id even when a slug repeats (two specialisations, two identical daggers)', () => {
    const base = casterStatBlock();
    const data = characterStatBlockToData({
      ...base,
      skills: [
        { ...base.skills[0], slug: 'academic-knowledge', specialisation: 'History' },
        { ...base.skills[0], slug: 'academic-knowledge', specialisation: 'Law' },
      ],
    });

    expect(data.skills.map((s) => s.slug)).toEqual(['academic-knowledge', 'academic-knowledge-2']);
  });

  it('shows a bestiary entry\'s special rules, and its lores\' spells with the lore name', () => {
    const spell = {
      slug: 'raise-the-dead', name: 'Raise the Dead', lore: 'Necromancy', castingNumber: 18, castingTime: 'Full action',
      range: null, target: null, duration: null, ingredient: null, ingredientBonus: null, description: 'They rise.',
    };
    const data = characterStatBlockToData(casterStatBlock({
      specialRules: [{ slug: 'vampire-s-curse', name: "Vampire's Curse", text: 'Undead.', lines: [] }],
      lores: [{ slug: 'the-lore-of-necromancy', name: 'The Lore of Necromancy', spells: [spell] }],
    }));

    expect(data.specialRules).toEqual([{ slug: 'vampire-s-curse', name: "Vampire's Curse", description: 'Undead.', lines: [] }]);
    expect(data.spells).toContainEqual(expect.objectContaining({ name: 'Raise the Dead', description: 'They rise.' }));
    expect(data.spells?.find((s) => s.name === 'Raise the Dead')?.details).toContain('Necromancy');
    // Own spells first, then the entry's lore spells (as the server card orders them).
    expect(data.spells?.map((s) => s.name)).toEqual(['Magic Dart', 'Sleep', 'Raise the Dead']);
    expect(data.spells?.[0].castingNumber).toBe(6);
  });

  it('passes the server-built armour points and identity through; absent stays absent', () => {
    const data = characterStatBlockToData(casterStatBlock({ armourPoints: 'Head 0 · Arms 1 · Body 1 · Legs 0', identity: 'Human, Watchman' }));

    expect(data.armourPoints).toBe('Head 0 · Arms 1 · Body 1 · Legs 0');
    expect(data.identity).toBe('Human, Watchman');
    expect(characterStatBlockToData(casterStatBlock()).armourPoints).toBeUndefined();
  });
});

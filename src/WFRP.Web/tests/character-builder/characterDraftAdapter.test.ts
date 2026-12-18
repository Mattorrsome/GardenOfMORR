import { describe, expect, it } from 'vitest';
import type { CharacterDraft } from '../../src/lib/schemas';
import {
  EMPTY_CHARACTER_DRAFT,
  fromCharacterDocument,
  isCreationLocked,
  mergeForSave,
  toCharacterDocument,
  toStatBlockData,
} from '../../src/features/character-builder/characterDraftAdapter';
import { careerPicksFromDocument, selectionsForPicks } from '../../src/features/npc-maker/npcDraftAdapter';

function buildDraft(overrides: Partial<CharacterDraft> = {}): CharacterDraft {
  return {
    ...EMPTY_CHARACTER_DRAFT,
    sex: 'female',
    race: 'human',
    characteristics: {
      ws: 43, bs: 33, s: 31, t: 32, ag: 38, int: 30, wp: 29, fel: 28,
      a: 1, w: 14, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 2,
    },
    racialSkills: [{
      skillSlug: 'common-knowledge', specialisation: 'the Empire', mastery: 0, source: 'race:human',
      characteristic: 'Int', effectiveValue: 30,
    }],
    racialTalents: [],
    randomTalents: ['savvy'],
    careerSlug: 'outlaw',
    careerName: 'Outlaw',
    careerChoiceGroups: [
      {
        kind: 'skill',
        groupIndex: 0,
        options: [
          { slug: 'animal-care', label: 'Animal Care', characteristic: 'Int', specialisation: null },
          { slug: 'common-knowledge', label: 'Common Knowledge (the Empire)', characteristic: 'Int', specialisation: 'the Empire' },
        ],
        chosenSlug: 'animal-care',
        chosenEffectiveValue: 30,
      },
      {
        kind: 'talent',
        groupIndex: 0,
        options: [
          { slug: 'rover', label: 'Rover', characteristic: null, specialisation: null },
          { slug: 'streetwise', label: 'Streetwise', characteristic: null, specialisation: null },
        ],
        chosenSlug: null, // left unresolved on purpose
        chosenEffectiveValue: null,
      },
    ],
    unresolvedGroupCount: 1,
    freeAdvanceKey: 'WS',
    advances: { WS: 5 },
    ...overrides,
  };
}

describe('toStatBlockData', () => {
  it('maps the draft characteristics straight through, preserving null (never coalesced to 0)', () => {
    const draft = buildDraft({ characteristics: { ...buildDraft().characteristics, wp: null } });
    const data = toStatBlockData(draft, 'Grethe Vogel');

    expect(data.mainProfile.ws).toBe(43);
    expect(data.mainProfile.wp).toBeNull();
    expect(data.secondaryProfile.w).toBe(14);
  });

  it('includes racial skills and the chosen (not the unresolved) career choice-group picks', () => {
    const data = toStatBlockData(buildDraft(), 'Grethe Vogel');

    expect(data.skills.map((s) => s.slug)).toContain('common-knowledge');
    expect(data.skills.map((s) => s.slug)).toContain('animal-care');
    expect(data.talents.map((t) => t.slug)).toContain('savvy');
    expect(data.talents.map((t) => t.slug)).not.toContain('rover');
    expect(data.talents.map((t) => t.slug)).not.toContain('streetwise');
  });
});

describe('toStatBlockData rule text', () => {
  it('takes skill and talent names and descriptions from the draft ruleTexts', () => {
    const draft = buildDraft({
      ruleTexts: {
        'skill:common-knowledge': { name: 'Common Knowledge', description: 'Know the lore.' },
        'skill:animal-care': { name: 'Animal Care', description: 'Tend beasts.' },
        'talent:savvy': { name: 'Savvy', description: 'Sharp mind.' },
      },
    });
    const data = toStatBlockData(draft, 'Grethe');

    expect(data.skills.find((s) => s.slug === 'common-knowledge')).toMatchObject({ name: 'Common Knowledge', description: 'Know the lore.' });
    expect(data.skills.find((s) => s.slug === 'animal-care')).toMatchObject({ name: 'Animal Care', description: 'Tend beasts.' });
    expect(data.talents.find((t) => t.slug === 'savvy')).toMatchObject({ name: 'Savvy', description: 'Sharp mind.' });
  });
});

describe('toCharacterDocument', () => {
  it('writes schemaVersion 4, kind: pc, vampire: null and statBlockSlug: null -- a PC has neither', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.schemaVersion).toBe(4);
    expect(doc.statBlockSlug).toBeNull();
    expect(doc.kind).toBe('pc');
    expect(doc.vampire).toBeNull();
  });

  it('opens exactly one careerHistory entry for the starting career, seeded with the Free Advance', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.careerHistory).toEqual([{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 }, purchases: [] }]);
    expect(doc.freeAdvance).toBe('WS');
    expect(doc.advances).toEqual({ WS: 5 });
  });

  it('omits an unresolved choice group from skills/talents entirely -- never blocks, never invents', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.skills.some((s) => s.skillSlug === 'animal-care')).toBe(true);
    expect(doc.talents.some((t) => t.talentSlug === 'rover')).toBe(false);
    expect(doc.talents.some((t) => t.talentSlug === 'streetwise')).toBe(false);
  });

  it('saves a career skill pick with the chosen option\'s specialisation, and null when it has none', () => {
    const [skillGroup, ...rest] = buildDraft().careerChoiceGroups;
    const withSpec = toCharacterDocument(
      buildDraft({ careerChoiceGroups: [{ ...skillGroup, chosenSlug: 'common-knowledge:the empire' }, ...rest] }),
      'Grethe Vogel',
      ['WFRPCore'],
    );
    expect(withSpec.skills).toContainEqual(
      expect.objectContaining({ skillSlug: 'common-knowledge', spec: 'the Empire', source: 'career:outlaw' }),
    );

    const withoutSpec = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);
    expect(withoutSpec.skills).toContainEqual(expect.objectContaining({ skillSlug: 'animal-care', spec: null }));
  });
});

describe('a choice between two specialisations of one skill', () => {
  const ck = (spec: string) => ({ slug: 'common-knowledge', label: `Common Knowledge (${spec})`, characteristic: 'Int', specialisation: spec });
  const draft = buildDraft({
    careerChoiceGroups: [{
      kind: 'skill', groupIndex: 0, options: [ck('The Empire'), ck('Kislev')],
      chosenSlug: 'common-knowledge:kislev', chosenEffectiveValue: 30, chosenBonus: 0,
    }],
  });

  it('saves the chosen option as its skill slug and its own specialisation', () => {
    const doc = toCharacterDocument(draft, 'Grethe', ['WFRPCore']);
    expect(doc.skills).toContainEqual(expect.objectContaining({ skillSlug: 'common-knowledge', spec: 'Kislev' }));
  });

  it('previews the chosen specialisation', () => {
    const skill = toStatBlockData(draft, 'Grethe').skills.find((s) => s.specialisation === 'Kislev');
    expect(skill?.slug).toBe('common-knowledge');
  });
});

describe('a career pick of a skill the race already grants', () => {
  it('previews one row (the server folds the pick into the racial total)', () => {
    const draft = buildDraft({
      racialSkills: [{ skillSlug: 'gossip', specialisation: null, mastery: 0, source: 'race:human', characteristic: 'Fel', effectiveValue: 38, bonus: 10 }],
      careerChoiceGroups: [{
        kind: 'skill', groupIndex: 0,
        options: [{ slug: 'gossip', label: 'Gossip', characteristic: 'Fel', specialisation: null }, { slug: 'swim', label: 'Swim', characteristic: 'S', specialisation: null }],
        chosenSlug: 'gossip', chosenEffectiveValue: 38, chosenBonus: 10,
      }],
    });
    expect(toStatBlockData(draft, 'Hans').skills.filter((s) => s.slug === 'gossip')).toHaveLength(1);
  });
});

describe('fromCharacterDocument (reopening a saved PC in its step builder)', () => {
  const draft = buildDraft();
  const doc = toCharacterDocument(draft, 'Grethe Vogel', ['WFRPCore']);
  const reopened = fromCharacterDocument(doc);

  it('round-trips every creation step the document holds', () => {
    expect(reopened.sex).toBe('female');
    expect(reopened.race).toBe('human');
    expect(reopened.characteristics).toMatchObject({ ws: 43, bs: 33, s: 31, t: 32, ag: 38, int: 30, wp: 29, fel: 28, a: 1, m: 4, mag: 0, ip: 0 });
    expect(reopened.characteristics.w).toBe(14);
    expect(reopened.characteristics.fp).toBe(2);
    expect(reopened.randomTalents).toEqual(['savvy']);
    expect(reopened.careerSlug).toBe('outlaw');
    expect(reopened.freeAdvanceKey).toBe('WS');
    expect(reopened.advances).toEqual({ WS: 5 });
    expect(reopened.racialSkills.map((s) => s.skillSlug)).toEqual(['common-knowledge']);
  });

  it('the saved career-choice picks select the same options again on the rebuilt groups', () => {
    expect(selectionsForPicks(draft.careerChoiceGroups, careerPicksFromDocument(doc))).toEqual({ 'skill:0': 'animal-care' });
  });

  it('draft-only fields start empty, and NPC-only fields are not on the draft', () => {
    expect(reopened.characteristicRolls).toEqual({});
    expect(reopened.rolledCareerSlug).toBeNull();
    expect(reopened.pendingShallyaMercyOffer).toBeNull();
    expect(reopened).not.toHaveProperty('vampire');
    expect(reopened).not.toHaveProperty('statBlockSlug');
  });

  it('the starting career is the first career entry, not the current one', () => {
    const moved = { ...doc, careerHistory: [...doc.careerHistory, { careerSlug: 'bounty-hunter', completed: false, advancesTaken: {} }] };
    expect(fromCharacterDocument(moved).careerSlug).toBe('outlaw');
  });
});

describe('isCreationLocked', () => {
  const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

  it('is false for a document exactly as creation wrote it (Free Advance included)', () => {
    expect(isCreationLocked(doc)).toBe(false);
    expect(isCreationLocked(toCharacterDocument(buildDraft({ freeAdvanceKey: null, advances: {} }), 'G', []))).toBe(false);
  });

  it('is true once any xp is spent', () => {
    expect(isCreationLocked({ ...doc, xp: { total: 400, spent: 100 } })).toBe(true);
  });

  it('is true with a second career entry', () => {
    expect(isCreationLocked({ ...doc, careerHistory: [...doc.careerHistory, { careerSlug: 'bounty-hunter', completed: false, advancesTaken: {} }] })).toBe(true);
  });

  it('is true once any purchase is logged, even a free one (an NPC pays 0 xp)', () => {
    const purchases = [{ kind: 'talent', target: 'hardy', spec: null, xp: 0 }];
    expect(isCreationLocked({ ...doc, careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: {}, purchases }] })).toBe(true);
  });

  it('is true when the career entry holds an advance creation never writes', () => {
    expect(isCreationLocked({ ...doc, careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5, BS: 5 } }] })).toBe(true);
  });
});

describe('mergeForSave', () => {
  it('keeps xp.total and notes from the saved copy; name, state and the rest come from the rebuilt document', () => {
    const loaded = { ...toCharacterDocument(buildDraft(), 'Old name', []), xp: { total: 400, spent: 0 }, notes: 'Owes Hans 3 gc.' };
    const rerolled = buildDraft({ characteristics: { ...buildDraft().characteristics, w: 11, fp: 3 } });
    const merged = mergeForSave(loaded, toCharacterDocument(rerolled, 'New name', ['WFRPCore']));

    expect(merged.name).toBe('New name');
    expect(merged.xp).toEqual({ total: 400, spent: 0 });
    expect(merged.notes).toBe('Owes Hans 3 gc.');
    expect(merged.state).toEqual({ wounds: 11, insanity: 0, fate: 3, fortune: 3 });
    expect(merged.books).toEqual(['WFRPCore']);
  });

  // The encounter runner PUTs current wounds/insanity/fortune onto a PC that may still be unlocked.
  const played = { ...toCharacterDocument(buildDraft(), 'G', []), state: { wounds: 5, insanity: 2, fate: 1, fortune: 0 } };

  it('keeps the played state when neither base Wounds nor Fate changed', () => {
    const merged = mergeForSave(played, toCharacterDocument(buildDraft({ sex: 'male' }), 'G', []));
    expect(merged.state).toEqual({ wounds: 5, insanity: 2, fate: 1, fortune: 0 });
  });

  it('a new base Wounds resets current wounds only', () => {
    const rerolled = buildDraft({ characteristics: { ...buildDraft().characteristics, w: 11 } });
    expect(mergeForSave(played, toCharacterDocument(rerolled, 'G', [])).state).toEqual({ wounds: 11, insanity: 2, fate: 1, fortune: 0 });
  });

  it('a new base Fate resets current fate and fortune only', () => {
    const rerolled = buildDraft({ characteristics: { ...buildDraft().characteristics, fp: 3 } });
    expect(mergeForSave(played, toCharacterDocument(rerolled, 'G', [])).state).toEqual({ wounds: 5, insanity: 2, fate: 3, fortune: 3 });
  });
});

describe("a PC's starting trappings (2026-11-17)", () => {
  it('are written to equipment and textTrappings', () => {
    const bow = { kind: 'weapon' as const, slug: 'bow', name: 'Bow', quantity: 1, craftsmanship: 'Common' };
    const option = (text: string, items: (typeof bow)[] = [], remainder: string | null = null) => ({
      slug: `text:${text}`, label: text, characteristic: null, specialisation: null, items, remainder, quantity: null,
    });
    const draft = buildDraft({
      careerChoiceGroups: [
        { kind: 'trapping', groupIndex: 0, options: [option('Bow with 10 Arrows', [bow], '10 Arrows')],
          chosenSlug: 'text:Bow with 10 Arrows', chosenEffectiveValue: null, chosenBonus: 0 },
        { kind: 'trapping', groupIndex: 1, options: [option('Lucky Charm')],
          chosenSlug: 'text:Lucky Charm', chosenEffectiveValue: null, chosenBonus: 0 },
      ],
    });

    const doc = toCharacterDocument(draft, 'Greta', ['WFRPCore']);

    expect(doc.equipment.weapons).toEqual([{ weaponSlug: 'bow', craftsmanship: 'Common', equipped: false }]);
    expect(doc.equipment.trappings).toEqual([]);
    expect(doc.textTrappings).toEqual([{ text: '10 Arrows', quantity: 1 }, { text: 'Lucky Charm', quantity: 1 }]);
  });

  it('a re-save keeps what was added since and swaps only the changed career picks (spec goal 7)', () => {
    const bow = { kind: 'weapon' as const, slug: 'bow', name: 'Bow', quantity: 1, craftsmanship: 'Common' };
    const option = (text: string, items: (typeof bow)[] = []) => ({
      slug: `text:${text}`, label: text, characteristic: null, specialisation: null, items, remainder: null, quantity: null,
    });
    const picking = (text: string) => buildDraft({
      careerChoiceGroups: [{
        kind: 'trapping', groupIndex: 0, options: [option('Bow', [bow]), option('Lucky Charm')],
        chosenSlug: `text:${text}`, chosenEffectiveValue: null, chosenBonus: 0,
      }],
    });
    const before = toCharacterDocument(picking('Bow'), 'Greta', []);
    // Saved, then the Advancement tab added a sword and a rope, and the GM handed over 5 gc.
    const loaded = {
      ...before,
      equipment: { ...before.equipment, weapons: [...before.equipment.weapons, { weaponSlug: 'sword', craftsmanship: 'Good', equipped: true }], money: { gc: 5, s: 0, p: 0 } },
      textTrappings: [{ text: 'Rope', quantity: 2 }],
    };

    const merged = mergeForSave(loaded, toCharacterDocument(picking('Lucky Charm'), 'Greta', []), before);

    expect(merged.equipment).toEqual({ weapons: [{ weaponSlug: 'sword', craftsmanship: 'Good', equipped: true }], armour: [], trappings: [], money: { gc: 5, s: 0, p: 0 } });
    expect(merged.textTrappings).toEqual([{ text: 'Rope', quantity: 2 }, { text: 'Lucky Charm', quantity: 1 }]);
  });
});

describe("the server's current profile (2026-11-17)", () => {
  it("the PC preview shows the server's current profile", () => {
    const draft = buildDraft({ current: { ...buildDraft().characteristics, s: 36, sb: 3 } } as Partial<CharacterDraft>);

    expect(toStatBlockData(draft, 'Greta').mainProfile.s).toBe(36);
  });

  it('state.wounds is written from the current W', () => {
    const draft = buildDraft({ current: { ...buildDraft().characteristics, w: 15 } } as Partial<CharacterDraft>);

    expect(toCharacterDocument(draft, 'Greta', []).state.wounds).toBe(15);
  });
});

describe('the PC preview shows the career equipment (2026-11-18)', () => {
  it("lists the career's weapons, armour and trappings", () => {
    const careerEquipment = {
      weapons: [{
        slug: 'bow', name: 'Bow', class: 'Missile', damageFormula: '3', range: '24/48', reload: 'Half',
        twoHanded: true, craftsmanship: 'Common', equipped: false, qualities: [], disabledBookCode: null, damage: 3, specialRule: null,
      }],
      armour: [{ slug: 'leather-jerkin', name: 'Leather Jerkin', type: 'Light', locationsCovered: 'Body', armourPoints: 1, craftsmanship: 'Common', disabledBookCode: null }],
      trappings: [{ slug: '', name: '10 Arrows', quantity: 1, disabledBookCode: null }],
    };

    const block = toStatBlockData(buildDraft({ careerEquipment } as Partial<CharacterDraft>), 'Greta');

    expect(block.weapons.map((w) => w.name)).toEqual(['Bow']);
    expect(block.armour.map((a) => a.name)).toEqual(['Leather Jerkin']);
    expect(block.trappings?.map((t) => t.name)).toEqual(['10 Arrows']);
  });
});

describe('starting money and kit', () => {
  const kit: CharacterDraft['startingKit'] = [
    { kind: 'weapon', slug: 'dagger', name: 'Dagger', quantity: 1 },
    { kind: 'trapping', slug: 'cloak', name: 'Cloak', quantity: 1 },
    { kind: 'text', slug: null, name: 'Common clothing (shirt, breeches, worn boots)', quantity: 1 },
  ];
  const trappingGroup: CharacterDraft['careerChoiceGroups'][number] = {
    kind: 'trapping',
    groupIndex: 0,
    options: [{
      slug: 'dagger-and-cloak', label: 'Dagger and cloak', characteristic: null, specialisation: null,
      items: [
        { kind: 'weapon', slug: 'dagger', quantity: 1 },
        { kind: 'trapping', slug: 'cloak', quantity: 1 },
      ],
    }],
    chosenSlug: 'dagger-and-cloak',
    chosenEffectiveValue: null,
  };
  const draft = buildDraft({ startingGc: 12, startingKit: kit, careerChoiceGroups: [trappingGroup] });

  it('toCharacterDocument writes startingGc as money.gc and adds the kit next to career trappings', () => {
    const doc = toCharacterDocument(draft, 'G', []);
    expect(doc.equipment.money).toEqual({ gc: 12, s: 0, p: 0 });
    expect(doc.equipment.weapons.filter((w) => w.weaponSlug === 'dagger')).toHaveLength(2);
    expect(doc.equipment.trappings.find((t) => t.trappingSlug === 'cloak')).toEqual({ trappingSlug: 'cloak', quantity: 2 });
    expect(doc.textTrappings).toContainEqual({ text: 'Common clothing (shirt, breeches, worn boots)', quantity: 1 });
  });

  it('fromCharacterDocument reads money.gc back as startingGc', () => {
    const doc = toCharacterDocument(buildDraft({ startingGc: 9 }), 'G', []);
    expect(fromCharacterDocument(doc).startingGc).toBe(9);
  });

  it('re-saving a reopened PC keeps its money and does not add the kit twice', () => {
    const original = toCharacterDocument(draft, 'G', []);
    const loaded = {
      ...original,
      equipment: { ...original.equipment, money: { gc: 30, s: 0, p: 0 }, weapons: original.equipment.weapons.slice(1) },
    };
    const base = fromCharacterDocument(loaded);
    const built = toCharacterDocument(base, 'G', []);
    const merged = mergeForSave(loaded, built, toCharacterDocument(base, 'G', [])) as typeof original;
    expect(merged.equipment.money.gc).toBe(30);
    expect(merged.equipment.weapons.filter((w) => w.weaponSlug === 'dagger')).toHaveLength(1);
    expect(merged.equipment.trappings.find((t) => t.trappingSlug === 'cloak')?.quantity).toBe(2);
  });
});

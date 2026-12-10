import { describe, expect, it } from 'vitest';
import type { NpcDraft, StatBlockDetail } from '../../src/lib/schemas';
import {
  EMPTY_NPC_DRAFT,
  careerPicksFromDocument,
  fromCharacterDocument,
  selectionsForPicks,
  fromStatBlockDetail,
  raceLabel,
  toCharacterDocument,
  toStatBlockData,
} from '../../src/features/npc-maker/npcDraftAdapter';

function buildDraft(overrides: Partial<NpcDraft> = {}): NpcDraft {
  return {
    ...EMPTY_NPC_DRAFT,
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

    expect(data.skills.map((s) => s.slug)).toContain('common-knowledge'); // racial grant
    expect(data.skills.map((s) => s.slug)).toContain('animal-care'); // chosen skill group
    expect(data.talents.map((t) => t.slug)).toContain('savvy'); // random talent
    // The unresolved talent group contributes nothing -- never invented.
    expect(data.talents.map((t) => t.slug)).not.toContain('rover');
    expect(data.talents.map((t) => t.slug)).not.toContain('streetwise');
  });

  it('shows the server\'s current characteristics (base plus advances) when the draft carries them', () => {
    const current = { ...buildDraft().characteristics, ws: 63, s: 46, sb: 4 };
    const block = toStatBlockData(buildDraft({ current }), 'Grethe');

    expect(block.mainProfile.ws).toBe(63);
    expect(block.mainProfile.s).toBe(46);
    expect(block.secondaryProfile.sb).toBe(4);
  });

  it('title-cases a bare slug when no enriched name is available', () => {
    const data = toStatBlockData(buildDraft(), 'Grethe Vogel');
    const savvy = data.talents.find((t) => t.slug === 'savvy');
    expect(savvy?.name).toBe('Savvy');
  });

  it('uses ruleTexts name and description for racial, random and chosen skills and talents', () => {
    const draft = buildDraft({
      careerChoiceGroups: [
        ...buildDraft().careerChoiceGroups.slice(0, 1),
        { ...buildDraft().careerChoiceGroups[1], chosenSlug: 'rover' },
      ],
      ruleTexts: {
        'skill:common-knowledge': { name: 'Common Knowledge', description: 'Knows things.' },
        'skill:animal-care': { name: 'Animal Care', description: 'Tends beasts.' },
        'talent:savvy': { name: 'Savvy', description: 'Sharp mind.' },
        'talent:rover': { name: 'Rover', description: 'Moves quietly outdoors.' },
      },
    });
    const data = toStatBlockData(draft, 'Grethe');

    expect(data.skills.find((s) => s.slug === 'common-knowledge')?.description).toBe('Knows things.');
    expect(data.skills.find((s) => s.slug === 'animal-care')?.description).toBe('Tends beasts.');
    expect(data.talents.find((t) => t.slug === 'savvy')?.description).toBe('Sharp mind.');
    expect(data.talents.find((t) => t.slug === 'rover')).toMatchObject({ name: 'Rover', description: 'Moves quietly outdoors.' });
  });

  it('lists a talent once when racial and random both hold it', () => {
    const draft = buildDraft({ racialTalents: [{ talentSlug: 'savvy', times: 1, source: 'race:human' }], randomTalents: ['savvy'] });
    const data = toStatBlockData(draft, 'Grethe');

    expect(data.talents.filter((t) => t.slug === 'savvy')).toHaveLength(1);
  });

  it('a chosen career skill carries its option\'s specialisation', () => {
    const draft = buildDraft({
      careerChoiceGroups: [{ ...buildDraft().careerChoiceGroups[0], chosenSlug: 'common-knowledge:the empire' }],
      racialSkills: [],
    });
    const data = toStatBlockData(draft, 'Grethe');

    expect(data.skills.find((s) => s.slug === 'common-knowledge')?.specialisation).toBe('the Empire');
  });
});

function buildStatBlockDetail(overrides: Partial<StatBlockDetail> = {}): StatBlockDetail {
  return {
    slug: 'bandit',
    name: 'Bandit',
    kind: 'NPC',
    description: 'A common highway robber.',
    faction: null,
    race: { slug: 'human', name: 'Human' },
    career: { slug: 'outlaw', kind: 'career' },
    slaughterMarginPrinted: null,
    hitLocationTableCode: 'humanoid',
    book: 'WFRPCore',
    characteristics: {
      ws: 43, bs: 33, s: 31, t: 32, ag: 38, int: 30, wp: 29, fel: 28,
      a: 1, w: 14, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 2,
    },
    skills: [
      { groupIndex: 0, slug: 'perception', name: 'Perception', specialisation: null, characteristic: 'I', mastery: 0, effectiveValue: 38, description: '' },
    ],
    talents: [{ groupIndex: 0, slug: 'savvy', name: 'Savvy', description: '', parameter: null }],
    weapons: [],
    armour: [],
    trappings: [],
    specialRules: [],
    lores: [],
    spells: [],
    ...overrides,
  };
}

describe('fromStatBlockDetail', () => {
  it('pre-fills race, characteristics and career from the stat block -- nothing invented for what it does not carry', () => {
    const draft = fromStatBlockDetail(buildStatBlockDetail());

    expect(draft.race).toBe('human');
    expect(draft.careerSlug).toBe('outlaw');
    expect(draft.characteristics).toEqual({
      ws: 43, bs: 33, s: 31, t: 32, ag: 38, int: 30, wp: 29, fel: 28,
      a: 1, w: 14, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 2,
    });
    // The stat block's own skills/talents/weapons/armour are not seeded onto the draft (module
    // doc's documented ceiling) -- the nine-step generator has no "seed skills" concept for them.
    expect(draft.racialSkills).toEqual([]);
    expect(draft.racialTalents).toEqual([]);
    expect(draft.randomTalents).toEqual([]);
    expect(draft.careerChoiceGroups).toEqual([]);
    // Everything else still starts from the same empty-draft baseline as "from scratch".
    expect(draft.sex).toBeNull();
    expect(draft.advances).toEqual({});
  });

  it('records the stat block slug, so the server carries the entry\'s own content', () => {
    expect(fromStatBlockDetail(buildStatBlockDetail()).statBlockSlug).toBe('bandit');
  });

  it('leaves race and career null when the stat block is a pure creature (no race, no career)', () => {
    const draft = fromStatBlockDetail(buildStatBlockDetail({ race: null, career: null }));

    expect(draft.race).toBeNull();
    expect(draft.careerSlug).toBeNull();
    expect(draft.careerName).toBeNull();
  });
});

describe('toCharacterDocument', () => {
  it('writes schemaVersion 4, an empty purchase log and shallyaMercyUsed carried from the draft', () => {
    const doc = toCharacterDocument(buildDraft({ shallyaMercyUsed: true, careerSlug: 'boatman' }), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.schemaVersion).toBe(4);
    expect(doc.careerHistory).toEqual([expect.objectContaining({ careerSlug: 'boatman', purchases: [] })]);
    expect(doc.statBlockSlug).toBeNull();
    expect(doc.kind).toBe('npc');
    expect(doc.shallyaMercyUsed).toBe(true);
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

  it('dedupes the same random talent rolled twice into one entry with times summed, never a byte-identical duplicate row', () => {
    const doc = toCharacterDocument(buildDraft({ randomTalents: ['savvy', 'savvy'] }), 'Grethe Vogel', ['WFRPCore']);

    const savvyRows = doc.talents.filter((t) => t.talentSlug === 'savvy' && t.source === 'table:2-4');
    expect(savvyRows).toHaveLength(1);
    expect(savvyRows[0].times).toBe(2);
  });

  it('writes vampire: null for an ordinary (non-vampire) draft', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.vampire).toBeNull();
  });

  it('maps draft.vampire straight into the document vampire block on Save', () => {
    const doc = toCharacterDocument(
      buildDraft({ vampire: { type: 'blood-dragon', bloodGifts: ['ndm:blood-drain', 'ndm:pass-for-human'] } }),
      'Grethe Vogel',
      ['WFRPCore'],
    );

    expect(doc.vampire).toEqual({ type: 'blood-dragon', bloodGifts: ['ndm:blood-drain', 'ndm:pass-for-human'] });
  });
});

describe('a bestiary entry on the draft (character.v3)', () => {
  const gorDraft = () => buildDraft({
    statBlockSlug: 'gor',
    careerSlug: 'brute',
    careerKind: 'creature-career',
    careerChoiceGroups: [
      {
        kind: 'skill', groupIndex: 0, chosenSlug: 'intimidate', chosenEffectiveValue: 41, chosenBonus: 0,
        options: [{ slug: 'intimidate', label: 'Intimidate', characteristic: 'S', specialisation: null }],
      },
      {
        kind: 'trapping', groupIndex: 0, chosenSlug: 'text:Flail', chosenEffectiveValue: null, chosenBonus: 0,
        options: [{ slug: 'text:Flail', label: 'Flail', characteristic: null, specialisation: null }],
      },
    ],
    entry: {
      skills: [{
        skillSlug: 'intimidate', specialisation: null, mastery: 10, source: 'statblock:gor',
        characteristic: 'S', effectiveValue: 51, bonus: 0,
      }],
      talents: [{ talentSlug: 'menacing', times: 1, source: 'statblock:gor' }],
      weapons: [{
        groupIndex: 0, slug: 'horns', name: 'Horns', class: 'Natural', damageFormula: 'SB', damage: 3,
        specialRule: null, range: null, reload: null, twoHanded: false, quantity: null, note: null,
        qualities: [], displayName: 'Horns',
      }],
      armour: [{ armourText: 'Leather Jerkin', apHead: 0, apArms: 1, apBody: 1, apLegs: 0 }],
      trappings: [
        { text: 'Rope', trapping: { slug: 'rope', name: 'Rope' }, quantity: 2 },
        { text: 'A trophy skull', trapping: null, quantity: null },
      ],
      specialRules: [{ slug: 'beastman', name: 'Beastman', text: 'Hates dwarfs.', lines: [] }],
      lores: [],
      spells: [{
        slug: 'magic-dart', name: 'Magic Dart', lore: 'Petty Magic', castingNumber: 4, castingTime: 'Half action',
        range: null, target: null, duration: null, ingredient: null, ingredientBonus: null, description: '',
      }],
    },
  });

  it('records the entry slug', () => {
    expect(toCharacterDocument(gorDraft(), 'Gor', ['OWB']).statBlockSlug).toBe('gor');
  });

  it('writes the entry skill once, at the merged mastery, instead of the career pick that repeats it', () => {
    const doc = toCharacterDocument(gorDraft(), 'Gor', ['OWB']);

    expect(doc.skills.filter((s) => s.skillSlug === 'intimidate')).toEqual([
      { skillSlug: 'intimidate', spec: null, mastery: 10, source: 'statblock:gor' },
    ]);
  });

  it('writes the entry talents, weapons, spells and slugged trappings', () => {
    const doc = toCharacterDocument(gorDraft(), 'Gor', ['OWB']);

    expect(doc.talents).toContainEqual({ talentSlug: 'menacing', times: 1, source: 'statblock:gor' });
    expect(doc.equipment.weapons).toEqual([{ weaponSlug: 'horns', craftsmanship: 'Common', equipped: true }]);
    expect(doc.spells).toEqual([{ spellSlug: 'magic-dart' }]);
    expect(doc.equipment.trappings).toEqual([{ trappingSlug: 'rope', quantity: 2 }]);
  });

  it('writes a text-only trapping pick to textTrappings, never as a slug', () => {
    const doc = toCharacterDocument(gorDraft(), 'Gor', ['OWB']);

    expect(doc.equipment.trappings.some((t) => t.trappingSlug.startsWith('text:'))).toBe(false);
    expect(doc.textTrappings).toEqual([{ text: 'Flail', quantity: 1 }]);
  });

  it('previews the entry weapons, armour, special rules and spells', () => {
    const block = toStatBlockData(gorDraft(), 'Gor');

    expect(block.weapons.map((w) => w.name)).toEqual(['Horns']);
    expect(block.armour.map((a) => a.name)).toEqual(['Leather Jerkin']);
    expect(block.armourPoints).toBe('Head 0 · Arms 1 · Body 1 · Legs 0');
    expect(block.specialRules).toEqual([{ slug: 'beastman', name: 'Beastman', description: 'Hates dwarfs.', lines: [] }]);
    expect(block.spells?.map((s) => s.name)).toEqual(['Magic Dart']);
  });

  it('previews the entry skill once, at its merged mastery, and the entry talents', () => {
    const block = toStatBlockData(gorDraft(), 'Gor');

    expect(block.skills.filter((s) => s.slug === 'intimidate')).toEqual([
      expect.objectContaining({ mastery: '+10%', effectiveValue: 51 }),
    ]);
    expect(block.talents.map((t) => t.slug)).toContain('menacing');
  });

  it('reads statBlockSlug back from a saved document', () => {
    expect(fromCharacterDocument({ statBlockSlug: 'gor' }).statBlockSlug).toBe('gor');
    expect(fromCharacterDocument({}).statBlockSlug).toBeNull();
  });
});

describe('reopening a saved NPC', () => {
  const doc = {
    skills: [
      { skillSlug: 'common-knowledge', spec: 'The Empire', mastery: 0, source: 'race:human' },
      { skillSlug: 'dodge-blow', spec: null, mastery: 0, source: 'career:boatman' },
    ],
    talents: [
      { talentSlug: 'savvy', times: 1, source: 'race:human' },
      { talentSlug: 'luck', times: 2, source: 'table:2-4' },
      { talentSlug: 'swimmer', times: 1, source: 'career:boatman' },
    ],
    equipment: { trappings: [{ trappingSlug: 'rope', quantity: 1 }] },
    textTrappings: [{ text: 'A boat', quantity: 1 }],
  };

  it('fromCharacterDocument restores racial skills/talents and random talents', () => {
    const draft = fromCharacterDocument(doc);
    expect(draft.racialSkills.map((s) => [s.skillSlug, s.specialisation, s.source])).toEqual([['common-knowledge', 'The Empire', 'race:human']]);
    expect(draft.racialTalents).toEqual([{ talentSlug: 'savvy', times: 1, source: 'race:human' }]);
    expect(draft.randomTalents).toEqual(['luck', 'luck']);
  });

  it('careerPicksFromDocument reads career skills, talents and what the character holds', () => {
    // Held trappings are keyed by kind (2026-11-17): an option is matched back by everything it links.
    expect(careerPicksFromDocument(doc)).toEqual([
      { kind: 'skill', key: 'dodge-blow' },
      { kind: 'talent', key: 'swimmer' },
      { kind: 'trapping', key: 'trapping:rope' },
      { kind: 'trapping', key: 'text:A boat' },
    ]);
  });

  it('selectionsForPicks assigns one pick to one group even when two groups offer it', () => {
    const option = (slug: string) => ({ slug, label: slug, characteristic: null, specialisation: null });
    const group = (groupIndex: number, slugs: string[]) => ({
      kind: 'talent' as const, groupIndex, options: slugs.map(option), chosenSlug: null, chosenEffectiveValue: null, chosenBonus: 0,
    });
    const groups = [group(0, ['swimmer', 'luck']), group(1, ['swimmer', 'savvy']), group(2, ['only'])];
    expect(selectionsForPicks(groups, [{ kind: 'talent', key: 'swimmer' }, { kind: 'skill', key: 'savvy' }])).toEqual({ 'talent:0': 'swimmer' });
  });
});

describe('a choice between two specialisations of one skill', () => {
  const ck = (spec: string) => ({ slug: 'common-knowledge', label: `Common Knowledge (${spec})`, characteristic: 'Int', specialisation: spec });
  const groups = [{
    kind: 'skill' as const, groupIndex: 0, options: [ck('The Empire'), ck('Kislev')],
    chosenSlug: 'common-knowledge:kislev', chosenEffectiveValue: 30, chosenBonus: 0,
  }];
  const draft: NpcDraft = { ...EMPTY_NPC_DRAFT, race: 'human', careerSlug: 'boatman', careerChoiceGroups: groups };

  it('saves the chosen option as its skill slug and its own specialisation', () => {
    const doc = toCharacterDocument(draft, 'Hans', []);
    expect(doc.skills).toContainEqual({ skillSlug: 'common-knowledge', spec: 'Kislev', mastery: 0, source: 'career:boatman' });
  });

  it('previews the chosen specialisation', () => {
    const skill = toStatBlockData(draft, 'Hans').skills.find((s) => s.specialisation === 'Kislev');
    expect(skill?.slug).toBe('common-knowledge');
  });

  it('reopening matches a saved pick to its specialisation, not the first option of that skill', () => {
    const doc = { skills: [{ skillSlug: 'common-knowledge', spec: 'Kislev', mastery: 0, source: 'career:boatman' }] };
    const picks = careerPicksFromDocument(doc);
    expect(selectionsForPicks([{ ...groups[0], chosenSlug: null }], picks)).toEqual({ 'skill:0': 'common-knowledge:kislev' });
  });
});

describe('reopening: a single-option group keeps its own pick', () => {
  it("a multi-option group never takes the pick a single-option group's skill was saved as", () => {
    const option = (slug: string, specialisation: string | null = null) => ({ slug, label: slug, characteristic: 'Int', specialisation });
    const groups = [
      { kind: 'skill' as const, groupIndex: 0, options: [option('academic-knowledge', 'any one')], chosenSlug: 'academic-knowledge:any one', chosenEffectiveValue: null, chosenBonus: 0 },
      { kind: 'skill' as const, groupIndex: 1, options: [option('academic-knowledge', 'any one'), option('gossip')], chosenSlug: null, chosenEffectiveValue: null, chosenBonus: 0 },
    ];
    const picks = careerPicksFromDocument({
      skills: [
        { skillSlug: 'academic-knowledge', spec: 'any one', mastery: 0, source: 'career:student' },
        { skillSlug: 'gossip', spec: null, mastery: 0, source: 'career:student' },
      ],
    });
    expect(selectionsForPicks(groups, picks)).toEqual({ 'skill:1': 'gossip' });
  });
});

describe('raceLabel', () => {
  it('labels known and unknown race slugs', () => {
    expect(raceLabel('wood-elf')).toBe('Wood Elf');
    expect(raceLabel('human')).toBe('Human');
    expect(raceLabel('snotling')).toBe('Snotling');
  });
});

// 2026-11-17: a career trapping option carries the rows it links and the printed text they leave.
describe('career trappings at creation', () => {
  type Item = { kind: 'trapping' | 'weapon' | 'armour'; slug: string; name: string; quantity: number; craftsmanship: string | null };
  const option = (text: string, items: Item[] = [], remainder: string | null = null, quantity: number | null = null) => ({
    slug: `text:${text}`, label: text, characteristic: null, specialisation: null, items, remainder, quantity,
  });
  const group = (groupIndex: number, options: ReturnType<typeof option>[], chosen: number | null = 0) => ({
    kind: 'trapping' as const, groupIndex, options, chosenSlug: chosen === null ? null : options[chosen].slug,
    chosenEffectiveValue: null, chosenBonus: 0,
  });
  const crossbow: Item = { kind: 'weapon', slug: 'crossbow', name: 'Crossbow', quantity: 1, craftsmanship: 'Common' };
  const jack: Item = { kind: 'armour', slug: 'leather-jack', name: 'Leather Jack', quantity: 1, craftsmanship: 'Best' };
  const torches: Item = { kind: 'trapping', slug: 'torch', name: 'Torch', quantity: 3, craftsmanship: null };
  const mercenary = () => buildDraft({
    careerSlug: 'mercenary',
    careerChoiceGroups: [
      group(0, [option('Crossbow (10 Bolts)', [crossbow], '10 Bolts')]),
      group(1, [option('Best Craftsmanship Leather Jack', [jack])]),
      group(2, [option('3 Torches', [torches], null, 3)]),
      group(3, [option('Healing Draught')]),
    ],
  });

  it('writes linked trapping items into equipment and the remainder as text', () => {
    const doc = toCharacterDocument(mercenary(), 'Hans', ['WFRPCore']);

    expect(doc.equipment.weapons).toEqual([{ weaponSlug: 'crossbow', craftsmanship: 'Common', equipped: false }]);
    expect(doc.equipment.armour).toEqual([{ armourSlug: 'leather-jack', craftsmanship: 'Best' }]);
    expect(doc.equipment.trappings).toEqual([{ trappingSlug: 'torch', quantity: 3 }]);
    expect(doc.textTrappings).toEqual([{ text: '10 Bolts', quantity: 1 }, { text: 'Healing Draught', quantity: 1 }]);
  });

  it('an item gained twice is written once', () => {
    const draft = buildDraft({
      careerSlug: 'mercenary',
      careerChoiceGroups: [
        group(0, [option('Crossbow (10 Bolts)', [crossbow], '10 Bolts')]),
        group(1, [option('Crossbow with 10 Bolts', [crossbow], '10 Bolts')]),
        group(2, [option('Healing Draught')]),
        group(3, [option('Healing Draught')]),
      ],
      entry: {
        skills: [], talents: [], armour: [], specialRules: [], lores: [], spells: [],
        weapons: [{
          groupIndex: 0, slug: 'crossbow', name: 'Crossbow', class: 'Missile', damageFormula: '4', damage: 4,
          specialRule: null, range: '30/60', reload: 'Full', twoHanded: true, quantity: null, note: null,
          qualities: [], displayName: 'Crossbow',
        }],
        trappings: [{ text: 'Torch', trapping: { slug: 'torch', name: 'Torch' }, quantity: 2 }],
      },
    });
    draft.careerChoiceGroups.push(group(4, [option('3 Torches', [torches], null, 3)]));

    const doc = toCharacterDocument(draft, 'Hans', ['WFRPCore']);

    expect(doc.equipment.weapons).toEqual([{ weaponSlug: 'crossbow', craftsmanship: 'Common', equipped: true }]);
    expect(doc.equipment.trappings).toEqual([{ trappingSlug: 'torch', quantity: 2 }]);
    expect(doc.textTrappings).toEqual([{ text: '10 Bolts', quantity: 1 }, { text: 'Healing Draught', quantity: 1 }]);
  });

  it('leaves an unpicked group out', () => {
    const draft = buildDraft({
      careerSlug: 'mercenary',
      careerChoiceGroups: [group(0, [option('Crossbow (10 Bolts)', [crossbow], '10 Bolts'), option('Healing Draught')], null)],
    });

    const doc = toCharacterDocument(draft, 'Hans', ['WFRPCore']);

    expect(doc.equipment.weapons).toEqual([]);
    expect(doc.textTrappings).toEqual([]);
  });

  it('reopening restores a linked trapping pick', () => {
    const groups = [
      group(0, [option('Healing Draught'), option('Crossbow (10 Bolts)', [crossbow], '10 Bolts')], null),
      group(1, [option('3 Torches', [torches], null, 3), option('Best Craftsmanship Leather Jack', [jack])], null),
    ];
    const saved = toCharacterDocument(
      buildDraft({ careerSlug: 'mercenary', careerChoiceGroups: [group(0, groups[0].options, 1), group(1, groups[1].options, 1)] }),
      'Hans', ['WFRPCore'],
    );

    expect(selectionsForPicks(groups, careerPicksFromDocument(saved))).toEqual({
      'trapping:0': 'text:Crossbow (10 Bolts)',
      'trapping:1': 'text:Best Craftsmanship Leather Jack',
    });
  });

  it('reopening still restores a text-only creature-career pick', () => {
    const groups = [group(0, [option('Flail'), option('Two-handed Weapon')], null)];

    expect(selectionsForPicks(groups, careerPicksFromDocument({ textTrappings: [{ text: 'Two-handed Weapon', quantity: 1 }] })))
      .toEqual({ 'trapping:0': 'text:Two-handed Weapon' });
  });

  it('reopening restores a pick saved as text before its option was linked', () => {
    // A brute saved before 2026-11-17 holds "Flail" as text; the option now links the flail weapon.
    const flail: Item = { kind: 'weapon', slug: 'flail', name: 'Flail', quantity: 1, craftsmanship: 'Common' };
    const greatWeapon: Item = { kind: 'weapon', slug: 'great-weapon', name: 'Great Weapon', quantity: 1, craftsmanship: 'Common' };
    const groups = [group(0, [option('Flail', [flail]), option('Two-handed Weapon', [greatWeapon])], null)];

    expect(selectionsForPicks(groups, careerPicksFromDocument({ textTrappings: [{ text: 'Flail', quantity: 1 }] })))
      .toEqual({ 'trapping:0': 'text:Flail' });
  });
});

describe("the server's current profile (2026-11-17)", () => {
  it('state.wounds is written from the current W', () => {
    const draft = buildDraft({ current: { ...buildDraft().characteristics, w: 15 } });

    expect(toCharacterDocument(draft, 'Hans', []).state.wounds).toBe(15);
  });
});

describe('the preview shows the career equipment (2026-11-18)', () => {
  const careerEquipment = {
    weapons: [{
      slug: 'crossbow', name: 'Crossbow', class: 'Missile', damageFormula: '4', range: '30/60', reload: 'Full',
      twoHanded: true, craftsmanship: 'Common', equipped: false, qualities: [], disabledBookCode: null, damage: 4, specialRule: null,
    }],
    armour: [{ slug: 'leather-jack', name: 'Leather Jack', type: 'Light', locationsCovered: 'Body, Arms', armourPoints: 1, craftsmanship: 'Best', disabledBookCode: null }],
    trappings: [{ slug: '', name: '10 Bolts', quantity: 1, disabledBookCode: null }],
  };

  it("lists the career's weapons, armour and trappings", () => {
    const block = toStatBlockData(buildDraft({ careerEquipment }), 'Hans');

    expect(block.weapons.map((w) => w.name)).toEqual(['Crossbow']);
    expect(block.weapons[0].damage).toBe(4);
    expect(block.armour.map((a) => a.name)).toEqual(['Leather Jack (Best)']);
    expect(block.trappings?.map((t) => `${t.name} ×${t.quantity}`)).toEqual(['10 Bolts ×1']);
  });

  it('shows a weapon the entry and its career both give once, as the saved document holds it', () => {
    const horns = { ...careerEquipment.weapons[0], slug: 'horns', name: 'Horns' };
    const draft = buildDraft({
      statBlockSlug: 'gor',
      careerEquipment: { ...careerEquipment, weapons: [horns, careerEquipment.weapons[0]] },
      entry: {
        skills: [], talents: [], armour: [], trappings: [], specialRules: [], lores: [], spells: [],
        weapons: [{
          groupIndex: 0, slug: 'horns', name: 'Horns', class: 'Natural', damageFormula: 'SB', damage: 3,
          specialRule: null, range: null, reload: null, twoHanded: false, quantity: null, note: null,
          qualities: [], displayName: 'Horns',
        }],
      },
    });

    const block = toStatBlockData(draft, 'Gor');

    expect(block.weapons.map((w) => w.name)).toEqual(['Horns', 'Crossbow']);
  });
});

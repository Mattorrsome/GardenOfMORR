import { describe, expect, it } from 'vitest';
import type { CharacterDraft } from '../../src/lib/schemas';
import {
  EMPTY_CHARACTER_DRAFT,
  toCharacterDocument,
  toStatBlockData,
} from '../../src/features/character-builder/characterDraftAdapter';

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
  it('writes schemaVersion 3, kind: pc, vampire: null and statBlockSlug: null -- a PC has neither', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.schemaVersion).toBe(3);
    expect(doc.statBlockSlug).toBeNull();
    expect(doc.kind).toBe('pc');
    expect(doc.vampire).toBeNull();
  });

  it('opens exactly one careerHistory entry for the starting career, seeded with the Free Advance', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.careerHistory).toEqual([{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 } }]);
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

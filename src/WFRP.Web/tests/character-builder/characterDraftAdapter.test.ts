import { describe, expect, it } from 'vitest';
import type { CharacterDraft } from '../../src/lib/schemas';
import {
  documentToStatBlockData,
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
          { slug: 'animal-care', label: 'Animal Care', characteristic: 'Int' },
          { slug: 'common-knowledge', label: 'Common Knowledge (the Empire)', characteristic: 'Int' },
        ],
        chosenSlug: 'animal-care',
        chosenEffectiveValue: 30,
      },
      {
        kind: 'talent',
        groupIndex: 0,
        options: [
          { slug: 'rover', label: 'Rover', characteristic: null },
          { slug: 'streetwise', label: 'Streetwise', characteristic: null },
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

describe('toCharacterDocument', () => {
  it('writes schemaVersion 2, kind: pc, and vampire: null -- a PC never has a vampire overlay', () => {
    const doc = toCharacterDocument(buildDraft(), 'Grethe Vogel', ['WFRPCore']);

    expect(doc.schemaVersion).toBe(2);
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
});

describe('documentToStatBlockData', () => {
  it('computes current values as base + advance, never coalescing a null base', () => {
    const document = {
      baseCharacteristics: { WS: 31, BS: 28, S: 30, T: 34, Ag: 33, Int: 29, WP: 31, Fel: 27, A: 1, W: 12, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: { WS: 10, Ag: 5 },
      skills: [{ skillSlug: 'concealment', specialisation: null, mastery: 10, source: 'career:outlaw' }],
      talents: [{ talentSlug: 'rover', times: 1, source: 'career:outlaw' }],
    };

    const data = documentToStatBlockData(document, 'Grethe Vogel');

    expect(data.mainProfile.ws).toBe(41); // 31 + 10
    expect(data.mainProfile.ag).toBe(38); // 33 + 5
    expect(data.mainProfile.bs).toBe(28); // no advance -- base only
    expect(data.secondaryProfile.sb).toBe(3); // strength bonus of current S (30)
    expect(data.skills[0]).toMatchObject({ slug: 'concealment', mastery: '+10%' });
    expect(data.talents[0]).toMatchObject({ slug: 'rover', name: 'Rover' });
  });

  it('leaves a characteristic the character does not possess as null, never a fabricated 0', () => {
    const document = {
      baseCharacteristics: { WS: 31, BS: 28, S: 30, T: 34, Ag: 33, Int: 29, WP: 31, Fel: 27, A: 1, W: 12, M: 4, Mag: null, IP: 0, FP: 2 },
      advances: {},
      skills: [],
      talents: [],
    };

    const data = documentToStatBlockData(document, 'Grethe Vogel');

    expect(data.secondaryProfile.mag).toBeNull();
  });
});

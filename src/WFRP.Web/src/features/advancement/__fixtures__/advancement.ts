// A recorded `GET /api/characters/{id}/advancement` (Outlaw, WS bought once), trimmed to a few
// options per group. Field names are the camelCase of `AdvancementDto` (AdvancementDtos.cs).

const row = (key: string, starting: number, advance: number | null, taken: number | null, current: number, startingNote: string | null = null) =>
  ({ key, starting, startingNote, advance, taken, current });

export const outlawAdvancement = {
  careerSlug: 'outlaw',
  careerName: 'Outlaw',
  isCreatureCareer: false,
  xp: { total: 1000, spent: 100, available: 900 },
  locked: true,
  creationChoicesOpen: false,
  characteristics: [
    { key: 'WS', ceiling: 10, taken: 5, cost: 100, canBuy: true, affordable: true, undoIndex: 0, step: 5 },
    { key: 'BS', ceiling: 10, taken: 0, cost: 100, canBuy: true, affordable: true, undoIndex: null, step: 5 },
    { key: 'A', ceiling: 1, taken: 0, cost: 100, canBuy: true, affordable: true, undoIndex: null, step: 1 },
  ],
  skills: [
    {
      key: 'skill:0', satisfied: true, needed: 1,
      options: [{ slug: 'dodge-blow', spec: null, label: 'Dodge Blow', status: 'takenEarlier', buyKind: 'mastery', cost: 100, affordable: true, undoIndex: null, needsSpec: false }],
    },
    {
      key: 'skill:1', satisfied: false, needed: 1,
      options: [
        { slug: 'common-knowledge', spec: 'the Empire', label: 'Common Knowledge (the Empire)', status: 'open', buyKind: 'skill', cost: 100, affordable: true, undoIndex: null, needsSpec: false },
        { slug: 'trade', spec: 'any one', label: 'Trade (any one)', status: 'open', buyKind: 'skill', cost: 100, affordable: true, undoIndex: null, needsSpec: true },
      ],
    },
  ],
  talents: [
    {
      key: 'talent:0', satisfied: true, needed: 1,
      options: [{ slug: 'rover', spec: null, label: 'Rover', status: 'takenEarlier', buyKind: null, cost: 0, affordable: true, undoIndex: null, needsSpec: false }],
    },
  ],
  specialTraining: [],
  taken: 4,
  total: 14,
  completed: false,
  finish: { advances: 6, skills: 3, talents: 1, xp: 1000 },
  history: [{ careerSlug: 'outlaw', careerName: 'Outlaw', status: 'current' }],
  profile: [
    row('WS', 41, 10, 5, 46), row('BS', 28, 10, 0, 28), row('S', 30, 0, 0, 30), row('T', 34, 0, 0, 34),
    row('Ag', 33, 10, 0, 33), row('Int', 34, 5, 0, 34, 'Includes Savvy +5%'), row('WP', 31, 0, 0, 31), row('Fel', 27, 0, 0, 27),
    row('A', 1, 1, 0, 1), row('W', 12, 2, 0, 12), row('SB', 3, null, null, 3), row('TB', 3, null, null, 3),
    row('M', 4, 0, 0, 4), row('Mag', 0, 0, 0, 0), row('IP', 0, null, null, 0), row('FP', 2, null, null, 2),
  ],
  lockNote: 'Creation steps are locked while purchases exist. Reset Outlaw to unlock.',
  startingTrappingsMissing: false,
};

export const outlawCharacter = {
  id: '11111111-1111-1111-1111-111111111111',
  schemaVersion: 4,
  name: 'Grethe Vogel',
  document: { schemaVersion: 4, name: 'Grethe Vogel', kind: 'pc', xp: { total: 1000, spent: 100 } },
  createdUtc: '2026-11-23T10:00:00Z',
  updatedUtc: '2026-11-23T10:05:00Z',
  version: 7,
};

import { describe, expect, it } from 'vitest';
import { dropCombatant, moveCombatant, nextTurn } from './encounterOps';
import type { Combatant, EncounterDocument } from './schemas';

const slot = (id: string): Combatant => ({
  id,
  label: id,
  ref: { type: 'statblock', slug: 'bandit' },
  wounds: { current: 12, max: 12 },
  conditions: [],
  criticalValue: 0,
  notes: '',
});

const doc = (ids: string[], activeIndex = 0, round = 1): EncounterDocument => ({
  schemaVersion: 1,
  name: 'Ambush',
  combatants: ids.map(slot),
  round,
  activeIndex,
  log: [],
});

describe('nextTurn', () => {
  it('advances within the round', () => {
    expect(nextTurn(doc(['c1', 'c2', 'c3'], 0))).toMatchObject({ activeIndex: 1, round: 1 });
  });

  it('wraps at the end, starts the next round and logs it', () => {
    const next = nextTurn(doc(['c1', 'c2'], 1, 3));
    expect(next).toMatchObject({ activeIndex: 0, round: 4 });
    expect(next.log).toHaveLength(1);
    expect(next.log[0]).toMatchObject({ text: 'Round 4 begins', source: 'rolled' });
  });

  it('does nothing with nobody in the encounter', () => {
    expect(nextTurn(doc([]))).toEqual(doc([]));
  });
});

describe('dropCombatant', () => {
  it('wraps the turn to 0 when the active last slot is dropped', () => {
    expect(dropCombatant(doc(['c1', 'c2', 'c3'], 2), 'c3').activeIndex).toBe(0);
  });

  it('keeps the turn on the same combatant when an earlier slot goes', () => {
    expect(dropCombatant(doc(['c1', 'c2', 'c3'], 2), 'c1')).toMatchObject({ activeIndex: 1 });
  });

  it('leaves index 0 on an emptied list', () => {
    expect(dropCombatant(doc(['c1'], 0), 'c1')).toMatchObject({ combatants: [], activeIndex: 0 });
  });
});

describe('moveCombatant', () => {
  it('swaps and keeps the turn on the same combatant', () => {
    const moved = moveCombatant(doc(['c1', 'c2', 'c3'], 1), 'c2', -1);
    expect(moved.combatants.map((c) => c.id)).toEqual(['c2', 'c1', 'c3']);
    expect(moved.activeIndex).toBe(0);
  });

  it('ignores a move off either end', () => {
    expect(moveCombatant(doc(['c1', 'c2']), 'c1', -1).combatants.map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});

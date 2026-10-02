import type { Combatant, EncounterDocument, LogLine } from './schemas';

// Bookkeeping only (AD-13 / spec Never): turn advance, drop and reorder are not rule derivations.
// The writer's invariants police the result; every response replaces local state.

export function logLine(text: string, source: LogLine['source']): LogLine {
  return { ts: new Date().toISOString(), text, source };
}

/** Index +1 with wrap; the wrap starts the next round and says so in the log. */
export function nextTurn(doc: EncounterDocument): EncounterDocument {
  if (doc.combatants.length === 0) return doc;
  const next = doc.activeIndex + 1;
  if (next < doc.combatants.length) return { ...doc, activeIndex: next };
  const round = doc.round + 1;
  return { ...doc, activeIndex: 0, round, log: [...doc.log, logLine(`Round ${round} begins`, 'rolled')] };
}

/** Dropping the active or an earlier slot keeps the turn on the same combatant, or wraps to 0 past the end. */
export function dropCombatant(doc: EncounterDocument, id: string): EncounterDocument {
  const index = doc.combatants.findIndex((c) => c.id === id);
  if (index < 0) return doc;
  const combatants = doc.combatants.filter((c) => c.id !== id);
  let activeIndex = index < doc.activeIndex ? doc.activeIndex - 1 : doc.activeIndex;
  if (activeIndex >= combatants.length) activeIndex = 0;
  return { ...doc, combatants, activeIndex };
}

/** Swaps a slot with its neighbour; the turn stays on the same combatant. */
export function moveCombatant(doc: EncounterDocument, id: string, delta: -1 | 1): EncounterDocument {
  const from = doc.combatants.findIndex((c) => c.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= doc.combatants.length) return doc;
  const combatants = [...doc.combatants];
  [combatants[from], combatants[to]] = [combatants[to]!, combatants[from]!];
  const activeId = doc.combatants[doc.activeIndex]?.id;
  return { ...doc, combatants, activeIndex: Math.max(0, combatants.findIndex((c) => c.id === activeId)) };
}

export function patchCombatant(doc: EncounterDocument, id: string, patch: Partial<Combatant>): EncounterDocument {
  return { ...doc, combatants: doc.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

export function appendLog(doc: EncounterDocument, text: string, source: LogLine['source']): EncounterDocument {
  return { ...doc, log: [...doc.log, logLine(text, source)] };
}

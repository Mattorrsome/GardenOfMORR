import { apiPost } from '../../lib/api-client';
import { attackRollSchema, skillTestRollSchema, type AttackRoll, type EncounterResponse, type SkillTestRoll } from './schemas';

export type Difficulty = 'veryEasy' | 'easy' | 'routine' | 'average' | 'challenging' | 'hard' | 'veryHard';

// Display labels only (AD-13): the server owns the modifier each wire value means.
export const DIFFICULTIES: readonly { value: Difficulty; label: string }[] = [
  { value: 'veryEasy', label: 'Very Easy +30' },
  { value: 'easy', label: 'Easy +20' },
  { value: 'routine', label: 'Routine +10' },
  { value: 'average', label: 'Average +0' },
  { value: 'challenging', label: 'Challenging −10' },
  { value: 'hard', label: 'Hard −20' },
  { value: 'veryHard', label: 'Very Hard −30' },
];

export interface SkillPick {
  skillSlug: string;
  specialisation: string | null;
  name: string;
  characteristic: string;
  characteristicValue: number | null;
  effectiveValue: number | null;
}
export interface WeaponPick {
  weaponSlug: string | null; // null = unarmed
  name: string;
  melee: boolean;
}
export interface SkillChoice {
  kind: 'skill';
  attackerId: string;
  skillSlug: string;
  specialisation: string | null;
  difficulty: Difficulty;
}
export interface AttackChoice {
  kind: 'attack';
  attackerId: string;
  weaponSlug: string | null;
  targetId: string | null;
  aim: boolean;
  charge: boolean;
  calledShot: boolean;
  calledLocation: string | null;
}
export type RollChoice = SkillChoice | AttackChoice;
export type RollOutcome = { kind: 'skill'; result: SkillTestRoll } | { kind: 'attack'; result: AttackRoll };

/** A roll as sent and as it came back, with its working: what a roll dialog shows and acts on. */
export type RolledOutcome = { choice: RollChoice; outcome: RollOutcome; text: string; /** Set on a Fortune re-roll: a test is re-rolled with Fortune once. */ rerolled?: true };

/** Fortune's re-roll for a shown result: `left` points remain; `onReroll` sends the same choice again and spends a point only once the server accepts it. */
export type FortuneOffer = { left: number; onReroll: () => Promise<RolledOutcome> };

export const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);

/** The dice expression the server parses (`Nd10±M`, `1d100±M`): d10 count 1-10, d100 always 1, modifier -99..99 (blank/NaN = 0, 0 omitted). */
export function buildExpression(sides: 10 | 100, count: number, modifier: number): string {
  const n = sides === 100 ? 1 : Math.min(10, Math.max(1, Math.trunc(count) || 1));
  const m = Math.min(99, Math.max(-99, Math.trunc(modifier) || 0));
  return `${n}d${sides}${m === 0 ? '' : m < 0 ? m : `+${m}`}`;
}

const gone = (label: string) => new Error(`${label} is no longer in this encounter.`);

/** Builds the request now, from the encounter as it is now (a target's wounds may have changed since the choice was made). */
export async function sendRoll(choice: RollChoice, encounter: EncounterResponse): Promise<RollOutcome> {
  const find = (id: string) => {
    const combatant = encounter.document.combatants.find((c) => c.id === id);
    const rollRef = encounter.resolutions[id]?.rollRef;
    return combatant && rollRef ? { combatant, rollRef } : null;
  };
  const attacker = find(choice.attackerId);
  if (!attacker) throw gone('The roller');
  if (choice.kind === 'skill') {
    const result = await apiPost(
      '/api/roll/skill-test',
      { subjectRef: attacker.rollRef, skillSlug: choice.skillSlug, specialisation: choice.specialisation, difficulty: choice.difficulty },
      skillTestRollSchema,
    );
    return { kind: 'skill', result };
  }
  const target = choice.targetId === null ? null : find(choice.targetId);
  if (choice.targetId !== null && !target) throw gone('The target');
  const result = await apiPost(
    '/api/roll/attack',
    {
      attackerRef: attacker.rollRef,
      weaponSlug: choice.weaponSlug,
      targetRef: target?.rollRef ?? null,
      targetWoundsRemaining: target ? target.combatant.wounds.current : null,
      aim: choice.aim,
      charge: choice.charge,
      calledShot: choice.calledShot,
      calledLocation: choice.calledLocation,
    },
    attackRollSchema,
  );
  return { kind: 'attack', result };
}

/** The working, as text: every die, the target, the outcome. Display only -- the server did the sums. */
export function describeAttack(r: AttackRoll, label: string, targetLabel?: string): string {
  const head = `${label} attacks${targetLabel ? ` ${targetLabel}` : ''} with ${r.weapon.name} (${r.characteristic} ${r.target}${
    r.modifier ? `, modifier ${signed(r.modifier)}` : ''
  }): rolled ${r.attackRoll}, ${r.hit ? (r.autoHit ? 'auto-hit' : `hit, ${r.degrees} degrees`) : 'miss'}.`;
  const h = r.hitResult;
  if (!h) return head;
  const dice = `damage dice ${h.damageDice.join(', ') || 'none'}${
    h.furyConfirms.length ? `, Ulric's Fury confirms ${h.furyConfirms.map((c) => `${c.roll} ${c.passed ? 'passed' : 'failed'}`).join(', ')}` : ''
  }`;
  const reduction =
    h.damageAfterReduction === null
      ? ''
      : ` Target TB ${h.targetToughnessBonus}, armour ${h.effectiveArmourPoints}: ${h.damageAfterReduction} after reduction.`;
  const where = h.calledShot ? `Called shot: ${h.location ?? 'none'}.` : `Location roll ${h.locationRoll}: ${h.location ?? 'none'}.`;
  return `${head} ${where} Flat damage ${h.flatDamage}, ${dice}; ${h.damageBeforeReduction} before reduction.${reduction}`;
}

export function describeRoll(label: string, _choice: RollChoice, outcome: RollOutcome, targetLabel?: string): string {
  if (outcome.kind === 'attack') return describeAttack(outcome.result, label, targetLabel);
  const r = outcome.result;
  const difficulty = DIFFICULTIES.find((d) => d.value === r.difficulty)?.label ?? r.difficulty;
  return `${label}, ${r.skill} test (${difficulty}): rolled ${r.roll} against ${r.target}, ${r.success ? 'passed' : 'failed'} by ${r.degrees} ${
    r.degrees === 1 ? 'degree' : 'degrees'
  }.`;
}

export const failed = (outcome: RollOutcome): boolean => (outcome.kind === 'skill' ? !outcome.result.success : !outcome.result.hit);

export const canRetarget = (choice: RollChoice, encounter: EncounterResponse): boolean =>
  choice.kind !== 'attack' || choice.targetId === null || encounter.document.combatants.some((c) => c.id === choice.targetId);

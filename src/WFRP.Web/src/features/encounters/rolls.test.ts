import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildExpression, canRetarget, describeRoll, failed, sendRoll, signed, type AttackChoice, type SkillChoice } from './rolls';
import type { AttackRoll, EncounterResponse, SkillTestRoll } from './schemas';

afterEach(() => vi.unstubAllGlobals());

const combatant = (id: string, label: string, current: number) => ({
  id, label, ref: { type: 'manual' }, initiative: null, wounds: { current, max: 10 }, conditions: [], criticalValue: 0, notes: '',
});
const resolved = (slug: string) => ({ status: 'resolved', rollRef: { kind: 'statBlock', id: null, slug } });

function encounter(targetWounds = 8, withTarget = true): EncounterResponse {
  return {
    document: { combatants: [combatant('a', 'Hans', 10), ...(withTarget ? [combatant('t', 'Bandit', targetWounds)] : [])] },
    resolutions: { a: resolved('hans'), ...(withTarget ? { t: resolved('bandit') } : {}) },
  } as unknown as EncounterResponse;
}

function stub(body: object) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.includes('/api/roll/')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
    calls.push({ url, body: JSON.parse(init!.body as string) });
    return { ok: true, status: 200, json: async () => body };
  }));
  return calls;
}

const skillBody = {
  subject: { name: 'Hans' }, skill: 'Perception', characteristic: 'Int', trained: true, difficulty: 'hard', modifier: -20,
  roll: 15, target: 20, success: true, degrees: 0,
};
const attackBody = (over: Partial<AttackRoll> = {}, hit: object | null = null) => ({
  attacker: { name: 'Hans' }, defender: { name: 'Bandit' }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 10, target: 40,
  success: true, degrees: 3, autoHit: false, hit: true, modifier: 0, hitResult: hit, ...over,
});
const hitResult = (over: object = {}) => ({
  locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
  furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
  effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null, calledShot: false, ...over,
});

const skill: SkillChoice = { kind: 'skill', attackerId: 'a', skillSlug: 'perception', specialisation: null, difficulty: 'hard' };
const attack: AttackChoice = {
  kind: 'attack', attackerId: 'a', weaponSlug: 'sword', targetId: 't', aim: false, charge: false, calledShot: false, calledLocation: null,
};

describe('signed', () => {
  it('prefixes the sign, with a true minus', () => {
    expect(signed(10)).toBe('+10');
    expect(signed(-20)).toBe('−20');
    expect(signed(0)).toBe('+0');
  });
});

describe('sendRoll', () => {
  it("posts a skill test with the attacker's rollRef and the difficulty", async () => {
    const calls = stub(skillBody);
    const out = await sendRoll(skill, encounter());
    expect(calls).toEqual([
      {
        url: '/api/roll/skill-test',
        body: { subjectRef: { kind: 'statBlock', id: null, slug: 'hans' }, skillSlug: 'perception', specialisation: null, difficulty: 'hard' },
      },
    ]);
    expect(out.kind).toBe('skill');
  });

  it("posts an attack with the target's current wounds", async () => {
    const calls = stub(attackBody());
    await sendRoll({ ...attack, aim: true, calledShot: true, calledLocation: 'Head' }, encounter(8));
    await sendRoll(attack, encounter(3));
    expect(calls[0].url).toBe('/api/roll/attack');
    expect(calls[0].body).toMatchObject({
      attackerRef: { slug: 'hans' }, targetRef: { slug: 'bandit' }, weaponSlug: 'sword', targetWoundsRemaining: 8,
      aim: true, charge: false, calledShot: true, calledLocation: 'Head',
    });
    expect(calls[0].body).not.toHaveProperty('modifier');
    expect(calls[1].body).toMatchObject({ targetWoundsRemaining: 3 });
  });

  it('sends a null target when none is chosen', async () => {
    const calls = stub(attackBody());
    await sendRoll({ ...attack, targetId: null }, encounter());
    expect(calls[0].body).toMatchObject({ targetRef: null, targetWoundsRemaining: null });
  });

  it('refuses when the target has left', async () => {
    const calls = stub(attackBody());
    await expect(sendRoll(attack, encounter(8, false))).rejects.toThrow('is no longer in this encounter.');
    expect(calls).toHaveLength(0);
  });

  it('refuses when the attacker has left', async () => {
    stub(skillBody);
    await expect(sendRoll({ ...skill, attackerId: 'gone' }, encounter())).rejects.toThrow('is no longer in this encounter.');
  });
});

describe('describeRoll', () => {
  it('describes a skill test', () => {
    const result = skillBody as SkillTestRoll;
    expect(describeRoll('Hans', skill, { kind: 'skill', result })).toBe(
      'Hans, Perception test (Hard −20): rolled 15 against 20, passed by 0 degrees.',
    );
    expect(describeRoll('Hans', skill, { kind: 'skill', result: { ...result, success: false, degrees: 1 } })).toContain('failed by 1 degree.');
  });

  it('describes a called shot attack with its modifier', () => {
    const result = attackBody({ modifier: -10 }, hitResult({ calledShot: true })) as AttackRoll;
    const text = describeRoll('Hans', attack, { kind: 'attack', result });
    expect(text).toContain('Called shot: Head.');
    expect(text).toContain('modifier −10');
    expect(text).not.toContain('Location roll');
  });

  it('names the attacker and target by combatant label, not referent name', () => {
    const result = attackBody({}, hitResult()) as AttackRoll;
    expect(describeRoll('Hans A', attack, { kind: 'attack', result }, 'Bandit C')).toContain('Hans A attacks Bandit C with Sword (');
    expect(describeRoll('Hans A', attack, { kind: 'attack', result })).toContain('Hans A attacks with Sword (');
  });

  it('keeps the location roll and omits a zero modifier on a plain attack', () => {
    const result = attackBody({}, hitResult()) as AttackRoll;
    const text = describeRoll('Hans', attack, { kind: 'attack', result });
    expect(text).toContain('Location roll 12: Head.');
    expect(text).not.toContain('modifier');
  });
});

describe('failed', () => {
  it('reads success for a skill test and hit for an attack', () => {
    expect(failed({ kind: 'skill', result: { ...skillBody, success: false } as SkillTestRoll })).toBe(true);
    expect(failed({ kind: 'skill', result: skillBody as SkillTestRoll })).toBe(false);
    expect(failed({ kind: 'attack', result: attackBody({ hit: false }) as AttackRoll })).toBe(true);
    expect(failed({ kind: 'attack', result: attackBody() as AttackRoll })).toBe(false);
  });
});

describe('canRetarget', () => {
  it('is false only once the attack target has left the document', () => {
    expect(canRetarget(attack, encounter())).toBe(true);
    expect(canRetarget(attack, encounter(8, false))).toBe(false);
    expect(canRetarget({ ...attack, targetId: null }, encounter(8, false))).toBe(true);
    expect(canRetarget(skill, encounter(8, false))).toBe(true);
  });
});

describe('buildExpression', () => {
  it('builds count, sides and signed modifier', () => {
    expect(buildExpression(10, 2, -3)).toBe('2d10-3');
    expect(buildExpression(10, 1, 5)).toBe('1d10+5');
    expect(buildExpression(100, 4, 0)).toBe('1d100');
    expect(buildExpression(10, 12, 0)).toBe('10d10');
  });
  it('treats a blank modifier as 0 and clamps to -99..99', () => {
    expect(buildExpression(10, 1, NaN)).toBe('1d10');
    expect(buildExpression(10, 1, 150)).toBe('1d10+99');
    expect(buildExpression(10, 0, -150)).toBe('1d10-99');
  });
});

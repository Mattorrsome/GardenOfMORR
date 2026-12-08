import { useRef, useState } from 'react';
import { apiPost } from '../../lib/api-client';
import { FortuneControl } from './FortuneControl';
import {
  attackRollSchema,
  expressionRollSchema,
  fearRollSchema,
  type AttackRoll,
  type Combatant,
  type FearRoll,
  type Resolution,
} from './schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

export interface ApplyDamageRequest {
  combatantId: string;
  amount: number;
  location: string | null;
  unarmed: boolean;
}

interface Props {
  subject: Combatant;
  resolution: Resolution | undefined;
  others: { combatant: Combatant; resolution: Resolution | undefined }[];
  announce: (text: string) => void;
  onApplyDamage: (request: ApplyDamageRequest) => void;
  /** `serverLogged`: the server already wrote this spend to the log (Fortune initiative). */
  onSpendFortune: (reason: string, serverLogged: boolean) => void;
  onRestoreFortune: () => void;
  /** Fortune "Extra 1d10 on Initiative": the server rolls the d10 and re-sorts the order; resolves whether it landed. */
  onFortuneInitiative: () => Promise<boolean>;
}

/** The working, as text: every die, the target, the outcome. Display only -- the server did the sums. */
export function describeAttack(r: AttackRoll): string {
  const head = `${r.attacker.name} attacks with ${r.weapon.name} (${r.characteristic} ${r.target}): rolled ${r.attackRoll}, ${
    r.hit ? (r.autoHit ? 'auto-hit' : `hit, ${r.degrees} degrees`) : 'miss'
  }.`;
  const h = r.hitResult;
  if (!h) return head;
  const dice = `damage dice ${h.damageDice.join(', ') || 'none'}${
    h.furyConfirms.length ? `, Ulric's Fury confirms ${h.furyConfirms.map((c) => `${c.roll} ${c.passed ? 'passed' : 'failed'}`).join(', ')}` : ''
  }`;
  const reduction =
    h.damageAfterReduction === null
      ? ''
      : ` Target TB ${h.targetToughnessBonus}, armour ${h.effectiveArmourPoints}: ${h.damageAfterReduction} after reduction.`;
  return `${head} Location roll ${h.locationRoll}: ${h.location ?? 'none'}. Flat damage ${h.flatDamage}, ${dice}; ${h.damageBeforeReduction} before reduction.${reduction}`;
}

export function describeFear(r: FearRoll): string {
  const outcome =
    r.kind === 'fear' ? (r.success ? 'passed' : 'failed, frightened') : r.success ? 'passed' : 'failed, terrified';
  return `${r.subject.name} ${r.kind} test (target ${r.target}): rolled ${r.roll}, ${outcome}.${
    r.insanityPointOffered ? ` Offers ${r.insanityPointOffered} Insanity Point${r.breakingPointOffered ? ' (breaking point reached)' : ''}.` : ''
  }`;
}

export function RollPanel({ subject, resolution, others, announce, onApplyDamage, onSpendFortune, onRestoreFortune, onFortuneInitiative }: Props) {
  const [weaponSlug, setWeaponSlug] = useState('');
  const [targetId, setTargetId] = useState('');
  const [expression, setExpression] = useState('1d10');
  const [attack, setAttack] = useState<AttackRoll | null>(null);
  const [last, setLast] = useState<(() => Promise<void>) | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fortuneBusy, setFortuneBusy] = useState(false);

  const rollRef = resolution?.status === 'resolved' ? resolution.rollRef : null;
  const disabledReason = rollRef ? null : 'This combatant no longer resolves, so it cannot roll. Wounds stay editable.';
  // A stat block's `unarmed` row is the panel's own "Unarmed" option (the server never carries it).
  const weapons = (resolution?.character?.weapons ?? resolution?.statBlock?.weapons ?? []).filter((w) => w.slug !== 'unarmed');
  const target = others.find((o) => o.combatant.id === targetId);
  // A roll answered after the target changed belongs to the old target: drop it.
  const currentTarget = useRef(targetId);
  currentTarget.current = targetId;

  const run = async (fn: () => Promise<void>) => {
    setLast(() => fn);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    }
  };

  const doAttack = () =>
    run(async () => {
      const rolledFor = targetId;
      const result = await apiPost(
        '/api/roll/attack',
        {
          attackerRef: rollRef,
          weaponSlug: weaponSlug || null,
          targetRef: target?.resolution?.rollRef ?? null,
          targetWoundsRemaining: target ? target.combatant.wounds.current : null,
        },
        attackRollSchema,
      );
      if (rolledFor !== currentTarget.current) return;
      setAttack(result);
      announce(describeAttack(result));
    });

  const doFear = (kind: 'fear' | 'terror') =>
    run(async () => {
      const result: FearRoll = await apiPost('/api/roll/fear', { targetRef: rollRef, kind }, fearRollSchema);
      announce(describeFear(result));
    });

  const doExpression = (expr: string) =>
    run(async () => {
      const result = await apiPost('/api/roll', { expression: expr }, expressionRollSchema);
      announce(`${subject.label} rolls ${result.expression}: dice ${result.dice.join(', ')}, total ${result.total}.`);
    });

  const hit = attack?.hitResult;
  const canApply = Boolean(attack?.hit && hit && target?.resolution?.status === 'resolved');

  return (
    <section aria-labelledby="roll-heading">
      <h2 id="roll-heading">Roll for {subject.label}</h2>
      {disabledReason ? <p>{disabledReason}</p> : null}
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="mr-1">Weapon</span>
          <select value={weaponSlug} onChange={(e) => setWeaponSlug(e.target.value)} className="border border-ink bg-parchment-light">
            <option value="">Unarmed</option>
            {weapons.map((w) => (
              <option key={w.slug} value={w.slug}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mr-1">Target</span>
          <select value={targetId} onChange={(e) => {
              setTargetId(e.target.value);
              setAttack(null);
              setLast(null); // a Fortune reroll of the old roll would target the old combatant
            }} className="border border-ink bg-parchment-light">
            <option value="">No target</option>
            {others.map((o) => (
              <option key={o.combatant.id} value={o.combatant.id}>
                {o.combatant.label}
              </option>
            ))}
          </select>
        </label>
        <Tooltip text="Roll the selected attack against the target">
          <button type="button" data-roll-primary disabled={!rollRef} className="btn btn-primary" onClick={doAttack}>
            Roll attack
          </button>
        </Tooltip>
        <Tooltip text="Roll a Fear test for the target">
          <button type="button" disabled={!rollRef} className="btn" onClick={() => doFear('fear')}>
            Fear test
          </button>
        </Tooltip>
        <Tooltip text="Roll a Terror test for the target">
          <button type="button" disabled={!rollRef} className="btn" onClick={() => doFear('terror')}>
            Terror test
          </button>
        </Tooltip>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="mr-1">Dice expression</span>
          <input value={expression} onChange={(e) => setExpression(e.target.value)} className="w-28 border border-ink bg-parchment-light px-1" />
        </label>
        <Tooltip text="Roll the dice expression you typed">
          <button type="button" className="btn" onClick={() => doExpression(expression)}>
            Roll dice
          </button>
        </Tooltip>
      </div>
      {canApply && hit ? (
        <Tooltip text="Subtract this hit's damage from the target's wounds">
          <button
            type="button"
            className="btn"
            onClick={() =>
              onApplyDamage({
                combatantId: targetId,
                amount: hit.damageBeforeReduction,
                location: hit.location,
                unarmed: hit.unarmed,
              })
            }
          >
            Apply damage to {target?.combatant.label}
          </button>
        </Tooltip>
      ) : null}
      <InlineError error={error} action="roll" />
      {resolution?.characterState ? (
        <FortuneControl
          label={subject.label}
          state={resolution.characterState}
          canReroll={last !== null}
          onReroll={() => last && void run(last)}
          busy={fortuneBusy}
          onSpend={(reason, extraRoll) => {
            // A refused initiative roll must not cost the point.
            if (extraRoll) {
              setFortuneBusy(true);
              void onFortuneInitiative()
                .then((ok) => ok && onSpendFortune(reason, true))
                .finally(() => setFortuneBusy(false));
            } else onSpendFortune(reason, false);
          }}
          onRestore={onRestoreFortune}
        />
      ) : null}
    </section>
  );
}


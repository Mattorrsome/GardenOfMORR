import { useState } from 'react';
import { apiPost } from '../../lib/api-client';
import { expressionRollSchema, fearRollSchema, type FearRoll, type RollRef } from './schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

export function describeFear(r: FearRoll, label: string): string {
  const outcome =
    r.kind === 'fear' ? (r.success ? 'passed' : 'failed, frightened') : r.success ? 'passed' : 'failed, terrified';
  return `${label} ${r.kind} test (target ${r.target}): rolled ${r.roll}, ${outcome}.${
    r.insanityPointOffered ? ` Offers ${r.insanityPointOffered} Insanity Point${r.breakingPointOffered ? ' (breaking point reached)' : ''}.` : ''
  }`;
}

/** Rolls that are not skill tests or weapon attacks: Fear, Terror, a typed dice expression, and an Unarmed attack. */
export function OtherRolls({
  rollRef,
  label,
  onResult,
  onUnarmed,
}: {
  rollRef: RollRef | null;
  label: string;
  onResult: (text: string) => void;
  onUnarmed: () => void;
}) {
  const [expression, setExpression] = useState('1d10');
  const [error, setError] = useState<unknown>(null);

  const run = async (fn: () => Promise<string>) => {
    setError(null);
    try {
      onResult(await fn());
    } catch (e) {
      setError(e);
    }
  };

  const doFear = (kind: 'fear' | 'terror') =>
    run(async () => describeFear(await apiPost('/api/roll/fear', { targetRef: rollRef, kind }, fearRollSchema), label));

  const doExpression = () =>
    run(async () => {
      const result = await apiPost('/api/roll', { expression }, expressionRollSchema);
      return `${label} rolls ${result.expression}: dice ${result.dice.join(', ')}, total ${result.total}.`;
    });

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Tooltip text="Attack without a weapon">
        <button type="button" disabled={!rollRef} className="btn" onClick={onUnarmed}>
          Unarmed attack
        </button>
      </Tooltip>
      <Tooltip text="Roll a Fear test for the target">
        <button type="button" disabled={!rollRef} className="btn" onClick={() => void doFear('fear')}>
          Fear test
        </button>
      </Tooltip>
      <Tooltip text="Roll a Terror test for the target">
        <button type="button" disabled={!rollRef} className="btn" onClick={() => void doFear('terror')}>
          Terror test
        </button>
      </Tooltip>
      <label>
        <span className="mr-1">Dice expression</span>
        <input value={expression} onChange={(e) => setExpression(e.target.value)} className="control-h w-28 border border-ink bg-parchment-light px-1" />
      </label>
      <Tooltip text="Roll the dice expression you typed">
        <button type="button" className="btn" onClick={() => void doExpression()}>
          Roll dice
        </button>
      </Tooltip>
      <InlineError error={error} action="roll" />
    </div>
  );
}

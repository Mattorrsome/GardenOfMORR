import { useState } from 'react';
import { apiPost } from '../../lib/api-client';
import { criticalRollSchema, type CriticalRoll, type DamageResult } from './schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

interface Props {
  result: DamageResult;
  label: string;
  isCharacter: boolean;
  announce: (text: string) => void;
  onAcceptInsanity: () => void;
  onClearCritical: () => void;
}

/** Appears only when the server says `criticalOffered`. Everything here is an offer the GM may ignore. */
export function CriticalOffer({ result, label, isCharacter, announce, onAcceptInsanity, onClearCritical }: Props) {
  const [effect, setEffect] = useState<CriticalRoll | null>(null);
  const [error, setError] = useState<unknown>(null);
  if (!result.criticalOffered) return null;

  const rollEffect = async () => {
    setError(null);
    try {
      const r = await apiPost(
        '/api/roll/critical',
        { location: result.location, criticalValue: result.criticalValue },
        criticalRollSchema,
      );
      setEffect(r);
      announce(
        `${label} critical: rolled ${r.roll} on the +${r.criticalValue} column, effect ${r.effectNumber}, ${r.criticalLocation}. ${r.effectText ?? ''}`,
      );
    } catch (e) {
      setError(e);
    }
  };

  return (
    <section aria-labelledby="crit-heading" className="border-2 border-ink p-2">
      <h2 id="crit-heading">
        <span aria-hidden="true">⚠ </span>Critical hit on {label}
      </h2>
      <p>
        Critical Value {result.criticalValue}
        {result.criticalLocation ? ` at ${result.criticalLocation}` : ''}. Offered: {result.insanityPointOffered} Insanity Point
        {result.breakingPointOffered ? ' (reaches the breaking point)' : ''}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Tooltip text="Roll on the critical table for this hit location">
          <button type="button" className="min-h-11 px-2" disabled={!result.criticalLocation} onClick={rollEffect}>
            Roll critical effect
          </button>
        </Tooltip>
        {isCharacter ? (
          <Tooltip text="Add the offered Insanity Point to this character">
            <button type="button" className="min-h-11 px-2" onClick={onAcceptInsanity}>
              Accept Insanity Point
            </button>
          </Tooltip>
        ) : (
          <span>Stat block: note the Insanity Point in the log if you want it recorded.</span>
        )}
        <Tooltip text="Dismiss this critical without applying it">
          <button type="button" className="min-h-11 px-2" onClick={onClearCritical}>
            Clear Critical Value
          </button>
        </Tooltip>
      </div>
      {effect ? (
        <p>
          Effect {effect.effectNumber}: {effect.effectText ?? 'no text on file'}
        </p>
      ) : null}
      <InlineError error={error} action="roll" />
    </section>
  );
}

import { useId, useState } from 'react';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

/** A PC's XP (spec Call 1): Awarded, Spent, Available, and one signed Award box -- a negative amount
 * corrects a mistake. Never blocked; the caller saves `total + amount` and the server refuses a total
 * below Spent (`error`). */
export function XpStrip({ xp, fate, onAward, error, pending = false }: {
  xp: { total: number; spent: number; available: number }; fate: number | null; onAward: (amount: number) => void; error: unknown; pending?: boolean;
}) {
  const id = useId();
  const [amount, setAmount] = useState('');
  const value = Number(amount);
  const usable = amount.trim() !== '' && Number.isInteger(value) && value !== 0;
  return (
    <section aria-label="Experience" className="mb-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span>Awarded <strong className="text-ink">{xp.total}</strong></span>
        <span>Spent <strong className="text-ink">{xp.spent}</strong></span>
        <span><span className="text-button">Available</span> <strong className="text-ink">{xp.available}</strong></span>
        {fate === null ? null : <span>Fate <strong className="text-ink">{fate}</strong></span>}
        <span className="inline-flex items-center gap-1">
          <label htmlFor={id} className="[font-variant-caps:all-small-caps]">
            Award XP
          </label>
          <input id={id} type="number" step={1} className="control-h w-24" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Tooltip text={usable ? 'Add this amount to the XP awarded (negative takes it away)' : 'Type a whole number first'}>
            <button
              type="button"
              className="btn"
              aria-disabled={!usable || pending || undefined}
              onClick={() => {
                if (!usable || pending) return;
                onAward(value);
                setAmount('');
              }}
            >
              Award
            </button>
          </Tooltip>
        </span>
      </div>
      <InlineError error={error} action="award XP" />
    </section>
  );
}

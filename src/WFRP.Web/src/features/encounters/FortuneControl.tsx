import { useState } from 'react';
import { Tooltip } from '../shared/Tooltip';
const SPENDS = [
  { reason: 'Re-roll a failed test', reroll: true, extraRoll: false },
  { reason: 'Extra parry or dodge', reroll: false, extraRoll: false },
  { reason: 'Extra 1d10 on Initiative', reroll: false, extraRoll: true },
  { reason: 'Extra half action', reroll: false, extraRoll: false },
] as const;

interface Props {
  label: string;
  state: { fortune: number; fate: number };
  canReroll: boolean;
  /** Re-sends the last failed roll; resolves whether it landed. A refused re-roll costs no point. */
  onReroll: () => Promise<boolean>;
  onSpend: (reason: string, extraRoll: boolean) => void;
  /** A Fortune initiative request is in flight: no spend may start. */
  busy?: boolean;
  onRestore: () => void;
}

/** Offers only: a spend writes `state.fortune - 1` to the character (never below 0) when the GM chooses it. */
export function FortuneControl({ label, state, canReroll, onReroll, onSpend, onRestore, busy = false }: Props) {
  const [rerolling, setRerolling] = useState(false);
  const none = state.fortune <= 0;
  return (
    <fieldset>
      <legend>
        Fortune for {label}: {state.fortune} of {state.fate}
      </legend>
      {none ? <p className="m-0">No Fortune Points left to spend.</p> : null}
      <div className="flex flex-wrap gap-2">
        {SPENDS.map((s) => (
          <Tooltip key={s.reason} text={`Spend one Fortune Point: ${s.reason.toLowerCase()}`}>
            <button
              type="button"
              disabled={none || busy || rerolling || (s.reroll && !canReroll)}
              className="btn"
              onClick={() => {
                if (!s.reroll) return onSpend(s.reason, s.extraRoll);
                setRerolling(true);
                void onReroll()
                  .then((ok) => ok && onSpend(s.reason, false))
                  .finally(() => setRerolling(false));
              }}
            >
              Spend Fortune: {s.reason}
            </button>
          </Tooltip>
        ))}
        <Tooltip text="Refill Fortune to the character's Fate total">
          <button type="button" className="btn" onClick={onRestore}>
            Restore Fortune
          </button>
        </Tooltip>
      </div>
    </fieldset>
  );
}

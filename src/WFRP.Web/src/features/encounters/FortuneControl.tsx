import { ConfirmDialog } from '../shared/ConfirmDialog';
import { Tooltip } from '../shared/Tooltip';
const SPENDS = [
  { reason: 'Extra parry or dodge', extraRoll: false },
  { reason: 'Extra 1d10 on Initiative', extraRoll: true },
  { reason: 'Extra half action', extraRoll: false },
] as const;

interface Props {
  label: string;
  state: { fortune: number; fate: number };
  onSpend: (reason: string, extraRoll: boolean) => void;
  /** A Fortune initiative request is in flight: no spend may start. */
  busy?: boolean;
  onRestore: () => void;
  onBurnFate: () => void;
}

/** Offers only: a spend writes `state.fortune - 1` to the character (never below 0) when the GM chooses it. */
export function FortuneControl({ label, state, onSpend, onRestore, onBurnFate, busy = false }: Props) {
  const none = state.fortune <= 0;
  return (
    <fieldset>
      <legend>
        <span className="stat-label">Fortune</span> {state.fortune} · Fate {state.fate}
        <span className="sr-only"> for {label}</span>
      </legend>
      {none ? <p className="m-0">No Fortune Points left to spend.</p> : null}
      <div className="flex flex-wrap gap-2">
        {SPENDS.map((s) => (
          <Tooltip key={s.reason} text={`Spend one Fortune Point: ${s.reason.toLowerCase()}`}>
            <button
              type="button"
              disabled={none || busy}
              className="btn"
              onClick={() => onSpend(s.reason, s.extraRoll)}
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
        {/* Stays rendered at 0 Fate (aria-disabled) so focus survives burning the last point. */}
        <ConfirmDialog
          title="Burn a Fate Point?"
          confirmLabel="Burn Fate Point"
          confirmTooltip="Permanently spend one Fate Point to cheat death"
          onConfirm={onBurnFate}
          trigger={(open) => (
            <Tooltip text={state.fate > 0 ? 'Burn a Fate Point to cheat death' : 'No Fate Points left to burn'}>
              <button type="button" className="btn" aria-disabled={state.fate <= 0 || undefined} onClick={state.fate > 0 ? open : undefined}>
                Burn Fate
              </button>
            </Tooltip>
          )}
        />
      </div>
    </fieldset>
  );
}

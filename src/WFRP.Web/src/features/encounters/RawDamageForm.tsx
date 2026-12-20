import { useRef, useState } from 'react';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';
import type { Combatant } from './schemas';

export interface ApplyDamageRequest {
  combatantId: string;
  amount: number;
  location: string | null;
  unarmed: boolean;
  ignoreArmour: boolean;
}

/** Raw damage for the viewed combatant. The panel remounts it per combatant (`key={combatant.id}`), so state resets. */
export function RawDamageForm({
  combatant,
  locations,
  toughnessBonus,
  onCancel,
  onApply,
}: {
  combatant: Combatant;
  /** One per distinct location in table order; armour as served (AD-13). */
  locations: { location: string; armourPoints: number; soak: number }[];
  toughnessBonus: number | null;
  onCancel: () => void;
  /** Resolves null when applied, else the refusal message. */
  onApply: (req: ApplyDamageRequest) => Promise<string | null>;
}) {
  const [amount, setAmount] = useState('');
  const [location, setLocation] = useState('');
  const [ignoreArmour, setIgnoreArmour] = useState(false);
  const [formWarning, setFormWarning] = useState<string | null>(null);
  const locationRef = useRef<HTMLSelectElement>(null);
  const picked = locations.find((l) => l.location === location);
  // AD-13: every figure is the server's; Ignore armour shows TB alone (its soak with 0 armour).
  const soakLine =
    toughnessBonus === null ? null
    : ignoreArmour ? `TB ${toughnessBonus} · Armour 0 · Soak ${toughnessBonus}`
    : picked ? `TB ${toughnessBonus} · Armour ${picked.armourPoints} · Soak ${picked.soak}`
    : `TB ${toughnessBonus}`;
  const amountRef = useRef<HTMLInputElement>(null);
  // A ref, not state: a second submit in the same tick must already see the first.
  const sending = useRef(false);

  return (
    <form
      aria-label={`Apply raw damage to ${combatant.label}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (sending.current) return;
        if (!/^\d+$/.test(amount.trim())) {
          setFormWarning('Enter raw damage as a whole number, 0 or more.');
          amountRef.current?.focus();
          return;
        }
        const raw = Number(amount);
        if (!ignoreArmour && !location) {
          setFormWarning('Pick a hit location, or tick Ignore armour.');
          locationRef.current?.focus();
          return;
        }
        sending.current = true;
        void onApply({
          combatantId: combatant.id,
          amount: raw,
          location: ignoreArmour ? null : location,
          unarmed: false,
          ignoreArmour,
        })
          .then((refusal) => {
            setFormWarning(refusal);
            if (refusal === null) setAmount('');
          })
          .finally(() => {
            sending.current = false;
          });
      }}
    >
      <label className="mb-3 flex items-center gap-2">
        <span>Raw damage</span>
        <input
          data-damage-amount
          ref={amountRef}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setFormWarning(null);
          }}
          inputMode="numeric"
          className="control-h w-16 border border-ink bg-parchment-light px-1"
        />
      </label>
      <label className="mb-3 flex items-center gap-2">
        <span>Hit location</span>
        <select
          ref={locationRef}
          value={location}
          disabled={ignoreArmour}
          onChange={(e) => {
            setLocation(e.target.value);
            setFormWarning(null);
          }}
          className="control-h border border-ink bg-parchment-light"
        >
          <option value="">Pick a location…</option>
          {locations.map((l) => (
            <option key={`loc-${l.location}`} value={l.location}>
              {l.location} {l.armourPoints}
            </option>
          ))}
        </select>
      </label>
      <label className="mb-3 flex control-h items-center gap-2">
        <input
          type="checkbox"
          checked={ignoreArmour}
          onChange={(e) => {
            setIgnoreArmour(e.target.checked);
            setFormWarning(null);
          }}
        />{' '}
        Ignore armour
      </label>
      {soakLine && <p className="mb-3 text-ink-muted">{soakLine}</p>}
      <div className="mb-2 min-h-[1lh]">
        <NoMatchStatus text={formWarning} />
      </div>
      <div className="flex justify-between gap-2">
        <Tooltip text="Subtract this damage from the selected combatant's wounds">
          <button type="submit" className="btn btn-primary">
            Apply damage
          </button>
        </Tooltip>
        <Tooltip text="Close this dialog">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </Tooltip>
      </div>
    </form>
  );
}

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
  onApply,
}: {
  combatant: Combatant;
  locations: string[];
  /** Resolves null when applied, else the refusal message. */
  onApply: (req: ApplyDamageRequest) => Promise<string | null>;
}) {
  const [amount, setAmount] = useState('');
  const [location, setLocation] = useState('');
  const [ignoreArmour, setIgnoreArmour] = useState(false);
  const [formWarning, setFormWarning] = useState<string | null>(null);
  const locationRef = useRef<HTMLSelectElement>(null);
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
      <h2>Apply raw damage to {combatant.label}</h2>
      <label className="mr-3">
        <span className="mr-1">Raw damage</span>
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
      <label className="mr-3">
        <span className="mr-1">Hit location</span>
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
            <option key={`loc-${l}`} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="mr-3 inline-flex control-h items-center gap-1">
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
      <Tooltip text="Subtract this damage from the selected combatant's wounds">
        <button type="submit" className="btn">
          Apply damage
        </button>
      </Tooltip>
      <div className="ml-auto min-h-[1lh]">
        <NoMatchStatus text={formWarning} />
      </div>
    </form>
  );
}

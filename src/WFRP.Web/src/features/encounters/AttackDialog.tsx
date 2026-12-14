import { useId, useRef, useState } from 'react';
import { RollDialog } from './RollDialog';
import { describeRoll, type AttackChoice, type RollOutcome, type WeaponPick } from './rolls';

export interface AttackTarget {
  id: string;
  label: string;
  /** The target's Resolution.hitLocations, from the server. */
  locations: string[];
}

const selectClass = 'control-h border border-ink bg-parchment-light px-1';

/** Asked when a weapon is clicked in the combatant panel: pick a target and options, then Roll. */
export function AttackDialog({ label, weapon, targets, initialTargetId, onRoll, onClose }: {
  label: string;
  weapon: WeaponPick;
  /** Other non-manual, resolved combatants, in turn order. */
  targets: AttackTarget[];
  /** The attacker's previous target if still listed (a previous No target counts), else the first, else null. */
  initialTargetId: string | null;
  /** Rejects with the refusal (an Error whose message is the rule text). */
  onRoll: (choice: Omit<AttackChoice, 'kind' | 'attackerId' | 'weaponSlug'>) => Promise<RollOutcome>;
  onClose: () => void;
}) {
  const ids = useId();
  const locationSelect = useRef<HTMLSelectElement>(null);
  const [targetId, setTargetId] = useState<string | null>(initialTargetId);
  const [aim, setAim] = useState(false);
  const [charge, setCharge] = useState(false);
  const [calledShot, setCalledShot] = useState(false);
  const [calledLocation, setCalledLocation] = useState('');

  const target = targets.find((t) => t.id === targetId);
  const canCall = target !== undefined;

  return (
    <RollDialog
      heading={`${label} attacks with ${weapon.name}`}
      rollTooltip="Roll the attack"
      renderResult={(outcome) => <p className="m-0">{describeRoll(label, { kind: 'attack', attackerId: '', weaponSlug: weapon.weaponSlug, targetId, aim, charge, calledShot, calledLocation: null }, outcome, target?.label)}</p>}
      onClose={onClose}
      onSubmit={() => {
        const calling = calledShot && canCall;
        if (calling && !calledLocation) {
          locationSelect.current?.focus();
          return 'Pick a location for the called shot.';
        }
        return onRoll({ targetId: target?.id ?? null, aim, charge, calledShot: calling, calledLocation: calling ? calledLocation : null });
      }}
    >
      <div className="mb-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          Target
          <select
            className={selectClass}
            value={target?.id ?? ''}
            onChange={(e) => {
              setTargetId(e.target.value || null);
              setCalledLocation('');
              if (!e.target.value) setCalledShot(false);
            }}
          >
            <option value="">No target</option>
            {targets.map((t) => (
              <option key={`target-${t.id}`} value={t.id}>{t.label}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={aim} onChange={(e) => { setAim(e.target.checked); if (e.target.checked) setCharge(false); }} />
          Aim +10
        </label>
        <div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={charge}
              disabled={!weapon.melee}
              aria-describedby={weapon.melee ? undefined : `${ids}-charge`}
              onChange={(e) => { setCharge(e.target.checked); if (e.target.checked) setAim(false); }}
            />
            Charge +10
          </label>
          {!weapon.melee && <p id={`${ids}-charge`} className="m-0 text-[length:var(--fs-small)]">Melee weapons only.</p>}
        </div>
        <div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={calledShot}
              disabled={!canCall}
              aria-describedby={canCall ? undefined : `${ids}-called`}
              onChange={(e) => { setCalledShot(e.target.checked); setCalledLocation(''); }}
            />
            Called shot −20
          </label>
          {!canCall && <p id={`${ids}-called`} className="m-0 text-[length:var(--fs-small)]">Pick a target to call a shot.</p>}
        </div>
        {calledShot && target && (
          <label className="flex flex-col gap-1">
            Called location
            <select ref={locationSelect} className={selectClass} value={calledLocation} onChange={(e) => setCalledLocation(e.target.value)}>
              <option value="">Pick a location…</option>
              {target.locations.map((name, i) => (
                <option key={`loc-${i}-${name}`} value={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
    </RollDialog>
  );
}

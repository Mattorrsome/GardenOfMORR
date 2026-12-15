import { useId, useRef, useState } from 'react';
import { RollOutcomeView } from './RollOutcomeView';
import { RollDialog } from './RollDialog';
import { signed, type AttackChoice, type FortuneOffer, type RolledOutcome, type WeaponPick } from './rolls';
import type { AttackRoll } from './schemas';

export interface AttackTarget {
  id: string;
  label: string;
  /** The target's Resolution.hitLocations, from the server. */
  locations: string[];
}

const selectClass = 'control-h border border-ink bg-parchment-light px-1';

/** The attack's working, one line per step. Display only: the server did the sums (AD-13). */
export function AttackWorking({ r }: { r: AttackRoll }) {
  const h = r.hitResult;
  const degrees = r.degrees === 1 ? 'degree' : 'degrees';
  const outcome = !r.hit ? 'a miss' : r.autoHit ? 'an automatic hit' : <>a hit, <strong>{r.degrees}</strong> {degrees}</>;
  const reduction = h && h.damageAfterReduction !== null ? (h.targetToughnessBonus ?? 0) + (h.effectiveArmourPoints ?? 0) : null;
  return (
    <>
      {r.weapon.name} ({r.characteristic} <strong>{r.target}</strong>{r.modifier ? <>, modifier {signed(r.modifier)}</> : null}) Attack:
      <br />
      Rolled <strong>{r.attackRoll}</strong>, {outcome}.
      {h && (
        <>
          <br />
          Location: {h.location ?? 'none'}{h.calledShot ? ' (called shot)' : ''}.
          <br />
          Base damage <strong>{h.damageBeforeReduction}</strong>.
          {reduction !== null && (
            <>
              <br />
              Damage Reduction: <strong>{reduction}</strong>.
              <br />
              Total {h.damageBeforeReduction}-{reduction} = <strong>{h.damageAfterReduction} dmg</strong>.
            </>
          )}
        </>
      )}
    </>
  );
}

/** Asked when a weapon is clicked in the combatant panel: pick a target and options, then Roll. */
export function AttackDialog({ label, weapon, targets, initialTargetId, onRoll, onApply, fortuneFor, onClose }: {
  label: string;
  weapon: WeaponPick;
  /** Other non-manual, resolved combatants, in turn order. */
  targets: AttackTarget[];
  /** The attacker's previous target if still listed (a previous No target counts), else the first, else null. */
  initialTargetId: string | null;
  /** Rejects with the refusal (an Error whose message is the rule text). */
  onRoll: (choice: Omit<AttackChoice, 'kind' | 'attackerId' | 'weaponSlug'>) => Promise<RolledOutcome>;
  /** Applies this hit's damage to its target; resolves null when applied, else the refusal. */
  onApply: (rolled: RolledOutcome) => Promise<string | null>;
  fortuneFor: (rolled: RolledOutcome) => FortuneOffer | null;
  onClose: () => void;
}) {
  const ids = useId();
  const locationSelect = useRef<HTMLSelectElement>(null);
  const [targetId, setTargetId] = useState<string | null>(initialTargetId);
  const [aim, setAim] = useState(false);
  const [charge, setCharge] = useState(false);
  const [calledShot, setCalledShot] = useState(false);
  const [calledLocation, setCalledLocation] = useState('');

  // Apply acts on the result on screen only: marked here, as the view remounts while a later roll spins.
  const applied = useRef(new WeakSet<RolledOutcome>());
  const applying = useRef(new WeakSet<RolledOutcome>());
  const apply = async (rolled: RolledOutcome) => {
    if (applying.current.has(rolled)) return 'That damage is already being applied.';
    applying.current.add(rolled);
    try {
      const refusal = await onApply(rolled);
      if (refusal === null) applied.current.add(rolled);
      return refusal;
    } finally {
      applying.current.delete(rolled);
    }
  };

  const target = targets.find((t) => t.id === targetId);
  const canCall = target !== undefined;

  return (
    <RollDialog
      heading={`${label} attacks with ${weapon.name}`}
      rollTooltip="Roll the attack"
      renderResult={(rolled, actions) => {
        const hit = rolled.outcome.kind === 'attack' ? rolled.outcome.result.hitResult : null;
        const { choice } = rolled;
        const rolledTarget = choice.kind === 'attack' ? targets.find((t) => t.id === choice.targetId) : undefined;
        const fortune = fortuneFor(rolled);
        return (
          <RollOutcomeView
            text={rolled.outcome.kind === 'attack' ? <AttackWorking r={rolled.outcome.result} /> : rolled.text}
            applied={applied.current.has(rolled)}
            apply={hit && rolledTarget ? { targetLabel: rolledTarget.label, amount: hit.damageAfterReduction ?? hit.damageBeforeReduction, onApply: () => apply(rolled) } : null}
            fortune={fortune && { left: fortune.left, onReroll: () => actions.reroll(fortune.onReroll) }}
          />
        );
      }}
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

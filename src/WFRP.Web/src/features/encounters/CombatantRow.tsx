import { useState } from 'react';
import { StatBlock } from '../stat-block/StatBlock';
import { toStatBlockData } from '../bestiary/StatBlockAdapter';
import { characterStatBlockToData } from '../character-builder/characterStatBlockAdapter';
import type { Combatant, Resolution, WoundState } from './schemas';
import { Tooltip } from '../shared/Tooltip';
import { ConfirmDialog } from '../shared/ConfirmDialog';

/** Text label + icon per state: wound and critical state are never conveyed by colour alone. */
export const woundStateDisplay: Record<WoundState, { label: string; icon: string }> = {
  Unhurt: { label: 'Unhurt', icon: '♥' },
  LightlyWounded: { label: 'Lightly Wounded', icon: '◐' },
  HeavilyWounded: { label: 'Heavily Wounded', icon: '◑' },
  AtZero: { label: 'At 0 wounds', icon: '✕' },
};

export interface CombatantRowProps {
  combatant: Combatant;
  resolution: Resolution | undefined;
  isActive: boolean;
  index: number;
  count: number;
  onChange: (patch: Partial<Combatant>) => void;
  onMove: (delta: -1 | 1) => void;
  onDrop: () => void;
  onSelect: () => void;
  selected: boolean;
}

export function WoundsReadout({ combatant, state }: { combatant: Combatant; state: WoundState }) {
  const display = woundStateDisplay[state];
  const { current, max } = combatant.wounds;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular-nums font-bold">
        <span className="sr-only">Wounds </span>
        {current} / {max}
      </span>
      <span
        aria-hidden="true"
        className="inline-block h-2 w-16 border border-ink bg-parchment-shade"
      >
        <span
          className="block h-full bg-ink"
          style={{ width: max > 0 ? `${Math.min(100, (current / max) * 100)}%` : '0%' }}
        />
      </span>
      <span>
        <span aria-hidden="true">{display.icon} </span>
        {display.label}
      </span>
      {combatant.criticalValue > 0 ? (
        <span>
          <span aria-hidden="true">⚠ </span>Critical Value {combatant.criticalValue}
        </span>
      ) : null}
    </span>
  );
}

export function CombatantRow(props: CombatantRowProps) {
  const { combatant, resolution, isActive, index, count, onChange, onMove, onDrop, onSelect, selected } = props;
  const [open, setOpen] = useState(false);
  const [condition, setCondition] = useState('');
  const unresolved = resolution?.status === 'unresolved';
  const state = resolution?.woundState ?? 'Unhurt';
  const panelId = `combatant-detail-${combatant.id}`;

  const statBlock = resolution?.character
    ? characterStatBlockToData(resolution.character)
    : resolution?.statBlock
      ? toStatBlockData(resolution.statBlock)
      : null;

  return (
    <li
      aria-current={isActive ? 'true' : undefined}
      data-active={isActive}
      className="border-b border-parchment-shade py-2 data-[active=true]:border-l-4 data-[active=true]:border-l-ink data-[active=true]:pl-2"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="m-0 text-[length:var(--fs-h3)]">
          {isActive ? <span className="text-[length:var(--fs-small)]">Active turn: </span> : null}
          {combatant.label}
        </h3>
        <WoundsReadout combatant={combatant} state={state} />
        <label className="inline-flex items-center gap-1">
          <span>Wounds for {combatant.label}</span>
          <input
            type="number"
            min={0}
            data-wounds-input={combatant.id}
            defaultValue={combatant.wounds.current}
            key={`${combatant.id}-${combatant.wounds.current}`}
            className="w-16 border border-ink bg-parchment-light px-1"
            onBlur={(e) => {
              const value = Number(e.currentTarget.value);
              if (Number.isInteger(value) && value >= 0 && value !== combatant.wounds.current) {
                onChange({ wounds: { ...combatant.wounds, current: value } });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        <Tooltip text="Make this combatant the one the roll panel acts for">
          <button type="button" aria-pressed={selected} onClick={onSelect} className="btn">
            {selected ? 'Rolling for this one' : 'Roll for this one'}
          </button>
        </Tooltip>
      </div>

      {unresolved ? (
        <p className="m-0 text-[length:var(--fs-small)]">
          Its {resolution?.missingId ? `referent (${resolution.missingId})` : 'referent'} no longer exists, so rolls and
          damage are unavailable for it. Wounds stay editable.
        </p>
      ) : null}
      {resolution?.disabledBookCode ? (
        <p className="m-0 text-[length:var(--fs-micro)] text-ink-muted">
          From a disabled book ({resolution.disabledBookCode})
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span>Conditions:</span>
        {combatant.conditions.length === 0 ? <span className="text-ink-muted">none</span> : null}
        {combatant.conditions.map((c) => (
          <span key={c} className="border border-ink px-1">
            {c}{' '}
            <Tooltip text={`Remove condition ${c} from ${combatant.label}`} announce={false}>
              <button
                type="button"
                className="btn btn-sm"
                aria-label={`Remove condition ${c} from ${combatant.label}`}
                onClick={() => onChange({ conditions: combatant.conditions.filter((x) => x !== c) })}
              >
                ×
              </button>
            </Tooltip>
          </span>
        ))}
        <input
          aria-label={`Add condition to ${combatant.label}`}
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          className="w-32 border border-ink bg-parchment-light px-1"
        />
        <Tooltip text="Add the condition you typed to this combatant">
          <button
            type="button"
            className="btn"
            onClick={() => {
              const next = condition.trim();
              if (next && !combatant.conditions.includes(next)) onChange({ conditions: [...combatant.conditions, next] });
              setCondition('');
            }}
          >
            Add condition
          </button>
        </Tooltip>
      </div>

      <label className="block">
        <span className="text-[length:var(--fs-small)]">Notes for {combatant.label}</span>
        <textarea
          defaultValue={combatant.notes}
          key={`${combatant.id}-notes-${combatant.notes}`}
          rows={1}
          className="block w-full border border-ink bg-parchment-light px-1"
          onBlur={(e) => e.currentTarget.value !== combatant.notes && onChange({ notes: e.currentTarget.value })}
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <Tooltip text="Show or hide this combatant's stat block">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            data-state={open ? 'open' : 'closed'}
            disabled={!statBlock}
            onClick={() => setOpen((o) => !o)}
            className="btn"
          >
            <span aria-hidden="true" className="caret" />
            Stat block for {combatant.label}
          </button>
        </Tooltip>
        <Tooltip text="Move this combatant earlier in the turn order">
          <button type="button" className="btn" disabled={index === 0} onClick={() => onMove(-1)}>
            Move {combatant.label} up
          </button>
        </Tooltip>
        <Tooltip text="Move this combatant later in the turn order">
          <button type="button" className="btn" disabled={index === count - 1} onClick={() => onMove(1)}>
            Move {combatant.label} down
          </button>
        </Tooltip>
        <ConfirmDialog
          title={`Remove ${combatant.label}?`}
          confirmLabel="Remove"
          confirmTooltip="Remove it from the encounter"
          onConfirm={onDrop}
          trigger={(open) => (
            <Tooltip text="Remove this combatant from the encounter, after you confirm">
              <button type="button" className="btn btn-danger" onClick={open}>
                Drop {combatant.label}
              </button>
            </Tooltip>
          )}
        />
      </div>
      <div id={panelId} hidden={!open}>
        {open && statBlock ? <StatBlock data={statBlock} /> : null}
      </div>
    </li>
  );
}

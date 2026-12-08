import { useState } from 'react';
import type { Combatant } from './schemas';
import { ManualEntryForm } from './ManualEntryForm';
import { Tooltip } from '../shared/Tooltip';

export interface InitiativeListProps {
  /** Server order, rendered as-is (AD-13: the client never sorts). */
  combatants: Combatant[];
  mode: 'edit' | 'run';
  /** null unless phase === 'combat'. */
  activeId: string | null;
  selectedId: string | null;
  /** True below tablet: a select instead of the list. */
  narrow: boolean;
  onSelect: (id: string) => void;
  /** Resolves whether the server accepted it. */
  onInitiative: (id: string, value: number) => Promise<boolean>;
  onAddManual: (label: string, initiative: number) => Promise<boolean>;
}

/** Editable in Run (commit on blur or Enter; the server re-sorts); plain text in Edit. */
export function InitiativeField({
  combatant,
  mode,
  onInitiative,
  compact = false,
}: {
  combatant: Combatant;
  mode: 'edit' | 'run';
  /** Narrow list column: the label stays as the accessible name only. */
  compact?: boolean;
  onInitiative: (value: number) => Promise<boolean>;
}) {
  if (mode === 'edit') {
    return compact ? (
      <span className="tabular-nums">
        <span className="sr-only">Initiative {combatant.initiative ?? 'not set'}</span>
        <span aria-hidden="true">{combatant.initiative ?? '–'}</span>
      </span>
    ) : (
      <span>Initiative {combatant.initiative ?? 'not set'}</span>
    );
  }
  return (
    <label className="inline-flex items-center gap-1">
      <span className={compact ? 'sr-only' : undefined}>Initiative for {combatant.label}</span>
      <input
        type="number"
        min={0}
        max={999}
        step={1}
        defaultValue={combatant.initiative ?? ''}
        key={`${combatant.id}-init-${combatant.initiative}`}
        className="w-16 border border-ink bg-parchment-light px-1"
        onBlur={(e) => {
          const input = e.currentTarget;
          const raw = input.value.trim();
          const value = Number(raw);
          if (raw === '' || !Number.isInteger(value) || value < 0 || value === combatant.initiative) return;
          // Refused: show the server's value again (an unchanged refetch does not remount the input).
          void onInitiative(value).then((ok) => {
            if (!ok) input.value = String(combatant.initiative ?? '');
          });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/** Red bar, decorative: the wounds are always also said as text beside it. */
export function HealthBar({ current, max }: { current: number; max: number }) {
  return (
    <span aria-hidden="true" data-health-bar className="block h-2 w-full border border-blood-dark bg-parchment">
      <span className="block h-full bg-blood" style={{ width: max > 0 ? `${Math.min(100, Math.max(0, (current / max) * 100))}%` : '0%' }} />
    </span>
  );
}

const rowClass =
  'border-b border-l-4 border-parchment-shade border-l-transparent px-2 py-1 data-[active=true]:border-l-ink not-data-[selected=true]:data-[active=true]:bg-slab-light ' +
  'data-[selected=true]:bg-gold data-[selected=true]:text-ink data-[selected=true]:outline-2 data-[selected=true]:outline-ink data-[selected=true]:-outline-offset-2';

export function InitiativeList({ combatants, mode, activeId, selectedId, narrow, onSelect, onInitiative, onAddManual }: InitiativeListProps) {
  const [adding, setAdding] = useState(false);

  const addEntry =
    mode === 'run' ? (
      <div>
        <Tooltip text="Show or hide the form that adds a manual entry to the order">
          <button
            type="button"
            aria-expanded={adding}
            aria-controls="initiative-add-entry"
            data-state={adding ? 'open' : 'closed'}
            className="btn"
            onClick={() => setAdding((a) => !a)}
          >
            <span aria-hidden="true" className="caret" />
            Add entry…
          </button>
        </Tooltip>
        <div id="initiative-add-entry" hidden={!adding}>
          {adding ? <ManualEntryForm onAdd={onAddManual} /> : null}
        </div>
      </div>
    ) : null;

  if (narrow) {
    return (
      <div>
        <label className="flex flex-wrap items-center gap-2">
          <span>Combatant</span>
          <select className="control-h border border-ink bg-parchment-light px-1" value={selectedId ?? ''} onChange={(e) => onSelect(e.target.value)}>
            {combatants.map((c) => (
              <option key={c.id} value={c.id}>
                {c.initiative ?? '–'} {c.label}
                {c.ref.type === 'manual' ? ' (manual)' : ''}
                {c.id === activeId ? ' (active turn)' : ''}
              </option>
            ))}
          </select>
        </label>
        {addEntry}
      </div>
    );
  }

  return (
    <div>
      <ol aria-label="Turn order" className="m-0 list-none p-0">
        {combatants.map((c) => {
          const manual = c.ref.type === 'manual';
          const active = c.id === activeId;
          const selected = c.id === selectedId;
          return (
            <li
              key={c.id}
              aria-current={active ? 'true' : undefined}
              data-active={active}
              data-selected={selected}
              className={`${rowClass} ${manual ? 'bg-parchment-mid italic' : ''} flex items-center gap-2`}
            >
              <InitiativeField compact combatant={c} mode={mode} onInitiative={(v) => onInitiative(c.id, v)} />
              <Tooltip text={`View ${c.label}`}>
                <button
                  type="button"
                  onClick={() => onSelect(c.id)}
                  className="btn flex-1 flex-col items-start border-transparent bg-transparent text-left text-ink hover:bg-parchment-shade"
                >
                  <span>
                    {active ? <span className="sr-only">Active turn: </span> : null}
                    {c.label}
                    {manual ? <span className="ml-2 border border-ink px-1 text-[length:var(--fs-small)] not-italic">manual</span> : null}
                    {manual ? null : <span className="sr-only"> {c.wounds.current} of {c.wounds.max} wounds</span>}
                    {selected ? <span className="sr-only"> (viewing)</span> : null}
                  </span>
                  {manual ? null : <HealthBar current={c.wounds.current} max={c.wounds.max} />}
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ol>
      {addEntry}
    </div>
  );
}

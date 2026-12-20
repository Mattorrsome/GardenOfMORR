import { useEffect, useRef, useState } from 'react';
import type { Combatant } from './schemas';
import { Tooltip } from '../shared/Tooltip';
import { CloseIcon } from '../shared/icons';
import { ConfirmDialog } from '../shared/ConfirmDialog';

/** Mirrors the server's `EncounterInitiativeEndpoints.MaxInitiative`. */
export const MaxInitiative = 999;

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
  onAddManual: (label: string, initiative: number | null) => Promise<boolean>;
  onRemove: (id: string) => void;
}

/** Plain number (red dash when unset); in Run a text button that swaps to an input. Enter/blur saves, Esc cancels. */
export function InitiativeNumber({
  combatant,
  editable,
  onInitiative,
}: {
  combatant: Combatant;
  editable: boolean;
  onInitiative: (value: number) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  const value = combatant.initiative;
  const unset = value === null;
  const dash = (
    <span className="text-blood">
      <span aria-hidden="true">–</span>
      <span className="sr-only">not set</span>
    </span>
  );
  if (!editable) return <span className="tabular-nums">{unset ? dash : value}</span>;
  if (!editing)
    return (
      <Tooltip text={`Change ${combatant.label}'s initiative`} announce={false}>
        <button
          type="button"
          className="text-button tabular-nums"
          aria-label={`Change ${combatant.label}'s initiative`}
          onClick={() => {
            cancelled.current = false;
            setEditing(true);
          }}
        >
          {unset ? dash : value}
        </button>
      </Tooltip>
    );
  return (
    <input
      type="number"
      min={0}
      max={MaxInitiative}
      step={1}
      aria-label={`Initiative for ${combatant.label}`}
      data-initiative-input={combatant.id}
      defaultValue={value ?? ''}
      ref={(el) => el?.focus()}
      className="control-h w-16 border border-ink bg-parchment-light px-1"
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        const raw = e.currentTarget.value.trim();
        const n = Number(raw);
        if (!cancelled.current && raw !== '' && Number.isInteger(n) && n >= 0 && n <= MaxInitiative && n !== value) void onInitiative(n);
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** Red bar, decorative: the wounds are always also said as text beside it. */
export function HealthBar({ current, max }: { current: number; max: number }) {
  const track = 30 + ((Math.min(55, Math.max(5, max)) - 5) * 70) / 50;
  return (
    <span aria-hidden="true" data-health-bar className="block h-2 border border-blood-dark bg-parchment" style={{ width: `${track}%` }}>
      <span className="block h-full bg-blood" style={{ width: max > 0 ? `${Math.min(100, Math.max(0, (current / max) * 100))}%` : '0%' }} />
    </span>
  );
}

const rowClass =
  'border-b border-l-4 border-parchment-shade border-l-transparent px-2 py-1 data-[active=true]:border-l-ink not-data-[selected=true]:data-[active=true]:bg-slab-light ' +
  'data-[selected=true]:bg-gold data-[selected=true]:text-ink data-[selected=true]:outline-2 data-[selected=true]:outline-ink data-[selected=true]:-outline-offset-2';

/** A GM-entered slot in the order (an event, a trap, reinforcements), laid out like a turn row. The server places it. */
function AddEntryRow({ onAdd, onDone }: { onAdd: (label: string, initiative: number | null) => Promise<boolean>; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const initiative = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => initiative.current?.focus(), []);

  const submit = async () => {
    const raw = initiative.current?.value.trim() ?? '';
    const label = name.current?.value.trim() ?? '';
    const value = Number(raw);
    // Blank means no initiative (never Number('') = 0); the server places it last.
    if (raw !== '' && (!Number.isInteger(value) || value < 0 || value > MaxInitiative)) {
      setError(`Initiative must be a whole number from 0 to ${MaxInitiative}.`);
      initiative.current?.focus();
    } else if (!label) {
      setError('Give the entry a name.');
      name.current?.focus();
    } else if (await onAdd(label, raw === '' ? null : value)) onDone();
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-parchment-shade px-2 py-1"
      onKeyDown={(e) => {
        // Enter on the ✓ / ✕ buttons keeps its button meaning.
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          void submit();
        } else if (e.key === 'Escape') onDone();
      }}
    >
      <input
        ref={initiative}
        aria-label="Entry initiative"
        placeholder="Init (optional)"
        inputMode="numeric"
        className="control-h w-16 border border-ink bg-parchment-light px-1"
      />
      <input ref={name} aria-label="Entry name" placeholder="Name" className="control-h min-w-0 flex-1 border border-ink bg-parchment-light px-1" />
      <Tooltip text="Put this entry into the turn order">
        <button type="button" className="icon-button" aria-label="Add entry" onClick={() => void submit()}>
          <span aria-hidden="true">✓</span>
        </button>
      </Tooltip>
      <Tooltip text="Discard this entry">
        <button type="button" className="icon-button" aria-label="Cancel entry" onClick={onDone}>
          <CloseIcon />
        </button>
      </Tooltip>
      {error ? (
        <p role="alert" className="m-0 w-full text-[length:var(--fs-small)] text-blood-dark">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function InitiativeList({ combatants, mode, activeId, selectedId, narrow, onSelect, onInitiative, onAddManual, onRemove }: InitiativeListProps) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const done = () => {
    setAdding(false);
    addButton.current?.focus();
  };

  const addRow = adding ? <AddEntryRow onAdd={onAddManual} onDone={done} /> : null;
  const addEntry =
    mode === 'edit' ? (
      <Tooltip className="relative block" text="Add a manual entry (an event, a trap, reinforcements) to the turn order">
        <button ref={addButton} type="button" className="add-box" onClick={() => setAdding(true)}>
          + Add entry
        </button>
      </Tooltip>
    ) : null;

  const bar = (children: React.ReactNode) => (
    <div className="border-2 border-table-rule bg-slab">
      <h2 className="m-0 border-b-2 border-table-rule bg-table-header-bg px-2 py-1 font-display text-[length:var(--fs-label)] font-normal tracking-[0.03em] text-table-header-fg">
        {mode === 'edit' ? 'Combatants' : 'Turn order'}
      </h2>
      {children}
    </div>
  );

  if (narrow) {
    return bar(
      <>
        <label className="flex flex-wrap items-center gap-2 p-2">
          <span>Combatant</span>
          <select className="control-h max-w-full border border-ink bg-parchment-light px-1" value={selectedId ?? ''} onChange={(e) => onSelect(e.target.value)}>
            {combatants.map((c) => (
              <option key={c.id} value={c.id}>
                {c.initiative ?? '–'} {c.label}
                {c.id === activeId ? ' (active turn)' : ''}
              </option>
            ))}
          </select>
        </label>
        {addRow}
        {addEntry}
      </>,
    );
  }

  return bar(
    <>
      <ol aria-label="Turn order" className={`m-0 ${combatants.length ? 'min-h-[calc(4*var(--row-height))]' : 'min-h-4'} list-none p-0 [--row-height:4.5rem]`}>
        {combatants.map((c) => {
          const manual = c.ref.type === 'manual';
          const active = c.id === activeId;
          const selected = c.id === selectedId;
          return (
            // The whole row selects; the inner button is the keyboard route (its click bubbles here).
            <li
              key={c.id}
              aria-current={active ? 'true' : undefined}
              data-active={active}
              data-selected={selected}
              onClick={() => onSelect(c.id)}
              className={`${rowClass} ${manual ? 'bg-parchment-mid' : ''} flex min-h-[var(--row-height)] cursor-pointer items-center gap-2`}
            >
              <InitiativeNumber combatant={c} editable={mode === 'run'} onInitiative={(v) => onInitiative(c.id, v)} />
              <Tooltip className="relative min-w-0 flex-1" text={`View ${c.label}`}>
                <button type="button" className="btn w-full flex-col items-start gap-1 border-transparent bg-transparent px-1 text-left wrap-anywhere text-ink hover:bg-parchment-shade">
                  <span className={manual ? 'italic' : undefined}>
                    {active ? <span className="sr-only">Active turn: </span> : null}
                    {c.label}
                    {selected ? <span className="sr-only"> (viewing)</span> : null}
                  </span>
                  {manual ? null : (
                    <span className="grid w-full grid-cols-[1fr_7ch] items-center gap-2 text-[length:var(--fs-micro)] tabular-nums">
                      <HealthBar current={c.wounds.current} max={c.wounds.max} />
                      <span className="text-right whitespace-nowrap">
                        {c.wounds.current}/{c.wounds.max}
                      </span>
                    </span>
                  )}
                </button>
              </Tooltip>
              {mode === 'edit' ? (
                // The dialog sits inside this row in the React tree: its clicks must not select the row.
                <span onClick={(e) => e.stopPropagation()}>
                  <ConfirmDialog
                    title={`Remove ${c.label}?`}
                    confirmLabel="Remove"
                    confirmTooltip="Remove it from the encounter"
                    onConfirm={() => onRemove(c.id)}
                    trigger={(open) => (
                      <Tooltip text={`Remove ${c.label} from the encounter, after you confirm`} announce={false}>
                        <button type="button" className="remove-button" aria-label={`Remove ${c.label}`} onClick={open}>
                          <span aria-hidden="true">✕</span>
                        </button>
                      </Tooltip>
                    )}
                  />
                </span>
              ) : null}
            </li>
          );
        })}
        {addRow ? <li className="list-none">{addRow}</li> : null}
      </ol>
      {addEntry}
    </>,
  );
}

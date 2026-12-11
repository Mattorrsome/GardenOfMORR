import { useId, useRef, useState, type ReactNode } from 'react';
import { StatBlock } from '../stat-block/StatBlock';
import { describableKeys } from '../stat-block/CompactCard';
import { AnatomyIcon, EditIcon } from '../shared/icons';
import type { StatBlockData } from '../stat-block/types';
import { skillDisplayName } from '../stat-block/skillDisplayName';
import { toStatBlockData } from '../bestiary/StatBlockAdapter';
import { characterStatBlockToData } from '../character-builder/characterStatBlockAdapter';
import type { Combatant, Resolution, WoundState } from './schemas';
import { Tooltip } from '../shared/Tooltip';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { InitiativeField } from './InitiativeList';
import { HitLocationDialog } from './HitLocationDialog';
import type { SkillPick, WeaponPick } from './rolls';

/** Text label + icon per state: wound and critical state are never conveyed by colour alone. */
const woundStateDisplay: Record<WoundState, { label: string; icon: string }> = {
  Unhurt: { label: 'Unhurt', icon: '♥' },
  LightlyWounded: { label: 'Lightly Wounded', icon: '◐' },
  HeavilyWounded: { label: 'Heavily Wounded', icon: '◑' },
  AtZero: { label: 'At 0 wounds', icon: '✕' },
};

/** Absolute current wounds, edited in place: Enter saves, Esc cancels (a blur saves too, so a typed value is not lost). */
function WoundsEdit({ combatant, onChange }: { combatant: Combatant; onChange: (patch: Partial<Combatant>) => void }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  const { current, max } = combatant.wounds;
  const save = (raw: string) => {
    const value = Number(raw);
    if (raw.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= max && value !== current) onChange({ wounds: { ...combatant.wounds, current: value } });
  };
  return editing ? (
    <input
      type="number"
      min={0}
      max={max}
      step={1}
      aria-label={`Wounds for ${combatant.label}`}
      data-wounds-input={combatant.id}
      defaultValue={current}
      ref={(el) => el?.focus()}
      className="control-h w-16 border border-ink bg-parchment-light px-1"
      onBlur={(e) => {
        if (!cancelled.current) save(e.currentTarget.value);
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
  ) : (
    <>
      <span className="tabular-nums font-bold">
        {current} / {max}
      </span>
      <Tooltip text="Edit wounds (w)" announce={false}>
        <button
          type="button"
          data-wounds-edit
          className="icon-button"
          aria-label="Edit wounds"
          onClick={() => {
            cancelled.current = false;
            setEditing(true);
          }}
        >
          <EditIcon />
        </button>
      </Tooltip>
    </>
  );
}

function WoundsReadout({ combatant, state, onChange }: { combatant: Combatant; state: WoundState; onChange: (patch: Partial<Combatant>) => void }) {
  const display = woundStateDisplay[state];
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-blood-dark">
      <span>Wounds</span>
      <WoundsEdit key={combatant.id} combatant={combatant} onChange={onChange} />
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

/** Own state (the typed draft), keyed by combatant so it never follows the selection. */
function Conditions({ combatant, onChange }: { combatant: Combatant; onChange: (patch: Partial<Combatant>) => void }) {
  const [condition, setCondition] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>Conditions:</span>
      {combatant.conditions.length === 0 ? <span className="text-ink-muted">none</span> : null}
      {combatant.conditions.map((c) => (
        <span key={c} className="border border-ink px-1">
          {c}{' '}
          <Tooltip text={`Remove condition ${c} from ${combatant.label}`} announce={false}>
            <button
              type="button"
              className="remove-button"
              aria-label={`Remove condition ${c} from ${combatant.label}`}
              onClick={() => onChange({ conditions: combatant.conditions.filter((x) => x !== c) })}
            >
              <span aria-hidden="true">✕</span>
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
  );
}

export interface CombatantPanelProps {
  combatant: Combatant;
  resolution: Resolution | undefined;
  mode: 'edit' | 'run';
  isActive: boolean;
  /** True on narrow screens, where the initiative list is a select. */
  showInitiative: boolean;
  onChange: (patch: Partial<Combatant>) => void;
  /** Resolves whether the server accepted it. */
  onInitiative: (value: number) => Promise<boolean>;
  onDrop: () => void;
  onSkillClick?: (pick: SkillPick) => void;
  onWeaponClick?: (pick: WeaponPick) => void;
  /** Opens the Unarmed attack; the entry itself comes from the resolution. */
  onUnarmedClick?: () => void;
  /** The Roll dice and Roll damage icon buttons, shown together under Wounds. */
  rollTools?: ReactNode;
  /** Run-mode tools under the stat block. */
  children?: ReactNode;
}

export function CombatantPanel(props: CombatantPanelProps) {
  const { combatant, resolution, mode, isActive, showInitiative, onChange, onInitiative, onDrop, onSkillClick, onWeaponClick, onUnarmedClick, rollTools, children } = props;
  const headingId = useId();
  const manual = combatant.ref.type === 'manual';
  const unresolved = resolution?.status === 'unresolved';
  const state = resolution?.woundState ?? 'Unhurt';
  const table = resolution?.status === 'resolved' ? resolution.hitLocationTable : null;

  const statBlock = resolution?.character
    ? characterStatBlockToData(resolution.character)
    : resolution?.statBlock
      ? toStatBlockData(resolution.statBlock)
      : null;

  // The renderer's rows have unique ids, not the server's raw slugs: map back to the DTO row by index (both adapters map 1:1, in order).
  const source = resolution?.character ?? resolution?.statBlock;
  const characteristics = (source?.characteristics ?? {}) as Record<string, number | null>;
  const pickSkill = onSkillClick && statBlock && source
    ? (skill: StatBlockData['skills'][number]) => {
        const row = source.skills[statBlock.skills.indexOf(skill)];
        onSkillClick({
          skillSlug: row.slug,
          specialisation: row.specialisation,
          name: skillDisplayName(row.name, row.specialisation),
          characteristic: row.characteristic,
          characteristicValue: characteristics[row.characteristic.toLowerCase()] ?? null,
          effectiveValue: row.effectiveValue,
        });
      }
    : undefined;
  const pickWeapon = onWeaponClick && statBlock && source
    ? (weapon: StatBlockData['weapons'][number]) => {
        const row = source.weapons[statBlock.weapons.indexOf(weapon)];
        onWeaponClick({ weaponSlug: row.slug === 'unarmed' ? null : row.slug, name: weapon.name, melee: row.class !== 'Missile' });
      }
    : undefined;

  // Open talent / special-rule descriptions belong to the viewed combatant: another selection starts closed.
  const [openDescriptions, setOpenDescriptions] = useState<ReadonlySet<string>>(new Set());
  const [descriptionsFor, setDescriptionsFor] = useState(combatant.id);
  if (descriptionsFor !== combatant.id) {
    setDescriptionsFor(combatant.id);
    setOpenDescriptions(new Set());
  }
  const describable = statBlock ? describableKeys(statBlock) : [];
  // A stat block that already lists an `unarmed` weapon row keeps that (clickable) row; no second entry.
  // AD-13: the damage and the natural-weapon flag come from the server; the card only shows them.
  const unarmed =
    statBlock && resolution?.unarmedDamage != null && !resolution.hasNaturalWeapon && !statBlock.weapons.some((w) => w.slug === 'unarmed')
      ? { characteristic: statBlock.mainProfile.ws, damage: resolution.unarmedDamage }
      : null;

  const initiative = showInitiative ? (
    <InitiativeField combatant={combatant} mode={mode} onInitiative={onInitiative} />
  ) : null;
  const notes = (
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
  );
  // Removing is set-up work (Edit); a manual entry can always go, since Run is where it is added.
  const drop =
    mode === 'edit' || manual ? (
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
    ) : null;

  return (
    <section role="group" aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={headingId} className={statBlock ? 'sr-only' : 'm-0 text-[length:var(--fs-h3)]'}>
          {isActive ? <span className="text-[length:var(--fs-small)]">Active turn: </span> : null}
          {combatant.label}
          {manual ? <span className="ml-2 border border-ink px-1 text-[length:var(--fs-small)] not-italic">manual</span> : null}
        </h2>
      </div>
      {initiative}

      {manual ? (
        notes
      ) : (
        <>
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

          {statBlock ? (
            <div data-roll-area>
              <StatBlock
                data={{ ...statBlock, name: combatant.label }}
                variant="compact"
                onSkillClick={pickSkill}
                onWeaponClick={pickWeapon}
                unarmed={unarmed}
                onUnarmedClick={onUnarmedClick}
                openDescriptions={openDescriptions}
                onToggleDescription={(key) =>
                  setOpenDescriptions((open) => {
                    const next = new Set(open);
                    if (!next.delete(key)) next.add(key);
                    return next;
                  })
                }
                onToggleAll={() => setOpenDescriptions(describable.every((k) => openDescriptions.has(k)) ? new Set() : new Set(describable))}
                headerAction={
                  table ? (
                    <HitLocationDialog
                      rows={table}
                      trigger={(open) => (
                        <Tooltip text={`Show the hit locations and armour for ${combatant.label}`} announce={false}>
                          <button type="button" className="icon-button" aria-label="Hit locations" onClick={open}>
                            <AnatomyIcon />
                          </button>
                        </Tooltip>
                      )}
                    />
                  ) : undefined
                }
              />
            </div>
          ) : null}

          <WoundsReadout combatant={combatant} state={state} onChange={onChange} />
          {rollTools ? <div className="flex items-center gap-2">{rollTools}</div> : null}

          <Conditions key={combatant.id} combatant={combatant} onChange={onChange} />

          {notes}
        </>
      )}
      {/* One position for every combatant, so a pending CriticalOffer keeps its rolled effect across views. */}
      {children}
      {drop}
    </section>
  );
}

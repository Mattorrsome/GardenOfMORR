import { Fragment, type ReactNode } from 'react';
import { damageText } from './damageText';
import { skillDisplayName } from './skillDisplayName';
import type { Characteristic, DescriptionTicks, EnrichedSkill, EnrichedWeapon, StatBlockData } from './types';
import { Tooltip } from '../shared/Tooltip';
import { CollapseScrollIcon, ExpandScrollIcon } from '../shared/icons';

const CELL = 'border border-table-rule px-1 text-center tabular-nums';
const dash = (v: Characteristic) => (v === null ? '–' : String(v));

function ProfileRows({ labels, values }: { labels: string[]; values: Characteristic[] }) {
  return (
    <>
      <tr>
        {labels.map((l) => (
          <th key={l} scope="col" className={`${CELL} bg-table-header-bg font-semibold text-table-header-fg`}>
            {l}
          </th>
        ))}
      </tr>
      <tr>
        {values.map((v, i) => (
          <td key={labels[i]} className={`${CELL} bg-table-cell-bg`}>
            {v === null ? <span aria-label="absent">–</span> : v}
          </td>
        ))}
      </tr>
    </>
  );
}

interface Entry {
  name: string;
  description?: string;
}

/** `Label: a, b` -- or, when `describe`, the label with one entry per line, each with its muted description. */
function Entries({ label, entries, describe, bold = false }: { label: string; entries: Entry[]; describe: boolean; bold?: boolean }) {
  if (entries.length === 0) return null;
  const name = (n: string) => (bold ? <b>{n}</b> : n);
  if (!describe) {
    return (
      <p>
        <b>{label}:</b> {joined(entries.map((e) => name(e.name)), ', ')}
      </p>
    );
  }
  return (
    <>
      <p>
        <b>{label}:</b>
      </p>
      <ul className="my-0.5 list-none pl-4">
        {entries.map((e, i) => (
          <li key={`${e.name}-${i}`}>
            {name(e.name)}
            {e.description ? <span className="ml-3 block text-[length:var(--fs-small)] text-ink-muted">{e.description}</span> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

const joined = (nodes: ReactNode[], sep: string) =>
  nodes.map((n, i) => (
    <Fragment key={i}>
      {i > 0 ? sep : null}
      {n}
    </Fragment>
  ));

/** Opt-in extras only the encounter turns on; absent, the card is the PNG export's. */
export interface CompactExtras {
  onSkillClick?: (skill: EnrichedSkill) => void;
  onWeaponClick?: (weapon: EnrichedWeapon) => void;
  /** Appended last to Weapons; the number is the server's (AD-13). A button only with `onUnarmedClick`. */
  unarmed?: { characteristic: number | null; damage: number } | null;
  onUnarmedClick?: () => void;
  /** Keys from `describableKeys(data)`. */
  openDescriptions?: ReadonlySet<string>;
  onToggleDescription?: (key: string) => void;
  onToggleAll?: () => void;
  headerTools?: ReactNode;
}

/** One key per rendered entry: the slug (already `talent:…`/`rule:…` prefixed in real data) or the rule name, `#n`-suffixed on a repeat. */
function uniqueKeys(prefix: string, ids: string[]): string[] {
  const seen = new Map<string, number>();
  return ids.map((id) => {
    const base = id.startsWith(`${prefix}:`) ? id : `${prefix}:${id}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

const talentKeysOf = (d: StatBlockData) => uniqueKeys('talent', d.talents.map((t) => t.slug));
const ruleKeysOf = (d: StatBlockData) => uniqueKeys('rule', d.specialRules.map((r) => r.name));

/** Every key the card's talent and special-rule name buttons pass to `onToggleDescription`, in render order. Toggle-all and reset use this. */
export const describableKeys = (d: StatBlockData): string[] => [...talentKeysOf(d), ...ruleKeysOf(d)];

function InlineButton({ tip, label, onClick, expanded, medium, children }: { tip: string; label?: string; onClick: () => void; expanded?: boolean; medium?: boolean; children: ReactNode }) {
  return (
    <Tooltip text={tip} announce={false}>
      <button type="button" className={medium ? 'text-button font-medium' : 'text-button'} aria-label={label} aria-expanded={expanded} onClick={onClick}>
        {children}
      </button>
    </Tooltip>
  );
}

/** Talents / special rules whose names toggle their description: closed ones stay in the comma list, open ones move to their own line. */
function DescribedEntries({
  label,
  entries,
  open,
  onToggle,
}: {
  label: string;
  entries: (Entry & { key: string })[];
  open: ReadonlySet<string>;
  onToggle: (key: string) => void;
}) {
  if (entries.length === 0) return null;
  const button = (e: Entry & { key: string }) => (
    <InlineButton medium tip={open.has(e.key) ? `Hide ${e.name}` : `Describe ${e.name}`} expanded={open.has(e.key)} onClick={() => onToggle(e.key)}>
      {e.name}
    </InlineButton>
  );
  const closed = entries.filter((e) => !open.has(e.key));
  return (
    <>
      <p>
        <b>{label}:</b> {joined(closed.map((e) => <Fragment key={e.key}>{button(e)}</Fragment>), ', ')}
      </p>
      {entries
        .filter((e) => open.has(e.key))
        .map((e) => (
          <p key={e.key} className="ml-5">
            {button(e)}
            {e.description ? <>: {e.description}</> : null}
          </p>
        ))}
    </>
  );
}

function weaponLine(w: EnrichedWeapon, d: StatBlockData['mainProfile'], name: ReactNode = w.name): ReactNode {
  const attack = w.class === 'Melee' ? (['WS', d.ws] as const) : w.class === 'Missile' ? (['BS', d.bs] as const) : null;
  // The bare resolved damage; the formula only when the server could not resolve it.
  const dmg = w.damage ?? (w.damageFormula ? damageText(null, w.damageFormula) : null);
  const stats: ReactNode[] = [
    attack ? <>{attack[0]} {attack[1] === null ? dash(null) : <strong>{attack[1]}</strong>}</> : null,
    dmg === null ? null : <>Dmg <strong>{dmg}</strong></>,
    w.range,
    w.reload,
  ].filter(Boolean);
  const qualities = (w.qualities ?? []).map((q) => q.name).join(', ');
  const parts: ReactNode[] = [];
  if (stats.length > 0) parts.push(joined(stats, ', '));
  if (qualities) parts.push(qualities);
  return (
    <>
      {name}
      {parts.length > 0 ? <> ({joined(parts, '; ')})</> : null}
    </>
  );
}

/**
 * The compact image card (PNG export, later the encounter profile): the SAME `StatBlock` data in the
 * order and wording of the server's Markdown/text card. No disclosures -- descriptions are ticked
 * per section; skills never, special rules always.
 */
export function CompactCard({ data, descriptions, extras = {} }: { data: StatBlockData; descriptions: DescriptionTicks; extras?: CompactExtras }) {
  const { onSkillClick, onWeaponClick, unarmed, onUnarmedClick, openDescriptions, onToggleDescription, onToggleAll, headerTools } = extras;
  const hasExtras = Object.values(extras).some(Boolean);
  const p = data.mainProfile;
  const s = data.secondaryProfile;
  const weapons = data.weapons;
  const armourLine = [[...new Set(data.armour.map((a) => a.name))].join(', '), data.armourPoints].filter(Boolean).join(' · ');
  const skills = data.skills.map((k) => ({ skill: k, name: skillDisplayName(k.name, k.specialisation), total: k.effectiveValue }));
  const open = openDescriptions ?? new Set<string>();
  const talentKeys = talentKeysOf(data);
  const ruleKeys = ruleKeysOf(data);
  const allKeys = [...talentKeys, ...ruleKeys];
  const allOpen = allKeys.length > 0 && allKeys.every((k) => open.has(k));
  const describeAll = allOpen ? 'Hide all descriptions' : 'Describe all talents and special rules';
  // The Unarmed entry rides last in Weapons, in both the comma and the per-line layouts.
  const unarmedNode = unarmed ? (
    <>
      {onUnarmedClick ? (
        <InlineButton tip="Roll an Unarmed attack" label="Attack Unarmed" onClick={onUnarmedClick}>Unarmed</InlineButton>
      ) : (
        <b>Unarmed</b>
      )}{' '}
      ({unarmed.characteristic === null ? null : <>WS <strong>{unarmed.characteristic}</strong>, </>}Dmg <strong>{unarmed.damage}</strong>)
    </>
  ) : null;
  const weaponName = (w: EnrichedWeapon): ReactNode =>
    onWeaponClick ? (
      <InlineButton tip={`Roll an attack with ${w.name}`} label={`Attack with ${w.name}`} onClick={() => onWeaponClick(w)}>{w.name}</InlineButton>
    ) : (
      <b>{w.name}</b>
    );
  return (
    <section
      aria-label={data.name}
      className="w-[780px] max-w-full p-3 font-body text-[length:var(--fs-body)] leading-[var(--lh-body)] text-ink [&_p]:my-[3px]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className={`m-0 font-display text-blood ${hasExtras ? 'text-[length:var(--fs-h2)]' : 'text-[length:var(--fs-h3)]'}`}>{data.name}</h3>
        {headerTools || (onToggleAll && allKeys.length > 0) ? (
          <span className="flex items-center gap-1">
            {headerTools}
            {onToggleAll && allKeys.length > 0 ? (
              <Tooltip text={describeAll} announce={false}>
                <button type="button" className="icon-button" aria-label={describeAll} onClick={onToggleAll}>
                  {allOpen ? <CollapseScrollIcon /> : <ExpandScrollIcon />}
                </button>
              </Tooltip>
            ) : null}
          </span>
        ) : null}
      </div>
      {data.identity ? <p className="mb-2 mt-0 text-ink-muted"><i>{data.identity}</i></p> : null}
      <table className="my-1 w-full border-collapse text-[length:var(--fs-small)]">
        <tbody>
          <ProfileRows labels={['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel']} values={[p.ws, p.bs, p.s, p.t, p.ag, p.int, p.wp, p.fel]} />
          <ProfileRows labels={['A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP']} values={[s.a, s.w, s.sb, s.tb, s.m, s.mag, s.ip, s.fp]} />
        </tbody>
      </table>
      {data.fate === undefined ? null : <p><b>Fate:</b> {data.fate}</p>}
      {skills.length > 0 ? (
        <p>
          <b>Skills:</b>{' '}
          {skills.map((k, i) => (
            <span key={`${k.name}-${i}`}>
              {onSkillClick ? (
                <InlineButton medium tip={`Roll a ${k.name} test`} label={`Test ${k.name}`} onClick={() => onSkillClick(k.skill)}>
                  {k.name}
                  {k.total === undefined ? null : <> <strong>{k.total}</strong></>}
                </InlineButton>
              ) : (
                <>
                  {k.name}
                  {k.total === undefined ? null : <> <strong>{k.total}</strong></>}
                </>
              )}
              {i < skills.length - 1 ? ', ' : ''}
            </span>
          ))}
        </p>
      ) : null}
      {onToggleDescription ? (
        <>
          <DescribedEntries
            label="Talents"
            entries={data.talents.map((t, i) => ({ key: talentKeys[i]!, name: t.name, description: t.description }))}
            open={open}
            onToggle={onToggleDescription}
          />
          <DescribedEntries
            label="Special Rules"
            entries={data.specialRules.map((r, i) => ({ key: ruleKeys[i]!, name: r.name, description: r.description }))}
            open={open}
            onToggle={onToggleDescription}
          />
        </>
      ) : (
        <>
          <Entries label="Talents" entries={data.talents} describe={descriptions.talents} bold />
          <Entries label="Special Rules" entries={data.specialRules} describe />
        </>
      )}
      {(weapons.length > 0 || unarmedNode) && !descriptions.qualities ? (
        <p>
          <b>Weapons:</b>{' '}
          {weapons.map((w, i) => (
            <span key={`${w.slug}-${i}`}>
              {weaponLine(w, p, weaponName(w))}
              {i < weapons.length - 1 || unarmedNode ? ', ' : ''}
            </span>
          ))}
          {unarmedNode}
        </p>
      ) : null}
      {(weapons.length > 0 || unarmedNode) && descriptions.qualities ? (
        <>
          <p>
            <b>Weapons:</b>
          </p>
          <ul className="my-0.5 list-none pl-4">
            {weapons.map((w, i) => (
              <li key={`${w.slug}-${i}`}>
                {weaponLine(w, p, weaponName(w))}
                {(w.qualities ?? []).map((q) => (
                  <span key={q.name} className="ml-3 block text-[length:var(--fs-small)] text-ink-muted">
                    {q.name}: {q.name === 'Special' && w.specialRule ? w.specialRule : q.description}
                  </span>
                ))}
              </li>
            ))}
            {unarmedNode ? <li>{unarmedNode}</li> : null}
          </ul>
        </>
      ) : null}
      {armourLine ? (
        <p>
          <b>Armour:</b> {armourLine}
        </p>
      ) : null}
      <Entries
        label="Spells"
        entries={(data.spells ?? []).map((sp) => ({
          name: sp.castingNumber === undefined ? sp.name : `${sp.name} (CN ${sp.castingNumber})`,
          description: sp.description,
        }))}
        describe={descriptions.spells}
      />
      <Entries label="Insanities" entries={data.insanities ?? []} describe={false} />
      <Entries label="Injuries" entries={data.injuries ?? []} describe={false} />
      <Entries
        label="Trappings"
        entries={(data.trappings ?? []).map((t) => ({ name: t.quantity > 1 ? `${t.name} ×${t.quantity}` : t.name }))}
        describe={false}
      />
      {data.money ? (
        <p>
          <b>Money:</b> {data.money.gc} gc, {data.money.s} s, {data.money.p} p
        </p>
      ) : null}
    </section>
  );
}

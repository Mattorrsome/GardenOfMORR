import { Fragment, type ReactNode } from 'react';
import { damageText } from './damageText';
import { skillDisplayName } from './skillDisplayName';
import type { Characteristic, DescriptionTicks, EnrichedWeapon, StatBlockData } from './types';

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
function Entries({ label, entries, describe }: { label: string; entries: Entry[]; describe: boolean }) {
  if (entries.length === 0) return null;
  if (!describe) {
    return (
      <p>
        <b>{label}:</b> {entries.map((e) => e.name).join(', ')}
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
            {e.name}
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

function weaponLine(w: EnrichedWeapon, d: StatBlockData['mainProfile']): ReactNode {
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
      {w.name}
      {parts.length > 0 ? <> ({joined(parts, '; ')})</> : null}
    </>
  );
}

/**
 * The compact image card (PNG export, later the encounter profile): the SAME `StatBlock` data in the
 * order and wording of the server's Markdown/text card. No disclosures -- descriptions are ticked
 * per section; skills never, special rules always.
 */
export function CompactCard({ data, descriptions }: { data: StatBlockData; descriptions: DescriptionTicks }) {
  const p = data.mainProfile;
  const s = data.secondaryProfile;
  const weapons = data.weapons;
  const armourLine = [[...new Set(data.armour.map((a) => a.name))].join(', '), data.armourPoints].filter(Boolean).join(' · ');
  const skills = data.skills.map((k) => ({ name: skillDisplayName(k.name, k.specialisation), total: k.effectiveValue }));
  return (
    <section
      aria-label={data.name}
      className="w-[780px] max-w-full p-3 font-body text-[length:var(--fs-body)] leading-[var(--lh-body)] text-ink [&_p]:my-[3px]"
    >
      <h3 className="m-0 font-display text-[length:var(--fs-h3)] text-blood">{data.name}</h3>
      {data.identity ? <p className="mb-2 mt-0 text-ink-muted"><i>{data.identity}</i></p> : null}
      <table className="my-1 w-full border-collapse text-[length:var(--fs-small)]">
        <tbody>
          <ProfileRows labels={['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel']} values={[p.ws, p.bs, p.s, p.t, p.ag, p.int, p.wp, p.fel]} />
          <ProfileRows labels={['A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP']} values={[s.a, s.w, s.sb, s.tb, s.m, s.mag, s.ip, s.fp]} />
        </tbody>
      </table>
      {skills.length > 0 ? (
        <p>
          <b>Skills:</b>{' '}
          {skills.map((k, i) => (
            <span key={`${k.name}-${i}`}>
              {k.name}
              {k.total === undefined ? null : <> <strong>{k.total}</strong></>}
              {i < skills.length - 1 ? ', ' : ''}
            </span>
          ))}
        </p>
      ) : null}
      <Entries label="Talents" entries={data.talents} describe={descriptions.talents} />
      <Entries label="Special Rules" entries={data.specialRules} describe />
      {weapons.length > 0 && !descriptions.qualities ? (
        <p>
          <b>Weapons:</b>{' '}
          {weapons.map((w, i) => (
            <span key={`${w.slug}-${i}`}>
              {weaponLine(w, p)}
              {i < weapons.length - 1 ? ', ' : ''}
            </span>
          ))}
        </p>
      ) : null}
      {weapons.length > 0 && descriptions.qualities ? (
        <>
          <p>
            <b>Weapons:</b>
          </p>
          <ul className="my-0.5 list-none pl-4">
            {weapons.map((w, i) => (
              <li key={`${w.slug}-${i}`}>
                {weaponLine(w, p)}
                {(w.qualities ?? []).map((q) => (
                  <span key={q.name} className="ml-3 block text-[length:var(--fs-small)] text-ink-muted">
                    {q.name}: {q.name === 'Special' && w.specialRule ? w.specialRule : q.description}
                  </span>
                ))}
              </li>
            ))}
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

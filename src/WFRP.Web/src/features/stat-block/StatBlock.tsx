import { useState, type ReactNode } from 'react';
import { damageText } from './damageText';
import { skillDisplayName } from './skillDisplayName';
import { Disclosure } from './Disclosure';
import { TestLineText } from './TestExpression';
import type { Characteristic, DescriptionTicks, EnrichedSkill, EnrichedWeapon, MainProfile, SecondaryProfile, StatBlockData, TestLine } from './types';
import { Tooltip } from '../shared/Tooltip';
import { CompactCard, type CompactExtras } from './CompactCard';
import { CollapseScrollIcon, ExpandScrollIcon } from '../shared/icons';

export interface ProfileColumn {
  label: string;
  value: Characteristic;
  suffix?: string;
  prefix?: string;
}

/** Absent (`null`) renders as an en dash, announced as absent — never `0`, never blank. */
function CharacteristicCell({ value, suffix, prefix }: { value: Characteristic; suffix?: string; prefix?: string }) {
  return (
    <td className="border border-table-rule bg-table-cell-bg px-1 py-1 text-center tabular-nums print:border-black print:bg-white print:text-black">
      {value === null ? <span aria-label="absent">–</span> : `${prefix ?? ''}${value}${suffix ?? ''}`}
    </td>
  );
}

export function ProfileTable({ caption, columns }: { caption: string; columns: ProfileColumn[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[length:var(--fs-small)]">
        <caption className="bg-table-header-bg px-2 py-1 text-left font-bold text-table-header-fg print:border-b print:border-black print:bg-white print:pl-0 print:text-black">
          {caption}
        </caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className="border border-table-rule bg-table-cell-bg px-1 py-1 font-bold [font-variant-caps:all-small-caps] print:border-black print:bg-white print:text-black"
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {columns.map((c) => (
              <CharacteristicCell key={c.label} value={c.value} suffix={c.suffix} prefix={c.prefix} />
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function mainProfileColumns(p: MainProfile): ProfileColumn[] {
  return [
    { label: 'WS', value: p.ws, suffix: '%' },
    { label: 'BS', value: p.bs, suffix: '%' },
    { label: 'S', value: p.s, suffix: '%' },
    { label: 'T', value: p.t, suffix: '%' },
    { label: 'Ag', value: p.ag, suffix: '%' },
    { label: 'Int', value: p.int, suffix: '%' },
    { label: 'WP', value: p.wp, suffix: '%' },
    { label: 'Fel', value: p.fel, suffix: '%' },
  ];
}

function secondaryProfileColumns(p: SecondaryProfile): ProfileColumn[] {
  return [
    { label: 'A', value: p.a },
    { label: 'W', value: p.w },
    { label: 'SB', value: p.sb },
    { label: 'TB', value: p.tb },
    { label: 'M', value: p.m },
    { label: 'Mag', value: p.mag },
    { label: 'IP', value: p.ip },
    { label: 'FP', value: p.fp },
  ];
}

interface DisclosableEntry {
  slug: string;
  name: string;
  description?: string;
  disabledBookCode?: string;
}

/** A row's identity: its React key, disclosure id and open-set key. A skill's specialisations share
 * one slug (Speak Language: Reikspiel / Breton), so the slug alone would open both and collide. */
export function entryId(entry: { slug: string; specialisation?: string | null }): string {
  return entry.specialisation ? `${entry.slug}:${entry.specialisation.toLowerCase()}` : entry.slug;
}

function entryDisplayName(entry: DisclosableEntry & { specialisation?: string }): string {
  return skillDisplayName(entry.name, entry.specialisation);
}

function DisabledBookFlag({ code }: { code: string }) {
  return <span className="ml-1 text-[length:var(--fs-micro)] text-ink-muted">From a disabled book ({code})</span>;
}

function LabelRow({
  label,
  entries,
  openIds,
  onToggle,
  meta,
  lead,
  trailing,
  after,
  italicNames,
  inline,
}: {
  label: string;
  entries: (DisclosableEntry & { specialisation?: string; lines?: TestLine[] })[];
  openIds: Set<string>;
  onToggle: (id: string) => void;
  meta?: (entry: DisclosableEntry) => ReactNode;
  /** Opens the panel, before the rule text (a skill's characteristic). */
  lead?: (entry: DisclosableEntry) => ReactNode;
  /** Follows the name, inside the trigger (a skill's total). */
  trailing?: (entry: DisclosableEntry) => ReactNode;
  /** Follows the name, outside the trigger (a roll button -- never nested in the disclosure button). */
  after?: (entry: DisclosableEntry) => ReactNode;
  italicNames?: boolean;
  /** Entries follow the label on its line instead of starting below it. */
  inline?: boolean;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="my-[5px] text-[0.9rem] leading-[var(--lh-body)]">
      {inline ? <><b>{label}:</b> </> : <b className="block">{label}:</b>}
      {entries.map((entry, i) => {
        const metaContent = meta ? meta(entry) : null;
        const afterContent = after ? after(entry) : null;
        const trailingContent = trailing ? trailing(entry) : null;
        const name = trailingContent ? <>{entryDisplayName(entry)} {trailingContent}</> : entryDisplayName(entry);
        const lines = entry.lines ?? [];
        const id = entryId(entry);
        const disclosable = Boolean(entry.description) || lines.length > 0;
        return (
          <span key={id}>
            {disclosable ? (
              <Disclosure
                id={id}
                name={name}
                open={openIds.has(id)}
                onToggle={onToggle}
                disabledBookCode={entry.disabledBookCode}
                italic={italicNames}
                tooltip={entry.description || undefined}
                suffix={afterContent ? <> {afterContent}</> : undefined}
              >
                {lead ? lead(entry) : null}
                {entry.description}
                {metaContent ? <div className="text-ink-muted">{metaContent}</div> : null}
                {lines.length > 0 ? (
                  <ul className="m-0 list-none p-0">
                    {lines.map((line, j) => (
                      <li key={j}>
                        <TestLineText line={line} />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Disclosure>
            ) : (
              <span>
                {name}
                {/* No rule text to disclose (a draft-sourced entry, story 17) -- the target number
                    still surfaces, plainly, rather than being lost until Save. */}
                {metaContent ? <> <span className="text-ink-muted">({metaContent})</span></> : null}
                {entry.disabledBookCode ? <DisabledBookFlag code={entry.disabledBookCode} /> : null}
              </span>
            )}
            {!disclosable && afterContent ? <> {afterContent}</> : null}
            {/* An open entry's panel ends the line, so a comma would start the next one. */}
            {i < entries.length - 1 && !(disclosable && openIds.has(id)) ? ', ' : ''}
          </span>
        );
      })}
    </div>
  );
}

/** A weapon's own Special rule replaces its generic "Special" quality text. */
function shownQualities(w: EnrichedWeapon) {
  return (w.qualities ?? []).filter((q) => !(w.specialRule && q.name === 'Special'));
}

/** Something to disclose: a description, a Special rule or a quality to explain. */
function weaponDisclosable(w: EnrichedWeapon): boolean {
  return Boolean(w.description || w.specialRule || shownQualities(w).length);
}

/** One line per weapon: `Name WS 41% (Dmg 1d10+3 · Range · Reload · Qualities)`; its description,
 * qualities and Special rule sit in its panel, one per line. A weapon with nothing to disclose reads
 * `Name: WS 41% …`. Melee attacks on WS, Missile on BS -- read straight off the profile, nothing computed. */
function WeaponRows({
  weapons,
  profile,
  openIds,
  onToggle,
  onWeaponClick,
}: {
  weapons: EnrichedWeapon[];
  profile: MainProfile;
  openIds: Set<string>;
  onToggle: (id: string) => void;
  onWeaponClick?: (weapon: EnrichedWeapon) => void;
}) {
  if (weapons.length === 0) return null;
  return (
    <div className="my-[5px] text-[0.9rem] leading-[var(--lh-body)]">
      <b className="block">Weapons:</b>
      {weapons.map((w) => {
        const attack = w.class === 'Melee' ? (['WS', profile.ws] as const) : w.class === 'Missile' ? (['BS', profile.bs] as const) : null;
        const attackText = attack ? `${attack[0]} ${attack[1] === null ? '–' : `${attack[1]}%`}` : 'Attack';
        const meta = [
          // An unresolved weapon has no formula: no "Dmg 1d10+" fragment.
          w.damageFormula ? `Dmg ${damageText(w.damage, w.damageFormula)}` : null,
          w.range ? `Range ${w.range}` : null,
          w.reload ? `Reload ${w.reload}` : null,
          w.qualities?.length ? w.qualities.map((q) => q.name).join(', ') : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const suffix = (
          <>
            {attack || onWeaponClick ? (
              <>
                {' '}
                {onWeaponClick ? (
                  <Tooltip text={`Roll an attack with ${w.name}`} announce={false}>
                    <button type="button" className="btn btn-sm" aria-label={`Attack with ${w.name}`} onClick={() => onWeaponClick(w)}>
                      {attackText}
                    </button>
                  </Tooltip>
                ) : (
                  <span className="font-bold text-blood-dark">{attackText}</span>
                )}
              </>
            ) : null}
            {meta ? (
              <>
                {' '}
                <span className="text-ink-muted">{`(${meta})`}</span>
              </>
            ) : null}
          </>
        );
        return (
          <div key={w.slug} data-weapon-line>
            {weaponDisclosable(w) ? (
              <Disclosure id={w.slug} name={entryDisplayName(w)} open={openIds.has(w.slug)} onToggle={onToggle} disabledBookCode={w.disabledBookCode} suffix={suffix}>
                {w.description ? <div>{w.description}</div> : null}
                {shownQualities(w).map((q) => (
                  <div key={q.name}>
                    <i>{q.name}:</i> {q.description}
                  </div>
                ))}
                {w.specialRule ? (
                  <div>
                    <i>Special:</i> {w.specialRule}
                  </div>
                ) : null}
              </Disclosure>
            ) : (
              <>
                <span className="underline decoration-ink underline-offset-[0.15em]">{entryDisplayName(w)}</span>
                {attack || meta ? ':' : null}
                {w.disabledBookCode ? <DisabledBookFlag code={w.disabledBookCode} /> : null}
                {suffix}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface StatBlockProps extends CompactExtras {
  data: StatBlockData;
  /** False when the page already titles the block with the same name (bestiary detail). */
  showName?: boolean;
  /** Rendered in the toolbar row, left of Expand/Collapse all. */
  actions?: ReactNode;
  /** Disclosure ids open on first render (print/export). */
  initialOpenIds?: string[];
  /** When it changes, the open disclosures reset (a new subject, same instance). */
  resetKey?: string;
  /** Makes each skill's total a roll button (run layout). Absent in print/export: renders as before. */
  onSkillClick?: (skill: EnrichedSkill) => void;
  /** Makes each weapon's attack fragment a roll button. */
  onWeaponClick?: (weapon: EnrichedWeapon) => void;
  /** `compact` is the image-export card (no disclosures); `full` is every other surface. */
  variant?: 'full' | 'compact';
  /** Compact only: which sections carry their descriptions. */
  descriptions?: DescriptionTicks;
}

export function disclosableIds(data: StatBlockData): string[] {
  return [
    ...data.skills.map(entryId),
    ...data.talents.map((t) => t.slug),
    ...data.specialRules.map((r) => r.slug),
    ...data.armour.filter((a) => a.description).map((a) => a.slug),
    ...data.weapons.filter(weaponDisclosable).map((w) => w.slug),
    ...(data.spells ?? []).filter((s) => s.description).map((s) => s.slug),
    ...(data.insanities ?? []).filter((i) => i.description).map((i) => i.slug),
    ...(data.injuries ?? []).filter((i) => i.description).map((i) => i.slug),
  ];
}

/**
 * The single stat-block renderer (AD-12): NPC Maker preview, Character
 * Builder preview, bestiary detail and encounter combatant all render this
 * same component against enriched fixture/API data. Print is the same
 * markup, CSS-forced open — never a second implementation.
 */
export function StatBlock({ data, showName = true, actions, initialOpenIds, resetKey, onSkillClick, onWeaponClick, variant = 'full', descriptions, ...extras }: StatBlockProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(initialOpenIds));
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setOpenIds(new Set(initialOpenIds));
  }

  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  if (variant === 'compact') {
    return <CompactCard data={data} descriptions={descriptions ?? { talents: false, qualities: false, spells: false }} extras={{ ...extras, onSkillClick, onWeaponClick }} />;
  }

  const skillOf = (entry: DisclosableEntry) => data.skills.find((s) => entryId(s) === entryId(entry));
  const ids = disclosableIds(data);
  const allOpen = ids.length > 0 && ids.every((id) => openIds.has(id));

  const expandAll = () => setOpenIds(new Set(ids));
  const collapseAll = () => setOpenIds(new Set());

  return (
    <section
      aria-label={data.name}
      className="max-w-[var(--measure)] break-inside-avoid p-3 font-body text-ink print:bg-white print:p-0 print:text-black"
    >
      {showName ? <h3 className="mb-2 text-[length:var(--fs-label)] [font-variant-caps:all-small-caps]">{data.name}</h3> : null}
      {data.career ? (
        <div className="mb-2 text-[0.9rem] leading-[var(--lh-body)]">
          <b>Career:</b> {data.career}
        </div>
      ) : null}

      <ProfileTable caption="Main Profile" columns={mainProfileColumns(data.mainProfile)} />
      <div className="h-[5px]" aria-hidden="true" />
      <ProfileTable caption="Secondary Profile" columns={secondaryProfileColumns(data.secondaryProfile)} />
      {data.slaughterMargin ? (
        <div className="my-[5px] text-[0.9rem] leading-[var(--lh-body)]">
          <b>Slaughter Margin:</b> {data.slaughterMargin}
        </div>
      ) : null}

      <div className="mt-2">
        {actions || ids.length > 3 ? (
          <div className="mb-1 flex items-center justify-end gap-3 print:hidden">
            {actions}
            {ids.length > 3 ? (
              <Tooltip text={allOpen ? 'Collapse all' : 'Expand all'} announce={false}>
                <button
                  type="button"
                  onClick={allOpen ? collapseAll : expandAll}
                  aria-label={allOpen ? 'Collapse all' : 'Expand all'}
                  className="icon-button print:hidden"
                >
                  {allOpen ? <CollapseScrollIcon /> : <ExpandScrollIcon />}
                </button>
              </Tooltip>
            ) : null}
          </div>
        ) : null}

        <LabelRow
          label="Skills"
          entries={data.skills}
          openIds={openIds}
          onToggle={toggle}
          trailing={
            onSkillClick
              ? undefined
              : (entry) => {
                  const total = skillOf(entry)?.effectiveValue;
                  return total !== undefined ? <strong>{total}%</strong> : null;
                }
          }
          after={
            onSkillClick
              ? (entry) => {
                  const skill = skillOf(entry);
                  if (!skill) return null;
                  const display = entryDisplayName(skill);
                  return (
                    <Tooltip text={`Roll a ${display} test`} announce={false}>
                      <button type="button" className="btn btn-sm" aria-label={`Test ${display}`} onClick={() => onSkillClick(skill)}>
                        {skill.effectiveValue !== undefined ? `${skill.effectiveValue}%` : 'Test'}
                      </button>
                    </Tooltip>
                  );
                }
              : undefined
          }
          lead={(entry) => {
            const skill = skillOf(entry);
            return skill ? <><span>{skill.characteristic}.</span> </> : null;
          }}
          meta={(entry) => {
            // Only a skill whose total differs from its characteristic shows the working.
            const skill = skillOf(entry);
            const bonus = skill?.bonus ?? 0;
            if (skill?.effectiveValue === undefined || bonus === 0) return null;
            const base = skill.effectiveValue - bonus;
            return `${base} ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)} = ${skill.effectiveValue}%`;
          }}
        />
        <LabelRow label="Talents" entries={data.talents} openIds={openIds} onToggle={toggle} />
        <LabelRow
          label="Special Rules"
          entries={data.specialRules}
          openIds={openIds}
          onToggle={toggle}
          italicNames
          meta={(entry) =>
            data.specialRules.find((r) => r.slug === entry.slug)?.allBonusesApplied ? (
              <p className="italic">Already included in skill values.</p>
            ) : null
          }
        />
        <LabelRow label="Armour" inline entries={data.armour} openIds={openIds} onToggle={toggle} />
        {data.armourPoints ? (
          <div className="my-[5px] ml-[var(--hanging-indent)] -indent-[var(--hanging-indent)] text-[0.9rem] leading-[var(--lh-body)]">
            <b>Armour Points:</b> {data.armourPoints}
          </div>
        ) : null}
        <WeaponRows weapons={data.weapons} profile={data.mainProfile} openIds={openIds} onToggle={toggle} onWeaponClick={onWeaponClick} />
        <LabelRow
          label="Spells"
          entries={data.spells ?? []}
          openIds={openIds}
          onToggle={toggle}
          meta={(entry) => data.spells?.find((s) => s.slug === entry.slug)?.details}
        />
        <LabelRow
          label="Insanities"
          entries={data.insanities ?? []}
          openIds={openIds}
          onToggle={toggle}
          meta={(entry) => data.insanities?.find((i) => i.slug === entry.slug)?.details}
        />
        <LabelRow
          label="Injuries"
          entries={data.injuries ?? []}
          openIds={openIds}
          onToggle={toggle}
          meta={(entry) => data.injuries?.find((i) => i.slug === entry.slug)?.details}
        />
        <LabelRow
          label="Trappings"
          entries={(data.trappings ?? []).map((t) => ({ slug: t.slug, name: `${t.name} ×${t.quantity}`, disabledBookCode: t.disabledBookCode }))}
          openIds={openIds}
          onToggle={toggle}
        />
        {data.money ? (
          <div className="my-[5px] ml-[var(--hanging-indent)] -indent-[var(--hanging-indent)] text-[0.9rem] leading-[var(--lh-body)]">
            <b>Money:</b> {data.money.gc} gc, {data.money.s} s, {data.money.p} p
          </div>
        ) : null}
      </div>
    </section>
  );
}

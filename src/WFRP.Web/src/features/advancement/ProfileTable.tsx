import type { ReactNode } from 'react';
import type { ProfileRow } from '../../lib/schemas';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, type BuyProps } from './ActionButton';
import { boughtMessage, undidMessage } from './messages';
import type { Advancement } from './schemas';

const MAIN = ['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel'];
const SECONDARY = ['A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP'];
const ROWS = ['Starting', 'Advance', 'Taken', 'Current'] as const;

const PHONE_HEADS = [['Char.', 'Characteristic'], ['Start', 'Starting'], ['Adv.', 'Advance'], ['Taken', 'Taken'], ['Curr.', 'Current']];

const TH = 'border-b-2 border-table-rule bg-table-header-bg px-1 py-1 font-display font-normal tracking-[0.03em] text-table-header-fg';
const TD = 'border-b border-table-rule px-1 py-1 text-center align-middle';

type Buy = BuyProps & { characteristics: Advancement['characteristics'] };

const show = (value: number | null) => (value === null ? '—' : String(value));

/** The Advancement profile table (spec decided 2, 14): a Main and a Secondary block, rows Starting,
 * Advance, Taken, Current. With `buy` each Taken cell is one line: "−" (undo the latest step), the
 * value (✓ at the ceiling) and "+" (one step), as bare step glyphs. A missing − or + keeps an
 * invisible slot so the values line up -- every state from the projection (AD-13). Below `sm` a second markup of the
 * same rows lists one characteristic per row (plan Call 8); CSS keeps the hidden copy out of the tree. */
export function ProfileTable({ rows, buy }: { rows: ProfileRow[]; buy?: Buy }) {
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const button = (label: string, glyph: string, tooltip: string, unusable: string | null, onRun: () => void) => (
    <ActionButton label={label} tooltip={tooltip} unusable={unusable} buy={buy!} onRun={onRun} glyph="step">
      {glyph}
    </ActionButton>
  );

  const taken = (key: string): ReactNode => {
    const row = byKey.get(key);
    const c = buy?.characteristics.find((x) => x.key === key);
    if (!buy || !c) return show(row?.taken ?? null);
    const label = `${key} +${c.step}${MAIN.includes(key) ? '%' : ''}`;
    const gap = (glyph: string, side: string) => (
      <span aria-hidden="true" className={`invisible min-w-6 ${side}`}>
        {glyph}
      </span>
    );
    const atCeiling = c.taken >= c.ceiling;
    return (
      <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-0.5">
        {c.undoIndex !== null ? (
          <span className="justify-self-end">
            {button(`Undo ${label}`, '−', `Undo the last ${key} step`, null, () =>
              buy.run(`/purchases/${c.undoIndex}/undo`, {}, undidMessage(label)))}
          </span>
        ) : (
          gap('−', 'justify-self-end')
        )}
        <span className="tabular-nums">{show(row?.taken ?? null)}</span>
        {c.canBuy ? (
          <span className="justify-self-start">
            {button(`Buy ${label}`, '+', `Buy ${label} for ${c.cost} XP`,
              c.affordable ? null : `Needs ${c.cost} XP, ${buy.xpAvailable ?? 0} available`,
              () => buy.run('/advance', { kind: 'characteristic', key }, boughtMessage(label)))}
          </span>
        ) : atCeiling ? (
          <span className="justify-self-start">
            <span aria-hidden="true" className="inline-block min-w-6 text-center">✓</span>
            <span className="sr-only">At the ceiling</span>
          </span>
        ) : (
          gap('+', 'justify-self-start')
        )}
      </span>
    );
  };

  const cell = (key: string, field: (typeof ROWS)[number]): ReactNode => {
    const row = byKey.get(key);
    if (field === 'Taken') return taken(key);
    if (field === 'Starting' && row?.startingNote) {
      return (
        <Tooltip text={row.startingNote}>
          <span tabIndex={0} className="underline decoration-dotted underline-offset-2">
            {show(row.starting)}
          </span>
        </Tooltip>
      );
    }
    const value = field === 'Starting' ? row?.starting : field === 'Advance' ? row?.advance : row?.current;
    return show(value ?? null);
  };

  const block = (caption: string, keys: string[]) => (
    <table key={caption} className="mb-3 w-full table-fixed border-collapse">
      <caption className="text-left [font-variant-caps:all-small-caps]">{caption}</caption>
      <thead>
        <tr>
          <td className={`${TH} w-16`} />
          {keys.map((k) => (
            <th key={k} scope="col" className={TH}>
              {k}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROWS.map((field) => (
          <tr key={field}>
            <th scope="row" className={`${TD} text-left font-semibold`}>
              {field}
            </th>
            {keys.map((k) => (
              <td key={k} className={TD}>
                {cell(k, field)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div>
      <div className="hidden sm:block">
        {block('Main', MAIN)}
        {block('Secondary', SECONDARY)}
      </div>
      <table className="mb-3 w-full table-fixed border-collapse sm:hidden">
        <caption className="text-left [font-variant-caps:all-small-caps]">Profile</caption>
        <colgroup>
          <col className="w-[16%]" />
          <col className="w-[15%]" />
          <col className="w-[15%]" />
          <col className="w-[32%]" />
          <col className="w-[22%]" />
        </colgroup>
        <thead>
          <tr>
            {PHONE_HEADS.map(([short, full]) => (
              <th key={full} scope="col" className={`${TH} whitespace-nowrap text-[length:var(--fs-micro)]`}>
                <abbr title={full} className="no-underline" aria-hidden="true">
                  {short}
                </abbr>
                <span className="sr-only">{full}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...MAIN, ...SECONDARY].map((k) => (
            <tr key={k}>
              <th scope="row" className={`${TD} text-left font-semibold`}>
                {k}
              </th>
              {ROWS.map((field) => (
                <td key={field} className={TD}>
                  {cell(k, field)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

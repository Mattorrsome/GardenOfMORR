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
 * Advance, Taken, Current. With `buy` the Taken cells carry "+" (one step), "−" (undo the latest step)
 * and ✓ at the ceiling -- every state from the projection (AD-13). Below `sm` a second markup of the
 * same rows lists one characteristic per row (plan Call 8); CSS keeps the hidden copy out of the tree. */
export function ProfileTable({ rows, buy }: { rows: ProfileRow[]; buy?: Buy }) {
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const button = (label: string, glyph: string, tooltip: string, unusable: string | null, onRun: () => void) => (
    <ActionButton label={label} tooltip={tooltip} unusable={unusable} buy={buy!} onRun={onRun}>
      {glyph}
    </ActionButton>
  );

  const taken = (key: string, stack: boolean): ReactNode => {
    const row = byKey.get(key);
    const c = buy?.characteristics.find((x) => x.key === key);
    if (!buy || !c) return show(row?.taken ?? null);
    const label = `${key} +${c.step}${MAIN.includes(key) ? '%' : ''}`;
    return (
      <span className={stack ? 'flex flex-col items-center' : 'flex flex-wrap items-center justify-center gap-1'}>
        <span>
          {show(row?.taken ?? null)}
          {c.taken >= c.ceiling ? (
            <>
              <span aria-hidden="true"> ✓</span>
              <span className="sr-only">At the ceiling</span>
            </>
          ) : null}
        </span>
        {c.undoIndex !== null || c.canBuy ? (
          <span className={`flex items-center gap-1${stack ? ' flex-col' : ''}`}>
            {c.undoIndex !== null
              ? button(`Undo ${label}`, '−', `Undo the last ${key} step`, null, () =>
                  buy.run(`/purchases/${c.undoIndex}/undo`, {}, undidMessage(label)))
              : null}
            {c.canBuy
              ? button(`Buy ${label}`, '+', `Buy ${label} for ${c.cost} XP`,
                  c.affordable ? null : `Needs ${c.cost} XP, ${buy.xpAvailable ?? 0} available`,
                  () => buy.run('/advance', { kind: 'characteristic', key }, boughtMessage(label)))
              : null}
          </span>
        ) : null}
      </span>
    );
  };

  const cell = (key: string, field: (typeof ROWS)[number], stack = true): ReactNode => {
    const row = byKey.get(key);
    if (field === 'Taken') return taken(key, stack);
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
          <col className="w-[18%]" />
          <col className="w-[17%]" />
          <col className="w-[17%]" />
          <col className="w-[26%]" />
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
                  {cell(k, field, false)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

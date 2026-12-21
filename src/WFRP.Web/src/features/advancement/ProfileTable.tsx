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
 * Advance, Taken, Current. With `buy` each Taken cell is a 3×3 corner grid: the value centred, "+"
 * (one step) top-right and "−" (undo the latest step) bottom-left, both 18×18 and blood-dark, with a
 * ✓ in `text-success` after the value at the ceiling. An absent glyph leaves its corner empty, so the
 * values stay centred -- every state from the projection (AD-13). Below `sm` a second markup of the
 * same rows lists one characteristic per row (plan Call 8); CSS keeps the hidden copy out of the tree. */
export function ProfileTable({ rows, buy }: { rows: ProfileRow[]; buy?: Buy }) {
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const button = (label: string, glyph: string, tooltip: string, unusable: string | null, onRun: () => void) => (
    <ActionButton label={label} tooltip={tooltip} unusable={unusable} buy={buy!} onRun={onRun} glyph="step" className="size-[18px] min-h-0 min-w-0 text-blood-dark">
      {glyph}
    </ActionButton>
  );

  const taken = (key: string): ReactNode => {
    const row = byKey.get(key);
    const c = buy?.characteristics.find((x) => x.key === key);
    if (!buy || !c) return show(row?.taken ?? null);
    const label = `${key} +${c.step}${MAIN.includes(key) ? '%' : ''}`;
    const atCeiling = c.taken >= c.ceiling;
    return (
      <span className="grid justify-center grid-cols-[18px_auto_18px] grid-rows-[10px_auto_10px] -my-1 items-center justify-items-center">
        <span className="col-start-2 row-start-2">
          <span className="tabular-nums">{show(row?.taken ?? null)}</span>
          {atCeiling && !c.canBuy && (
            <>
              <span aria-hidden="true" className="font-bold text-success">{' ✓'}</span>
              <span className="sr-only">At the ceiling</span>
            </>
          )}
        </span>
        {c.canBuy && (
          <span className="col-start-3 row-start-1">
            {button(`Buy ${label}`, '+', `Buy ${label} for ${c.cost} XP`,
              c.affordable ? null : `Needs ${c.cost} XP, ${buy.xpAvailable ?? 0} available`,
              () => buy.run('/advance', { kind: 'characteristic', key }, boughtMessage(label)))}
          </span>
        )}
        {c.undoIndex !== null && (
          <span className="col-start-1 row-start-3">
            {button(`Undo ${label}`, '−', `Undo the last ${key} step`, null, () =>
              buy.run(`/purchases/${c.undoIndex}/undo`, {}, undidMessage(label)))}
          </span>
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

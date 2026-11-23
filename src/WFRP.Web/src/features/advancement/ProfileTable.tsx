import type { ReactNode } from 'react';
import type { ProfileRow } from '../../lib/schemas';
import { Tooltip } from '../shared/Tooltip';
import { boughtMessage, undidMessage } from './messages';
import type { Advancement, AdvancementActionResponse } from './schemas';

const MAIN = ['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel'];
const SECONDARY = ['A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP'];
const ROWS = ['Starting', 'Advance', 'Taken', 'Current'] as const;

const TH = 'border-b-2 border-table-rule bg-table-header-bg px-2 py-1 font-display font-normal tracking-[0.03em] text-table-header-fg';
const TD = 'border-b border-table-rule px-2 py-1 text-center align-middle';

type Buy = {
  characteristics: Advancement['characteristics'];
  blocked: string | null;
  pending: boolean;
  run: (path: string, body: object, message: (r: AdvancementActionResponse) => string) => void;
  xpAvailable: number | null;
};

const show = (value: number | null) => (value === null ? '—' : String(value));

/** The Advancement profile table (spec decided 2, 14): a Main and a Secondary block, rows Starting,
 * Advance, Taken, Current. With `buy` the Taken cells carry "+" (one step), "−" (undo the latest step)
 * and ✓ at the ceiling -- every state from the projection (AD-13). Below `sm` a second markup of the
 * same rows lists one characteristic per row (plan Call 8); CSS keeps the hidden copy out of the tree. */
export function ProfileTable({ rows, buy }: { rows: ProfileRow[]; buy?: Buy }) {
  const byKey = new Map(rows.map((r) => [r.key, r]));

  const button = (label: string, glyph: string, tooltip: string, unusable: string | null, onRun: () => void) => {
    const reason = buy?.blocked ?? unusable;
    const disabled = reason !== null || buy?.pending === true;
    return (
      <Tooltip text={reason ?? tooltip}>
        <button
          type="button"
          className="btn btn-sm min-w-8"
          aria-label={label}
          aria-disabled={disabled || undefined}
          onClick={() => {
            if (!disabled) onRun();
          }}
        >
          {glyph}
        </button>
      </Tooltip>
    );
  };

  const taken = (key: string): ReactNode => {
    const row = byKey.get(key);
    const c = buy?.characteristics.find((x) => x.key === key);
    if (!buy || !c) return show(row?.taken ?? null);
    const label = `${key} +${c.step}${MAIN.includes(key) ? '%' : ''}`;
    return (
      <span className="inline-flex items-center gap-1">
        {c.undoIndex !== null
          ? button(`Undo ${label}`, '−', `Undo the last ${key} step`, null, () =>
              buy.run(`/purchases/${c.undoIndex}/undo`, {}, undidMessage(label)))
          : null}
        <span>{show(row?.taken ?? null)}</span>
        {c.canBuy
          ? button(`Buy ${label}`, '+', `Buy ${label} for ${c.cost} XP`,
              c.affordable ? null : `Needs ${c.cost} XP, ${buy.xpAvailable ?? 0} available`,
              () => buy.run('/advance', { kind: 'characteristic', key }, boughtMessage(label)))
          : null}
        {c.taken >= c.ceiling ? (
          <span>
            <span aria-hidden="true">✓</span>
            <span className="sr-only">At the ceiling</span>
          </span>
        ) : null}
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
    <table key={caption} className="mb-3 w-full border-collapse">
      <caption className="text-left [font-variant-caps:all-small-caps]">{caption}</caption>
      <thead>
        <tr>
          <td className={TH} />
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
      <table className="mb-3 w-full border-collapse sm:hidden">
        <caption className="text-left [font-variant-caps:all-small-caps]">Profile</caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>Characteristic</th>
            {ROWS.map((field) => (
              <th key={field} scope="col" className={TH}>
                {field}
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

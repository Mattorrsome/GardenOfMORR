import type { ReactNode } from 'react';
import { Tooltip } from '../shared/Tooltip';

export interface DisclosureProps {
  /** Unique within the enclosing stat block — the key in its Set<string> of open ids. */
  id: string;
  name: string;
  open: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
  disabledBookCode?: string;
  /** Special Rules names run in italic per Style.md §3.2 ("*Mindless:*", "*Shambling:*"). */
  italic?: boolean;
  /** Text that stays on the trigger's line, before the panel (a weapon's attack and damage). */
  suffix?: ReactNode;
  /** Rule text shown on hover/focus of the trigger; the panel stays the accessible route to it. */
  tooltip?: string;
}

/**
 * The one piece of interaction vocabulary the source book cannot supply.
 * A real <button> (Enter/Space activation for free), aria-expanded synced
 * to open state. The panel is always mounted — visibility is a CSS class
 * driven by a data-state attribute, never a conditional mount/unmount and
 * never a JS-computed inline display style — so `print:` can force every
 * panel open with no second render path (see StatBlock's Design Notes).
 */
export function Disclosure({ id, name, open, onToggle, children, disabledBookCode, italic, suffix, tooltip }: DisclosureProps) {
  const triggerId = `disclosure-trigger-${id}`;
  const panelId = `disclosure-panel-${id}`;

  const trigger = (
      <button
        type="button"
        id={triggerId}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(id)}
        data-state={open ? 'open' : 'closed'}
        className={`inline font-body text-[0.9rem] text-terracotta underline decoration-1 underline-offset-[0.15em] data-[state=open]:text-ink print:text-black print:no-underline${italic ? ' italic' : ''}`}
      >
        {name}
        {italic ? ':' : ''}
        <span aria-hidden="true" className="caret ml-1" />
      </button>
  );

  return (
    <span className="inline">
      <Tooltip text={tooltip ?? (open ? 'Hide details' : 'Show details')} announce={false}>{trigger}</Tooltip>
      {disabledBookCode ? (
        <span className="ml-1 text-[length:var(--fs-micro)] text-ink-muted">
          From a disabled book ({disabledBookCode})
        </span>
      ) : null}
      {suffix}
      {/* No role="region": a block can hold identically named rows (both arms lost, two daggers),
          and two same-named region landmarks fail axe landmark-unique. The APG disclosure pattern
          needs only the button's aria-expanded/aria-controls. */}
      <div
        id={panelId}
        data-state={open ? 'open' : 'closed'}
        className="mb-1 hidden border-l-2 border-parchment-shade bg-parchment-mid px-2 py-1 text-[0.75rem] leading-[var(--lh-body)] text-ink data-[state=open]:block print:block print:border-black print:bg-white print:text-black"
      >
        {children}
      </div>
    </span>
  );
}

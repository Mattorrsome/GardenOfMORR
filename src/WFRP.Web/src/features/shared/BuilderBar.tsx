import type { ReactNode } from 'react';
import { BackIcon } from './icons';
import { Tooltip } from './Tooltip';

/** Back out of a create/edit page (2026-11-15 feedback). Unsaved-work warnings come from `useUnsavedGuard`. */
export function BackButton({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <Tooltip text={label} announce={false}>
      <button type="button" className="icon-button" aria-label={label} onClick={onBack}>
        <BackIcon />
      </button>
    </Tooltip>
  );
}

/**
 * The one bar across the top of a create/edit page, the same on the character and NPC pages:
 * `back`, then the page's own controls (Name, Randomise All), then its `actions` (Export, Save)
 * pushed to the right. Below `sm` the name field takes the first row's spare width and the actions wrap to a second row (Save last). Each page keeps its own save/export/lock logic; only the placement is
 * shared. On the two-pane (desktop) layout it sticks to the top of the window; on a phone it
 * scrolls with the page rather than taking a fixed strip of a small screen.
 */
export function BuilderBar({ back, children, actions }: { back: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Page actions"
      className="mb-3 flex flex-wrap items-center gap-3 border-b border-table-rule bg-parchment px-3 pb-3 lg:sticky lg:top-0 lg:z-20 lg:pt-2"
    >
      {back}
      {children}
      <span className="hidden flex-1 sm:block" />
      <div className="flex w-full flex-wrap items-center justify-end gap-3 sm:w-auto">{actions}</div>
    </div>
  );
}

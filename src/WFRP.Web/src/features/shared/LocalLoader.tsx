import type { ReactNode } from 'react';
import { useDelayedFlag } from '../../lib/useDelayedFlag';
import { ChaosStarLoader } from './ChaosStarLoader';

/** Keeps its children (and their height) while busy; after 200ms dims them and shows a corner Chaos star.
 * `cover`: hides the children instead (kept for height, out of the a11y tree) and centres the star over them.
 * With no children yet (a first load, e.g. inside a dialog) the star sits centred, its label beneath. */
export function LocalLoader({
  busy,
  children,
  label = 'Updating…',
  cover,
}: {
  busy: boolean;
  children: ReactNode;
  label?: string;
  cover?: boolean;
}) {
  const show = useDelayedFlag(busy);
  if (children == null) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 py-4 print:hidden" aria-busy={busy}>
        {show && (
          <>
            <ChaosStarLoader size="local" />
            <span role="status" className="text-blood-dark">{label}</span>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="relative" aria-busy={busy}>
      <div className={cover && show ? 'invisible' : `motion-safe:transition-opacity duration-200 ${show ? 'opacity-40' : ''}`}>{children}</div>
      {show && (
        <div className={cover ? 'absolute inset-0 flex items-center justify-center gap-1.5 print:hidden' : 'absolute right-2 top-2 flex items-center gap-1.5 bg-parchment-light px-2 py-1 print:hidden'}>
          <ChaosStarLoader size="local" />
          <span role="status" className="text-blood-dark">{label}</span>
        </div>
      )}
    </div>
  );
}

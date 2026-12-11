import type { ReactNode } from 'react';
import { useDelayedFlag } from '../../lib/useDelayedFlag';
import { ChaosStarLoader } from './ChaosStarLoader';

/** Keeps its children (and their height) while busy; after 200ms dims them and shows a corner Chaos star.
 * With no children yet (a first load, e.g. inside a dialog) the star sits centred, its label beneath. */
export function LocalLoader({
  busy,
  children,
  label = 'Updating…',
}: {
  busy: boolean;
  children: ReactNode;
  label?: string;
}) {
  const show = useDelayedFlag(busy);
  if (children == null) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 py-4 print:hidden" aria-busy={busy}>
        {show && (
          <>
            <ChaosStarLoader size="local" />
            <span role="status">{label}</span>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="relative" aria-busy={busy}>
      <div className={`motion-safe:transition-opacity duration-200 ${show ? 'opacity-40' : ''}`}>{children}</div>
      {show && (
        <div className="absolute right-2 top-2 flex items-center gap-1.5 bg-parchment-light px-2 py-1 print:hidden">
          <ChaosStarLoader size="local" />
          <span role="status">{label}</span>
        </div>
      )}
    </div>
  );
}

import type { ReactNode } from 'react';
import { useDelayedFlag } from '../../lib/useDelayedFlag';
import { ChaosStarLoader } from './ChaosStarLoader';

/** Keeps its children (and their height) while busy; after 200ms dims them and shows a corner Chaos star. */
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

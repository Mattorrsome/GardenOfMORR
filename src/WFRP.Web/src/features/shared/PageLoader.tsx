import type { ReactNode } from 'react';
import { useDelayedFlag } from '../../lib/useDelayedFlag';
import { ChaosStarLoader } from './ChaosStarLoader';

/** Full-page wait: nothing for the first 200ms, then a centred Chaos star and the status word. */
export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  if (!useDelayedFlag(true)) return null;
  return (
    <div className="fade-in flex flex-col items-center gap-3 py-16 print:hidden">
      <ChaosStarLoader size="page" />
      <p role="status" className="text-blood-dark">{label}</p>
    </div>
  );
}

/** Fades loaded content in (motion-safe only; see tailwind.css). */
export function FadeIn({ children }: { children: ReactNode }) {
  return <div className="fade-in">{children}</div>;
}

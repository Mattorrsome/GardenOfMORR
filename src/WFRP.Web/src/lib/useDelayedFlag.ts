import { useEffect, useRef, useState } from 'react';

/** True once `active` has held for `delayMs`, then stays true for at least `minMs` (no flash). */
export function useDelayedFlag(active: boolean, delayMs = 200, minMs = 300): boolean {
  const [on, setOn] = useState(false);
  const shownAt = useRef(0);

  useEffect(() => {
    const id = active
      ? on
        ? undefined
        : setTimeout(() => {
            shownAt.current = Date.now();
            setOn(true);
          }, delayMs)
      : on
        ? setTimeout(() => setOn(false), Math.max(0, minMs - (Date.now() - shownAt.current)))
        : undefined;
    return () => clearTimeout(id);
  }, [active, on, delayMs, minMs]);

  return on;
}

/** True while `pending`, and until a page loader that has appeared has stayed its minimum time. */
export function usePageHold(pending: boolean): boolean {
  const shown = useDelayedFlag(pending);
  return pending || shown;
}

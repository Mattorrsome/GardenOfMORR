import { useRef, useState, type ReactNode } from 'react';
import { ChaosStarLoader } from '../shared/ChaosStarLoader';

export const MIN_SPIN_MS = 500;

export type SpinState<T> = { kind: 'idle' } | { kind: 'spinning' } | { kind: 'shown'; value: T };

/** Shows a spinner for at least MIN_SPIN_MS per request. Calls while one is pending are ignored. */
export function useMinSpin<T>() {
  const [state, setState] = useState<SpinState<T>>({ kind: 'idle' });
  const current = useRef(state);
  const busy = useRef(false);
  const set = (s: SpinState<T>) => {
    current.current = s;
    setState(s);
  };
  return {
    state,
    pending: state.kind === 'spinning',
    /** Resolves with the value; a rejection restores the previous state and rethrows. */
    async run(p: () => Promise<T>): Promise<T | undefined> {
      if (busy.current) return undefined;
      busy.current = true;
      const previous = current.current;
      set({ kind: 'spinning' });
      try {
        const [value] = await Promise.all([p(), new Promise((r) => setTimeout(r, MIN_SPIN_MS))]);
        set({ kind: 'shown', value });
        return value;
      } catch (e) {
        set(previous);
        throw e;
      } finally {
        busy.current = false;
      }
    },
    replace: (value: T) => set({ kind: 'shown', value }),
  };
}

/**
 * A fixed-height box so the dialog does not jump between the spinner and the result. Its polite
 * status region is always mounted, so a screen reader hears the spinner label and then the result
 * (a region that appears already holding its text is often not announced).
 */
export function RollResultArea({ spinning, children, label = 'Rolling…' }: { spinning: boolean; children?: ReactNode; label?: string }) {
  return (
    <div className="mb-3 min-h-[7rem] border border-table-rule bg-parchment-light px-3 py-2" aria-busy={spinning}>
      <div role="status" aria-live="polite">
        {spinning ? (
          <div className="flex min-h-[5.5rem] flex-col items-center justify-center gap-1.5">
            <ChaosStarLoader size="local" />
            <span>{label}</span>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

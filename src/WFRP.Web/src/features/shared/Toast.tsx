import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import { Tooltip } from './Tooltip';

export type ToastInput = { kind: 'success' | 'error'; text: string };
type ToastApi = { push: (t: ToastInput) => void };
type Item = ToastInput & { id: number };

const ToastContext = createContext<ToastApi | null>(null);

/** The toast API, or null outside a `ToastProvider` (callers then keep their inline behaviour). */
export function useToast() {
  return useContext(ToastContext);
}

const DISMISS_MS = 6000;

function ToastCard({ item, onClose }: { item: Item; onClose: () => void }) {
  const [paused, setPaused] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Hover or focus pauses; leaving restarts the full interval.
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => closeRef.current(), DISMISS_MS);
    return () => clearTimeout(t);
  }, [paused]);
  const error = item.kind === 'error';
  return (
    <div
      className="pointer-events-auto flex items-start gap-2 border-2 border-blood bg-parchment-light px-3 py-2 text-[length:var(--fs-body)] font-semibold shadow"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <p className="flex-1">
        <span aria-hidden="true">{error ? '\u26A0 ' : '\u2713 '}</span>
        {error ? <span className="text-blood">Error: </span> : null}
        {item.text}
      </p>
      <Tooltip text="Dismiss this notification">
        <button type="button" className="icon-button" aria-label="Dismiss notification" onClick={onClose}>
          <CloseIcon />
        </button>
      </Tooltip>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const nextId = useRef(0);
  const push = useCallback((t: ToastInput) => setItems((cur) => [...cur, { ...t, id: nextId.current++ }]), []);
  const api = useMemo(() => ({ push }), [push]);
  const close = (id: number) => setItems((cur) => cur.filter((i) => i.id !== id));
  // The alert region exists only while an error shows (role=alert announces on insertion); the polite status region stays mounted so it announces reliably.
  const region = (kind: Item['kind'], role: 'status' | 'alert') =>
    kind === 'error' && !items.some((i) => i.kind === 'error') ? null : (
    <div role={role} className="flex flex-col gap-2">
      {items.filter((i) => i.kind === kind).map((i) => (
        <ToastCard key={i.id} item={i} onClose={() => close(i.id)} />
      ))}
    </div>
    );
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-3 bottom-3 z-40 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2">
        {region('error', 'alert')}
        {region('success', 'status')}
      </div>
    </ToastContext.Provider>
  );
}

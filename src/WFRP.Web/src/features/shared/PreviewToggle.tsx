import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Tooltip } from './Tooltip';

const LG = '(min-width: 1024px)';
const KEY = 'gom.preview';

const media = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(LG) : null);
const subscribe = (onChange: () => void) => {
  const query = media();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
/** True at `lg` and up; wide where matchMedia is absent. */
const useIsLg = () => useSyncExternalStore(subscribe, () => media()?.matches ?? true);

/** The preview's shown/hidden choice, remembered per browser (`gom.preview`) and applied at `lg` and
 * up; below `lg` it always starts closed (the preview is a dialog there) and opening or closing it
 * leaves the remembered choice alone. Without a stored choice it
 * is shown at `lg`; blocked storage only loses the memory. */
export function usePreviewShown(): [boolean, (shown: boolean) => void] {
  const [shown, setShownState] = useState(() => {
    if (media()?.matches === false) return false;
    try {
      const stored = localStorage.getItem(KEY);
      if (stored === 'shown' || stored === 'hidden') return stored === 'shown';
    } catch {
      // Private mode or blocked site data: fall through to the default.
    }
    return media()?.matches ?? true;
  });
  const setShown = (value: boolean) => {
    setShownState(value);
    if (media()?.matches === false) return; // below lg the dialog is transient; keep the lg choice
    try {
      localStorage.setItem(KEY, value ? 'shown' : 'hidden');
    } catch {
      // Not remembered; the choice still holds for this visit.
    }
  };
  return [shown, setShown];
}

export function PreviewToggle({ shown, onToggle, controls }: { shown: boolean; onToggle: () => void; controls: string }) {
  return (
    <Tooltip text={shown ? 'Hide the stat-block preview' : 'Show the stat-block preview'}>
      <button type="button" className="btn" aria-expanded={shown} aria-controls={controls} data-state={shown ? 'open' : 'closed'} onClick={onToggle}>
        Preview <span aria-hidden="true" className="caret ml-1" />
      </button>
    </Tooltip>
  );
}

/** At `lg` the preview is a pane beside the work, removed when hidden; below `lg` it is a full-screen
 * modal dialog, and closing it (Close or Escape) hands focus back to the toggle. */
export function PreviewPane({ id, shown, onClose, children }: { id: string; shown: boolean; onClose: () => void; children: ReactNode }) {
  const lg = useIsLg();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!lg && shown && !dialog.current?.open) dialog.current?.showModal();
  }, [lg, shown]);

  if (!shown) return null;
  if (lg) {
    return (
      <section id={id} aria-label="Preview">
        {children}
      </section>
    );
  }
  return (
    <dialog
      ref={dialog}
      id={id}
      aria-label="Preview"
      className="m-0 h-full max-h-none w-full max-w-none overflow-auto bg-parchment p-4 text-ink backdrop:bg-ink/50"
      onKeyDown={(e) => {
        // Native dialogs close on Escape; this keeps the same path (close → onClose) everywhere.
        if (e.key === 'Escape') {
          e.preventDefault();
          dialog.current?.close();
        }
      }}
      onClose={() => {
        onClose();
        document.querySelector<HTMLElement>(`[aria-controls="${id}"]`)?.focus();
      }}
    >
      <div className="mb-3 flex justify-end">
        <Tooltip text="Close the stat-block preview">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </Tooltip>
      </div>
      {children}
    </dialog>
  );
}

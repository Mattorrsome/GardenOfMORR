import { useEffect, useId, useRef, type ReactElement } from 'react';
import { useBlocker, type Blocker } from 'react-router';
import { Tooltip } from './Tooltip';

/**
 * Warn before unsaved work is lost on any in-app navigation (needs a data router) or tab close.
 * `skipGuard()` lets the very next navigation through (the page's own Save navigate).
 */
export function useUnsavedGuard(guarded: boolean): { dialog: ReactElement; skipGuard: () => void } {
  // ponytail: a skipGuard() not followed by a navigation leaves the next one unguarded; callers always pair it with navigate.
  const skip = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (skip.current) {
      skip.current = false;
      return false;
    }
    return guarded && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search;
  });

  useEffect(() => {
    if (!guarded) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // legacy engines
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [guarded]);

  return { dialog: <UnsavedChangesDialog blocker={blocker} />, skipGuard: () => void (skip.current = true) };
}

function UnsavedChangesDialog({ blocker }: { blocker: Blocker }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const blocked = blocker.state === 'blocked';

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (blocked && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
    } else if (!blocked && el.open) el.close();
  }, [blocked]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onClose={() => {
        if (blocker.state === 'blocked') blocker.reset();
        if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
      }}
    >
      <p id={titleId} className="mb-3">
        Discard unsaved changes?
      </p>
      <div className="flex justify-end gap-2">
        <Tooltip text="Stay on this page">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Keep Editing
          </button>
        </Tooltip>
        <Tooltip text="Leave without saving">
          <button type="button" className="btn btn-primary" onClick={() => blocker.state === 'blocked' && blocker.proceed()}>
            Discard
          </button>
        </Tooltip>
      </div>
    </dialog>
  );
}

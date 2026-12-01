import { useId, useRef, type ReactNode } from 'react';
import { BackIcon } from './icons';
import { Tooltip } from './Tooltip';

/**
 * Back out of a create/edit page (2026-11-15 feedback). With unsaved changes it asks first, so one
 * click can never lose work; only "Discard" leaves. The router here has no navigation blocker
 * (`BrowserRouter`), so this button's own click is the one place that can ask.
 */
export function BackButton({ label, onBack, dirty = false }: { label: string; onBack: () => void; dirty?: boolean }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Tooltip text={label} announce={false}>
        <button ref={trigger} type="button" className="icon-button" aria-label={label} onClick={() => (dirty ? dialog.current?.showModal() : onBack())}>
          <BackIcon />
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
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
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                dialog.current?.close();
                onBack();
              }}
            >
              Discard
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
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

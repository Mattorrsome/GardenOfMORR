import { useId, useRef, type ReactElement } from 'react';
import { Tooltip } from './Tooltip';

/**
 * Ask before a destructive click. `trigger` renders the button that opens it; closing (confirm,
 * Cancel or Escape) puts focus back on whatever had it, which is that button.
 */
export function ConfirmDialog({
  trigger,
  title,
  confirmLabel,
  confirmTooltip,
  onConfirm,
}: {
  trigger: (open: () => void) => ReactElement;
  title: string;
  confirmLabel: string;
  confirmTooltip: string;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      {trigger(() => {
        opener.current = document.activeElement;
        dialog.current?.showModal();
      })}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => (opener.current as HTMLElement | null)?.focus()}
      >
        <p id={titleId} className="mb-3">
          {title}
        </p>
        <div className="flex justify-end gap-2">
          <Tooltip text="Keep it and close this dialog">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text={confirmTooltip}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onConfirm();
                close();
              }}
            >
              {confirmLabel}
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

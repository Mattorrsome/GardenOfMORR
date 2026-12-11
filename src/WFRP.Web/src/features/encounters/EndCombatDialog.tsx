import { useId, useRef, useState, type ReactElement } from 'react';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';

/**
 * Confirms ending combat. `trigger` renders the header button that opens it; closing puts focus back
 * there. A refusal from `onConfirm` shows inline and keeps the dialog open.
 */
export function EndCombatDialog({ trigger, onConfirm }: {
  trigger: (open: () => void) => ReactElement;
  /** Rejects with the refusal when the server does not end the combat. */
  onConfirm: () => Promise<unknown>;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <>
      {trigger(() => {
        opener.current = document.activeElement;
        setWarning(null);
        dialog.current?.showModal();
      })}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => (opener.current as HTMLElement | null)?.focus()}
      >
        <h2 id={titleId} className="mb-3">
          End combat? Wounds, initiative and conditions reset for everyone.
        </h2>
        <div className="mb-2 min-h-[1lh]">
          <NoMatchStatus text={warning} />
        </div>
        <div className="flex justify-end gap-2">
          <Tooltip text="Keep fighting and close this dialog">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text="End the combat and reset everyone">
            <button
              type="button"
              className="btn btn-danger"
              disabled={pending}
              onClick={() => {
                setPending(true);
                onConfirm()
                  .then(
                    () => dialog.current?.close(),
                    (err: unknown) => setWarning(err instanceof Error ? err.message : 'Combat could not be ended.'),
                  )
                  .finally(() => setPending(false));
              }}
            >
              End combat
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

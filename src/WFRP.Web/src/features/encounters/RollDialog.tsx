import { useId, useRef, useState, type ReactNode } from 'react';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';

/**
 * Shell shared by the roll dialogs. Mounted only while open; it opens itself, focuses Roll (so
 * Enter rolls the defaults) and, on close, puts focus back where it was. `onSubmit` returns the
 * request promise (resolved closes; a rejection's message is shown and the dialog stays open, AD-3)
 * or a string, a local warning shown without sending anything.
 */
export function RollDialog({ heading, rollTooltip, children, onSubmit, onClose }: {
  heading: string;
  rollTooltip: string;
  children: ReactNode;
  onSubmit: () => Promise<unknown> | string;
  onClose: () => void;
}) {
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const rollButton = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !opened.current) {
          opened.current = true;
          opener.current = document.activeElement;
          el.showModal();
          rollButton.current?.focus();
        }
      }}
      aria-labelledby={titleId}
      className="m-auto w-[26rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onClose={() => {
        (opener.current as HTMLElement | null)?.focus();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          setWarning(null);
          const sent = onSubmit();
          if (typeof sent === 'string') {
            setWarning(sent);
            return;
          }
          setPending(true);
          sent.then(
            () => dialog.current?.close(),
            (err: unknown) => setWarning(err instanceof Error ? err.message : 'That roll was not accepted.'),
          ).finally(() => setPending(false));
        }}
      >
        <h3 id={titleId} className="mb-3">{heading}</h3>
        {children}
        <div className="mb-2 min-h-[1lh]">
          <NoMatchStatus text={warning} />
        </div>
        <div className="flex justify-end gap-2">
          <Tooltip text="Close without rolling">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text={rollTooltip}>
            <button ref={rollButton} type="submit" disabled={pending} className="btn btn-primary">
              Roll
            </button>
          </Tooltip>
        </div>
      </form>
    </dialog>
  );
}

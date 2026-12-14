import { useId, useRef, useState, type ReactNode } from 'react';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';
import { RollResultArea, useMinSpin } from './rollResult';

/**
 * Shell shared by the roll dialogs. Mounted only while open; it opens itself, focuses Roll (so
 * Enter rolls the defaults) and, on close, puts focus back where it was. `onSubmit` returns the
 * request promise or a string, a local warning shown without sending anything. The dialog stays
 * open after a roll and shows `renderResult`; a rejection's message is shown (AD-3) and the
 * previous result kept. It closes only by Cancel, the corner close, Escape or the backdrop.
 */
export function RollDialog<T>({ heading, rollTooltip, rollLabel = 'Roll', again = () => true, children, onSubmit, renderResult, onClose }: {
  heading: string;
  rollTooltip: string;
  /** First-roll label of the footer button; it reads "Roll again" afterwards. */
  rollLabel?: string;
  /** Whether "Roll again" replaces the Roll label after this result (default yes). */
  again?: (value: T) => boolean;
  /** A function receives `send`, so a control in the body (Fear test) can roll into the same result area. */
  children: ReactNode | ((send: (p: () => Promise<T>) => void, pending: boolean) => ReactNode);
  onSubmit: () => Promise<T> | string;
  renderResult: (value: T, actions: { reroll: (p: () => Promise<T>) => void }) => ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const rollButton = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [rolled, setRolled] = useState(false);
  const spin = useMinSpin<T>();
  const close = () => dialog.current?.close();
  const backdrop = useBackdropClose(close);

  const send = (p: () => Promise<T>) => {
    setWarning(null);
    spin.run(p).then(
      (v) => {
        if (v !== undefined) setRolled(again(v));
        rollButton.current?.focus();
      },
      (err: unknown) => {
        setWarning(err instanceof Error ? err.message : 'That roll was not accepted.');
        rollButton.current?.focus();
      },
    );
  };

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
      className="m-auto w-[26rem] max-w-[calc(100vw-3.5rem)] overflow-visible border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onMouseDown={backdrop.onMouseDown}
      onClick={backdrop.onClick}
      onClose={() => {
        (opener.current as HTMLElement | null)?.focus();
        onClose();
      }}
    >
      <CornerClose onClick={close} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (spin.pending) return;
          setWarning(null);
          const sent = onSubmit();
          if (typeof sent === 'string') {
            setWarning(sent);
            return;
          }
          send(() => sent);
        }}
      >
        <h3 id={titleId} className="mb-3">{heading}</h3>
        {typeof children === 'function' ? children(send, spin.pending) : children}
        <RollResultArea spinning={spin.pending}>
          {spin.state.kind === 'shown' ? renderResult(spin.state.value, { reroll: send }) : null}
        </RollResultArea>
        <div className="mb-2 min-h-[1lh]">
          <NoMatchStatus text={warning} />
        </div>
        <div className="flex flex-nowrap items-center justify-between gap-2">
          <Tooltip text={rollTooltip}>
            <button ref={rollButton} type="submit" disabled={spin.pending} className="btn btn-primary">
              {rolled ? 'Roll again' : rollLabel}
            </button>
          </Tooltip>
          <Tooltip text="Close this dialog">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
          </Tooltip>
        </div>
      </form>
    </dialog>
  );
}

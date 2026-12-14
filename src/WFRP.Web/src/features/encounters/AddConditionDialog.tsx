import { useId, useRef, useState } from 'react';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { Tooltip } from '../shared/Tooltip';

/** "+ Add condition" button and its dialog. A blank entry does nothing; a case-insensitive duplicate is ignored but still closes. */
export function AddConditionDialog({ label, conditions, onAdd }: { label: string; conditions: string[]; onAdd: (condition: string) => void }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState('');
  const close = () => dialog.current?.close();
  const backdrop = useBackdropClose(close);
  const add = () => {
    const next = text.trim();
    if (!next) return;
    if (!conditions.some((c) => c.toLowerCase() === next.toLowerCase())) onAdd(next);
    close();
  };

  return (
    <>
      <Tooltip text={`Add a condition to ${label}`}>
        <button ref={trigger} type="button" className="btn" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          + Add condition
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[22rem] max-w-[calc(100vw-3.5rem)] dialog-frame border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onMouseDown={backdrop.onMouseDown}
        onClick={backdrop.onClick}
        onClose={() => {
          setText('');
          trigger.current?.focus();
        }}
      >
        <CornerClose onClick={close} />
        <h2 id={titleId}>Add condition</h2>
        <p className="mb-3 text-ink-muted">to {label}</p>
        <label className="block">
          Condition
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            className="control-h block w-full border border-ink bg-parchment-light px-1"
          />
        </label>
        <div className="mt-3 flex flex-nowrap items-center justify-between gap-2">
          <Tooltip text={`Add this condition to ${label}`}>
            <button type="button" className="btn btn-primary" onClick={add}>
              Add
            </button>
          </Tooltip>
          <Tooltip text="Close this dialog">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

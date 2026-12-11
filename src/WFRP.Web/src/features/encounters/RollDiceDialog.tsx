import { useId, useRef } from 'react';
import { Tooltip } from '../shared/Tooltip';
import { DiceIcon } from '../shared/icons';
import { OtherRolls } from './OtherRolls';
import type { RollRef } from './schemas';

/** Fear, Terror and typed-expression rolls, opened from a dice icon. Closes once a roll reports. */
export function RollDiceDialog({ rollRef, label, onResult }: { rollRef: RollRef | null; label: string; onResult: (text: string) => void }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Tooltip text="Roll Fear, Terror or a dice expression">
        <button ref={trigger} type="button" aria-haspopup="dialog" aria-label="Roll dice" className="icon-button" onClick={() => dialog.current?.showModal()}>
          <DiceIcon />
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[40rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
      >
        <h2 id={titleId} className="mb-3">
          Roll dice
        </h2>
        <OtherRolls
          rollRef={rollRef}
          label={label}
          onResult={(text) => {
            onResult(text);
            dialog.current?.close();
          }}
        />
        <div className="mt-3 flex justify-end">
          <Tooltip text="Close this dialog">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

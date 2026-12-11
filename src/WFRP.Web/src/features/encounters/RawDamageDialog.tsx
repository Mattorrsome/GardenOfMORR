import { useId, useRef } from 'react';
import { Tooltip } from '../shared/Tooltip';
import { RawDamageIcon } from '../shared/icons';
import { RawDamageForm, type ApplyDamageRequest } from './RawDamageForm';
import type { Combatant } from './schemas';

/** Raw damage for a combatant, opened from a blood-drop icon. Closes on a successful apply; a refusal stays open. */
export function RawDamageDialog({
  combatant,
  locations,
  onApply,
}: {
  combatant: Combatant;
  locations: string[];
  onApply: (req: ApplyDamageRequest) => Promise<string | null>;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Tooltip text="Apply raw damage to this combatant">
        <button ref={trigger} type="button" data-damage-trigger aria-haspopup="dialog" aria-label="Roll damage" className="icon-button" onClick={() => dialog.current?.showModal()}>
          <RawDamageIcon />
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[40rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
      >
        <h2 id={titleId} className="mb-3">
          Roll damage
        </h2>
        <RawDamageForm
          combatant={combatant}
          locations={locations}
          onApply={async (req) => {
            const refusal = await onApply(req);
            if (refusal === null) dialog.current?.close();
            return refusal;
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

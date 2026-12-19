import { useId, useRef } from 'react';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { Tooltip } from '../shared/Tooltip';
import { RawDamageIcon } from '../shared/icons';
import { RawDamageForm, type ApplyDamageRequest } from './RawDamageForm';
import type { Combatant } from './schemas';

/** Raw damage for a combatant, opened from a blood-drop icon. Closes on a successful apply; a refusal stays open. */
export function RawDamageDialog({
  combatant,
  locations,
  toughnessBonus,
  onApply,
}: {
  combatant: Combatant;
  locations: { location: string; armourPoints: number; soak: number }[];
  toughnessBonus: number | null;
  onApply: (req: ApplyDamageRequest) => Promise<string | null>;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => dialog.current?.close();
  const backdrop = useBackdropClose(close);

  return (
    <>
      <Tooltip text="Roll damage (d)">
        <button ref={trigger} type="button" data-damage-trigger aria-haspopup="dialog" aria-label="Roll damage" className="icon-button" onClick={() => dialog.current?.showModal()}>
          <RawDamageIcon />
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[26rem] max-w-[calc(100vw-3.5rem)] dialog-frame border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onMouseDown={backdrop.onMouseDown}
        onClick={backdrop.onClick}
        onClose={() => trigger.current?.focus()}
      >
        <CornerClose onClick={close} />
        <h2 id={titleId}>
          Add Damage
        </h2>
        <p className="mb-3 text-ink-muted">to {combatant.label}</p>
        <RawDamageForm
          combatant={combatant}
          locations={locations}
          toughnessBonus={toughnessBonus}
          onCancel={close}
          onApply={async (req) => {
            const refusal = await onApply(req);
            if (refusal === null) close();
            return refusal;
          }}
        />
      </dialog>
    </>
  );
}

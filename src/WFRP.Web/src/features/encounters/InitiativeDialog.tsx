import { useId, useRef } from 'react';
import { Tooltip } from '../shared/Tooltip';
import type { Combatant } from './schemas';

/**
 * Asked when entering Run is refused with `initiative_required`: one number per named combatant the
 * GM must type (a PC whose player rolls their own). Mounted only while needed; it opens itself and,
 * on close, puts focus back where it was (the Run button).
 */
export function InitiativeDialog({ combatants, onSubmit, onClose }: {
  combatants: Combatant[];
  onSubmit: (initiatives: Record<string, number>) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          opener.current = document.activeElement;
          el.showModal();
        }
      }}
      aria-labelledby={titleId}
      className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onClose={() => {
        (opener.current as HTMLElement | null)?.focus();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const values = Object.fromEntries(combatants.map((c) => [c.id, Number(data.get(c.id))]));
          if (Object.values(values).some((v) => !Number.isInteger(v) || v < 0)) return;
          onSubmit(values);
          dialog.current?.close();
        }}
      >
        <p id={titleId} className="mb-3">
          Initiative for {combatants.map((c) => c.label).join(', ')}?
        </p>
        {combatants.map((c) => (
          <label key={c.id} className="mb-2 flex items-center justify-between gap-2">
            <span>Initiative for {c.label}</span>
            <input name={c.id} type="number" min={0} step={1} required className="control-h w-20 border border-ink bg-parchment-light px-1" />
          </label>
        ))}
        <div className="flex justify-end gap-2">
          <Tooltip text="Stay in Edit and close this dialog">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text="Save these initiatives and switch to Run">
            <button type="submit" className="btn btn-primary">
              Set and run
            </button>
          </Tooltip>
        </div>
      </form>
    </dialog>
  );
}

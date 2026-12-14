import { useId, useRef, useState } from 'react';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';
import type { Combatant } from './schemas';

/**
 * Asked when entering Run is refused with `initiative_required`: one number per named combatant the
 * GM must type (a PC whose player rolls their own). Mounted only while needed; it opens itself and,
 * on close, puts focus back where it was (the Run button). It stays open until the retry lands; a
 * refusal keeps the typed values and shows the server's reason.
 */
export function InitiativeDialog({
  combatants,
  onSubmit,
  onClose,
  submitLabel = 'Set and run',
  submitTooltip = 'Save these initiatives and switch to Run',
  cancelTooltip = 'Stay in Edit and close this dialog',
}: {
  combatants: Combatant[];
  /** Rejects with the refusal when the server does not accept the values. */
  onSubmit: (initiatives: Record<string, number>) => Promise<unknown>;
  onClose: () => void;
  submitLabel?: string;
  submitTooltip?: string;
  cancelTooltip?: string;
}) {
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opened = useRef(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const backdrop = useBackdropClose(() => dialog.current?.close());

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !opened.current) {
          opened.current = true;
          opener.current = document.activeElement;
          el.showModal();
        }
      }}
      aria-labelledby={titleId}
      className="m-auto w-[22rem] max-w-[calc(100vw-3.5rem)] dialog-frame border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onMouseDown={backdrop.onMouseDown}
      onClick={backdrop.onClick}
      onClose={() => {
        (opener.current as HTMLElement | null)?.focus();
        onClose();
      }}
    >
      <CornerClose onClick={() => dialog.current?.close()} tooltip={cancelTooltip} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const raw = combatants.map((c) => [c.id, String(data.get(c.id) ?? '').trim()] as const);
          // A blank box is missing, never Number('') = 0.
          if (raw.some(([, v]) => v === '' || !Number.isInteger(Number(v)) || Number(v) < 0)) {
            setWarning('Enter a whole number, 0 or more, for each combatant.');
            return;
          }
          setWarning(null);
          setPending(true);
          onSubmit(Object.fromEntries(raw.map(([id, v]) => [id, Number(v)]))).then(
            () => dialog.current?.close(),
            (err: unknown) => setWarning(err instanceof Error ? err.message : 'Those initiatives were not accepted.'),
          ).finally(() => setPending(false));
        }}
      >
        <h3 id={titleId} className="mb-3">
          Initiative for {combatants.map((c) => c.label).join(', ')}?
        </h3>
        {combatants.map((c) => (
          <label key={c.id} className="mb-2 flex items-center justify-between gap-2">
            <span>Initiative for {c.label}</span>
            <input name={c.id} type="number" min={0} max={999} step={1} required className="control-h w-20 border border-ink bg-parchment-light px-1" />
          </label>
        ))}
        <div className="mb-2 min-h-[1lh]">
          <NoMatchStatus text={warning} />
        </div>
        <div className="flex flex-nowrap items-center justify-between gap-2">
          <Tooltip text={submitTooltip}>
            <button type="submit" disabled={pending} className="btn btn-primary">
              {submitLabel}
            </button>
          </Tooltip>
          <Tooltip text={cancelTooltip}>
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
        </div>
      </form>
    </dialog>
  );
}

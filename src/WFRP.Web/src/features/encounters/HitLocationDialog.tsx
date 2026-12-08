import { useId, useRef, type ReactElement } from 'react';
import { Tooltip } from '../shared/Tooltip';
import type { HitLocationRow } from './schemas';

const pad = (n: number) => String(n % 100).padStart(2, '0'); // 100 reads "00"

/** "01–15", "91–00"; a single-number range ("00") when min equals max. */
export function rollRange(min: number, max: number): string {
  return min === max ? pad(min) : `${pad(min)}–${pad(max)}`;
}

/**
 * A combatant's hit-location table. AP arrives already set on each row (AD-13); only the roll-range
 * padding is formatted here. Same opener/focus-return pattern as ConfirmDialog.
 */
export function HitLocationDialog({
  label,
  rows,
  trigger,
}: {
  label: string;
  rows: HitLocationRow[];
  trigger: (open: () => void) => ReactElement;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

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
        <h2 id={titleId} className="mb-3">
          {label}: hit locations
        </h2>
        <table className="mb-3 w-full text-left">
          <thead>
            <tr>
              <th scope="col">Roll</th>
              <th scope="col">Location</th>
              <th scope="col">AP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.rollMin}-${r.location}`}>
                <td>{rollRange(r.rollMin, r.rollMax)}</td>
                <td>{r.location}</td>
                <td>{r.armourPoints}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-end">
          <Tooltip text="Close this dialog">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

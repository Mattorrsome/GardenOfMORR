import { useEffect, useId, useRef, useState } from 'react';
import { Tooltip } from '../shared/Tooltip';

/** The last roll's working, with the one Apply button for a hit on a resolved target. */
export function LastRoll({
  text,
  apply,
  applied,
  busy = false,
}: {
  text: string;
  apply: { targetLabel: string; onApply: () => Promise<boolean> } | null;
  applied: boolean;
  /** The runner's in-flight mark for this result: survives this view remounting. */
  busy?: boolean;
}) {
  const headingId = useId();
  const [pending, setPending] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);

  // Apply was pressed here and its button is gone: keep focus in the section (WCAG 2.4.3).
  useEffect(() => {
    if (applied && pressed.current) note.current?.focus();
  }, [applied]);

  const onClick = async () => {
    if (!apply || pending || busy) return;
    setPending(true); // before awaiting: a second click while the request is in flight does nothing
    pressed.current = true;
    try {
      await apply.onApply();
    } finally {
      setPending(false);
    }
  };

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>Last roll</h3>
      <p>{text}</p>
      {applied ? (
        <p ref={note} tabIndex={-1}>Damage applied.</p>
      ) : apply ? (
        <Tooltip text={`Subtract this hit's damage from ${apply.targetLabel}'s wounds`}>
          <button type="button" className="btn" disabled={pending || busy} onClick={() => void onClick()}>
            Apply damage to {apply.targetLabel}
          </button>
        </Tooltip>
      ) : null}
    </section>
  );
}

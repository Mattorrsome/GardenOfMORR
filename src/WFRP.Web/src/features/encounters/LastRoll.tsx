import { useId, useState } from 'react';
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

  const onClick = async () => {
    if (!apply || pending || busy) return;
    setPending(true); // before awaiting: a second click while the request is in flight does nothing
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
        <p>Damage applied.</p>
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

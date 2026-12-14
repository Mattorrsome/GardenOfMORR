import { useEffect, useRef, useState } from 'react';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';

/** A roll's working inside its dialog, with the one Apply button for a hit and the Fortune re-roll for a failure. */
export function RollOutcomeView({
  text,
  apply,
  fortune,
  applied = false,
}: {
  text: string;
  apply: { targetLabel: string; amount: number; onApply: () => Promise<string | null> } | null;
  fortune: { left: number; onReroll: () => Promise<boolean> } | null;
  /** This result was already applied (the view remounts while a later roll spins). */
  applied?: boolean;
}) {
  const [done, setDone] = useState(applied);
  const [pending, setPending] = useState(false);
  const [rerolling, setRerolling] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const busy = useRef(false);
  const note = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);

  // Apply was pressed here and its button is gone: keep focus in the dialog (WCAG 2.4.3).
  useEffect(() => {
    if (done && pressed.current) note.current?.focus();
  }, [done]);

  const run = async (fn: () => Promise<boolean>, set: (b: boolean) => void): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true; // before awaiting: a second click while the request is in flight does nothing
    set(true);
    try {
      return await fn();
    } finally {
      busy.current = false;
      set(false);
    }
  };

  return (
    <>
      <p className="m-0">{text}</p>
      {done ? (
        <p ref={note} tabIndex={-1} className="m-0 mt-2">Damage applied.</p>
      ) : apply ? (
        <Tooltip text={`Subtract this hit's damage from ${apply.targetLabel}'s wounds`}>
          <button
            type="button"
            className="btn mt-2"
            disabled={pending || rerolling}
            onClick={() => {
              pressed.current = true;
              setRefusal(null);
              void run(async () => {
                const message = await apply.onApply();
                setRefusal(message);
                return message === null;
              }, setPending).then((ok) => ok && setDone(true));
            }}
          >
            Apply {apply.amount} damage to {apply.targetLabel}
          </button>
        </Tooltip>
      ) : null}
      <NoMatchStatus text={refusal} />
      {fortune && fortune.left > 0 ? (
        <Tooltip text="Spend one Fortune Point to re-roll this failed test">
          <button type="button" className="btn mt-2" disabled={pending || rerolling} onClick={() => void run(fortune.onReroll, setRerolling)}>
            Spend Fortune: re-roll ({fortune.left} left)
          </button>
        </Tooltip>
      ) : null}
    </>
  );
}

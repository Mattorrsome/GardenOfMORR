import { useId, useRef, useState } from 'react';
import { PickPills } from '../shared/pickers';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';
import { DIFFICULTIES, type Difficulty, type SkillPick } from './rolls';

/**
 * Asked when a skill is clicked in the combatant panel: pick a difficulty, then Roll. Mounted only
 * while open; it opens itself, focuses Roll (so Enter rolls Average) and, on close, puts focus back
 * where it was. A refusal (AD-3) shows its rule text and keeps the dialog open.
 */
export function SkillTestDialog({ label, skill, onRoll, onClose }: {
  label: string;
  skill: SkillPick;
  /** Rejects with the refusal (an Error whose message is the rule text). */
  onRoll: (difficulty: Difficulty) => Promise<unknown>;
  onClose: () => void;
}) {
  const titleId = useId();
  const opener = useRef<Element | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const rollButton = useRef<HTMLButtonElement>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('average');
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const target = skill.characteristicValue === null ? '–' : `${skill.characteristicValue}, trained: target ${skill.effectiveValue}`;
  const heading = `${skill.name} test, ${label} (${skill.characteristic} ${target})`;

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          opener.current = document.activeElement;
          el.showModal();
          rollButton.current?.focus();
        }
      }}
      aria-labelledby={titleId}
      className="m-auto w-[26rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
      onClose={() => {
        (opener.current as HTMLElement | null)?.focus();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setWarning(null);
          setPending(true);
          onRoll(difficulty).then(
            () => dialog.current?.close(),
            (err: unknown) => setWarning(err instanceof Error ? err.message : 'That roll was not accepted.'),
          ).finally(() => setPending(false));
        }}
      >
        <h3 id={titleId} className="mb-3">{heading}</h3>
        <div className="mb-3">
          <PickPills label="Difficulty" value={difficulty} options={[...DIFFICULTIES]} onPick={(v) => setDifficulty(v as Difficulty)} />
        </div>
        <div className="mb-2 min-h-[1lh]">
          <NoMatchStatus text={warning} />
        </div>
        <div className="flex justify-end gap-2">
          <Tooltip text="Close without rolling">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text="Roll the test">
            <button ref={rollButton} type="submit" disabled={pending} className="btn btn-primary">
              Roll
            </button>
          </Tooltip>
        </div>
      </form>
    </dialog>
  );
}

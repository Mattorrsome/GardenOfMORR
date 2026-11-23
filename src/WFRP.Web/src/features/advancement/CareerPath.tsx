import { useId } from 'react';
import { ChangeDialog, FinishDialog, ResetDialog, type CareerBuy } from './CareerDialogs';
import type { Advancement } from './schemas';

/** The career path (spec goal 2): Born {Race}, each earlier career Completed or Left, then the current
 * career's progress and its three actions (each a confirm dialog). A draft shows the path alone. */
export function CareerPath({ race, advancement, buy }: { race: string; advancement: Advancement; buy?: CareerBuy }) {
  const progressId = useId();
  const earlier = advancement.history.filter((h) => h.status !== 'current');
  const progress = `${advancement.taken} of ${advancement.total} taken`;
  return (
    <section className="mb-3">
      <ol aria-label="Career path" className="flex flex-col gap-1">
        <li>
          <span aria-hidden="true">✓ </span>Born {race}
        </li>
        {earlier.map((h, i) => (
          <li key={`${h.careerSlug}-${i}`}>
            {h.status === 'completed' ? <span aria-hidden="true">✓ </span> : null}
            {h.careerName} <span className="text-ink-muted">· {h.status === 'completed' ? 'Completed' : 'Left'}</span>
          </li>
        ))}
        <li className="border border-woodcut bg-parchment-light p-2">
          <span className="font-semibold">{advancement.careerName}</span> <span id={progressId}>{progress}</span>
          <progress className="ml-2 align-middle" value={advancement.taken} max={advancement.total} aria-labelledby={progressId} />
          {buy ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <FinishDialog advancement={advancement} buy={buy} />
              <ChangeDialog advancement={advancement} buy={buy} />
              <ResetDialog advancement={advancement} buy={buy} />
            </div>
          ) : null}
        </li>
      </ol>
    </section>
  );
}

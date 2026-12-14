import { PickPills } from '../shared/pickers';
import { Tooltip } from '../shared/Tooltip';
import { buildExpression } from './rolls';
import type { FearRoll } from './schemas';

export function describeFear(r: FearRoll, label: string): string {
  const outcome =
    r.kind === 'fear' ? (r.success ? 'passed' : 'failed, frightened') : r.success ? 'passed' : 'failed, terrified';
  return `${label} ${r.kind} test (target ${r.target}): rolled ${r.roll}, ${outcome}.${
    r.insanityPointOffered ? ` Offers ${r.insanityPointOffered} Insanity Point${r.breakingPointOffered ? ' (breaking point reached)' : ''}.` : ''
  }`;
}

export type DiceChoice = { sides: 10 | 100; count: number; modifier: string };

/** The Roll dice body: Fear/Terror buttons and the d10/d100, count, modifier row. The dialog owns the state and the Roll button. */
export function OtherRolls({ canTest, pending, dice, onDice, onTest }: {
  canTest: boolean;
  pending: boolean;
  dice: DiceChoice;
  onDice: (next: DiceChoice) => void;
  onTest: (kind: 'fear' | 'terror') => void;
}) {
  return (
    <div className="mb-3 flex flex-col gap-3">
      <div className="flex gap-3">
        <Tooltip text="Roll a Fear test for the target">
          <button type="button" disabled={!canTest || pending} className="btn" onClick={() => onTest('fear')}>
            Fear test
          </button>
        </Tooltip>
        <Tooltip text="Roll a Terror test for the target">
          <button type="button" disabled={!canTest || pending} className="btn" onClick={() => onTest('terror')}>
            Terror test
          </button>
        </Tooltip>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <PickPills
          label="Die"
          value={`d${dice.sides}`}
          options={[{ value: 'd10', label: 'd10' }, { value: 'd100', label: 'd100' }]}
          onPick={(v) => onDice({ ...dice, sides: v === 'd100' ? 100 : 10 })}
        />
        {dice.sides === 10 ? (
          <span className="inline-flex items-center gap-1">
            <Tooltip text="Roll one fewer die">
              <button
                type="button"
                className="step-button"
                aria-label="Fewer dice"
                aria-disabled={dice.count <= 1 || undefined}
                onClick={() => onDice({ ...dice, count: Math.max(1, dice.count - 1) })}
              >
                −
              </button>
            </Tooltip>
            <output aria-label="Dice count" className="min-w-6 text-center">
              {dice.count}
            </output>
            <Tooltip text="Roll one more die">
              <button
                type="button"
                className="step-button"
                aria-label="More dice"
                aria-disabled={dice.count >= 10 || undefined}
                onClick={() => onDice({ ...dice, count: Math.min(10, dice.count + 1) })}
              >
                +
              </button>
            </Tooltip>
          </span>
        ) : null}
        <label className="inline-flex items-center gap-1">
          <span>Modifier</span>
          <input
            type="number"
            min={-99}
            max={99}
            value={dice.modifier}
            onChange={(e) => onDice({ ...dice, modifier: e.target.value })}
            className="control-h w-20 border border-ink bg-parchment-light px-1"
          />
        </label>
        <span aria-hidden="true">= {buildExpression(dice.sides, dice.count, Number(dice.modifier))}</span>
      </div>
    </div>
  );
}

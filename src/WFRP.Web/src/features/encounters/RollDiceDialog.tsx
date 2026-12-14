import { useState } from 'react';
import { apiPost } from '../../lib/api-client';
import { Tooltip } from '../shared/Tooltip';
import { DiceIcon } from '../shared/icons';
import { describeFear, OtherRolls, type DiceChoice } from './OtherRolls';
import { RollDialog } from './RollDialog';
import { buildExpression } from './rolls';
import { expressionRollSchema, fearRollSchema, type RollRef } from './schemas';

/** Roll dice dialog: Fear, Terror and d10/d100 rolls. Stays open; every roll also goes to the log through `onResult`. */
export function RollDiceDialog({ rollRef, label, onResult }: { rollRef: RollRef | null; label: string; onResult: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [dice, setDice] = useState<DiceChoice>({ sides: 10, count: 1, modifier: '' });
  const expression = buildExpression(dice.sides, dice.count, Number(dice.modifier));

  // Each roll returns the working shown in the dialog; the log gets its own line.
  const rollDice = async () => {
    const r = await apiPost('/api/roll', { expression }, expressionRollSchema);
    onResult(`${label} rolls ${r.expression}: dice ${r.dice.join(', ')}, total ${r.total}.`);
    const modifier = r.total - r.dice.reduce((a, b) => a + b, 0); // display only: total minus the dice shown
    return { text: `${r.expression} · ${r.dice.join(' + ')}${modifier ? ` ${modifier < 0 ? '−' : '+'} ${Math.abs(modifier)}` : ''} = ${r.total}`, dice: true };
  };
  const rollTest = async (kind: 'fear' | 'terror') => {
    const text = describeFear(await apiPost('/api/roll/fear', { targetRef: rollRef, kind }, fearRollSchema), label);
    onResult(text);
    return { text, dice: false };
  };

  return (
    <>
      <Tooltip text="Roll Fear, Terror or dice">
        <button type="button" aria-haspopup="dialog" aria-label="Roll dice" className="icon-button" onClick={() => setOpen(true)}>
          <DiceIcon />
        </button>
      </Tooltip>
      {open ? (
        <RollDialog<{ text: string; dice: boolean }>
          heading="Roll dice"
          rollLabel={`Roll ${expression}`}
          rollTooltip="Roll the dice"
          again={(r) => r.dice}
          onSubmit={rollDice}
          renderResult={(r) => <p>{r.text}</p>}
          onClose={() => setOpen(false)}
        >
          {(send, pending) => <OtherRolls canTest={rollRef !== null} pending={pending} dice={dice} onDice={setDice} onTest={(kind) => send(() => rollTest(kind))} />}
        </RollDialog>
      ) : null}
    </>
  );
}

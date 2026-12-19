import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { apiPost } from '../../lib/api-client';
import { DiceIcon } from './icons';
import { InlineError } from './InlineError';
import { Tooltip } from './Tooltip';

// Tables 2-18 to 2-21, keyed by race slug (Elf = Wood Elf).
const NAME_TABLES: Record<string, string> = { human: 'WFRPCore:2-18', dwarf: 'WFRPCore:2-19', 'wood-elf': 'WFRPCore:2-20', halfling: 'WFRPCore:2-21' };
const nameRollSchema = z.object({ result: z.string() });
/** Tooltip for every randomiser while a builder sits on its Advancement tab. */
export const RANDOMISE_OFF = 'Switch to Creation to randomise';
const NEEDS = 'Pick a sex and a Human, Dwarf, Wood Elf or Halfling race first';

/**
 * Rolls a name from the race's table for the chosen sex (2026-12-15 feedback). With `tableCode` it rolls that
 * column-less table instead (encounter names, 2026-12-18) and needs no race or sex; `label` names the button.
 */
export function RandomNameButton({ race = null, sex = null, tableCode: fixedTable, label, onName, disabledReason }: { race?: string | null; sex?: string | null; tableCode?: string; label?: string; onName: (name: string) => void; disabledReason?: string }) {
  const tableCode = fixedTable ?? (race ? NAME_TABLES[race] : undefined);
  const roll = useMutation({
    mutationFn: () => apiPost('/api/roll', fixedTable ? { tableCode } : { tableCode, column: sex }, nameRollSchema),
    onSuccess: (r) => onName(r.result),
  });
  const blocked = !tableCode || (!fixedTable && !sex);
  const disabled = blocked || roll.isPending || !!disabledReason;
  return (
    <>
      <Tooltip text={disabledReason ?? (blocked ? NEEDS : (label ?? 'Roll a random name'))}>
        <button
          type="button"
          aria-label={label ?? 'Random name'}
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) roll.mutate();
          }}
          className="icon-button"
        >
          <DiceIcon />
        </button>
      </Tooltip>
      <InlineError error={roll.error} action="roll a name" />
    </>
  );
}

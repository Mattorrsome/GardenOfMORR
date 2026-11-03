import type { TestLine } from './types';

/** ` + 20%`, ` − 10%` (U+2212), or nothing for 0 — display only, the server did the sums (AD-13). */
function bonusText(bonus: number): string {
  if (bonus > 0) return ` + ${bonus}%`;
  if (bonus < 0) return ` − ${-bonus}%`;
  return '';
}

/** `[½ ]Char[ ± N%] = <strong>T%</strong>`: a skill's or a test's working, total in bold. */
export function TestExpression({
  characteristic,
  halved,
  bonus,
  total,
}: {
  characteristic: string;
  halved?: boolean;
  bonus: number;
  total: number;
}) {
  return (
    <span>
      {halved ? '½ ' : ''}
      {characteristic}
      {bonusText(bonus)} = <strong>{total}%</strong>
    </span>
  );
}

/** A talent's or special rule's result line: `Skill[ (condition)]: expression`, or for a
 * characteristic `Char[ (condition)][ ± N%] = <strong>T%</strong>`. */
export function TestLineText({ line }: { line: TestLine }) {
  const condition = line.condition ? ` (${line.condition})` : '';
  if (line.skill === null) {
    return (
      <span>
        {line.characteristic}
        {condition}
        {bonusText(line.bonus)} = <strong>{line.total}%</strong>
      </span>
    );
  }
  return (
    <span>
      {line.skill}
      {condition}: <TestExpression characteristic={line.characteristic} halved={line.halved} bonus={line.bonus} total={line.total} />
    </span>
  );
}

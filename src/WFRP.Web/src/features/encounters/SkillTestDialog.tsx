import { useState } from 'react';
import { PickPills } from '../shared/pickers';
import { RollDialog } from './RollDialog';
import { DIFFICULTIES, describeRoll, type Difficulty, type RollOutcome, type SkillPick } from './rolls';

/** Asked when a skill is clicked in the combatant panel: pick a difficulty, then Roll. */
export function SkillTestDialog({ label, skill, onRoll, onClose }: {
  label: string;
  skill: SkillPick;
  /** Rejects with the refusal (an Error whose message is the rule text). */
  onRoll: (difficulty: Difficulty) => Promise<RollOutcome>;
  onClose: () => void;
}) {
  const [difficulty, setDifficulty] = useState<Difficulty>('average');

  const target = skill.characteristicValue === null ? '–' : `${skill.characteristicValue}, trained: target ${skill.effectiveValue}`;
  const heading = `${skill.name} test, ${label} (${skill.characteristic} ${target})`;

  return (
    <RollDialog
      heading={heading}
      rollTooltip="Roll the test"
      onSubmit={() => onRoll(difficulty)}
      renderResult={(outcome) => <p className="m-0">{describeRoll(label, { kind: 'skill', attackerId: '', skillSlug: skill.skillSlug, specialisation: skill.specialisation, difficulty }, outcome)}</p>}
      onClose={onClose}
    >
      <div className="mb-3">
        <PickPills label="Difficulty" value={difficulty} options={[...DIFFICULTIES]} onPick={(v) => setDifficulty(v as Difficulty)} />
      </div>
    </RollDialog>
  );
}

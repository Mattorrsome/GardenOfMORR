import { useState } from 'react';
import { PickPills } from '../shared/pickers';
import { RollDialog } from './RollDialog';
import { RollOutcomeView } from './RollOutcomeView';
import { DIFFICULTIES, type Difficulty, type FortuneOffer, type RolledOutcome, type SkillPick } from './rolls';

/** Asked when a skill is clicked in the combatant panel: pick a difficulty, then Roll. */
export function SkillTestDialog({ label, skill, onRoll, fortuneFor, onClose }: {
  label: string;
  skill: SkillPick;
  /** Rejects with the refusal (an Error whose message is the rule text). */
  onRoll: (difficulty: Difficulty) => Promise<RolledOutcome>;
  fortuneFor: (rolled: RolledOutcome) => FortuneOffer | null;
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
      renderResult={(rolled, actions) => {
        const fortune = fortuneFor(rolled);
        return (
          <RollOutcomeView
            text={rolled.text}
            apply={null}
            fortune={fortune && { left: fortune.left, onReroll: async () => (actions.reroll(fortune.onReroll), true) }}
          />
        );
      }}
      onClose={onClose}
    >
      <div className="mb-3">
        <PickPills label="Difficulty" value={difficulty} options={[...DIFFICULTIES]} onPick={(v) => setDifficulty(v as Difficulty)} />
      </div>
    </RollDialog>
  );
}

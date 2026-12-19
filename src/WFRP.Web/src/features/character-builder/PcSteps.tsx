import type { z } from 'zod';
import type { CharacterDraft, characterStepOptionsSchema } from '../../lib/schemas';
import { CharacteristicsSummary, ChoiceGroupPicker, noRandomTalentsText, RacialLists, RuleTextNames, StepRow } from '../npc-maker/StepRow';
import { CareerPicker } from '../careers/CareerPicker';
import { PickPills } from '../shared/pickers';
import { capitalise, characteristicLabel, raceLabel, titleCase } from '../npc-maker/npcDraftAdapter';

type Options = z.infer<typeof characterStepOptionsSchema>;

/**
 * The PC's nine creation steps. `edit` posts a re-roll/pick to `/api/characters/generate`; without
 * it the steps are read-only (a saved PC whose advancement has started): values only, no Pick,
 * Randomise or stale-row actions.
 */
export function PcSteps({ draft, options, careerOptionsReady, edit, saved = false }: {
  draft: CharacterDraft;
  options: Options | undefined;
  /** The race's starting careers have loaded (not the previous race's placeholder list). */
  careerOptionsReady: boolean;
  edit?: (body: Record<string, unknown>) => void;
  /** A saved PC: its money and kit are already in its equipment, so they show read-only. */
  saved?: boolean;
}) {
  const roll = (step: string) => (edit ? () => edit({ steps: [step] }) : undefined);
  const stale = (step: string) =>
    edit && draft.staleSteps.includes(step) ? { reason: draft.staleReasons[step] ?? 'Choice Invalid due to Changes Re-roll or Reselect' } : undefined;
  const noTalents = !!draft.race && options?.randomTalentCount === 0;
  const careerOverridden = draft.rolledCareerSlug !== null && draft.rolledCareerSlug !== draft.careerSlug;
  const rolledCareerName = draft.rolledCareerSlug
    ? options?.startingCareers.find((c) => c.slug === draft.rolledCareerSlug)?.name ?? titleCase(draft.rolledCareerSlug)
    : '';

  return (
    <div className="border-t border-parchment-shade">
      <StepRow
        number={1}
        label="Sex"
        value={draft.sex ? capitalise(draft.sex) : ''}
        isResolved={draft.sex !== null}
        onRoll={roll('sex')}
        picker={
          edit && options ? (
            <PickPills
              label="Sex"
              value={draft.sex}
              options={options.sexes.map((s) => ({ value: s, label: capitalise(s) }))}
              onPick={(sex) => edit({ sex })}
            />
          ) : undefined
        }
      />
      <StepRow
        number={2}
        label="Race"
        value={draft.race ? raceLabel(draft.race) : ''}
        isResolved={draft.race !== null}
        onRoll={roll('race')}
        picker={
          edit && options ? (
            <PickPills
              label="Race"
              value={draft.race}
              options={options.races.map((r) => ({ value: r, label: raceLabel(r) }))}
              onPick={(race) => edit({ race })}
            />
          ) : undefined
        }
      />
      <StepRow
        number={3}
        label="Characteristics"
        value={<CharacteristicsSummary c={draft.characteristics} />}
        isResolved={Boolean(draft.characteristics.ws)}
        onRoll={roll('characteristics')}
        rollDisabled={!draft.race}
        stale={stale('characteristics')}
      />
      <StepRow
        number={4}
        label="Wounds & Fate"
        value={draft.characteristics.w !== null ? `${draft.characteristics.w} · ${draft.characteristics.fp}` : ''}
        isResolved={draft.characteristics.w !== null}
        onRoll={roll('woundsFate')}
        rollDisabled={!draft.race}
        stale={stale('woundsFate')}
      />
      <StepRow
        number={5}
        label="Random talents"
        value={noTalents ? noRandomTalentsText(draft.race!) : <RuleTextNames kind="talent" slugs={draft.randomTalents} ruleTexts={draft.ruleTexts} name={(slug) => draft.ruleTexts[`talent:${slug}`]?.name ?? titleCase(slug)} />}
        isResolved={noTalents || draft.randomTalents.length > 0}
        onRoll={roll('randomTalents')}
        rollDisabled={!draft.race}
        rollDisabledReason={noTalents ? noRandomTalentsText(draft.race!) : undefined}
        stale={stale('randomTalents')}
        note={draft.randomTalents.length > 0 ? 'Resolved' : undefined}
      />
      <StepRow
        number={6}
        label="Racial skills & talents"
        value={draft.racialSkills.length + draft.racialTalents.length > 0 ? `Applied — ${raceLabel(draft.race!)}` : ''}
        isResolved={draft.racialSkills.length + draft.racialTalents.length > 0}
        children={draft.race ? <RacialLists skills={draft.racialSkills.map((s) => s.skillSlug)} talents={draft.racialTalents.map((t) => t.talentSlug)} ruleTexts={draft.ruleTexts} titleCase={titleCase} /> : undefined}
      />
      <StepRow
        number={7}
        label="Starting career"
        value={draft.careerName ?? ''}
        isResolved={draft.careerSlug !== null}
        onRoll={roll('career')}
        rollDisabled={!draft.race}
        stale={
          stale('career') ??
          (edit && careerOverridden
            ? {
                reason: `Overridden — rolled ${rolledCareerName} on Table 2-5: Starting Career.`,
                onRestore: () => edit({ careerSlug: draft.rolledCareerSlug }),
                restoreLabel: 'Restore roll',
              }
            : undefined)
        }
        picker={
          edit && options && draft.race && careerOptionsReady ? (
            <CareerPicker
              label="Starting career"
              heading="Choose a starting career"
              placeholder="Pick a career"
              groups={[{ heading: 'Starting careers', items: options.startingCareers }]}
              value={draft.careerSlug}
              onPick={(careerSlug) => edit({ careerSlug })}
            />
          ) : undefined
        }
      />
      <StepRow
        number={8}
        label="Career choices"
        value={draft.unresolvedGroupCount > 0 ? `${draft.unresolvedGroupCount} Unresolved` : draft.careerChoiceGroups.length > 0 ? 'Resolved' : ''}
        isResolved={draft.unresolvedGroupCount === 0 && draft.careerChoiceGroups.length > 0}
        onRoll={roll('careerChoices')}
        rollDisabled={!draft.careerSlug}
      >
        {edit ? (
          <ChoiceGroupPicker
            groups={draft.careerChoiceGroups}
            ruleTexts={draft.ruleTexts}
            onPick={(kind, groupIndex, slug) => edit({ careerChoiceSelections: { [`${kind}:${groupIndex}`]: slug } })}
          />
        ) : null}
      </StepRow>
      <StepRow
        number={9}
        label="Free Advance"
        value={draft.freeAdvanceKey ? characteristicLabel(draft.freeAdvanceKey) : draft.careerSlug ? <span className="text-blood-dark">Not rolled — roll before advancing</span> : ''}
        isResolved={draft.freeAdvanceKey !== null}
        onRoll={roll('freeAdvance')}
        rollDisabled={!draft.careerSlug}
      />
      <StepRow
        number={10}
        label="Starting money & gear"
        value={saved ? `Money: ${draft.startingGc ?? 0} gc` : draft.startingGc === null ? '' : `2d10 gc: ${draft.startingGc}`}
        isResolved={draft.startingGc !== null}
        onRoll={saved || !edit ? undefined : roll('money')}
      >
        {saved || draft.startingKit.length === 0 ? null : (
          <ul className="mt-1 list-disc pl-6 text-[length:var(--fs-small)] text-ink-muted">
            {draft.startingKit.map((item) => (
              <li key={`${item.kind}:${item.slug ?? item.name}`}>{item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</li>
            ))}
          </ul>
        )}
      </StepRow>
    </div>
  );
}

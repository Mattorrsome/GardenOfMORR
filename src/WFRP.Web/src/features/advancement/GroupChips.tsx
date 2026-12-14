import { Fragment, useState } from 'react';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, SpecPrompt, type BuyProps } from './ActionButton';
import { boughtMessage, undidMessage } from './messages';
import type { GroupProgress, OptionProgress } from './schemas';

/** "Speak Language (any one)" with "Reikspiel" typed reads "Speak Language (Reikspiel)". */
const withSpec = (label: string, spec: string) => label.replace(/\(any[^)]*\)/i, `(${spec})`);

/** One chip per career skill or talent group (spec goal 4), its options joined by "or". Every status,
 * cost and buy kind is the projection's (AD-13); a wildcard asks for its text, never guesses (AD-16). */
export function GroupChips({ heading, groups, buy }: { heading: 'Skills' | 'Talents'; groups: GroupProgress[]; buy?: BuyProps }) {
  const [asking, setAsking] = useState<string | null>(null);

  const buyOption = (o: OptionProgress, spec: string | null) => {
    const label = spec && o.needsSpec ? withSpec(o.label, spec) : o.label;
    const body = o.buyKind === 'talent'
      ? { kind: 'talent', talentSlug: o.slug }
      : { kind: o.buyKind === 'mastery' ? 'skillMastery' : 'skill', skillSlug: o.slug, spec: o.needsSpec ? spec : o.spec };
    // The prompt (and its typed text) stays until the buy succeeds: a refusal shows beside it.
    buy!.run('/advance', body, boughtMessage(label), () => setAsking(null));
  };

  const renderOption = (o: OptionProgress, key: string) => {
    switch (o.status) {
      case 'takenEarlier':
        return (
          <Tooltip text="Taken in an earlier career">
            <span tabIndex={0}>
              <span aria-hidden="true">✓ </span>
              <span className="sr-only">Taken: </span>
              <span>{o.label}</span>
            </span>
          </Tooltip>
        );
      case 'closed':
        return (
          <Tooltip text="Another option of this group is taken">
            <span tabIndex={0} className="text-ink-muted">
              {o.label}
            </span>
          </Tooltip>
        );
      case 'takenThisCareer':
        return (
          <span className="inline-flex items-center gap-1">
            <span>{o.label}</span>
            {buy && o.undoIndex !== null ? (
              <ActionButton glyph="remove" label={`Undo ${o.label}`} tooltip={`Undo ${o.label} and refund its XP`} buy={buy}
                onRun={() => buy.run(`/purchases/${o.undoIndex}/undo`, {}, undidMessage(o.label))}>
                <span aria-hidden="true">✕</span>
              </ActionButton>
            ) : null}
          </span>
        );
      default: {
        const optionKey = `${key}|${o.slug}|${o.spec ?? ''}`;
        return (
          <span className="inline-flex flex-wrap items-center gap-1">
            <span>{o.label}</span>
            {buy && o.buyKind ? (
              <ActionButton
                glyph="add"
                label={`Buy ${o.label}`}
                tooltip={`Buy ${o.label} for ${o.cost} XP`}
                unusable={o.affordable ? null : `Needs ${o.cost} XP, ${buy.xpAvailable ?? 0} available`}
                buy={buy}
                expanded={o.needsSpec ? asking === optionKey : undefined}
                onRun={() => (o.needsSpec ? setAsking(asking === optionKey ? null : optionKey) : buyOption(o, null))}
              >
                <span aria-hidden="true">+</span>
              </ActionButton>
            ) : null}
            {buy && asking === optionKey ? <SpecPrompt buy={buy} onBuy={(spec) => buyOption(o, spec)} /> : null}
          </span>
        );
      }
    }
  };

  return (
    <section aria-labelledby={`chips-${heading}`} className="mb-3">
      <h3 id={`chips-${heading}`}>{heading}</h3>
      <ul className="flex flex-wrap gap-2">
        {groups.map((g) => (
          <li key={g.key} className="border border-woodcut bg-parchment-light px-2 py-1">
            {g.options.map((o, i) => (
              <Fragment key={`${o.slug}|${o.spec ?? ''}`}>
                {i > 0 ? <span className="mx-1 italic text-ink-muted">or</span> : null}
                {renderOption(o, g.key)}
              </Fragment>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

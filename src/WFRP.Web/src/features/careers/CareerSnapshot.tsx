import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { CareerDetail } from '../../lib/schemas';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { titleCase } from '../npc-maker/npcDraftAdapter';
import { AdvanceScheme, careerQuery } from './CareerDetail';

type Groups<T> = { groupIndex: number; options: T[] }[];
type TalentOption = CareerDetail['talents'][number]['options'][number];

/** Each group's alternatives joined by an italic "or"; the groups themselves by commas. */
function Choices<T>({ groups, label }: { groups: Groups<T>; label: (option: T) => string }) {
  if (groups.length === 0) return <p className="italic text-ink-muted">None.</p>;
  return (
    <p>
      {groups.map((g, gi) => (
        <Fragment key={g.groupIndex}>
          {gi > 0 ? ', ' : null}
          {g.options.map((o, i) => (
            <Fragment key={i}>
              {i > 0 ? <i className="text-ink-muted"> or </i> : null}
              {label(o)}
            </Fragment>
          ))}
        </Fragment>
      ))}
    </p>
  );
}

const talentLabel = (o: TalentOption) =>
  o.talent?.name ?? (o.wildcardFamily ? `${o.wildcardFamily} (any ${o.wildcardCount ?? o.chooseN ?? 1})` : o.from.map((t) => t.name).join(' / '));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h5 className="mt-2 font-bold">{title}</h5>
      {children}
    </>
  );
}

const names = (careers: { name: string }[]) =>
  careers.length ? <p>{careers.map((c) => c.name).join(', ')}</p> : <p className="italic text-ink-muted">None.</p>;

/** The picker's side pane: a career's entry in brief, fetched as the list's active option moves. */
/** `fullEntryLink={false}` when the host dialog offers its own Entry button. */
export function CareerSnapshot({ slug, fullEntryLink = true }: { slug: string; fullEntryLink?: boolean }) {
  // The previous career stays until the next one arrives (after 200ms the local loader takes its place).
  const query = useQuery({ ...careerQuery(slug), placeholderData: keepPreviousData });
  return (
    <RulesQueryBoundary query={query} local cover>
      {(c) => (
        <div className="text-[length:var(--fs-small)]">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 border-b border-table-rule pb-1">
            <h4 className="text-blood-dark">{c.name}</h4>
            <span className="text-ink-muted">
              {c.type} career &middot; {c.book}
              {c.raceRestriction ? <> &middot; {c.raceRestriction.map(titleCase).join(', ')}</> : null}
            </span>
          </div>
          <p className="mb-2 line-clamp-2 italic text-ink-muted">{c.description}</p>
          <AdvanceScheme advances={c.advances} />
          <Section title="Skills">
            <Choices groups={c.skills} label={(o) => (o.specialisation ? `${o.name} (${o.specialisation})` : o.name)} />
          </Section>
          <Section title="Talents">
            <Choices groups={c.talents} label={talentLabel} />
          </Section>
          <Section title="Trappings">
            <Choices groups={c.trappings} label={(o) => o.text} />
          </Section>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <div>
              <Section title="Entries">{names(c.entries)}</Section>
            </div>
            <div>
              <Section title="Exits">{names(c.exits)}</Section>
            </div>
          </div>
          {fullEntryLink ? <p className="mt-2">
            <Link to={`/careers/${encodeURIComponent(c.slug)}`} className="text-terracotta underline underline-offset-[0.15em]">
              Open the full {c.name} entry
            </Link>
          </p> : null}
        </div>
      )}
    </RulesQueryBoundary>
  );
}

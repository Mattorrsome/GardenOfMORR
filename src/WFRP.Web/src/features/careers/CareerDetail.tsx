import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { careerDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';

interface ChoiceGroupsProps<T> {
  title: string;
  groups: { groupIndex: number; options: T[] }[];
  render: (option: T) => ReactNode;
}

/** Choice-group resolution is `WFRP.Rules`-only (AD-16) — this renders the shape as text, never resolves it. */
function ChoiceGroups<T>({ title, groups, render }: ChoiceGroupsProps<T>) {
  if (groups.length === 0) {
    return null;
  }
  return (
    <>
      <h2>{title}</h2>
      <ul>
        {groups.map((g) => (
          <li key={g.groupIndex}>
            {g.options.map((option, i) => (
              <span key={i}>
                {i > 0 ? ' or ' : ''}
                {render(option)}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}

/** One of `talent`, `wildcardFamily`, or a non-empty `from` is always populated for a real option
 * (AD-16); the explicit fallback exists so a shape this client hasn't seen yet renders visibly
 * rather than an empty, confusing `<span>`. */
function describeTalentOption(o: {
  talent: { name: string } | null;
  wildcardFamily: string | null;
  wildcardCount: number | null;
  chooseN: number | null;
  from: { name: string }[];
}): string {
  if (o.talent) {
    return o.talent.name;
  }
  if (o.wildcardFamily) {
    return `${o.wildcardFamily} (any ${o.wildcardCount ?? o.chooseN ?? 1})`;
  }
  if (o.from.length > 0) {
    return o.from.map((f) => f.name).join(' / ');
  }
  return 'Unknown';
}

function CareerLinks({ title, careers }: { title: string; careers: { slug: string; name: string }[] }) {
  const id = `career-${title.toLowerCase()}`;
  return (
    <>
      <h2 id={id}>{title}</h2>
      {careers.length === 0 ? (
        <p>None.</p>
      ) : (
        <ul aria-labelledby={id}>
          {careers.map((c) => (
            <li key={c.slug}>
              <Link to={`/careers/${encodeURIComponent(c.slug)}`}>{c.name}</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function CareerDetail() {
  const { slug } = useParams<{ slug: string }>();
  const query = useQuery({
    queryKey: ['career', slug],
    queryFn: () => apiGet(`/api/careers/${encodeURIComponent(slug!)}`, careerDetailSchema),
    enabled: Boolean(slug),
  });
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Career');

  return (
    <RulesQueryBoundary query={query} title="Career">
      {(career) => (
        <section className="mx-auto max-w-4xl">
          <h1 ref={headingRef} tabIndex={-1}>
            {career.name}
          </h1>
          <p>{career.description}</p>
          {career.note ? <p>{career.note}</p> : null}
          <p>
            <b>Type:</b> {career.type} &middot; <b>Book:</b> {career.book}
            {career.raceRestriction ? (
              <>
                {' '}
                &middot; <b>Race:</b> {career.raceRestriction}
              </>
            ) : null}
          </p>

          <h2>Advance Scheme</h2>
          <ul>
            {career.advances.map((a, i) => (
              <li key={i}>
                {a.stat} {a.value}
              </li>
            ))}
          </ul>

          <ChoiceGroups
            title="Skills"
            groups={career.skills}
            render={(o) => `${o.name}${o.specialisation ? ` (${o.specialisation})` : ''}`}
          />
          <ChoiceGroups title="Talents" groups={career.talents} render={describeTalentOption} />
          <ChoiceGroups title="Trappings" groups={career.trappings} render={(o) => o.text} />

          <CareerLinks title="Entries" careers={career.entries} />
          <CareerLinks title="Exits" careers={career.exits} />
        </section>
      )}
    </RulesQueryBoundary>
  );
}

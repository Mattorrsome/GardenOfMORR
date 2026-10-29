import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { StatBlock } from '../stat-block/StatBlock';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { toStatBlockData } from './StatBlockAdapter';

/** Reuses the story-11 `StatBlock` renderer unchanged (AD-12) via a pure adapter — no second renderer. */
export function BestiaryDetail() {
  const { slug } = useParams<{ slug: string }>();
  const query = useQuery({
    queryKey: ['statblock', slug],
    queryFn: () => apiGet(`/api/statblocks/${encodeURIComponent(slug!)}`, statBlockDetailSchema),
    enabled: Boolean(slug),
  });
  // StatBlock's own heading is h3 (AD-12, unchanged) — this route needs an h1 and an h2 above it
  // so the heading order stays continuous without touching that component.
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Bestiary');

  return (
    <RulesQueryBoundary query={query} title="Bestiary">
      {(data) => (
        <section className="mx-auto max-w-4xl">
          <h1 ref={headingRef} tabIndex={-1}>
            {data.name}
          </h1>
          <h2 className="sr-only">Stat block</h2>
          <StatBlock data={toStatBlockData(data)} />
        </section>
      )}
    </RulesQueryBoundary>
  );
}

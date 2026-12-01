import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { BuilderTabs } from '../shared/BuilderTabs';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema, careerSummarySchema, type CareerSummary } from '../../lib/schemas';
import { BookCode } from '../shared/BookCode';
import { RulesListPage, type FacetSpec } from '../shared/RulesListPage';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { usePageHold } from '../../lib/useDelayedFlag';
import { CareerGraphPanel } from './CareerGraphPanel';

const listSchema = rulesListSchema(careerSummarySchema);

const facets: FacetSpec<CareerSummary>[] = [{ key: 'type', label: 'Type', valueOf: (c) => [c.type], buttons: true }];

export function CareerList() {
  const [search, setSearch] = useState('');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'graph' ? 'graph' : 'list';
  const headingRef = usePageHeading<HTMLHeadingElement>('Careers');
  const query = useQuery({
    queryKey: ['careers', search],
    // Keeps the page (and its search box) mounted while the next search loads.
    placeholderData: keepPreviousData,
    queryFn: () => apiGet(`/api/careers${search ? `?q=${encodeURIComponent(search)}` : ''}`, listSchema),
  });
  // Same hold the boundary uses, so the graph mounts only once the list's page loader is gone.
  const listHeld = usePageHold(query.isPending);

  return (
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>Careers</h1>
      <BuilderTabs
        label="Careers views"
        selected={tab}
        onSelect={(id) => {
          const next = new URLSearchParams(params);
          if (id === 'graph') next.set('tab', 'graph');
          else next.delete('tab');
          setParams(next);
        }}
        tabs={[
          {
            id: 'list',
            label: 'Careers',
            panel: (
      <RulesQueryBoundary query={query} ownLocalLoader>
        {(data, busy) => (
          <RulesListPage
            heading="Careers"
            ownHeading={false}
            items={data.items}
            booksExplicitlyEmpty={data.booksExplicitlyEmpty}
            facets={facets}
            columns={[
              { header: 'Name', cell: (c: CareerSummary) => c.name },
              { header: 'Type', cell: (c: CareerSummary) => c.type },
              { header: 'Book', wide: true, cell: (c: CareerSummary) => <BookCode code={c.book} /> },
            ]}
            rowHref={(c) => `/careers/${c.slug}`}
            rowKey={(c) => c.slug}
            noMatchesText="No careers match."
            searchLabel="Search"
            search={search}
            onSearchChange={setSearch}
            busy={busy}
          />
        )}
      </RulesQueryBoundary>
            ),
          },
          // One page loader at a time: the panel mounts once the list can work.
          { id: 'graph', label: 'Exit graph', panel: listHeld && tab !== 'graph' ? null : <CareerGraphPanel /> },
        ]}
      />
    </section>
  );
}

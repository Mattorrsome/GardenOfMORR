import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { RulesListPage, type FacetSpec } from '../shared/RulesListPage';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';

const listSchema = rulesListSchema(statBlockSummarySchema);

const facets: FacetSpec<StatBlockSummary>[] = [
  { key: 'kind', label: 'Kind', valueOf: (s) => s.kind },
  { key: 'faction', label: 'Faction', valueOf: (s) => s.faction },
];

export function BestiaryList() {
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['statblocks', search],
    queryFn: () =>
      apiGet(`/api/statblocks${search ? `?q=${encodeURIComponent(search)}` : ''}`, listSchema),
  });

  return (
    <RulesQueryBoundary query={query}>
      {(data) => (
        <RulesListPage
          heading="Bestiary"
          items={data.items}
          booksExplicitlyEmpty={data.booksExplicitlyEmpty}
          facets={facets}
          columns={[
            { header: 'Name', cell: (s: StatBlockSummary) => s.name },
            { header: 'Kind', cell: (s: StatBlockSummary) => s.kind },
            { header: 'Faction', cell: (s: StatBlockSummary) => s.faction ?? '–' },
            { header: 'Book', cell: (s: StatBlockSummary) => s.book },
          ]}
          rowHref={(s) => `/bestiary/${s.slug}`}
          rowKey={(s) => s.slug}
          noMatchesText="No stat blocks match."
          searchLabel="Search"
          search={search}
          onSearchChange={setSearch}
        />
      )}
    </RulesQueryBoundary>
  );
}

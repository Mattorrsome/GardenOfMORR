import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { BookCode } from '../shared/BookCode';
import { RulesListPage, type FacetSpec } from '../shared/RulesListPage';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';

const listSchema = rulesListSchema(statBlockSummarySchema);

const facets: FacetSpec<StatBlockSummary>[] = [
  // The book prints faction lists verbatim (`Beasts, Skaven`): one chip per faction.
  { key: 'faction', label: 'Faction', valueOf: (s) => s.faction?.split(',').map((f) => f.trim()).filter(Boolean) ?? [] },
  { key: 'kind', label: 'Kind', valueOf: (s) => [s.kind], buttons: true },
];

export function BestiaryList() {
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['statblocks', search],
    // Keeps the page (and its search box) mounted while the next search loads.
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiGet(`/api/statblocks${search ? `?q=${encodeURIComponent(search)}` : ''}`, listSchema),
  });

  return (
    <RulesQueryBoundary query={query} ownLocalLoader>
      {(data, busy) => (
        <RulesListPage
          heading="Bestiary"
          items={data.items}
          booksExplicitlyEmpty={data.booksExplicitlyEmpty}
          facets={facets}
          columns={[
            { header: 'Name', cell: (s: StatBlockSummary) => s.name },
            { header: 'Kind', cell: (s: StatBlockSummary) => s.kind },
            { header: 'Faction', cell: (s: StatBlockSummary) => s.faction ?? '–' },
            { header: 'Book', wide: true, cell: (s: StatBlockSummary) => <BookCode code={s.book} /> },
          ]}
          rowHref={(s) => `/bestiary/${s.slug}`}
          rowKey={(s) => s.slug}
          noMatchesText="No stat blocks match."
          searchLabel="Search"
          search={search}
          onSearchChange={setSearch}
          busy={busy}
        />
      )}
    </RulesQueryBoundary>
  );
}

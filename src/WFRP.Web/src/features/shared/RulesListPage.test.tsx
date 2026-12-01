import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RulesListPage } from './RulesListPage';

describe('RulesListPage shown count', () => {
  const props = {
    heading: 'Things',
    booksExplicitlyEmpty: false,
    facets: [],
    columns: [{ header: 'Name', cell: (i: { id: string }) => i.id }],
    rowHref: (i: { id: string }) => `/${i.id}`,
    rowKey: (i: { id: string }) => i.id,
    noMatchesText: 'none',
    searchLabel: 'Search',
    onSearchChange: () => {},
  };
  it('shows the count, and drops it when no row matches (the warning says so)', () => {
    const { rerender } = render(
      <MemoryRouter>
        <RulesListPage {...props} items={[{ id: 'a' }]} search="" />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 shown')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <RulesListPage {...props} items={[]} search="zzz" />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/shown/)).not.toBeInTheDocument();
  });
});

describe('RulesListPage busy', () => {
  it('only the results sit under aria-busy, never the search input, heading or facets', () => {
    render(
      <MemoryRouter>
        <RulesListPage
          heading="Things"
          items={[{ id: 'a' }]}
          booksExplicitlyEmpty={false}
          facets={[{ key: 'k', label: 'Kind', valueOf: () => ['x'], buttons: true }]}
          columns={[{ header: 'Name', cell: (i: { id: string }) => i.id }]}
          rowHref={(i) => `/${i.id}`}
          rowKey={(i) => i.id}
          noMatchesText="none"
          searchLabel="Search"
          search=""
          onSearchChange={() => {}}
          busy
        />
      </MemoryRouter>,
    );
    const busy = '[aria-busy="true"]';
    expect(screen.getByRole('table').closest(busy)).not.toBeNull();
    expect(screen.getByRole('searchbox').closest(busy)).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).closest(busy)).toBeNull();
    expect(screen.getByRole('button', { name: 'x' }).closest(busy)).toBeNull();
  });
});

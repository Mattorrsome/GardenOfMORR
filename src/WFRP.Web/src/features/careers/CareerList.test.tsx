import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CareerList } from './CareerList';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** `body` answers the list; the exit-graph panel hosted on the same page gets an empty graph. */
function mockFetchOnce(body: unknown) {
  const graph = { nodes: [], edges: [], booksExplicitlyEmpty: false };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes('/api/careers/graph') ? graph : body),
    })),
  );
}

const items = [
  {
    slug: 'outlaw', name: 'Outlaw', type: 'Rogue', description: 'Preys on travellers.',
    note: null, raceRestriction: null, requiresInsanity: false, book: 'WFRPCore',
  },
  {
    slug: 'soldier', name: 'Soldier', type: 'Warrior', description: 'Fights for coin.',
    note: null, raceRestriction: null, requiresInsanity: false, book: 'WFRPCore',
  },
];

describe('CareerList', () => {
  it('renders a table row per career, each name linking to its detail route', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);

    expect(await screen.findByRole('link', { name: 'Outlaw' })).toHaveAttribute('href', '/careers/outlaw');
    expect(screen.getByRole('link', { name: 'Soldier' })).toHaveAttribute('href', '/careers/soldier');
  });

  it('a type facet chip narrows the table', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add type' }), 'Warrior');

    expect(screen.queryByRole('link', { name: 'Outlaw' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Soldier' })).toBeInTheDocument();
  });

  it('shows "no books selected" instead of a "no matches" message when every book is deselected', async () => {
    mockFetchOnce({ items: [], booksExplicitlyEmpty: true });
    renderWithProviders(<CareerList />);

    expect(await screen.findByText('no books selected')).toBeInTheDocument();
  });

  it('renders a named error instead of a blank screen when the response fails Zod validation', async () => {
    mockFetchOnce({ items: [{ nonsense: true }], booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);

    expect(await screen.findByRole('alert')).toHaveTextContent('ResponseShapeError');
  });

  it('has zero axe violations once loaded', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const { container } = renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

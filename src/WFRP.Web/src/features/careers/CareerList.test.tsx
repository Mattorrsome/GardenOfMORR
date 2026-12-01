import { act, screen } from '@testing-library/react';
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
  const books = { items: [{ code: 'WFRPCore', title: 'WFRP Core book', description: null }], booksExplicitlyEmpty: false };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url.includes('/api/careers/graph') ? graph : url.endsWith('/api/books') ? books : body),
    })),
  );
}

const items = [
  {
    slug: 'outlaw', name: 'Outlaw', type: 'Basic', description: 'Preys on travellers.',
    note: null, raceRestriction: null, requiresInsanity: false, book: 'WFRPCore',
  },
  {
    slug: 'soldier', name: 'Soldier', type: 'Advanced', description: 'Fights for coin.',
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

  it('type is a pair of Basic/Advanced toggle buttons that narrow the table', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    expect(screen.queryByRole('combobox', { name: 'Add type' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('link', { name: 'Outlaw' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Soldier' })).toBeInTheDocument();
  });

  it('the book code names its book on hover', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    expect((await screen.findAllByTitle('WFRP Core book'))[0]).toHaveTextContent('WFRPCore');
  });

  it('one ✕ in the Type box clears the type filter and the search', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    await user.click(screen.getByRole('button', { name: 'Basic' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'out');
    await user.click(screen.getByRole('button', { name: 'Clear type and search' }));

    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Basic' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('the Type ✕ appears for a search alone', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'o');
    expect(screen.getByRole('button', { name: 'Clear type and search' })).toBeInTheDocument();
  });

  it('no matches warns beside the Search title, not in the results', async () => {
    mockFetchOnce({ items: [], booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);

    const status = await screen.findByText('No careers match.', { exact: false });
    expect(screen.getByRole('status')).toBe(status);
    expect(screen.getByText('Search').parentElement).toContainElement(status);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('a search with no results keeps the Type box and its ✕', async () => {
    const graph = { nodes: [], edges: [], booksExplicitlyEmpty: false };
    const books = { items: [], booksExplicitlyEmpty: false };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        json: async () =>
          url.includes('/api/careers/graph') ? graph
          : url.endsWith('/api/books') ? books
          : { items: url.includes('q=') ? [] : items, booksExplicitlyEmpty: false },
      })),
    );
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz');
    expect(await screen.findByText('No careers match.', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Basic' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear type and search' }));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(await screen.findByRole('link', { name: 'Outlaw' })).toBeInTheDocument();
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

  it('cold load shows exactly one page loader', () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderWithProviders(<CareerList />);
    act(() => void vi.advanceTimersByTime(250));
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getAllByText('Loading…')).toHaveLength(1);
    vi.useRealTimers();
  });

  it('a slow exit graph never puts a page loader under the working list', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      url.includes('/api/careers/graph')
        ? new Promise(() => {})
        : Promise.resolve({ ok: true, status: 200, json: async () => ({ items, booksExplicitlyEmpty: false }) })));
    renderWithProviders(<CareerList />);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole('link', { name: 'Outlaw' })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

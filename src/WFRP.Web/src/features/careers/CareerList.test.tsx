import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { useLocation } from 'react-router';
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

  it("the Book column shows the book's name", async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    expect((await screen.findAllByText('WFRP Core book'))[0]).toBeInTheDocument();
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

  it('Book column is hidden on a phone, headers are sticky, and the Search row counts what is shown', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Book' })).toHaveClass('hidden', 'sm:table-cell');
    expect(table.querySelectorAll('td.hidden.sm\\:table-cell')).toHaveLength(2);
    within(table).getAllByRole('columnheader').forEach((th) => expect(th).toHaveClass('sticky'));
    expect(screen.getByText('2 shown')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Basic' }));
    expect(screen.getByText('1 shown')).toBeInTheDocument();
  });

  it('shows "no books selected" instead of a "no matches" message when every book is deselected', async () => {
    mockFetchOnce({ items: [], booksExplicitlyEmpty: true });
    renderWithProviders(<CareerList />);

    expect(await screen.findByText('No books are switched on.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose books' })).toHaveAttribute('href', '/settings');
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

  it('cold ?tab=graph with the list still pending shows the graph, never a blank panel', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      url.includes('/api/careers/graph')
        ? Promise.resolve({ ok: true, status: 200, json: async () => ({ nodes: [], edges: [], booksExplicitlyEmpty: false }) })
        : url.endsWith('/api/books')
          ? Promise.resolve({ ok: true, status: 200, json: async () => ({ items: [], booksExplicitlyEmpty: false }) })
          : new Promise(() => {})));
    renderWithProviders(<CareerList />, { route: '/?tab=graph' });
    expect(await screen.findByRole('heading', { name: 'Exit graph' })).toBeVisible();
  });

  it('clearing with the ✕ leaves focus in the search box', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'out');
    await user.click(screen.getByRole('button', { name: 'Clear type and search' }));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveFocus();
  });

  it('title rows reserve the ✕ height so nothing jumps when it appears', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<CareerList />);
    await screen.findByRole('link', { name: 'Outlaw' });
    expect(screen.getByText('Search').parentElement).toHaveClass('control-h');
    expect(screen.getByRole('heading', { name: 'Type' }).parentElement).toHaveClass('control-h');
  });

  describe('tabs', () => {
    const graph = {
      nodes: [
        { slug: 'outlaw', name: 'Outlaw', type: 'Basic', description: 'Preys on travellers.' },
        { slug: 'soldier', name: 'Soldier', type: 'Advanced', description: 'Fights for coin.' },
      ],
      edges: [{ from: 'outlaw', to: 'soldier' }],
      booksExplicitlyEmpty: false,
    };
    const Probe = () => <p data-testid="loc">{useLocation().search}</p>;
    const page = (
      <>
        <CareerList />
        <Probe />
      </>
    );
    function stub() {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => ({
          ok: true,
          status: 200,
          json: async () => (url.includes('/api/careers/graph') ? graph : url.endsWith('/api/books') ? { items: [], booksExplicitlyEmpty: false } : { items, booksExplicitlyEmpty: false }),
        })),
      );
    }

    it('shows Careers and Exit graph tabs, Careers selected by default', async () => {
      stub();
      renderWithProviders(page);
      await screen.findByRole('link', { name: 'Outlaw' });
      expect(screen.getByRole('tab', { name: 'Careers' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Exit graph' })).toHaveAttribute('aria-selected', 'false');
      expect(screen.queryByRole('heading', { name: 'Exit graph' })).not.toBeInTheDocument();
    });

    it('selecting Exit graph puts tab=graph in the URL and shows the graph', async () => {
      stub();
      const user = userEvent.setup();
      renderWithProviders(page);
      await screen.findByRole('link', { name: 'Outlaw' });
      await user.click(screen.getByRole('tab', { name: 'Exit graph' }));
      expect(screen.getByTestId('loc')).toHaveTextContent('?tab=graph');
      expect(await screen.findByRole('heading', { name: 'Exit graph' })).toBeVisible();
    });

    it('/careers?tab=graph opens on the Exit graph tab', async () => {
      stub();
      renderWithProviders(page, { route: '/?tab=graph' });
      expect(await screen.findByRole('heading', { name: 'Exit graph' })).toBeVisible();
      expect(screen.getByRole('tab', { name: 'Exit graph' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getAllByRole('heading', { level: 1, name: 'Careers' })).toHaveLength(1);
    });

    it('a career picked in the graph keeps the graph tab', async () => {
      stub();
      const user = userEvent.setup();
      renderWithProviders(page, { route: '/?tab=graph' });
      HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute('open', '');
      };
      HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
      await user.click(await screen.findByRole('button', { name: 'Career: Pick a career' }));
      await user.click(screen.getByRole('option', { name: /Soldier/ }));
      expect(screen.getByTestId('loc').textContent).toMatch(/tab=graph/);
      expect(screen.getByTestId('loc').textContent).toMatch(/career=soldier/);
    });
  });
});

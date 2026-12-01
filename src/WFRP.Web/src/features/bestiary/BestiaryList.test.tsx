import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BestiaryList } from './BestiaryList';

afterEach(() => {
  vi.unstubAllGlobals();
});

const books = { items: [{ code: 'WFRPCore', title: 'WFRP Core book', description: null }], booksExplicitlyEmpty: false };

/** `body` answers the list; the book-title lookup gets `books`. */
function mockFetchOnce(body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url.endsWith('/api/books') ? books : body) })),
  );
}

const items = [
  {
    slug: 'bandit', name: 'Bandit', kind: 'Human', description: null, faction: 'Bandits',
    race: null, career: null, slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
  },
  {
    slug: 'wolf', name: 'Wolf', kind: 'Animal', description: null, faction: null,
    race: null, career: null, slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
  },
];

describe('BestiaryList', () => {
  it('renders a table row per stat block, each name linking to its detail route', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<BestiaryList />);

    expect(await screen.findByRole('link', { name: 'Bandit' })).toHaveAttribute('href', '/bestiary/bandit');
    expect(screen.getByRole('link', { name: 'Wolf' })).toHaveAttribute('href', '/bestiary/wolf');
  });

  it('each facet is its own headed group; faction has an "Add" picker, and picking a value filters the table', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    expect(screen.getByRole('heading', { name: 'Faction' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kind' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');
    expect(screen.queryByRole('link', { name: 'Wolf' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    // The chosen value moves out of the picker and into a removable chip, no "Faction:" prefix.
    expect(screen.queryByRole('option', { name: 'Bandits' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove filter: Bandits' }));
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();
  });

  it('chosen faction chips sit below the picker, which stays put', async () => {
    mockFetchOnce({ items: [{ ...items[0], faction: 'Bandits, Outlaws' }, items[1]], booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    const picker = screen.getByRole('combobox', { name: 'Add faction' });
    await user.selectOptions(picker, 'Bandits');

    const chip = screen.getByRole('button', { name: 'Remove filter: Bandits' });
    expect(screen.getByRole('combobox', { name: 'Add faction' })).toBe(picker);
    expect(picker.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a search whose rows lack a faction ignores the picked faction and drops the stale chips', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        json: async () => (url.endsWith('/api/books') ? books : { items: url.includes('q=') ? [items[1]] : items, booksExplicitlyEmpty: false }),
      })),
    );
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'wolf');
    expect(await screen.findByRole('link', { name: 'Wolf' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove filter: Bandits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Add faction' })).not.toBeInTheDocument();
  });

  it('kind is a row of toggle buttons, not a picker', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    expect(screen.queryByRole('combobox', { name: 'Add kind' })).not.toBeInTheDocument();
    const animal = screen.getByRole('button', { name: 'Animal' });
    expect(animal).toHaveAttribute('aria-pressed', 'false');

    await user.click(animal);
    expect(animal).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('link', { name: 'Bandit' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();

    await user.click(animal);
    expect(animal).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
  });

  it('the book code names its book on hover', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    expect((await screen.findAllByTitle('WFRP Core book'))[0]).toHaveTextContent('WFRPCore');
  });

  it('values within a group match any; groups combine with all', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    await user.click(screen.getByRole('button', { name: 'Animal' }));
    await user.click(screen.getByRole('button', { name: 'Human' }));
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Wolf' })).not.toBeInTheDocument();
  });

  it('each facet ✕ clears only its facet; the Search ✕ clears everything', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });
    expect(screen.queryByRole('button', { name: 'Clear all filters and search' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Animal' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');
    expect(screen.getByRole('status')).toHaveTextContent('No stat blocks match.');

    await user.click(screen.getByRole('button', { name: 'Clear faction' }));
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Animal' })).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByRole('searchbox'), 'w');
    await user.click(screen.getByRole('button', { name: 'Clear kind' }));
    expect(screen.getByRole('button', { name: 'Animal' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('searchbox')).toHaveValue('w');

    await user.click(screen.getByRole('button', { name: 'Animal' }));
    await user.click(screen.getByRole('button', { name: 'Clear all filters and search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Animal' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the search box mounted and focused while a new search loads', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    const box = screen.getByRole('searchbox', { name: 'Search' });
    await user.type(box, 'ban');

    expect(screen.getByRole('searchbox', { name: 'Search' })).toBe(box);
    expect(box).toHaveFocus();
    expect(box).toHaveValue('ban');
  });

  it('splits a comma-separated faction line into one chip per faction', async () => {
    mockFetchOnce({ items: [{ ...items[0], slug: 'rat-ogre', name: 'Rat Ogre', faction: 'Beasts, Skaven' }], booksExplicitlyEmpty: false });
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Rat Ogre' });

    const picker = screen.getByRole('combobox', { name: 'Add faction' });
    expect(within(picker).getByRole('option', { name: 'Beasts' })).toBeInTheDocument();
    expect(within(picker).getByRole('option', { name: 'Skaven' })).toBeInTheDocument();
  });

  it('Book column is hidden on a phone, headers are sticky, and the Search row counts what is shown', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Book' })).toHaveClass('hidden', 'sm:table-cell');
    await waitFor(() => expect(table.querySelectorAll('td.hidden.sm\\:table-cell')).toHaveLength(2));
    within(table).getAllByRole('columnheader').forEach((th) => expect(th).toHaveClass('sticky'));
    expect(screen.getByText('2 shown')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Human' }));
    expect(screen.getByText('1 shown')).toBeInTheDocument();
  });

  it('shows "no books selected" instead of "No stat blocks match." when every book is deselected', async () => {
    mockFetchOnce({ items: [], booksExplicitlyEmpty: true });
    renderWithProviders(<BestiaryList />);

    expect(await screen.findByText('No books are switched on.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose books' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByText('No stat blocks match.')).not.toBeInTheDocument();
  });

  it('renders a named error instead of a blank screen when the response fails Zod validation', async () => {
    mockFetchOnce({ items: [{ nonsense: true }], booksExplicitlyEmpty: false });
    renderWithProviders(<BestiaryList />);

    expect(await screen.findByRole('alert')).toHaveTextContent('ResponseShapeError');
  });

  it('has zero axe violations once loaded', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    const { container } = renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });
    await user.click(screen.getByRole('button', { name: 'Animal' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

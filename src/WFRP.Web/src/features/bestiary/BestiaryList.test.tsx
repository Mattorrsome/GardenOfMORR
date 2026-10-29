import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BestiaryList } from './BestiaryList';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchOnce(body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body }),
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

  it('a facet chip filters the table, and clicking it again removes the filter', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    await user.click(screen.getByRole('button', { name: /Kind: Animal/ }));
    expect(screen.queryByRole('link', { name: 'Bandit' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Kind: Animal/ }));
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
  });

  it('shows "No stat blocks match." with the facet chips still present when a combination matches nothing', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    await user.click(screen.getByRole('button', { name: /Kind: Animal/ }));
    await user.click(screen.getByRole('button', { name: /Faction: Bandits/ }));

    expect(screen.getByText('No stat blocks match.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Faction: Bandits/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kind: Animal/ })).toBeInTheDocument();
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

    expect(screen.getByRole('button', { name: /Faction: Beasts/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Faction: Skaven/ })).toBeInTheDocument();
  });

  it('shows "no books selected" instead of "No stat blocks match." when every book is deselected', async () => {
    mockFetchOnce({ items: [], booksExplicitlyEmpty: true });
    renderWithProviders(<BestiaryList />);

    expect(await screen.findByText('no books selected')).toBeInTheDocument();
    expect(screen.queryByText('No stat blocks match.')).not.toBeInTheDocument();
  });

  it('renders a named error instead of a blank screen when the response fails Zod validation', async () => {
    mockFetchOnce({ items: [{ nonsense: true }], booksExplicitlyEmpty: false });
    renderWithProviders(<BestiaryList />);

    expect(await screen.findByRole('alert')).toHaveTextContent('ResponseShapeError');
  });

  it('has zero axe violations once loaded', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const { container } = renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

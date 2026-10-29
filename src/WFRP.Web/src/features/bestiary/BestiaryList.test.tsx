import { screen, within } from '@testing-library/react';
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

  it('each facet is its own headed group with an "Add" picker, and picking a value filters the table', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    expect(screen.getByRole('heading', { name: 'Faction' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kind' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add kind' }), 'Animal');
    expect(screen.queryByRole('link', { name: 'Bandit' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();
    // The chosen value moves out of the picker and into a removable chip, no "Kind:" prefix.
    expect(screen.queryByRole('option', { name: 'Animal' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove filter: Animal' }));
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
  });

  it('values within a group match any; groups combine with all', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add kind' }), 'Animal');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add kind' }), 'Human');
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Wolf' })).not.toBeInTheDocument();
  });

  it('clears one group, or every group at once', async () => {
    mockFetchOnce({ items, booksExplicitlyEmpty: false });
    const user = userEvent.setup();
    renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add kind' }), 'Animal');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add faction' }), 'Bandits');
    expect(screen.getByText('No stat blocks match.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear faction' }));
    expect(screen.getByRole('link', { name: 'Wolf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove filter: Animal' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove filter/ })).not.toBeInTheDocument();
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
    const user = userEvent.setup();
    const { container } = renderWithProviders(<BestiaryList />);
    await screen.findByRole('link', { name: 'Bandit' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add kind' }), 'Animal');

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

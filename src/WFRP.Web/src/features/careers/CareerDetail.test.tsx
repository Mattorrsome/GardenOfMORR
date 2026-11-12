import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CareerDetail } from './CareerDetail';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchOnce(body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body }),
  );
}

const detail = {
  slug: 'outlaw',
  name: 'Outlaw',
  type: 'Rogue',
  description: 'Preys on travellers.',
  note: null,
  raceRestriction: null,
  requiresInsanity: false,
  book: 'WFRPCore',
  advances: [{ stat: 'WS', value: 5 }],
  skills: [
    {
      groupIndex: 0,
      options: [
        { slug: 'concealment', name: 'Concealment', characteristic: 'Agility', type: 'Basic', isGrouped: false, specialisation: null },
      ],
    },
  ],
  talents: [
    { groupIndex: 0, options: [{ talent: { slug: 'rover', name: 'Rover' }, wildcardFamily: null, wildcardCount: null, chooseN: null, from: [] }] },
  ],
  trappings: [{ groupIndex: 0, options: [{ text: 'Hand weapon', trapping: null, quantity: 1 }] }],
  entries: [{ slug: 'peasant', name: 'Peasant' }],
  exits: [{ slug: 'soldier', name: 'Soldier' }],
};

describe('CareerDetail', () => {
  it('renders the advance scheme, choice groups and exits as text — never a graph', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Outlaw' })).toBeInTheDocument();
    expect(screen.getByText('Concealment')).toBeInTheDocument();
    expect(screen.getByText('Rover')).toBeInTheDocument();
    expect(screen.getByText('Hand weapon')).toBeInTheDocument();
    const exits = screen.getByRole('list', { name: 'Exits' });
    expect(within(exits).getByRole('link', { name: 'Soldier' })).toHaveAttribute('href', '/careers/soldier');
    const entries = screen.getByRole('list', { name: 'Entries' });
    expect(within(entries).getByRole('link', { name: 'Peasant' })).toHaveAttribute('href', '/careers/peasant');
  });

  it('shows the advance scheme as Main and Secondary profile tables, absent stats as a dash', async () => {
    mockFetchOnce({ ...detail, advances: [{ stat: 'WS', value: 5 }, { stat: 'W', value: 2 }] });
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    const main = await screen.findByRole('table', { name: 'Main Profile' });
    expect(within(main).getByRole('columnheader', { name: 'WS' })).toBeInTheDocument();
    expect(within(main).getAllByRole('cell')[0]).toHaveTextContent('+5%');
    expect(within(main).getAllByRole('cell')[1]).toHaveTextContent('–');
    const secondary = screen.getByRole('table', { name: 'Secondary Profile' });
    expect(within(secondary).getAllByRole('cell')[1]).toHaveTextContent('+2');
  });

  it('lists restricted races as plain comma-separated names', async () => {
    mockFetchOnce({ ...detail, raceRestriction: ['dwarf', 'wood-elf'] });
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByText('Dwarf, Wood Elf')).toBeInTheDocument();
  });

  it('styles entries and exits as links', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('link', { name: 'Soldier' })).toHaveClass('text-terracotta', 'underline');
    expect(screen.getByRole('link', { name: 'Peasant' })).toHaveClass('text-terracotta', 'underline');
  });

  it('spaces every section heading above and below', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    await screen.findByRole('heading', { level: 1, name: 'Outlaw' });
    for (const h of screen.getAllByRole('heading', { level: 2 })) expect(h).toHaveClass('mt-6', 'mb-2');
  });

  it('states "None." under Entries and under Exits when a career has neither', async () => {
    mockFetchOnce({ ...detail, entries: [], exits: [] });
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    await screen.findByRole('heading', { level: 1, name: 'Outlaw' });
    expect(screen.getAllByText('None.')).toHaveLength(2);
  });

  it('renders a named error instead of a blank screen when the response fails Zod validation', async () => {
    mockFetchOnce({ nonsense: true });
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('alert')).toHaveTextContent('ResponseShapeError');
  });

  it('has zero axe violations once loaded', async () => {
    mockFetchOnce(detail);
    const { container } = renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });
    await screen.findByRole('heading', { level: 1, name: 'Outlaw' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  describe('talent choice-group rendering (AD-16: shape as text, never resolved)', () => {
    function talentDetail(options: Record<string, unknown>[]) {
      return { ...detail, talents: [{ groupIndex: 0, options }] };
    }

    it('renders a wildcard family with its count', async () => {
      mockFetchOnce(
        talentDetail([{ talent: null, wildcardFamily: 'Lesser Magic', wildcardCount: 2, chooseN: null, from: [] }]),
      );
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByText('Lesser Magic (any 2)')).toBeInTheDocument();
    });

    it('renders an explicit choose-N option by joining its `from` list', async () => {
      mockFetchOnce(
        talentDetail([
          {
            talent: null,
            wildcardFamily: null,
            wildcardCount: null,
            chooseN: 1,
            from: [{ slug: 'petty-magic', name: 'Petty Magic' }, { slug: 'savvy', name: 'Savvy' }],
          },
        ]),
      );
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByText('Petty Magic / Savvy')).toBeInTheDocument();
    });

    it('falls back to "Unknown" when talent, wildcardFamily and from are all empty', async () => {
      mockFetchOnce(
        talentDetail([{ talent: null, wildcardFamily: null, wildcardCount: null, chooseN: null, from: [] }]),
      );
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByText('Unknown')).toBeInTheDocument();
    });
  });
});

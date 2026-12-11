import { screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CareerDetail } from './CareerDetail';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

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
        { slug: 'concealment', name: 'Concealment', characteristic: 'Agility', type: 'Basic', isGrouped: false, specialisation: null, description: 'Hide from watchers.' },
      ],
    },
  ],
  talents: [
    { groupIndex: 0, options: [{ talent: { slug: 'rover', name: 'Rover', description: 'Wander widely.' }, wildcardFamily: null, wildcardCount: null, chooseN: null, from: [] }] },
  ],
  // 2026-11-17: an option names the rows it links and keeps the rest of its text; the page shows the text.
  trappings: [
    {
      groupIndex: 0,
      options: [
        {
          text: 'Hand weapon',
          items: [{ kind: 'weapon', slug: 'hand-weapon', name: 'Hand Weapon', quantity: 1, craftsmanship: 'Common' }],
          remainder: null,
          quantity: 1,
        },
      ],
    },
  ],
  entries: [{ slug: 'peasant', name: 'Peasant' }],
  exits: [{ slug: 'soldier', name: 'Soldier' }],
};

describe('CareerDetail', () => {
  it('renders the advance scheme, choice groups and exits as text — never a graph', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Outlaw' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Concealment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rover' })).toBeInTheDocument();
    expect(screen.getByText('Hand weapon')).toBeInTheDocument();
    const exits = screen.getByRole('list', { name: 'Exits' });
    expect(within(exits).getByRole('button', { name: 'Soldier' })).toHaveAttribute('aria-haspopup', 'dialog');
    const entries = screen.getByRole('list', { name: 'Entries' });
    expect(within(entries).getByRole('button', { name: 'Peasant' })).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('an entry or exit opens a preview with Entry and Close, never Select career', async () => {
    mockFetchOnce(detail);
    const user = userEvent.setup();
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    const exit = within(await screen.findByRole('list', { name: 'Exits' })).getByRole('button', { name: 'Soldier' });
    await user.click(exit);
    const dialog = screen.getByRole('dialog', { name: 'Soldier' });
    expect(within(dialog).getByRole('link', { name: 'Entry' })).toHaveAttribute('href', '/careers/soldier');
    expect(within(dialog).queryByRole('link', { name: 'Select career' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(exit).toHaveFocus();
  });

  it('offers a Back button on the h1 row that returns to the careers list', async () => {
    mockFetchOnce(detail);
    const { router } = renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    const back = await screen.findByRole('button', { name: 'Back to Careers' });
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toContainElement(back);
    await userEvent.click(back);
    expect(router.state.location.pathname).toBe('/careers');
  });

  it('CD1: links to the exit graph and lays Entries and Exits side by side', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    const link = await screen.findByRole('link', { name: 'See in exit graph' });
    expect(link).toHaveAttribute('href', '/careers?tab=graph&career=outlaw');
    const entries = screen.getByRole('list', { name: 'Entries' });
    expect(entries.closest('.sm\\:grid-cols-2')).not.toBeNull();
    expect(entries.closest('.sm\\:grid-cols-2')).toBe(screen.getByRole('list', { name: 'Exits' }).closest('.sm\\:grid-cols-2'));
  });

  it('CD2: a specialisation is part of the disclosure label', async () => {
    const skill = detail.skills[0].options[0];
    mockFetchOnce({ ...detail, skills: [{ groupIndex: 0, options: [{ ...skill, slug: 'academic-knowledge', name: 'Academic Knowledge', specialisation: 'History' }] }] });
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('button', { name: /Academic Knowledge \(History\)/ })).toBeInTheDocument();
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

  it('shows entries and exits as pills (they open a preview)', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    expect(await screen.findByRole('button', { name: 'Soldier' })).toHaveClass('pill');
    expect(screen.getByRole('button', { name: 'Peasant' })).toHaveClass('pill');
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
    expectEveryButtonHasTooltip(container);
  });

  it('opens only the clicked option when a group lists one skill twice with different specialisations', async () => {
    const user = userEvent.setup();
    const lang = (specialisation: string) => ({ slug: 'speak-language', name: 'Speak Language', characteristic: 'Intelligence', type: 'Advanced', isGrouped: true, specialisation, description: 'Talk.' });
    mockFetchOnce({ ...detail, skills: [{ groupIndex: 0, options: [lang('Reikspiel'), lang('Breton')] }] });
    const { container } = renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

    const [first, second] = await screen.findAllByRole('button', { name: /^Speak Language/ });
    await user.click(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
    expect((await axe(container)).violations).toEqual([]);
  });

  describe('skill and talent descriptions', () => {
    it('shows a skill description on hover and opens it in a panel on click', async () => {
      const user = userEvent.setup();
      mockFetchOnce(detail);
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      const skill = await screen.findByRole('button', { name: 'Concealment' });
      expect(skill).toHaveAttribute('aria-expanded', 'false');
      await user.hover(skill);
      expect(screen.getAllByText('Hide from watchers.')).toHaveLength(2); // tooltip + closed panel
      await user.unhover(skill);
      expect(screen.getAllByText('Hide from watchers.')).toHaveLength(1);

      await user.click(skill);
      expect(skill).toHaveAttribute('aria-expanded', 'true');
    });

    it('opens a talent description independently of the skill', async () => {
      const user = userEvent.setup();
      mockFetchOnce(detail);
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      await user.click(await screen.findByRole('button', { name: 'Rover' }));
      expect(screen.getByRole('button', { name: 'Rover' })).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('button', { name: 'Concealment' })).toHaveAttribute('aria-expanded', 'false');
    });

    it('puts the (specialisation) inside the disclosure label', async () => {
      const skill = { slug: 'academic-knowledge', name: 'Academic Knowledge', characteristic: 'Int', type: 'Advanced', isGrouped: true, specialisation: 'Law', description: 'Book learning.' };
      mockFetchOnce({ ...detail, skills: [{ groupIndex: 0, options: [skill] }] });
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByRole('button', { name: 'Academic Knowledge (Law)' })).toBeInTheDocument();
    });

    it('leaves a wildcard family as plain text, no disclosure button', async () => {
      mockFetchOnce({
        ...detail,
        talents: [{ groupIndex: 0, options: [{ talent: null, wildcardFamily: 'Lesser Magic', wildcardCount: 2, chooseN: null, from: [] }] }],
      });
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByText('Lesser Magic (any 2)')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Lesser Magic/ })).not.toBeInTheDocument();
    });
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

    it('renders an explicit choose-N option as one disclosure per `from` entry', async () => {
      mockFetchOnce(
        talentDetail([
          {
            talent: null,
            wildcardFamily: null,
            wildcardCount: null,
            chooseN: 1,
            from: [{ slug: 'petty-magic', name: 'Petty Magic', description: 'Minor spells.' }, { slug: 'savvy', name: 'Savvy', description: 'Quick wits.' }],
          },
        ]),
      );
      renderWithProviders(<CareerDetail />, { route: '/careers/outlaw', path: '/careers/:slug' });

      expect(await screen.findByRole('button', { name: 'Petty Magic' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Savvy' })).toBeInTheDocument();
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

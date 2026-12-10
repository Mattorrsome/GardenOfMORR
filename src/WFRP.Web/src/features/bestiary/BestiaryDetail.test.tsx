import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BestiaryDetail } from './BestiaryDetail';
import { NpcMakerStart } from '../npc-maker/NpcMakerStart';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchOnce(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const { ok = true, status = 200 } = init;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, status, json: async () => body }));
}

const detail = {
  slug: 'bandit',
  name: 'Bandit',
  kind: 'Human',
  description: null,
  faction: 'Bandits',
  race: null,
  career: null,
  slaughterMarginPrinted: null,
  hitLocationTableCode: 'standard',
  book: 'WFRPCore',
  characteristics: {
    ws: 33, bs: 33, s: 31, t: 32, ag: 33, int: null, wp: 29, fel: 28,
    a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0,
  },
  skills: [
    {
      groupIndex: 0, slug: 'concealment', name: 'Concealment', specialisation: null,
      characteristic: 'Agility', mastery: 10, effectiveValue: 43, description: 'Hide from view.', bonus: 10,
    },
  ],
  talents: [{ groupIndex: 0, slug: 'rover', name: 'Rover', description: 'Outdoor bonus.', parameter: null, lines: [] }],
  weapons: [
    {
      groupIndex: 0, slug: 'hand-weapon', name: 'Hand Weapon', class: 'Melee', damageFormula: 'SB', damage: 3, specialRule: null,
      range: null, reload: null, twoHanded: false, quantity: null, note: null, qualities: [], displayName: 'Hand Weapon',
    },
  ],
  armour: [{ armourText: 'Leather Jack', apHead: 0, apArms: 1, apBody: 1, apLegs: 0 }],
  trappings: [],
  specialRules: [],
  lores: [],
  spells: [],
};

describe('BestiaryDetail', () => {
  it('renders the fetched stat block through the story-11 StatBlock renderer, preserving the en-dash/null distinction', async () => {
    mockFetchOnce(detail);
    renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Bandit' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveClass('sr-only');
    expect(screen.queryByRole('heading', { level: 2, name: 'Bandit' })).not.toBeInTheDocument();
    expect(screen.getAllByText('33%').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('absent')).toBeInTheDocument(); // Int is null on this creature
    expect(screen.getByText(/Head 0 · Arms 1 · Body 1 · Legs 0/)).toBeInTheDocument();
  });

  it('offers a Back button on the h1 row that returns to the bestiary list', async () => {
    mockFetchOnce(detail);
    const { router } = renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });

    const back = await screen.findByRole('button', { name: 'Back to Bestiary' });
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toContainElement(back);
    await userEvent.click(back);
    expect(router.state.location.pathname).toBe('/bestiary');
  });

  it('renders a caster\'s single spells then lore spells as disclosable Spells rows, lore name leading the facts', async () => {
    const spell = (slug: string, name: string, lore: string) => ({
      slug, name, lore, castingNumber: 7, castingTime: 'Full action', range: null, target: null,
      duration: null, ingredient: null, ingredientBonus: null, description: `${name} text.`,
    });
    mockFetchOnce({
      ...detail,
      lores: [{ slug: 'the-lore-of-necromancy', name: 'The Lore of Necromancy', spells: [spell('hand-of-dust', 'Hand of Dust', 'The Lore of Necromancy')] }],
      spells: [spell('dispel', 'Dispel', 'Lesser Magic')],
    });
    renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });

    const handOfDust = await screen.findByRole('button', { name: /Hand of Dust/ });
    expect(screen.getByRole('button', { name: /Dispel/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dispel/ }).compareDocumentPosition(handOfDust) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(handOfDust);
    expect(screen.getByText('The Lore of Necromancy · CN 7 · Casting time Full action')).toBeInTheDocument();
  });

  it('renders a named error instead of a blank screen on a 404', async () => {
    mockFetchOnce(
      { code: 'statblock_not_found', message: "No stat block with slug 'nope'.", field: 'slug' },
      { ok: false, status: 404 },
    );
    renderWithProviders(<BestiaryDetail />, { route: '/bestiary/nope', path: '/bestiary/:slug' });

    expect(await screen.findByRole('alert')).toHaveTextContent('statblock_not_found');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Not found');
  });

  it('has zero axe violations once loaded', async () => {
    mockFetchOnce(detail);
    const { container } = renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });
    await screen.findByRole('heading', { level: 1, name: 'Bandit' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });

  describe('Create NPC', () => {
    const button = () => screen.queryByRole('button', { name: 'Create NPC' });

    it.each(['Creature', 'NPC'])('is offered on a %s page', async (kind) => {
      mockFetchOnce({ ...detail, kind });
      renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });
      await screen.findByRole('heading', { level: 1, name: 'Bandit' });
      expect(button()).toBeInTheDocument();
    });

    it.each(['Animal', 'Mount', 'Benchmark'])('is absent on a %s page', async (kind) => {
      mockFetchOnce({ ...detail, kind });
      renderWithProviders(<BestiaryDetail />, { route: '/bestiary/bandit', path: '/bestiary/:slug' });
      await screen.findByRole('heading', { level: 1, name: 'Bandit' });
      expect(button()).toBeNull();
    });

    it('opens the NPC Maker already seeded from that creature', async () => {
      const creature = { ...detail, kind: 'Creature' };
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const body = url.includes('/api/statblocks/bandit') ? creature : url.includes('/api/statblocks?') ? { items: [], booksExplicitlyEmpty: false } : [];
        return { ok: true, status: 200, json: async () => body };
      }));
      renderWithProviders(<BestiaryDetail />, {
        route: '/bestiary/bandit',
        path: '/bestiary/:slug',
        extraRoutes: [{ path: '/npcs/new', element: <NpcMakerStart /> }],
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Create NPC' }));

      expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
      expect(screen.getByText((_, el) => Boolean(el?.textContent?.startsWith('WS 33, BS 33, S 31, T 32, Ag 33')) && el?.tagName === 'SPAN')).toBeInTheDocument();
    });
  });
});

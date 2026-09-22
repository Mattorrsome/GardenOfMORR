import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { NpcMakerStart } from '../../src/features/npc-maker/NpcMakerStart';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  // NpcMakerBuilder's book-settings query fires on mount; nothing else is exercised by this test.
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
}

const GIANT_RAT_SUMMARY = {
  slug: 'giant-rat',
  name: 'Giant Rat',
  kind: 'Creature',
  description: null,
  faction: null,
  race: null,
  career: null,
  slaughterMarginPrinted: null,
  hitLocationTableCode: 'quadruped',
  book: 'WFRPCore',
};

const GIANT_RAT_DETAIL = {
  ...GIANT_RAT_SUMMARY,
  characteristics: {
    ws: 25, bs: 0, s: 15, t: 20, ag: 30, int: 18, wp: 15, fel: 0,
    a: 1, w: 4, sb: 1, tb: 2, m: 6, mag: 0, ip: 0, fp: 0,
  },
  skills: [],
  talents: [],
  weapons: [],
  armour: [],
  trappings: [],
  specialRules: [],
};

/** Routes each fetch by matching the request URL against a substring; a 404 route responds with
 * the same shape `apiGet` expects for `ApiError` (`{code, message}` body). */
function stubFetchRoutes(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const match = Object.entries(routes).find(([pattern]) => url.includes(pattern));
      if (!match) throw new Error(`Unhandled fetch in test: ${url}`);
      const [, body] = match;
      if (body === 404) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ code: 'statblock_not_found', message: 'That stat block no longer exists.' }),
        };
      }
      return { ok: true, status: 200, json: async () => body };
    }),
  );
}

describe('NpcMakerStart — entry paths', () => {
  it('shows four entry cards and a vampire toggle before any path is chosen', () => {
    stubFetch();
    renderWithProviders(<NpcMakerStart />);

    expect(screen.getByRole('button', { name: /From scratch/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Common NPC template/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /bestiary stat block/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /creature career/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Vampire/ })).toBeInTheDocument();
  });

  it('picking "From scratch" enters the builder inline, on the same screen', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From scratch/ }));

    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start over' })).toBeInTheDocument();
    // The entry cards are gone -- one screen reused, not a second route.
    expect(screen.queryByRole('button', { name: /From scratch/ })).not.toBeInTheDocument();
  });

  it('"Start over" returns to the entry cards, confirming the path can be changed', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /From scratch/ }));
    await user.click(screen.getByRole('button', { name: 'Start over' }));

    expect(screen.getByRole('button', { name: /From scratch/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
  });

  it('selecting the vampire toggle then a path communicates the path is not built yet, with no generate call', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('checkbox', { name: /Vampire/ }));
    await user.click(screen.getByRole('button', { name: /From scratch/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/not available yet/i);
    // Still on the entry-card screen -- no builder, no generate call was ever made.
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
  });

  it('picking "From a bestiary stat block" then a creature seeds the builder via fromStatBlockDetail', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': GIANT_RAT_DETAIL,
      '/api/settings/books': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /bestiary stat block/ }));
    await user.click(await screen.findByRole('button', { name: 'Giant Rat' }));

    // Entered the builder (same screen, story-17's own rule) with what fromStatBlockDetail maps:
    // race is null for a pure creature, characteristics and the (absent) career step reflect it.
    expect(await screen.findByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.getByText('25 0 15 20 30 18 15 0')).toBeInTheDocument(); // Characteristics step
    expect(screen.getByText(/bestiary stat block.*Giant Rat/)).toBeInTheDocument(); // entryLabel
  });

  it('an unknown slug 404 from the picker surfaces the existing /statblocks error, not a blank screen', async () => {
    stubFetchRoutes({
      '/api/statblocks?kind=Creature': { items: [GIANT_RAT_SUMMARY], booksExplicitlyEmpty: false },
      '/api/statblocks/giant-rat': 404,
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerStart />);

    await user.click(screen.getByRole('button', { name: /bestiary stat block/ }));
    await user.click(await screen.findByRole('button', { name: 'Giant Rat' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/statblock_not_found/i);
    // Never entered the builder off a 404 -- the picker stays put so another slug can be tried.
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Giant Rat' })).toBeInTheDocument();
  });
});

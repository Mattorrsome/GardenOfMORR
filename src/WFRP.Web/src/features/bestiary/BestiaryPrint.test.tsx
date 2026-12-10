import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BestiaryPrint } from './BestiaryPrint';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const { ok = true, status = 200 } = init;
  const fetch = vi.fn().mockResolvedValue({ ok, status, json: async () => body });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const detail = {
  slug: 'bandit', name: 'Bandit', kind: 'Human', description: null, faction: 'Bandits', race: null, career: null,
  slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
  characteristics: { ws: 33, bs: 33, s: 31, t: 32, ag: 33, int: 30, wp: 29, fel: 28, a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0 },
  skills: [{
    groupIndex: 0, slug: 'concealment', name: 'Concealment', specialisation: null,
    characteristic: 'Agility', mastery: 10, effectiveValue: 43, description: 'Hide from view.', bonus: 10,
  }],
  talents: [{ groupIndex: 0, slug: 'rover', name: 'Rover', description: 'Outdoor bonus.', parameter: null, lines: [] }],
  weapons: [{
    groupIndex: 0, slug: 'hand-weapon', name: 'Hand Weapon', class: 'Melee', damageFormula: 'SB', damage: 3, specialRule: null,
    range: null, reload: null, twoHanded: false, quantity: null, note: null, displayName: 'Hand Weapon',
    qualities: [{ slug: 'fast', name: 'Fast', description: 'Strikes first.', book: 'WFRPCore' }],
  }],
  armour: [],
  trappings: [],
  specialRules: [{ slug: 'night-vision', name: 'Night Vision', text: 'Sees in the dark.', lines: [] }],
  lores: [],
  spells: [],
};

const render = (query: string) =>
  renderWithProviders(<BestiaryPrint />, { route: `/bestiary/bandit/print${query}`, path: '/bestiary/:slug/print' });

describe('BestiaryPrint', () => {
  it('renders the compact card: no disclosures; special rule text always shown; descriptions off by default', async () => {
    stubFetch(detail);
    const { container } = render('');

    await screen.findByRole('heading', { name: 'Bandit' });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('Sees in the dark.')).toBeInTheDocument();
    expect(screen.queryByText('Outdoor bonus.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Strikes first\./)).not.toBeInTheDocument();
    expect(container.querySelector('[data-export-root]')?.getAttribute('data-print-ready')).toBe('true');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('passes the talents/qualities/spells params into descriptions', async () => {
    stubFetch(detail);
    render('?talents=1&qualities=1&spells=0');

    await screen.findByRole('heading', { name: 'Bandit' });
    expect(screen.getByText('Outdoor bonus.')).toBeInTheDocument();
    expect(screen.getByText(/Fast: Strikes first\./)).toBeInTheDocument();
  });

  it('talents=0 keeps talents to one comma line', async () => {
    stubFetch(detail);
    render('?talents=0&qualities=1');

    await screen.findByRole('heading', { name: 'Bandit' });
    expect(screen.queryByText('Outdoor bonus.')).not.toBeInTheDocument();
  });

  it('forwards books to the data call', async () => {
    const fetch = stubFetch(detail);
    render('?books=WFRPCore,ToC');

    await screen.findByRole('heading', { name: 'Bandit' });
    expect(String(fetch.mock.calls[0][0])).toBe('/api/statblocks/bandit?books=WFRPCore%2CToC');
  });

  it('marks data-print-ready="false" on a 404', async () => {
    stubFetch({ code: 'statblock_not_found', message: 'No stat block.', field: 'slug' }, { ok: false, status: 404 });
    const { container } = render('');

    await screen.findByRole('alert');
    expect(container.querySelector('[data-print-ready]')?.getAttribute('data-print-ready')).toBe('false');
  });

  it('a failed load shows the error panel text, still not ready', async () => {
    stubFetch({ code: 'boom', message: 'nope' }, { ok: false, status: 500 });
    const { container } = render('');

    expect(await screen.findByText("We couldn't load this stat block.")).toBeInTheDocument();
    expect(container.querySelector('[data-print-ready]')?.getAttribute('data-print-ready')).toBe('false');
  });
});

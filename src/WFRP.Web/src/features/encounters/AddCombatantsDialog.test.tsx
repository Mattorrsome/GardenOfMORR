import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '../../lib/api-client';
import { renderWithProviders } from '../../test/renderWithProviders';
import { AddCombatantsDialog } from './AddCombatantsDialog';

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

const characteristics = {
  ws: 33, bs: 33, s: 31, t: 32, ag: 33, int: 30, wp: 29, fel: 28,
  a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0,
};
const summary = (slug: string, name: string) => ({
  slug, name, kind: 'NPC', description: null, faction: null, race: null, career: null,
  slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
});
const detail = (slug: string, name: string) => ({
  ...summary(slug, name), characteristics, skills: [], talents: [], weapons: [], armour: [],
  trappings: [], specialRules: [], lores: [], spells: [],
});
const saved = (id: string, name: string, kind: 'pc' | 'npc', unreadable: string | null = null) => ({
  id, name, kind, race: null, careerName: null, updatedUtc: '2026-12-01T00:00:00Z', version: 1, unreadable,
});
const charBlock = (id: string, name: string) => ({
  id, name, characteristics, skills: [], talents: [], weapons: [], armour: [], spells: [], trappings: [],
  money: { gc: 0, s: 0, p: 0 }, insanities: [], injuries: [],
});

const PCS = [saved('p1', 'Anna', 'pc'), saved('p2', 'Boris', 'pc'), saved('p3', 'Broken', 'pc', 'newer_version')];
const NPCS = [saved('n1', 'Cook', 'npc')];
const BLOCKS = [summary('goblin', 'Goblin'), summary('bandit', 'Bandit')];

/** Stubs fetch per URL; returns the list of URLs asked for. */
function stubApi(options: { booksExplicitlyEmpty?: boolean } = {}) {
  const urls: string[] = [];
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith('/api/characters?kind=pc')) return reply(PCS);
      if (url.startsWith('/api/characters?kind=npc')) return reply(NPCS);
      const cs = /^\/api\/characters\/(\w+)\/statblock/.exec(url);
      if (cs) return reply(charBlock(cs[1], cs[1] === 'p1' ? 'Anna' : cs[1]));
      const sd = /^\/api\/statblocks\/([\w-]+)$/.exec(url);
      if (sd) return reply(detail(sd[1], sd[1] === 'bandit' ? 'Bandit' : 'Goblin'));
      if (url.startsWith('/api/statblocks')) {
        const q = new URL(url, 'http://x').searchParams.get('q')?.toLowerCase() ?? '';
        const items = BLOCKS.filter((b) => b.name.toLowerCase().includes(q));
        return reply({ items, total: items.length, booksExplicitlyEmpty: options.booksExplicitlyEmpty ?? false });
      }
      throw new Error(`unexpected ${url}`);
    }),
  );
  return urls;
}

async function openDialog(props: { heldCharacterIds?: string[]; onAdd?: (items: never) => Promise<unknown> } = {}) {
  const onAdd = props.onAdd ?? vi.fn().mockResolvedValue(undefined);
  renderWithProviders(<AddCombatantsDialog heldCharacterIds={props.heldCharacterIds ?? []} onAdd={onAdd as never} />);
  const trigger = screen.getByRole('button', { name: '+ Add combatants' });
  await userEvent.click(trigger);
  return { trigger, onAdd: onAdd as ReturnType<typeof vi.fn> };
}

const selectTab = (name: string) => userEvent.click(screen.getByRole('tab', { name }));
const option = (name: string) => screen.getByRole('option', { name: new RegExp(`^${name}`) });
const basket = () => screen.getByRole('region', { name: 'Adding' });

describe('AddCombatantsDialog', () => {
  it('opens on Bestiary with its search focused, tabs in order Characters, NPCs, Bestiary', async () => {
    stubApi();
    await openDialog();

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Characters', 'NPCs', 'Bestiary']);
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('tabindex', '-1');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('combobox', { name: 'Search the bestiary' })).toHaveFocus();

    tabs[2].focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Characters' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lists kind pc on Characters and kind npc on NPCs', async () => {
    const urls = stubApi();
    await openDialog();
    await selectTab('Characters');
    await screen.findByRole('option', { name: /Anna/ });
    await selectTab('NPCs');
    await screen.findByRole('option', { name: /Cook/ });

    expect(urls).toContain('/api/characters?kind=pc');
    expect(urls).toContain('/api/characters?kind=npc');
  });

  it('search filters saved characters by name', async () => {
    stubApi();
    await openDialog();
    await selectTab('Characters');
    await screen.findByRole('option', { name: /Anna/ });

    await userEvent.type(screen.getByRole('combobox', { name: 'Search characters' }), 'bor');

    expect(screen.queryByRole('option', { name: /Anna/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Boris/ })).toBeInTheDocument();
  });

  it('bestiary search asks the server with q', async () => {
    const urls = stubApi();
    await openDialog();
    await screen.findByRole('option', { name: /Goblin/ });

    await userEvent.type(screen.getByRole('combobox', { name: 'Search the bestiary' }), 'gob');

    expect(urls.some((u) => u.includes('/api/statblocks?q=gob'))).toBe(true);
  });

  it('highlighting an entry previews its stat block', async () => {
    const urls = stubApi();
    await openDialog();
    await screen.findByRole('option', { name: /Goblin/ });

    await userEvent.keyboard('{ArrowDown}');
    expect(await screen.findByRole('heading', { name: 'Bandit' })).toBeInTheDocument();
    expect(urls).toContain('/api/statblocks/bandit');

    await selectTab('Characters');
    await screen.findByRole('option', { name: /Anna/ });
    await vi.waitFor(() => expect(urls).toContain('/api/characters/p1/statblock'));
  });

  it('Enter or click puts the highlighted entry in the basket', async () => {
    stubApi();
    await openDialog();
    await screen.findByRole('option', { name: /Goblin/ });

    expect(within(basket()).getByText('Nothing picked yet.')).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(within(basket()).getByText('Goblin')).toBeInTheDocument();
    await userEvent.click(option('Bandit'));
    expect(within(basket()).getByText('Bandit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 2' })).toBeEnabled();
  });

  it('copies step between 1 and 20', async () => {
    stubApi();
    await openDialog();
    await screen.findByRole('option', { name: /Goblin/ });
    await userEvent.keyboard('{ArrowDown}{Enter}');

    expect(within(basket()).getByText('×1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'One fewer Bandit' })).toBeDisabled();
    await userEvent.keyboard('{Enter}');
    expect(within(basket()).getByText('×2')).toBeInTheDocument();

    const more = screen.getByRole('button', { name: 'One more Bandit' });
    for (let i = 0; i < 19; i++) await userEvent.click(more);
    expect(within(basket()).getByText('×20')).toBeInTheDocument();
    expect(more).toBeDisabled();
    await userEvent.keyboard('{Enter}');
    expect(within(basket()).getByText('×20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 20' })).toBeEnabled();
  });

  it('a PC is added once; one already in the encounter cannot be added; an NPC can', async () => {
    stubApi();
    await openDialog({ heldCharacterIds: ['p2', 'n1'] });
    await selectTab('Characters');
    await screen.findByRole('option', { name: /Anna/ });

    const boris = option('Boris');
    expect(boris).toHaveAttribute('aria-disabled', 'true');
    expect(boris).toHaveTextContent('In encounter');

    const search = screen.getByRole('combobox', { name: 'Search characters' });
    search.focus();
    await userEvent.keyboard('{Enter}{Enter}');
    expect(within(basket()).getAllByRole('listitem')).toHaveLength(1);
    expect(option('Anna')).toHaveTextContent('Adding');
    expect(option('Anna')).toHaveAttribute('aria-disabled', 'true');

    await selectTab('NPCs');
    const cook = await screen.findByRole('option', { name: /Cook/ });
    expect(cook).not.toHaveAttribute('aria-disabled');
    await userEvent.click(cook);
    expect(within(basket()).getByText('Cook')).toBeInTheDocument();
  });

  it('an unreadable saved character is shown but cannot be added', async () => {
    stubApi();
    await openDialog();
    await selectTab('Characters');
    const broken = await screen.findByRole('option', { name: /Broken/ });

    expect(broken).toHaveTextContent("Can't be opened");
    expect(broken).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(broken);
    expect(within(basket()).getByText('Nothing picked yet.')).toBeInTheDocument();
  });

  it('Add N sends the whole basket in one call and closes', async () => {
    stubApi();
    const { onAdd, trigger } = await openDialog();
    await selectTab('Characters');
    await userEvent.click(await screen.findByRole('option', { name: /Anna/ }));
    await selectTab('Bestiary');
    await userEvent.click(await screen.findByRole('option', { name: /Bandit/ }));
    const more = screen.getByRole('button', { name: 'One more Bandit' });
    await userEvent.click(more);
    await userEvent.click(more);

    await userEvent.click(screen.getByRole('button', { name: 'Add 4' }));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith([
      { ref: { type: 'character', id: 'p1' }, count: 1 },
      { ref: { type: 'statblock', slug: 'bandit' }, count: 3 },
    ]);
    await vi.waitFor(() => expect(trigger).toHaveFocus());
    expect(document.querySelector('dialog')).not.toHaveAttribute('open');
  });

  it('Add N sends one request even when clicked twice', async () => {
    stubApi();
    const onAdd = vi.fn(() => new Promise(() => {}));
    await openDialog({ onAdd });
    await userEvent.click(await screen.findByRole('option', { name: /Goblin/ }));

    const add = screen.getByRole('button', { name: 'Add 1' });
    await userEvent.click(add);
    await userEvent.click(add);

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(add).toBeDisabled();
  });

  it('a failed Add keeps the dialog open, the basket intact, and shows the error', async () => {
    stubApi();
    const onAdd = vi.fn().mockRejectedValue(new ApiError(400, 'already_in_encounter', 'Anna is already in this encounter.', 'items[0].ref'));
    await openDialog({ onAdd });
    await userEvent.click(await screen.findByRole('option', { name: /Goblin/ }));

    await userEvent.click(screen.getByRole('button', { name: 'Add 1' }));

    expect(await screen.findByText(/Couldn't add combatants: .*already in this encounter/)).toBeInTheDocument();
    expect(document.querySelector('dialog')).toHaveAttribute('open');
    expect(within(basket()).getByText('Goblin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 1' })).toBeEnabled();
  });

  it('Escape discards the basket and returns focus to the trigger', async () => {
    stubApi();
    const { trigger } = await openDialog();
    await userEvent.click(await screen.findByRole('option', { name: /Goblin/ }));
    expect(screen.getByRole('button', { name: 'Add 1' })).toBeEnabled();

    // jsdom has no Escape-to-close; the real <dialog> fires `cancel` then closes.
    document.querySelector('dialog')!.close();
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    expect(within(basket()).getByText('Nothing picked yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add 0' })).toBeDisabled();
  });

  it('no books switched on says so on the Bestiary tab', async () => {
    stubApi({ booksExplicitlyEmpty: true });
    await openDialog();

    expect(await screen.findByText(/No books are switched on\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose books' })).toHaveAttribute('href', '/settings');
  });

  it.each(['Characters', 'NPCs', 'Bestiary'])('has zero axe violations open on %s with a two-item basket', async (tab) => {
    stubApi();
    await openDialog();
    await userEvent.click(await screen.findByRole('option', { name: /Goblin/ }));
    await userEvent.click(screen.getByRole('option', { name: /Bandit/ }));
    await selectTab(tab);
    await screen.findAllByRole('option');

    const results = await axe(document.body);
    expect(results.violations).toEqual([]);
  });
});

it('the trigger is an add-box with no ellipsis', () => {
  renderWithProviders(<AddCombatantsDialog heldCharacterIds={[]} onAdd={vi.fn() as never} />);
  const trigger = screen.getByRole('button', { name: '+ Add combatants' });
  expect(trigger).toHaveClass('add-box');
  expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
});

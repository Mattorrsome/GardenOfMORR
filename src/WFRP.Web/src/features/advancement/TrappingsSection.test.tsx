import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import type { RunAction } from './ActionButton';
import { TrappingsSection } from './TrappingsSection';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const doc = () => ({
  name: 'Ilse',
  equipment: {
    weapons: [{ weaponSlug: 'sword', craftsmanship: 'Common', equipped: true }],
    armour: [{ armourSlug: 'leather-jack', craftsmanship: 'Common' }],
    trappings: [{ trappingSlug: 'rope', quantity: 2 }],
    money: { gc: 0, s: 0, p: 0 },
  },
  textTrappings: [{ text: 'A lucky charm', quantity: 1 }],
});

const names = {
  weapons: [{ slug: 'sword', name: 'Sword' }],
  armour: [{ slug: 'leather-jack', name: 'Leather Jack' }],
  trappings: [{ slug: 'rope', name: 'Rope' }, { slug: '', name: 'A lucky charm' }],
};

const lists: Record<string, { slug: string; name: string; natural?: boolean }[]> = {
  '/api/weapons': [{ slug: 'dagger', name: 'Dagger', natural: false }, { slug: 'sword', name: 'Sword', natural: false }, { slug: 'claws', name: 'Claws', natural: true }],
  '/api/armour': [{ slug: 'mail-shirt', name: 'Mail Shirt' }],
  '/api/trappings': [{ slug: 'lantern', name: 'Lantern' }],
};

function stubFetch(extra: Record<string, unknown> = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    const path = Object.keys({ ...lists, ...extra }).find((p) => url.endsWith(p));
    if (!path) throw new Error(`Unhandled fetch: ${url}`);
    const body = path in lists ? { items: lists[path], booksExplicitlyEmpty: false } : extra[path];
    return { ok: true, status: 200, json: async () => body };
  }));
  return calls;
}

function renderSection(props: Partial<ComponentProps<typeof TrappingsSection>> = {}) {
  const onSave = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (p: typeof props) => (
    <QueryClientProvider client={client}>
      <TrappingsSection document={doc()} names={names} onSave={onSave} {...p} />
    </QueryClientProvider>
  );
  const utils = render(tree(props));
  const rerenderWith = (p: typeof props) => utils.rerender(tree(p));
  // What the saved document becomes after the one edit the section asked for.
  const saved = () => (onSave.mock.calls[0][0] as (d: Record<string, unknown>) => ReturnType<typeof doc>)(doc());
  return { onSave, saved, rerenderWith, ...utils };
}

afterEach(() => vi.unstubAllGlobals());

describe('TrappingsSection', () => {
  it('lists every kind with quantity and removes one', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { saved } = renderSection();
    const list = screen.getByRole('list', { name: 'Trappings' });
    expect(list).toHaveTextContent('Sword');
    expect(list).toHaveTextContent('Leather Jack');
    expect(list).toHaveTextContent('Rope ×2');
    expect(list).toHaveTextContent('A lucky charm');
    { const b = screen.getByRole('button', { name: 'Remove Rope' }); expect(b).toHaveClass('remove-button'); expect(b).not.toHaveClass('btn'); expect(b).toHaveTextContent('✕'); }
    await user.click(screen.getByRole('button', { name: 'Remove Rope' }));
    expect(saved().equipment.trappings).toEqual([]);
    expect(saved().equipment.weapons).toHaveLength(1);
  });

  const openAdd = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Add item…' }));
    return screen.findByRole('dialog', { name: 'Add item' });
  };

  it('Add item lists every weapon, armour and trapping on open', async () => {
    const user = userEvent.setup();
    const calls = stubFetch();
    renderSection();
    expect(calls).toEqual([]);
    const dialog = await openAdd(user);
    expect(await within(dialog).findByRole('heading', { name: 'Weapons (2)' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Armour (1)' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Trappings (1)' })).toBeInTheDocument();
  });

  it('Add item hides natural weapons', async () => {
    const user = userEvent.setup();
    stubFetch();
    renderSection();
    const dialog = await openAdd(user);
    expect(await within(dialog).findByRole('heading', { name: 'Weapons (2)' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add Claws' })).toBeNull();
  });

  it('Add item lists natural weapons when allowed (NPC Maker)', async () => {
    const user = userEvent.setup();
    stubFetch();
    renderSection({ allowNaturalWeapons: true });
    const dialog = await openAdd(user);
    expect(await within(dialog).findByRole('heading', { name: 'Weapons (3)' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add Claws' })).toBeInTheDocument();
  });

  it('Add button wrapper carries the padding', async () => {
    const user = userEvent.setup();
    stubFetch();
    renderSection();
    await openAdd(user);
    const add = await screen.findByRole('button', { name: 'Add Dagger' });
    expect(add).not.toHaveClass('pr-[.3em]');
    expect(add.parentElement).toHaveClass('relative', 'inline-block', 'pr-[.3em]');
  });

  it('search and quantity share a row', async () => {
    const user = userEvent.setup();
    stubFetch();
    renderSection();
    await openAdd(user);
    expect((await screen.findByLabelText('Search items')).parentElement).toBe(screen.getByLabelText('Quantity').parentElement);
  });

  it('adds a picked weapon and closes', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { saved } = renderSection();
    await openAdd(user);
    await user.click(await screen.findByRole('button', { name: 'Add Dagger' }));
    expect(saved().equipment.weapons).toEqual([
      { weaponSlug: 'sword', craftsmanship: 'Common', equipped: true },
      { weaponSlug: 'dagger', craftsmanship: 'Common', equipped: false },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add item…' })).toHaveFocus();
  });

  it('adds a picked trapping with the typed quantity', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { saved } = renderSection();
    await openAdd(user);
    await user.clear(screen.getByLabelText('Quantity'));
    await user.type(screen.getByLabelText('Quantity'), '3');
    await user.click(await screen.findByRole('button', { name: 'Add Lantern' }));
    expect(saved().equipment.trappings).toContainEqual({ trappingSlug: 'lantern', quantity: 3 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('adds a text trapping with quantity', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { saved } = renderSection();
    await openAdd(user);
    await user.type(screen.getByLabelText('Text trapping'), 'Bag of marbles');
    await user.clear(screen.getByLabelText('Quantity'));
    await user.type(screen.getByLabelText('Quantity'), '3');
    await user.click(screen.getByRole('button', { name: 'Add text trapping' }));
    expect(saved().textTrappings).toContainEqual({ text: 'Bag of marbles', quantity: 3 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('quantity 0 makes trapping and text Add unusable; weapons still add', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { saved, onSave } = renderSection();
    await openAdd(user);
    await user.type(screen.getByLabelText('Text trapping'), 'Marbles');
    await user.clear(screen.getByLabelText('Quantity'));
    await user.type(screen.getByLabelText('Quantity'), '0');
    await user.click(await screen.findByRole('button', { name: 'Add Lantern' }));
    await user.click(screen.getByRole('button', { name: 'Add text trapping' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Add Lantern' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Add text trapping' })).toHaveAttribute('aria-disabled', 'true');
    await user.hover(screen.getByRole('button', { name: 'Add Lantern' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Type a quantity of 1 or more first');
    expect(screen.getByRole('button', { name: 'Add Dagger' })).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('button', { name: 'Add Dagger' }));
    expect(saved().equipment.weapons).toHaveLength(2);
  });

  const groupsStub = {
    '/api/characters/c1/career-options/outlaw/groups': [
      { key: 'trapping:0', needed: 1, options: [
        { slug: 'trapping:lantern', spec: null, label: 'Lantern', needsSpec: false },
        { slug: 'trapping:rope', spec: null, label: 'Rope', needsSpec: false },
      ] },
    ],
  };
  const starting = (run: RunAction, error?: unknown) =>
    ({ careerName: 'Outlaw', careerSlug: 'outlaw', characterId: 'c1', run, pending: false, error });

  it('Add {Career} trappings opens a dialog, posts the picks and closes on success', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    const run = vi.fn();
    renderSection({ addStarting: starting(run as unknown as RunAction) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    const rope = await within(dialog).findByRole('radio', { name: 'Rope' });
    expect(within(dialog).getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    await user.click(rope);
    await user.click(within(dialog).getByRole('button', { name: 'Add trappings' }));
    expect(run).toHaveBeenCalledWith('/career/trappings', { picks: { 'trapping:0': [{ slug: 'trapping:rope', spec: null }] } }, expect.any(Function), expect.any(Function));
    expect(screen.getByRole('dialog', { name: 'Add Outlaw trappings' })).toBeInTheDocument();
    run.mock.calls[0][3]();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('Starting trappings: Close and Add trappings share one row', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    renderSection({ addStarting: starting(vi.fn() as unknown as RunAction) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    const add = within(dialog).getByRole('button', { name: 'Add trappings' });
    const closes = within(dialog).getAllByRole('button', { name: 'Close' });
    expect(closes).toHaveLength(2);
    const close = closes.find((b) => b.classList.contains('btn'))!;
    expect(close.closest('.justify-end')).toBe(add.closest('.justify-end'));
    expect(close.closest('.justify-end')).toHaveClass('flex', 'gap-2');
    expect(close.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Starting trappings: pick groups scroll, the footer row stays outside the scroller', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    renderSection({ addStarting: starting(vi.fn() as unknown as RunAction) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    const rope = await within(dialog).findByRole('radio', { name: 'Rope' });
    const scroller = rope.closest('.overflow-y-auto')!;
    expect(scroller).toHaveClass('min-h-0');
    expect(scroller.contains(within(dialog).getByRole('button', { name: 'Add trappings' }))).toBe(false);
  });

  it('focus goes to Add item when the starting trappings button goes away', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    const run = vi.fn();
    const { rerenderWith } = renderSection({ addStarting: starting(run as unknown as RunAction) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    await user.click(await within(dialog).findByRole('radio', { name: 'Rope' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add trappings' }));
    run.mock.calls[0][3]();
    rerenderWith({ addStarting: undefined });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add item…' })).toHaveFocus());
  });

  it('while the lists load the Add item dialog shows only the loader, not "Nothing matches."', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const user = userEvent.setup();
    renderSection();
    const dialog = await openAdd(user);
    expect(await within(dialog).findByText('Loading…')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Nothing matches/)).toBeNull();
    expect(within(dialog).queryByRole('searchbox')).toBeNull();
  });

  it('focus stays put when the starting trappings button goes away while focus is elsewhere', async () => {
    stubFetch(groupsStub);
    const { rerenderWith } = renderSection({ addStarting: starting(vi.fn() as unknown as RunAction) });
    const other = screen.getByRole('button', { name: 'Remove Sword' });
    other.focus();
    rerenderWith({ addStarting: undefined });
    expect(other).toHaveFocus();
  });

  it('a failing source shows its error inside the Add item dialog', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.endsWith('/api/armour')
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ items: [], booksExplicitlyEmpty: false }) }));
    renderSection();
    const dialog = await openAdd(user);
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('a refused add stays open and shows the error', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    const run = vi.fn() as unknown as RunAction;
    const { rerenderWith } = renderSection({ addStarting: starting(run) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    await within(dialog).findByRole('radio', { name: 'Rope' });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    rerenderWith({ addStarting: starting(run, new Error('Refused: nothing to add')) });
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Add Outlaw trappings' })).toBeInTheDocument();
  });

  it('an error from before the dialog opened is not shown', async () => {
    const user = userEvent.setup();
    stubFetch(groupsStub);
    renderSection({ addStarting: starting(vi.fn() as unknown as RunAction, new Error('old failure')) });
    await user.click(screen.getByRole('button', { name: 'Add Outlaw trappings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Outlaw trappings' });
    await within(dialog).findByRole('radio', { name: 'Rope' });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('axe clean with the dialog open', async () => {
    const user = userEvent.setup();
    stubFetch();
    const { container } = renderSection();
    const dialog = await openAdd(user);
    await screen.findByRole('button', { name: 'Add Dagger' });
    expectEveryButtonHasTooltip(container);
    expect((await axe(dialog)).violations).toEqual([]);
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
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

const lists: Record<string, { slug: string; name: string }[]> = {
  '/api/weapons': [{ slug: 'dagger', name: 'Dagger' }, { slug: 'sword', name: 'Sword' }],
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
  const utils = render(
    <QueryClientProvider client={client}>
      <TrappingsSection document={doc()} names={names} onSave={onSave} {...props} />
    </QueryClientProvider>,
  );
  // What the saved document becomes after the one edit the section asked for.
  const saved = () => (onSave.mock.calls[0][0] as (d: Record<string, unknown>) => ReturnType<typeof doc>)(doc());
  return { onSave, saved, ...utils };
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
    await user.click(screen.getByRole('button', { name: 'Add Dagger' }));
    expect(saved().equipment.weapons).toHaveLength(2);
  });

  it('Add {Career} trappings posts the picks', async () => {
    const user = userEvent.setup();
    stubFetch({
      '/api/characters/c1/career-options/outrider/groups': [
        { key: 'trapping:0', needed: 1, options: [
          { slug: 'trapping:lantern', spec: null, label: 'Lantern', needsSpec: false },
          { slug: 'trapping:rope', spec: null, label: 'Rope', needsSpec: false },
        ] },
      ],
    });
    const run = vi.fn();
    renderSection({ addStarting: { careerName: 'Outrider', careerSlug: 'outrider', characterId: 'c1', run, pending: false } });
    await user.click(screen.getByRole('button', { name: /^Add Outrider trappings/ }));
    await user.click(await screen.findByRole('radio', { name: 'Rope' }));
    await user.click(screen.getByRole('button', { name: 'Add trappings' }));
    expect(run).toHaveBeenCalledWith('/career/trappings', { picks: { 'trapping:0': [{ slug: 'trapping:rope', spec: null }] } }, expect.any(Function));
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

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { SpecialTraining } from './SpecialTraining';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const skills = [
  { slug: 'gossip', name: 'Gossip', characteristic: 'Fel', type: 'Basic', description: '', isGrouped: false, book: 'WFRPCore' },
  { slug: 'gamble', name: 'Gamble', characteristic: 'Int', type: 'Basic', description: '', isGrouped: false, book: 'WFRPCore' },
  { slug: 'speak-language', name: 'Speak Language', characteristic: 'Int', type: 'Basic', description: '', isGrouped: true, book: 'WFRPCore' },
];
const talents = [
  { slug: 'savvy', name: 'Savvy', description: '', maxTimes: null, isTrait: false, hasUnextractedRules: false, book: 'WFRPCore' },
  { slug: 'sixth-sense', name: 'Sixth Sense', description: '', maxTimes: null, isTrait: false, hasUnextractedRules: false, book: 'WFRPCore' },
];

function stubLists() {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    const items = url.includes('/api/skills') ? skills : talents;
    return { ok: true, status: 200, json: async () => ({ items, booksExplicitlyEmpty: false }) };
  }));
  return calls;
}

type Props = ComponentProps<typeof SpecialTraining>;
const baseBuy = { blocked: null, pending: false, xpAvailable: 900 };

function renderPanel(props: Partial<Props> = {}) {
  const run = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (p: Partial<Props>) => (
    <QueryClientProvider client={client}>
      <SpecialTraining purchases={[]} known={{ skills: [{ slug: 'gossip', spec: null }], talents: { savvy: 1 } }} buy={{ ...baseBuy, run }} {...p} />
    </QueryClientProvider>
  );
  const utils = render(ui(props));
  return { run, ...utils, update: (p: Partial<Props>) => utils.rerender(ui({ ...props, ...p })) };
}

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Special Training…' }));
  return screen.findByRole('dialog', { name: 'Special Training' });
};

afterEach(() => vi.unstubAllGlobals());

describe('SpecialTraining', () => {
  it('bought items show on the page, each with an undo ✕', async () => {
    stubLists();
    const user = userEvent.setup();
    const { run } = renderPanel({ purchases: [{ index: 3, kind: 'specialTrainingSkill', target: 'gamble', spec: null, xp: 200 }] });
    expect(screen.getByRole('button', { name: 'Special Training…' })).toBeInTheDocument();
    const undo = await screen.findByRole('button', { name: 'Undo Gamble' });
    expect(undo).toHaveClass('remove-button'); expect(undo).not.toHaveClass('btn'); expect(undo).toHaveTextContent('✕');
    await user.hover(undo);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Bought as Special Training: outside this career, 200 XP');
    await user.click(undo);
    expect(run).toHaveBeenLastCalledWith('/purchases/3/undo', {}, expect.any(Function));
  });

  it('while the lists load the dialog shows only the loader, not "Nothing matches."', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const user = userEvent.setup();
    renderPanel();
    const dialog = await open(user);
    expect(await within(dialog).findByText('Loading…')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Nothing matches/)).toBeNull();
    expect(within(dialog).queryByRole('searchbox')).toBeNull();
  });

  it('fetches nothing until the dialog opens', async () => {
    const calls = stubLists();
    const user = userEvent.setup();
    renderPanel();
    expect(calls).toEqual([]);
    await open(user);
    expect(await screen.findByRole('searchbox', { name: 'Search skills and talents' })).toBeInTheDocument();
    expect(calls.some((c) => c.includes('/api/skills'))).toBe(true);
    expect(calls.some((c) => c.includes('/api/talents'))).toBe(true);
  });

  it('lists every skill and talent on open, minus known skills and maxed talents', async () => {
    stubLists();
    const user = userEvent.setup();
    renderPanel({ known: { skills: [{ slug: 'gossip', spec: null }, { slug: 'speak-language', spec: null }], talents: { savvy: 1 } } });
    const dialog = await open(user);
    expect(await within(dialog).findByText('Gamble')).toBeInTheDocument();
    expect(within(dialog).queryByText('Gossip')).toBeNull(); // known, not grouped
    expect(within(dialog).getByText('Speak Language')).toBeInTheDocument(); // grouped: another specialisation
    expect(within(dialog).getByText('Sixth Sense')).toBeInTheDocument();
    expect(within(dialog).queryByText('Savvy')).toBeNull(); // held once, the most a talent is taken
  });

  it('Buy sends a specialTraining purchase and the dialog stays open', async () => {
    stubLists();
    const user = userEvent.setup();
    const { run } = renderPanel();
    const dialog = await open(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Buy Gamble as Special Training' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: 'gamble', spec: null }, expect.any(Function));
    await user.click(within(dialog).getByRole('button', { name: 'Buy Sixth Sense as Special Training' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'talent', talentSlug: 'sixth-sense' }, expect.any(Function));
    expect(dialog).toHaveAttribute('open');
  });

  it('a grouped skill asks for its specialisation in the row', async () => {
    stubLists();
    const user = userEvent.setup();
    const { run } = renderPanel();
    const dialog = await open(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Buy Speak Language as Special Training' }));
    const row = within(dialog).getByRole('textbox', { name: 'Specialisation' }).closest('li')!;
    expect(row).toHaveTextContent('Speak Language');
    const buy = within(row).getByRole('button', { name: 'Buy' });
    expect(buy).toHaveAttribute('aria-disabled', 'true');
    await user.click(buy);
    expect(run).not.toHaveBeenCalled();
    await user.type(within(row).getByRole('textbox', { name: 'Specialisation' }), 'Breton');
    await user.click(within(row).getByRole('button', { name: 'Buy' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: 'speak-language', spec: 'Breton' }, expect.any(Function));
  });

  it('shows the result and a refusal inside the dialog', async () => {
    stubLists();
    const user = userEvent.setup();
    const { update } = renderPanel({ buy: { ...baseBuy, run: vi.fn(), message: 'Earlier note' } });
    const dialog = await open(user);
    await within(dialog).findByText('Gamble');
    expect(within(dialog).queryByText('Earlier note')).toBeNull();

    update({ buy: { ...baseBuy, run: vi.fn(), message: 'Bought Swim for 200 XP' } });
    expect(within(within(dialog).getByRole('status')).getByText('Bought Swim for 200 XP')).toBeInTheDocument();

    update({ buy: { ...baseBuy, run: vi.fn(), message: 'Bought Swim for 200 XP', error: new Error('Not enough XP') } });
    expect(within(dialog).getByText(/Not enough XP/)).toBeInTheDocument();
  });

  it('ignores an error from before the dialog opened', async () => {
    stubLists();
    const user = userEvent.setup();
    const { update } = renderPanel({ buy: { ...baseBuy, run: vi.fn(), error: new Error('Old failure') } });
    const dialog = await open(user);
    await within(dialog).findByText('Gamble');
    expect(within(dialog).queryByText(/Old failure/)).toBeNull();

    update({ buy: { ...baseBuy, run: vi.fn(), error: new Error('New failure') } });
    expect(within(dialog).getByText(/New failure/)).toBeInTheDocument();
  });

  it('a failed load shows its error in the dialog, not "Nothing matches."', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    const user = userEvent.setup();
    renderPanel();
    const dialog = await open(user);
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).queryByText('Nothing matches.')).toBeNull();
  });

  it('is axe clean and every button has a tooltip', async () => {
    stubLists();
    const user = userEvent.setup();
    const { container } = renderPanel({ purchases: [{ index: 3, kind: 'specialTrainingTalent', target: 'sixth-sense', spec: null, xp: 200 }] });
    const dialog = await open(user);
    await within(dialog).findByText('Gamble');
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

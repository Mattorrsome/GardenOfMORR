import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { SpecialTraining } from './SpecialTraining';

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

function renderPanel(props: Partial<ComponentProps<typeof SpecialTraining>> = {}) {
  const run = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <SpecialTraining
        purchases={[]}
        known={{ skills: [{ slug: 'gossip', spec: null }], talents: { savvy: 1 } }}
        buy={{ blocked: null, pending: false, run, xpAvailable: 900 }}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { run, ...utils };
}

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: /Special Training/ }));
};

afterEach(() => vi.unstubAllGlobals());

describe('SpecialTraining', () => {
  it('closed by default and fetches nothing until opened', async () => {
    const calls = stubLists();
    const user = userEvent.setup();
    renderPanel();
    expect(screen.getByRole('button', { name: /Special Training/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(calls).toEqual([]);

    await open(user);
    expect(await screen.findByRole('searchbox', { name: 'Search skills and talents' })).toBeInTheDocument();
    expect(calls.some((c) => c.includes('/api/skills'))).toBe(true);
    expect(calls.some((c) => c.includes('/api/talents'))).toBe(true);
  });

  it('search excludes a known skill and a maxed talent', async () => {
    stubLists();
    const user = userEvent.setup();
    renderPanel();
    await open(user);
    const search = await screen.findByRole('searchbox', { name: 'Search skills and talents' });

    await user.type(search, 'g');
    expect(await screen.findByText('Gamble')).toBeInTheDocument();
    expect(screen.queryByText('Gossip')).toBeNull(); // known, not grouped
    expect(screen.getByText('Speak Language')).toBeInTheDocument(); // grouped: another specialisation
    await user.clear(search);
    await user.type(search, 's');
    expect(await screen.findByText('Sixth Sense')).toBeInTheDocument();
    expect(screen.queryByText('Savvy')).toBeNull(); // held once, the most a talent is taken
  });

  it('Buy sends a specialTraining purchase', async () => {
    stubLists();
    const user = userEvent.setup();
    const { run } = renderPanel();
    await open(user);
    await user.type(await screen.findByRole('searchbox', { name: 'Search skills and talents' }), 'gam');
    await user.click(await screen.findByRole('button', { name: 'Buy Gamble as Special Training' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: 'gamble', spec: null }, expect.any(Function));

    await user.clear(screen.getByRole('searchbox', { name: 'Search skills and talents' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search skills and talents' }), 'speak');
    await user.click(await screen.findByRole('button', { name: 'Buy Speak Language as Special Training' }));
    await user.type(screen.getByRole('textbox', { name: 'Specialisation' }), 'Breton');
    await user.click(screen.getByRole('button', { name: 'Buy' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: 'speak-language', spec: 'Breton' }, expect.any(Function));

    await user.clear(screen.getByRole('searchbox', { name: 'Search skills and talents' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search skills and talents' }), 'sixth');
    await user.click(await screen.findByRole('button', { name: 'Buy Sixth Sense as Special Training' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'specialTraining', specialTrainingKind: 'talent', talentSlug: 'sixth-sense' }, expect.any(Function));
  });

  it('bought items show as undoable chips', async () => {
    stubLists();
    const user = userEvent.setup();
    const { run } = renderPanel({ purchases: [{ index: 3, kind: 'specialTrainingSkill', target: 'gamble', spec: null, xp: 200 }] });
    await open(user);
    const undo = await screen.findByRole('button', { name: 'Undo Gamble' });
    expect(undo).toHaveClass('remove-button'); expect(undo).not.toHaveClass('btn'); expect(undo).toHaveTextContent('✕');
    await user.hover(undo);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Bought as Special Training: outside this career, 200 XP');
    await user.click(undo);
    expect(run).toHaveBeenLastCalledWith('/purchases/3/undo', {}, expect.any(Function));
  });

  it('is axe clean and every button has a tooltip', async () => {
    stubLists();
    const user = userEvent.setup();
    const { container } = renderPanel({ purchases: [{ index: 3, kind: 'specialTrainingTalent', target: 'sixth-sense', spec: null, xp: 200 }] });
    await open(user);
    await user.type(await screen.findByRole('searchbox', { name: 'Search skills and talents' }), 'g');
    await screen.findByText('Gamble');
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

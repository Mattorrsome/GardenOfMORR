import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { outlawAdvancement, outlawCharacter } from './__fixtures__/advancement';
import { ChangeDialog, FinishDialog, ResetDialog } from './CareerDialogs';
import { advancementSchema } from './schemas';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => vi.unstubAllGlobals());

const advancement = advancementSchema.parse(outlawAdvancement);
const actionResponse = { character: outlawCharacter, advancement: outlawAdvancement, xpCost: 1000, requiresGmApproval: false, isSpecialTraining: false };

type Call = { url: string; method: string; body?: unknown };
type Reply = unknown | ((call: Call) => { status: number; body: unknown });

function stubFetch(handlers: Record<string, Reply>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    if (url.includes('antiforgery-token')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
    // Longest pattern first, so ".../career-options/x/groups" beats ".../career-options".
    const match = Object.entries(handlers).sort((a, b) => b[0].length - a[0].length).find(([p]) => url.endsWith(p));
    if (!match) throw new Error(`Unhandled fetch: ${call.method} ${url}`);
    const reply = typeof match[1] === 'function' ? (match[1] as (c: Call) => { status: number; body: unknown })(call) : { status: 200, body: match[1] };
    return { ok: reply.status < 300, status: reply.status, json: async () => reply.body };
  }));
  return calls;
}

const buy = (onDone = vi.fn()) => ({ blocked: null, pending: false, run: vi.fn(), xpAvailable: 900, characterId: 'c1', onDone });

function renderWithClient(ui: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
}

describe('FinishDialog', () => {
  it('Finish shows the quote, asks every either/or pick and posts them in one request', async () => {
    const calls = stubFetch({ '/api/characters/c1/career/finish': actionResponse });
    const onDone = vi.fn();
    const user = userEvent.setup();
    const { container } = renderWithClient(<FinishDialog advancement={advancement} buy={buy(onDone)} />);

    await user.click(screen.getByRole('button', { name: 'Finish career…' }));
    const dialog = screen.getByRole('dialog', { name: 'Finish Outlaw' });
    expect(dialog).toHaveTextContent('6 advances, 3 skills, 1 talents: 1000 XP');
    // skill:1 has two open options, one a wildcard: asked. skill:0 is satisfied: not asked.
    const group = within(dialog).getByRole('group', { name: /Common Knowledge \(the Empire\) or Trade \(any one\)/ });
    expect(within(dialog).queryByRole('group', { name: /Dodge Blow/ })).toBeNull();
    expect(within(group).queryByRole('radio', { checked: true })).toBeNull(); // never preselected (AD-16)
    await user.click(within(group).getByRole('radio', { name: /Trade/ }));
    await user.type(within(group).getByRole('textbox', { name: 'Trade (any one) specialisation' }), 'Cartographer');
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);

    await user.click(within(dialog).getByRole('button', { name: 'Finish career' }));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/career/finish'));
    expect(post?.body).toEqual({ picks: { 'skill:1': [{ slug: 'trade', spec: 'Cartographer' }] } });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe('Finished Outlaw.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('typing a wildcard text keeps the pick, and picking it later uses the text', async () => {
    const calls = stubFetch({ '/api/characters/c1/career/finish': actionResponse });
    const user = userEvent.setup();
    renderWithClient(<FinishDialog advancement={advancement} buy={buy()} />);

    await user.click(screen.getByRole('button', { name: 'Finish career…' }));
    const dialog = screen.getByRole('dialog', { name: 'Finish Outlaw' });
    const group = within(dialog).getByRole('group', { name: /Common Knowledge \(the Empire\) or Trade \(any one\)/ });
    await user.click(within(group).getByRole('radio', { name: /Common Knowledge/ }));
    await user.type(within(group).getByRole('textbox', { name: 'Trade (any one) specialisation' }), 'Cartographer');
    expect(within(group).getByRole('radio', { name: /Common Knowledge/ })).toHaveAttribute('aria-checked', 'true');

    await user.click(within(group).getByRole('radio', { name: /Trade/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Finish career' }));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/career/finish'));
    expect(post?.body).toEqual({ picks: { 'skill:1': [{ slug: 'trade', spec: 'Cartographer' }] } });
  });

  it('a dialog closed with Escape while posting cannot be re-sent', async () => {
    let release!: () => void;
    const held = new Promise((resolve) => {
      release = () => resolve(actionResponse);
    });
    const calls = stubFetch({ '/api/characters/c1/career/finish': () => ({ status: 200, body: held }) });
    const user = userEvent.setup();
    renderWithClient(<FinishDialog advancement={advancement} buy={buy()} />);

    const trigger = screen.getByRole('button', { name: 'Finish career…' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Finish Outlaw' });
    const group = within(dialog).getByRole('group', { name: /Common Knowledge \(the Empire\) or Trade \(any one\)/ });
    await user.click(within(group).getByRole('radio', { name: /Trade/ }));
    await user.type(within(group).getByRole('textbox', { name: 'Trade (any one) specialisation' }), 'Cartographer');
    await user.click(within(dialog).getByRole('button', { name: 'Finish career' }));
    act(() => (dialog as HTMLDialogElement).close()); // Escape

    await vi.waitFor(() => expect(trigger).toHaveAttribute('aria-disabled', 'true'));
    await user.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    await act(async () => release());
    await vi.waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled'));
  });

  it('Finish career is aria-disabled with Career already finished when completed', async () => {
    const user = userEvent.setup();
    renderWithClient(<FinishDialog advancement={{ ...advancement, completed: true }} buy={buy()} />);
    const trigger = screen.getByRole('button', { name: 'Finish career…' });
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    await user.hover(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Career already finished');
  });

  it('Finish keeps the dialog open and shows the shortfall when XP is short', async () => {
    stubFetch({
      '/api/characters/c1/career/finish': () => ({ status: 400, body: { code: 'insufficient-xp', message: 'Finishing Outlaw needs 1000 XP; 900 is available.', field: 'xp' } }),
    });
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderWithClient(<FinishDialog advancement={advancement} buy={buy(onDone)} />);

    await user.click(screen.getByRole('button', { name: 'Finish career…' }));
    await user.click(screen.getByRole('button', { name: 'Finish career' }));

    const dialog = screen.getByRole('dialog', { name: 'Finish Outlaw' });
    expect(await within(dialog).findByText(/Finishing Outlaw needs 1000 XP; 900 is available\./)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });
});

const careerOptions = [
  { slug: 'bounty-hunter', name: 'Bounty Hunter', group: 'exit', cost: 100, requiresGmApproval: false, refusal: null, trappingsGained: ['Net', 'Manacles'] },
  { slug: 'agitator', name: 'Agitator', group: 'basic', cost: 200, requiresGmApproval: true, refusal: null, trappingsGained: [] },
  { slug: 'kislevite-kossar', name: 'Kislevite Kossar', group: 'basic', cost: null, requiresGmApproval: false, refusal: 'Only a Kislevite can enter Kislevite Kossar.', trappingsGained: [] },
];

describe('ChangeDialog', () => {
  it('Change lists exits first, greys refused careers with the reason, and confirm states cost, GM note and permanence', async () => {
    stubFetch({ '/api/characters/c1/career-options': careerOptions, '/api/characters/c1/career-options/agitator/groups': [] });
    const user = userEvent.setup();
    const { container } = renderWithClient(<ChangeDialog advancement={advancement} buy={buy()} />);

    await user.click(screen.getByRole('button', { name: 'Change career…' }));
    const dialog = screen.getByRole('dialog', { name: 'Change career' });
    const headings = (await within(dialog).findAllByRole('heading', { level: 4 })).map((h) => h.textContent);
    expect(headings[0]).toMatch(/^Exits/);
    const refused = within(dialog).getByRole('button', { name: 'Kislevite Kossar' });
    expect(refused).toHaveAttribute('aria-disabled', 'true');
    await user.hover(refused);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Only a Kislevite can enter Kislevite Kossar.');
    await user.unhover(refused);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);

    await user.type(within(dialog).getByRole('searchbox', { name: 'Search careers' }), 'agi');
    expect(within(dialog).queryByRole('button', { name: 'Bounty Hunter' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Agitator' }));

    expect(await within(dialog).findByText(/Entering Agitator costs 200 XP\. Needs GM approval\./)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Your Outlaw purchases become permanent.');
  });

  it('career options are .choice-button, refused ones aria-disabled with the refusal tooltip', async () => {
    stubFetch({ '/api/characters/c1/career-options': careerOptions });
    const user = userEvent.setup();
    renderWithClient(<ChangeDialog advancement={advancement} buy={buy()} />);
    await user.click(screen.getByRole('button', { name: 'Change career…' }));
    const ok = await screen.findByRole('button', { name: 'Bounty Hunter' });
    expect(ok).toHaveClass('choice-button');
    expect(ok).not.toHaveClass('btn');
    const refused = screen.getByRole('button', { name: 'Kislevite Kossar' });
    expect(refused).toHaveClass('choice-button');
    expect(refused).toHaveAttribute('aria-disabled', 'true');
    await user.hover(refused);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Only a Kislevite can enter Kislevite Kossar.');
  });

  it('Back, Cancel and Enter share one row', async () => {
    stubFetch({ '/api/characters/c1/career-options': careerOptions, '/api/characters/c1/career-options/agitator/groups': [] });
    const user = userEvent.setup();
    renderWithClient(<ChangeDialog advancement={advancement} buy={buy()} />);
    await user.click(screen.getByRole('button', { name: 'Change career…' }));
    await user.click(await screen.findByRole('button', { name: 'Agitator' }));
    const back = await screen.findByRole('button', { name: 'Back' });
    const row = back.closest('.items-center')!;
    expect(row).toContainElement(screen.getByRole('button', { name: 'Cancel' }));
    expect(row).toContainElement(screen.getByRole('button', { name: 'Enter Agitator' }));
    expect(row).toHaveClass('items-center');
    expect(screen.getByRole('button', { name: 'Enter Agitator' })).toHaveClass('btn-primary');
  });

  it('Change collects trapping picks from the groups endpoint', async () => {
    const calls = stubFetch({
      '/api/characters/c1/career-options': careerOptions,
      '/api/characters/c1/career-options/bounty-hunter/groups': [
        { key: 'trapping:1', needed: 1, options: [
          { slug: 'text:Crossbow', spec: null, label: 'Crossbow', needsSpec: false },
          { slug: 'text:Bow', spec: null, label: 'Bow', needsSpec: false },
        ] },
      ],
      '/api/characters/c1/advance': actionResponse,
    });
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderWithClient(<ChangeDialog advancement={advancement} buy={buy(onDone)} />);

    await user.click(screen.getByRole('button', { name: 'Change career…' }));
    await user.click(await screen.findByRole('button', { name: 'Bounty Hunter' }));
    const dialog = screen.getByRole('dialog', { name: 'Change career' });
    expect(await within(dialog).findByText(/Entering Bounty Hunter costs 100 XP\./)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Net');
    await user.click(within(dialog).getByRole('radio', { name: 'Bow' }));
    await user.click(within(dialog).getByRole('button', { name: 'Enter Bounty Hunter' }));

    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/advance'));
    expect(post?.body).toEqual({ kind: 'careerEntry', targetCareerSlug: 'bounty-hunter', picks: { 'trapping:1': [{ slug: 'text:Bow', spec: null }] } });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe('Entered Bounty Hunter.');
  });
});

describe('ResetDialog', () => {
  it('Reset posts /career/reset', async () => {
    const calls = stubFetch({ '/api/characters/c1/career/reset': { ...actionResponse, xpCost: -100 } });
    const onDone = vi.fn();
    const user = userEvent.setup();
    const { container } = renderWithClient(<ResetDialog advancement={advancement} buy={buy(onDone)} />);

    await user.click(screen.getByRole('button', { name: 'Reset career…' }));
    const dialog = screen.getByRole('dialog', { name: 'Reset Outlaw' });
    expect(dialog).toHaveTextContent('Undo every Outlaw purchase and refund its XP?');
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);

    await user.click(within(dialog).getByRole('button', { name: 'Reset career' }));
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/career/reset'))).toBe(true);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe('Reset Outlaw. 100 XP refunded.');
    expect(screen.getByRole('button', { name: 'Reset career…' })).toHaveFocus();
  });
});

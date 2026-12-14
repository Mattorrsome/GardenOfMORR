import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
 import { RollDiceDialog } from './RollDiceDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const rollRef = { kind: 'statBlock', id: null, slug: 'x' } as const;
const fear = { subject: { name: 'Bandit' }, kind: 'fear', roll: 12, target: 40, success: true, degrees: 2, frightened: null, terrified: null, insanityPointOffered: 0, breakingPointOffered: null, retryAllowed: false };

function stub(expr = { expression: '1d10', dice: [4], total: 4 }) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (!url.includes('/api/roll')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
      return { ok: true, status: 200, json: async () => (url.endsWith('/fear') ? fear : expr) };
    }),
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe('RollDiceDialog', () => {
  it('opens a modal labelled "Roll dice" from an icon button, and Escape-close returns focus', async () => {
    const user = userEvent.setup();
    render(<RollDiceDialog rollRef={rollRef} label="X" onResult={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: 'Roll dice' });
    expect(trigger).toHaveClass('icon-button');
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Roll dice' });
    dialog.dispatchEvent(new Event('close'));
    expect(trigger).toHaveFocus();
  });

  it('Cancel closes and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<RollDiceDialog rollRef={rollRef} label="X" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll dice' })).toHaveFocus();
  });

  it('sends expression 2d10-3 and shows the total, dialog stays open', async () => {
    const user = userEvent.setup();
    const calls = stub({ expression: '2d10-3', dice: [7, 4], total: 8 });
    const onResult = vi.fn();
    render(<RollDiceDialog rollRef={null} label="X" onResult={onResult} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'More dice' }));
    await user.clear(within(dialog).getByLabelText('Modifier'));
    await user.type(within(dialog).getByLabelText('Modifier'), '-3');
    await user.click(within(dialog).getByRole('button', { name: 'Roll 2d10-3' }));
    expect(await within(dialog).findByText('2d10-3 · 7 + 4 − 3 = 8')).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ url: '/api/roll', body: { expression: '2d10-3' } });
    expect(onResult).toHaveBeenCalledWith('X rolls 2d10-3: dice 7, 4, total 8.');
    expect(dialog).toHaveAttribute('open');
    expect(within(dialog).getByRole('button', { name: 'Roll again' })).toBeInTheDocument();
  });

  it('d100 hides the count stepper and sends 1d100+5', async () => {
    const user = userEvent.setup();
    const calls = stub({ expression: '1d100+5', dice: [40], total: 45 });
    render(<RollDiceDialog rollRef={null} label="X" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'd100' }));
    expect(within(dialog).queryByRole('button', { name: 'More dice' })).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Modifier'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Roll 1d100+5' }));
    expect(await within(dialog).findByText('1d100+5 · 40 + 5 = 45')).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ body: { expression: '1d100+5' } });
  });

  it('Fear test result shows in the dialog and is logged', async () => {
    const user = userEvent.setup();
    const calls = stub();
    const onResult = vi.fn();
    render(<RollDiceDialog rollRef={rollRef} label="Bandit A" onResult={onResult} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Fear test' }));
    const text = 'Bandit A fear test (target 40): rolled 12, passed.';
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(onResult).toHaveBeenCalledWith(text);
    expect(calls[0]).toMatchObject({ url: '/api/roll/fear', body: { targetRef: rollRef, kind: 'fear' } });
    expect(dialog).toHaveAttribute('open');
  });

  it('double-clicking Fear sends one request and the footer keeps Roll {expression}', async () => {
    const user = userEvent.setup();
    const calls = stub();
    render(<RollDiceDialog rollRef={rollRef} label="Bandit A" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    const dialog = screen.getByRole('dialog');
    await user.dblClick(within(dialog).getByRole('button', { name: 'Fear test' }));
    await within(dialog).findByText(/fear test \(target 40\)/);
    expect(calls).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: 'Roll 1d10' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Roll 1d10' }));
    await within(dialog).findByText('1d10 · 4 = 4');
    expect(within(dialog).getByRole('button', { name: 'Roll again' })).toBeInTheDocument();
  });

  it('a refused roll shows inside the dialog', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/api/roll')
      ? { ok: false, status: 422, statusText: 'x', json: async () => ({ code: 'bad_roll', message: 'Bad dice.', field: null }) }
      : { ok: true, status: 200, json: async () => ({ token: 't' }) }));
    render(<RollDiceDialog rollRef={null} label="X" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Roll 1d10' }));
    expect(await within(dialog).findByText(/Bad dice\./)).toBeInTheDocument();
  });

  it('is axe clean when open', async () => {
    const user = userEvent.setup();
    const view = render(<RollDiceDialog rollRef={rollRef} label="X" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    expect((await axe(view.container)).violations).toEqual([]);
  });
});

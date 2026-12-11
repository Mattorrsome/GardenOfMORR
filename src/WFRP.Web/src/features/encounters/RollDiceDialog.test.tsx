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

function stub() {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (!url.includes('/api/roll')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
      return { ok: true, status: 200, json: async () => (url.endsWith('/fear') ? fear : { expression: '1d10', dice: [4], total: 4 }) };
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

  it('Fear posts as before, reports the text and closes', async () => {
    const user = userEvent.setup();
    const calls = stub();
    const onResult = vi.fn();
    render(<RollDiceDialog rollRef={rollRef} label="Bandit A" onResult={onResult} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fear test' }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('Bandit A fear test (target 40): rolled 12, passed.'));
    expect(calls[0]).toMatchObject({ url: '/api/roll/fear', body: { targetRef: rollRef, kind: 'fear' } });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a dice expression posts /api/roll', async () => {
    const user = userEvent.setup();
    const calls = stub();
    const onResult = vi.fn();
    render(<RollDiceDialog rollRef={null} label="X" onResult={onResult} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Roll dice' }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('X rolls 1d10: dice 4, total 4.'));
    expect(calls[0]).toMatchObject({ url: '/api/roll', body: { expression: '1d10' } });
  });

  it('is axe clean when open', async () => {
    const user = userEvent.setup();
    const view = render(<RollDiceDialog rollRef={rollRef} label="X" onResult={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll dice' }));
    expect((await axe(view.container)).violations).toEqual([]);
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { OtherRolls } from './OtherRolls';

const rollRef = { kind: 'statBlock', id: null, slug: 'x' } as const;
const fear = { subject: { name: 'Bandit' }, kind: 'fear', roll: 12, target: 40, success: true, degrees: 2, frightened: null, terrified: null, insanityPointOffered: 0, breakingPointOffered: null, retryAllowed: false };

function stub(failing = false) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.includes('/api/roll')) {
        calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
        if (failing) return { ok: false, status: 422, statusText: 'x', json: async () => ({ code: 'bad_roll', message: 'Bad dice.', field: null }) };
        return { ok: true, status: 200, json: async () => (url.endsWith('/fear') ? fear : { expression: '1d10', dice: [4], total: 4 }) };
      }
      return { ok: true, status: 200, json: async () => ({ token: 't' }) };
    }),
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe('OtherRolls', () => {
  it('Fear test posts /api/roll/fear with the rollRef and reports the text', async () => {
    const calls = stub();
    const onResult = vi.fn();
    render(<OtherRolls rollRef={rollRef} label="Bandit A" onResult={onResult} onUnarmed={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fear test' }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('Bandit A fear test (target 40): rolled 12, passed.'));
    expect(calls[0]).toMatchObject({ url: '/api/roll/fear', body: { targetRef: rollRef, kind: 'fear' } });
  });

  it('Unarmed attack calls onUnarmed', async () => {
    const onUnarmed = vi.fn();
    render(<OtherRolls rollRef={rollRef} label="X" onResult={vi.fn()} onUnarmed={onUnarmed} />);
    await userEvent.click(screen.getByRole('button', { name: 'Unarmed attack' }));
    expect(onUnarmed).toHaveBeenCalledTimes(1);
  });

  it('with no rollRef, Fear, Terror and Unarmed are disabled; Roll dice still works', async () => {
    stub();
    const onResult = vi.fn();
    render(<OtherRolls rollRef={null} label="X" onResult={onResult} onUnarmed={vi.fn()} />);
    for (const name of ['Fear test', 'Terror test', 'Unarmed attack']) expect(screen.getByRole('button', { name })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Roll dice' }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('X rolls 1d10: dice 4, total 4.'));
  });

  it('a failing roll shows "Couldn\'t roll: …" inside an alert', async () => {
    stub(true);
    render(<OtherRolls rollRef={rollRef} label="X" onResult={vi.fn()} onUnarmed={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Roll dice' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't roll: Bad dice.");
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = render(<OtherRolls rollRef={rollRef} label="X" onResult={vi.fn()} onUnarmed={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

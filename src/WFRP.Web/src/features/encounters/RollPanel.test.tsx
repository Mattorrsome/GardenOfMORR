import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { RollPanel } from './RollPanel';

it('offers Unarmed once for a stat block whose only weapon is the unarmed row', () => {
  const resolution = {
    status: 'resolved',
    rollRef: { kind: 'statBlock', slug: 'small-prey-animal' },
    statBlock: { weapons: [{ slug: 'unarmed', name: 'Unarmed' }] },
  };
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'Small Prey Animal' } as never}
      resolution={resolution as never}
      others={[]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
    />,
  );

  const weapon = screen.getByRole('combobox', { name: 'Weapon' });
  expect(within(weapon).getAllByRole('option').map((o) => o.textContent)).toEqual(['Unarmed']);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('a failing roll shows "Couldn\'t roll: …" inside an alert', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/roll/attack')) {
        return { ok: false, status: 422, statusText: 'Unprocessable', json: async () => ({ code: 'bad_roll', message: 'No such weapon.', field: null }) };
      }
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }),
  );
  const resolution = { status: 'resolved', rollRef: { kind: 'statBlock', slug: 'x' }, statBlock: { weapons: [] } };
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'X' } as never}
      resolution={resolution as never}
      others={[]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
    />,
  );
  await userEvent.setup().click(screen.getByRole('button', { name: 'Roll attack' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't roll: No such weapon.");
});

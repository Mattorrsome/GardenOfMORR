import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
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

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { RollOutcomeView } from './RollOutcomeView';

describe('RollOutcomeView', () => {
  it('apply sends once and then says Damage applied', async () => {
    let finish!: (m: string | null) => void;
    const onApply = vi.fn(() => new Promise<string | null>((r) => (finish = r)));
    render(<RollOutcomeView text="X hits." apply={{ targetLabel: 'Bandit', amount: 7, onApply }} fortune={null} />);
    const button = screen.getByRole('button', { name: 'Apply 7 damage to Bandit' });
    await userEvent.dblClick(button);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    await act(async () => finish(null));
    expect(screen.getByText('Damage applied.')).toHaveFocus();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('a refused apply keeps the button', async () => {
    render(<RollOutcomeView text="X hits." apply={{ targetLabel: 'Bandit', amount: 7, onApply: async () => 'Bandit is gone.' }} fortune={null} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply 7 damage to Bandit' }));
    expect(await screen.findByText(/Bandit is gone\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply 7 damage to Bandit' })).toBeEnabled();
  });

  it('no Fortune button when left is 0', () => {
    render(<RollOutcomeView text="X misses." apply={null} fortune={{ left: 0, onReroll: vi.fn() }} />);
    expect(screen.queryByRole('button', { name: /Spend Fortune/ })).not.toBeInTheDocument();
  });

  it('refused re-roll keeps the Fortune button', async () => {
    const onReroll = vi.fn(async () => false);
    render(<RollOutcomeView text="X misses." apply={null} fortune={{ left: 2, onReroll }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Spend Fortune: re-roll (2 left)' }));
    expect(onReroll).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Spend Fortune: re-roll (2 left)' })).toBeEnabled();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = render(
      <RollOutcomeView text="X hits." apply={{ targetLabel: 'Bandit', amount: 7, onApply: async () => null }} fortune={{ left: 1, onReroll: async () => true }} />,
    );
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

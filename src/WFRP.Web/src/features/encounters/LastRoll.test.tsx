import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { LastRoll } from './LastRoll';

describe('LastRoll', () => {
  it('shows the working, and Apply only when apply is given', () => {
    const { rerender } = render(<LastRoll text="X rolled 12." apply={null} applied={false} />);
    expect(screen.getByRole('heading', { name: 'Last roll' })).toBeInTheDocument();
    expect(screen.getByText('X rolled 12.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<LastRoll text="X rolled 12." apply={{ targetLabel: 'Bandit', onApply: vi.fn(async () => true) }} applied={false} />);
    expect(screen.getByRole('button', { name: 'Apply damage to Bandit' })).toBeInTheDocument();
  });

  it('Apply is disabled while pending and becomes "Damage applied."', async () => {
    let finish: (ok: boolean) => void = () => {};
    const onApply = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
    const props = { text: 't', apply: { targetLabel: 'Bandit', onApply } };
    const { rerender } = render(<LastRoll {...props} applied={false} />);
    const button = screen.getByRole('button', { name: 'Apply damage to Bandit' });
    await userEvent.dblClick(button);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    finish(true);
    rerender(<LastRoll {...props} applied />);
    expect(screen.getByText('Damage applied.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('focus moves to "Damage applied." when Apply replaces the focused button', async () => {
    const props = { text: 't', apply: { targetLabel: 'Bandit', onApply: vi.fn(async () => true) } };
    const { rerender } = render(<LastRoll {...props} applied={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply damage to Bandit' }));
    rerender(<LastRoll {...props} applied />);
    expect(screen.getByText('Damage applied.')).toHaveFocus();
  });

  it('an already-applied result does not take focus on mount', () => {
    render(<LastRoll text="t" apply={null} applied />);
    expect(screen.getByText('Damage applied.')).not.toHaveFocus();
  });

  it('a refused apply keeps the button', async () => {
    const onApply = vi.fn(async () => false);
    render(<LastRoll text="t" apply={{ targetLabel: 'Bandit', onApply }} applied={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply damage to Bandit' }));
    expect(screen.getByRole('button', { name: 'Apply damage to Bandit' })).toBeEnabled();
    expect(screen.queryByText('Damage applied.')).not.toBeInTheDocument();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = render(<LastRoll text="t" apply={{ targetLabel: 'Bandit', onApply: vi.fn(async () => true) }} applied={false} />);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

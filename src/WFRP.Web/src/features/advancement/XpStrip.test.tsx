import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '../../lib/api-client';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { XpStrip } from './XpStrip';

const xp = { total: 1000, spent: 100, available: 900 };

describe('XpStrip', () => {
  it('emphasises the totals, blues Available and shows Fate only when known', () => {
    const { rerender, container } = render(<XpStrip xp={xp} fate={2} onAward={vi.fn()} error={null} />);
    expect(screen.getByText('1000').tagName).toBe('STRONG');
    expect(screen.getByText('1000')).toHaveClass('text-ink');
    expect(screen.getByText('Available')).toHaveClass('text-button');
    expect(container).toHaveTextContent('Fate 2');
    rerender(<XpStrip xp={xp} fate={null} onAward={vi.fn()} error={null} />);
    expect(container).not.toHaveTextContent('Fate');
  });

  it('shows Awarded, Spent and Available', async () => {
    const { container } = render(<XpStrip xp={xp} fate={null} onAward={vi.fn()} error={null} />);
    expect(screen.getByText('Awarded')).toBeInTheDocument();
    expect(screen.getByText('Spent')).toBeInTheDocument();
    expect(screen.getByText('Available')).toBeInTheDocument();
    expectEveryButtonHasTooltip(container);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('Award adds the typed amount', async () => {
    const user = userEvent.setup();
    const onAward = vi.fn();
    render(<XpStrip xp={xp} fate={null} onAward={onAward} error={null} />);
    const box = screen.getByLabelText('Award XP');
    await user.type(box, '-50');
    await user.click(screen.getByRole('button', { name: 'Award' }));
    expect(onAward).toHaveBeenCalledWith(-50);
    expect(box).toHaveValue(null);
  });

  it('Award does nothing while the box is blank or not a whole number', async () => {
    const user = userEvent.setup();
    const onAward = vi.fn();
    render(<XpStrip xp={xp} fate={null} onAward={onAward} error={null} />);
    await user.click(screen.getByRole('button', { name: 'Award' }));
    await user.type(screen.getByLabelText('Award XP'), '2.5');
    await user.click(screen.getByRole('button', { name: 'Award' }));
    expect(onAward).not.toHaveBeenCalled();
  });

  it('a server xp_overspent refusal is shown', () => {
    const refusal = new ApiError(422, 'xp_overspent', 'Total XP can’t go below the 100 already spent.');
    render(<XpStrip xp={xp} fate={null} onAward={vi.fn()} error={refusal} />);
    expect(screen.getByText(/Couldn't award XP: Total XP can’t go below the 100 already spent\./)).toBeInTheDocument();
  });
});

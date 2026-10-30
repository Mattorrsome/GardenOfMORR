import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StepRow } from '../../src/features/npc-maker/StepRow';

describe('StepRow — Pick disclosure', () => {
  it('renders a closed Pick button that opens the picker panel', async () => {
    const user = userEvent.setup();
    render(<StepRow number={1} label="Sex" value="" isResolved={false} onRoll={vi.fn()} picker={<p>the picker</p>} />);

    const pick = screen.getByRole('button', { name: 'Pick Sex' });
    expect(pick).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('the picker')).not.toBeInTheDocument();

    await user.click(pick);

    expect(pick).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('the picker')).toBeInTheDocument();
    expect(document.getElementById(pick.getAttribute('aria-controls')!)).toContainElement(screen.getByText('the picker'));
  });

  it('renders no Pick button without a picker', () => {
    render(<StepRow number={1} label="Sex" value="" isResolved={false} onRoll={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /^Pick/ })).not.toBeInTheDocument();
  });
});

describe('StepRow — stale banner', () => {
  it('renders the stale reason and a restore-roll link when a step is flagged stale', () => {
    render(
      <StepRow
        number={7}
        label="Starting career"
        value="Outlaw Chief"
        isResolved
        onRoll={vi.fn()}
        stale={{
          reason: 'Overridden — rolled Outlaw on Table 2-5: Starting Career.',
          onRestore: vi.fn(),
          restoreLabel: 'Restore roll',
        }}
      />,
    );

    expect(screen.getByText(/Overridden — rolled Outlaw/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore roll' })).toBeInTheDocument();
  });

  it('renders no stale banner when the step is not stale', () => {
    render(<StepRow number={2} label="Race" value="Human" isResolved onRoll={vi.fn()} />);

    expect(screen.queryByText(/Overridden/)).not.toBeInTheDocument();
  });
});

describe('StepRow — unresolved value styling', () => {
  it('colours an unresolved value with the --blood token class, never colour alone', () => {
    render(<StepRow number={8} label="Career choices" value="2 unresolved" isResolved={false} onRoll={vi.fn()} />);

    const value = screen.getByText('2 unresolved');
    expect(value).toHaveClass('text-blood');
    // Never colour alone (accessibility floor): the text itself already names the count.
    expect(value.textContent).toMatch(/unresolved/);
  });

  it('colours a resolved value with the muted-ink class, not blood', () => {
    render(<StepRow number={8} label="Career choices" value="resolved" isResolved onRoll={vi.fn()} />);

    expect(screen.getByText('resolved')).toHaveClass('text-ink');
  });
});

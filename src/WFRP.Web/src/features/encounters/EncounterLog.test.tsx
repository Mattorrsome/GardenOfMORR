import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { EncounterLog } from './EncounterLog';
import type { LogLine } from './schemas';

const log: LogLine[] = [
  { ts: '2026-12-08T10:01:00Z', text: 'first line', source: 'auto' },
  { ts: '2026-12-08T10:02:00Z', text: 'second line', source: 'auto' },
  { ts: '2026-12-08T10:03:00Z', text: 'third line', source: 'manual' },
] as LogLine[];

describe('EncounterLog', () => {
  it('collapsed shows only the latest line and the entry input', () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: 'Show history' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const [shown, inPanel] = screen.getAllByText('third line');
    expect(shown).toBeVisible();
    expect(inPanel).not.toBeVisible();
    expect(screen.getByText('first line')).not.toBeVisible();
    expect(screen.getByLabelText('Log entry')).toBeVisible();
  });

  it('empty log says No log entries yet.', () => {
    render(<EncounterLog log={[]} onAdd={vi.fn()} />);
    expect(screen.getByText('No log entries yet.')).toBeVisible();
  });

  it('Show history expands newest first and flips the label', async () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    const hide = screen.getByRole('button', { name: 'Hide history' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    const region = screen.getByLabelText('Log history');
    expect(region).toHaveAttribute('tabindex', '0');
    const items = within(region)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items[0]).toContain('third line');
    expect(items[2]).toContain('first line');
  });

  it('a manual line keeps its manual tag', async () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expect(screen.getAllByText('manual')).toHaveLength(2);
    expect(screen.getAllByText('manual')[1]).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    expect(screen.getAllByText('manual')).toHaveLength(2);
  });

  it('adds a trimmed entry and clears the input; blank adds nothing', async () => {
    const onAdd = vi.fn();
    render(<EncounterLog log={log} onAdd={onAdd} />);
    const input = screen.getByLabelText('Log entry');
    await userEvent.type(input, '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Add to log' }));
    expect(onAdd).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, '  hello  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add to log' }));
    expect(onAdd).toHaveBeenCalledWith('hello');
    expect(input).toHaveValue('');
  });

  it('is sticky at the bottom', () => {
    const { container } = render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expect(container.querySelector('section')).toHaveClass('sticky', 'bottom-0');
  });

  it('is axe clean collapsed and expanded', async () => {
    const { container } = render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    expect((await axe(container)).violations).toEqual([]);
  });

  it('every button has a tooltip', async () => {
    const { container } = render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expectEveryButtonHasTooltip(container);
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    expectEveryButtonHasTooltip(container);
  });
});

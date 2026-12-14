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
  it('is a dark band named "Encounter log" with no heading', () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    const region = screen.getByRole('region', { name: 'Encounter log' });
    expect(region).toHaveClass('bg-band', 'text-band-ink');
    expect(within(region).queryByRole('heading')).not.toBeInTheDocument();
  });

  it('collapsed shows only the latest line; the entry box is hidden', () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: 'Show history' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const [inPanel, shown] = screen.getAllByText('third line');
    expect(shown).toBeVisible();
    expect(inPanel).not.toBeVisible();
    expect(screen.getByText('first line')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Add to log' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByLabelText('Log entry')).not.toBeInTheDocument();
  });

  it('empty log says No log entries yet.', () => {
    render(<EncounterLog log={[]} onAdd={vi.fn()} />);
    expect(screen.getByText('No log entries yet.')).toBeVisible();
  });

  it('history toggle is a bare caret button: expands newest first', async () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: 'Show history' });
    expect(toggle).not.toHaveClass('btn');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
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
    expect(screen.getAllByText('manual')[0]).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    expect(screen.getAllByText('manual')).toHaveLength(2);
  });

  it('Add to log shows a focused entry box; Enter adds trimmed and clears; blank adds nothing', async () => {
    const onAdd = vi.fn();
    render(<EncounterLog log={log} onAdd={onAdd} />);
    const toggle = screen.getByRole('button', { name: 'Add to log' });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const input = screen.getByLabelText('Log entry');
    expect(input).toHaveFocus();
    await userEvent.type(input, '   {Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, '  hello  {Enter}');
    expect(onAdd).toHaveBeenCalledWith('hello');
    expect(input).toHaveValue('');
    await userEvent.click(toggle);
    expect(screen.queryByLabelText('Log entry')).not.toBeInTheDocument();
  });

  it('the log band is fixed to the viewport bottom', () => {
    render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Encounter log' })).toHaveClass('fixed', 'bottom-0');
  });

  it('is axe clean collapsed, expanded and with the entry box', async () => {
    const { container } = render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Show history' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to log' }));
    expect((await axe(container)).violations).toEqual([]);
  });

  it('every button has a tooltip; Add to log names its shortcut', async () => {
    const { container } = render(<EncounterLog log={log} onAdd={vi.fn()} />);
    expectEveryButtonHasTooltip(container);
    await userEvent.hover(screen.getByRole('button', { name: 'Add to log' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Add to log (/)');
  });
});

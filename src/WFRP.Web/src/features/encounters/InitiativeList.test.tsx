import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import type { Combatant } from './schemas';
import { InitiativeList, type InitiativeListProps } from './InitiativeList';

const mk = (id: string, label: string, initiative: number | null, manual = false, current = 12): Combatant => ({
  id,
  label,
  ref: manual ? { type: 'manual' } : { type: 'statblock', slug: id },
  initiative,
  wounds: { current, max: 12 },
  conditions: [],
  criticalValue: 0,
  notes: '',
});

const base = (over: Partial<InitiativeListProps> = {}): InitiativeListProps => ({
  combatants: [mk('a', 'Goblin', 5, false, 5), mk('b', 'Trap', 3, true)],
  mode: 'run',
  activeId: null,
  selectedId: null,
  narrow: false,
  onSelect: vi.fn(),
  onInitiative: vi.fn(async () => true),
  onAddManual: vi.fn(async () => true),
  ...over,
});

const rows = () => within(screen.getByRole('list', { name: 'Turn order' })).getAllByRole('listitem');

describe('InitiativeList', () => {
  it('compact rows keep the input name but do not print the label text', () => {
    render(<InitiativeList {...base({ combatants: [mk('a', 'Goblin', 5)] })} />);
    const input = screen.getByLabelText('Initiative for Goblin');
    expect(input).toHaveValue(5);
    expect(screen.getByText('Initiative for Goblin')).toHaveClass('sr-only');
  });

  it('compact Edit rows show the number or a dash, with the words kept for screen readers', () => {
    render(<InitiativeList {...base({ mode: 'edit', combatants: [mk('a', 'Goblin', 5), mk('b', 'Orc', null)] })} />);
    const r = rows();
    expect(within(r[0]).getByText('5')).toBeVisible();
    expect(within(r[1]).getByText('–')).toBeVisible();
    expect(within(r[1]).getByText('Initiative not set')).toHaveClass('sr-only');
  });

  it('renders rows in the given order with their initiative', () => {
    render(<InitiativeList {...base({ combatants: [mk('a', 'Slow', 5), mk('b', 'Fast', 20)] })} />);
    const r = rows();
    expect(within(r[0]).getByLabelText(/Initiative for Slow/)).toHaveValue(5);
    expect(within(r[1]).getByLabelText(/Initiative for Fast/)).toHaveValue(20);
  });

  it('marks the active row with aria-current and the selected row with (viewing) text', () => {
    render(<InitiativeList {...base({ activeId: 'a', selectedId: 'b' })} />);
    const r = rows();
    expect(r[0]).toHaveAttribute('aria-current', 'true');
    expect(r[1]).not.toHaveAttribute('aria-current');
    expect(within(r[0]).getByRole('button')).toHaveTextContent('Active turn:');
    expect(within(r[1]).getByRole('button')).toHaveTextContent('(viewing)');
    expect(within(r[0]).getByRole('button')).not.toHaveTextContent('(viewing)');
  });

  it('the selected row is gold with an ink outline, and still shows the active bar and manual tag', () => {
    render(<InitiativeList {...base({ activeId: 'b', selectedId: 'b' })} />);
    const manualRow = rows()[1];
    expect(manualRow).toHaveAttribute('aria-current', 'true');
    expect(manualRow).toHaveAttribute('data-active', 'true');
    expect(manualRow).toHaveAttribute('data-selected', 'true');
    expect(manualRow.className).toContain('bg-gold');
    // The active fill only applies when the row is not selected, so gold never ties with it.
    const classes = manualRow.className.split(/\s+/);
    expect(classes).not.toContain('data-[active=true]:bg-slab-light');
    expect(classes).toContain('not-data-[selected=true]:data-[active=true]:bg-slab-light');
    expect(classes).toContain('border-l-transparent');
    expect(classes).toContain('data-[active=true]:border-l-ink');
    expect(manualRow.className).toContain('outline-ink');
    expect(manualRow.className).toContain('italic');
    expect(within(manualRow).getByText('manual')).toBeInTheDocument();
  });

  it("clicking a row's button calls onSelect with its id", async () => {
    const props = base();
    render(<InitiativeList {...props} />);
    await userEvent.click(within(rows()[1]).getByRole('button', { name: /Trap/ }));
    expect(props.onSelect).toHaveBeenCalledWith('b');
  });

  it('a manual row is italic, tagged manual and has no health bar', () => {
    const { container } = render(<InitiativeList {...base()} />);
    const r = rows();
    expect(r[1].className).toContain('italic');
    expect(within(r[1]).getByText('manual')).toBeInTheDocument();
    expect(r[1].querySelector('[data-health-bar]')).toBeNull();
    expect(container.querySelectorAll('[data-health-bar]')).toHaveLength(1);
  });

  it('health bar is aria-hidden and red, and the row says the wounds as text', () => {
    render(<InitiativeList {...base()} />);
    const r = rows()[0];
    const bar = r.querySelector('[data-health-bar]')!;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.innerHTML).toContain('bg-blood');
    expect(within(r).getByRole('button', { name: /5 of 12 wounds/ })).toBeInTheDocument();
  });

  it('Add entry… is a closed caret disclosure that reveals the manual form', async () => {
    render(<InitiativeList {...base()} />);
    const toggle = screen.getByRole('button', { name: 'Add entry…' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('form', { name: 'Add a manual entry' })).toBeNull();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('form', { name: 'Add a manual entry' })).toBeInTheDocument();
  });

  it('has no Add entry… in Edit', () => {
    render(<InitiativeList {...base({ mode: 'edit' })} />);
    expect(screen.queryByRole('button', { name: 'Add entry…' })).toBeNull();
  });

  it('narrow: a Combatant select lists every entry and selects on change', async () => {
    const props = base({ narrow: true, activeId: 'a' });
    render(<InitiativeList {...props} />);
    expect(screen.queryByRole('list', { name: 'Turn order' })).toBeNull();
    const select = screen.getByRole('combobox', { name: 'Combatant' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['5 Goblin (active turn)', '3 Trap (manual)']);
    await userEvent.selectOptions(select, 'b');
    expect(props.onSelect).toHaveBeenCalledWith('b');
  });

  it('is axe clean, wide and narrow, with a tooltip on every button', async () => {
    const wide = render(<InitiativeList {...base({ activeId: 'a', selectedId: 'b' })} />);
    expect((await axe(wide.container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(wide.container);
    wide.unmount();
    const narrow = render(<InitiativeList {...base({ narrow: true })} />);
    expect((await axe(narrow.container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(narrow.container);
  });
});

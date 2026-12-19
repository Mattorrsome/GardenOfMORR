import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import type { Combatant } from './schemas';
import { InitiativeList, type InitiativeListProps } from './InitiativeList';

const mk = (id: string, label: string, initiative: number | null, manual = false, current = 12): Combatant => ({
  id,
  label,
  baseName: manual ? null : label,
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
  onRemove: vi.fn(),
  ...over,
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const view = (row: HTMLElement) => within(row).getByRole('button', { name: (n) => !n.startsWith('Change') });
const rows = () => within(screen.getByRole('list', { name: 'Turn order' })).getAllByRole('listitem');

describe('InitiativeList', () => {
  it('Run rows show the number as a button, not an input', () => {
    render(<InitiativeList {...base({ combatants: [mk('a', 'Goblin', 5)] })} />);
    expect(screen.getByRole('button', { name: "Change Goblin's initiative" })).toHaveTextContent('5');
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it('clicking the number edits; Enter sends 47', async () => {
    const props = base();
    render(<InitiativeList {...props} />);
    await userEvent.click(screen.getByRole('button', { name: "Change Goblin's initiative" }));
    const input = screen.getByLabelText('Initiative for Goblin');
    expect(input).toHaveFocus();
    await userEvent.clear(input);
    await userEvent.keyboard('47{Enter}');
    expect(props.onInitiative).toHaveBeenCalledWith('a', 47);
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it.each([['Esc', '47{Escape}'], ['blank', '{Backspace}{Enter}'], ['out of range', '9999{Enter}'], ['unchanged', '{Enter}']])(
    '%s sends nothing and restores the number',
    async (_n, keys) => {
      const props = base();
      render(<InitiativeList {...props} />);
      await userEvent.click(screen.getByRole('button', { name: "Change Goblin's initiative" }));
      const input = screen.getByLabelText('Initiative for Goblin');
      if (!keys.startsWith('{Enter}')) await userEvent.clear(input);
      await userEvent.keyboard(keys.replace('{Backspace}', ''));
      expect(props.onInitiative).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: "Change Goblin's initiative" })).toHaveTextContent('5');
    },
  );

  it('Edit rows and unset values are plain; an unset number is a red dash with "not set"', () => {
    render(<InitiativeList {...base({ mode: 'edit', combatants: [mk('a', 'Goblin', 5), mk('b', 'Orc', null)] })} />);
    const r = rows();
    expect(within(r[0]).getByText('5')).toBeVisible();
    expect(within(r[0]).queryByRole('button', { name: /Change/ })).toBeNull();
    expect(within(r[1]).getByText('–')).toBeVisible();
    expect(within(r[1]).getByText('not set')).toHaveClass('sr-only');
  });

  it('an unset manual entry in Run shows the dash as a button that can be set', async () => {
    const props = base({ combatants: [mk('b', 'Trap', null, true)] });
    render(<InitiativeList {...props} />);
    const button = screen.getByRole('button', { name: "Change Trap's initiative" });
    expect(button).toHaveTextContent('–');
    await userEvent.click(button);
    await userEvent.keyboard('9{Enter}');
    expect(props.onInitiative).toHaveBeenCalledWith('b', 9);
  });

  it('renders rows in the given order with their initiative', () => {
    render(<InitiativeList {...base({ combatants: [mk('a', 'Slow', 5), mk('b', 'Fast', 20)] })} />);
    const r = rows();
    expect(within(r[0]).getByRole('button', { name: /Change Slow/ })).toHaveTextContent('5');
    expect(within(r[1]).getByRole('button', { name: /Change Fast/ })).toHaveTextContent('20');
  });

  it('marks the active row with aria-current and the selected row with (viewing) text', () => {
    render(<InitiativeList {...base({ activeId: 'a', selectedId: 'b' })} />);
    const r = rows();
    expect(r[0]).toHaveAttribute('aria-current', 'true');
    expect(r[1]).not.toHaveAttribute('aria-current');
    expect(view(r[0])).toHaveTextContent('Active turn:');
    expect(view(r[1])).toHaveTextContent('(viewing)');
    expect(view(r[0])).not.toHaveTextContent('(viewing)');
  });

  it('the selected row is gold with an ink outline and still shows the active bar', () => {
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
  });

  it("clicking a row's button calls onSelect with its id", async () => {
    const props = base();
    render(<InitiativeList {...props} />);
    await userEvent.click(view(rows()[1]));
    expect(props.onSelect).toHaveBeenCalledWith('b');
  });

  it('only the manual name is italic, without a badge or health bar', () => {
    const { container } = render(<InitiativeList {...base()} />);
    const r = rows();
    expect(r[1]).not.toHaveClass('italic');
    expect(within(r[1]).getByText('Trap')).toHaveClass('italic');
    expect(within(r[1]).queryByText('manual')).not.toBeInTheDocument();
    expect(r[1].querySelector('[data-health-bar]')).toBeNull();
    expect(container.querySelectorAll('[data-health-bar]')).toHaveLength(1);
  });

  it.each([
    [0, 0, 30, 0],
    [2, 1, 30, 50],
    [5, 5, 30, 100],
    [30, 15, 65, 50],
    [55, 0, 100, 0],
    [100, 50, 100, 50],
  ])('sizes the track by maximum %i and the fill by current %i', (max, current, width, fill) => {
    const slot = { ...mk('a', 'Goblin', 5), wounds: { current, max } };
    const { container } = render(<InitiativeList {...base({ combatants: [slot] })} />);
    const bar = container.querySelector('[data-health-bar]')!;
    expect(bar).toHaveStyle({ width: width + '%' });
    expect(bar.firstElementChild).toHaveStyle({ width: fill + '%' });
  });

  it('rows show 5/12 wounds text beside the aria-hidden red bar', () => {
    render(<InitiativeList {...base()} />);
    const r = rows()[0];
    const bar = r.querySelector('[data-health-bar]')!;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.innerHTML).toContain('bg-blood');
    expect(within(r).getByText('5/12')).toBeVisible();
  });

  it('clicking anywhere on a turn row selects it', async () => {
    const props = base();
    render(<InitiativeList {...props} />);
    await userEvent.click(rows()[1]);
    expect(props.onSelect).toHaveBeenCalledWith('b');
    await userEvent.click(within(rows()[0]).getByText('Goblin'));
    expect(props.onSelect).toHaveBeenLastCalledWith('a');
  });

  it('no manual-entry toggle in the turn order; clicking a manual entry opens no add UI', async () => {
    render(<InitiativeList {...base()} />);
    expect(screen.queryByRole('button', { name: /Add entry/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /✎/ })).toBeNull();
    await userEvent.click(rows()[1]);
    expect(screen.queryByLabelText('Entry name')).toBeNull();
  });

  describe('+ Add entry (Edit)', () => {
    const open = async (over: Partial<InitiativeListProps> = {}) => {
      const props = base({ mode: 'edit', ...over });
      const { container } = render(<InitiativeList {...props} />);
      await userEvent.click(screen.getByRole('button', { name: '+ Add entry' }));
      return Object.assign(props, { container });
    };

    it('shows an inline row, focus in Initiative; Enter adds via addManual; Esc cancels', async () => {
      const props = await open();
      expect(screen.getByLabelText('Entry initiative')).toHaveFocus();
      expect(within(screen.getByRole('list', { name: 'Turn order' })).getByLabelText('Entry name')).toBeInTheDocument();
      await userEvent.keyboard('7');
      await userEvent.tab();
      await userEvent.keyboard('Wolves{Enter}');
      expect(props.onAddManual).toHaveBeenCalledWith('Wolves', 7);
      await waitFor(() => expect(screen.queryByLabelText('Entry name')).toBeNull());
      await userEvent.click(screen.getByRole('button', { name: '+ Add entry' }));
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByLabelText('Entry name')).toBeNull();
      expect(props.onAddManual).toHaveBeenCalledTimes(1);
    });

    it('the check and cross buttons add and cancel', async () => {
      const props = await open();
      await userEvent.type(screen.getByLabelText('Entry initiative'), '0');
      await userEvent.type(screen.getByLabelText('Entry name'), 'Trap');
      await userEvent.click(screen.getByRole('button', { name: 'Add entry' }));
      expect(props.onAddManual).toHaveBeenCalledWith('Trap', 0);
      await userEvent.click(screen.getByRole('button', { name: '+ Add entry' }));
      await userEvent.click(screen.getByRole('button', { name: 'Cancel entry' }));
      expect(screen.queryByLabelText('Entry name')).toBeNull();
    });

    it('Enter on Cancel entry cancels: no addManual call, the row closes', async () => {
      const props = await open();
      await userEvent.type(screen.getByLabelText('Entry initiative'), '5');
      await userEvent.type(screen.getByLabelText('Entry name'), 'Wolves');
      screen.getByRole('button', { name: 'Cancel entry' }).focus();
      await userEvent.keyboard('{Enter}');
      expect(props.onAddManual).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Entry name')).toBeNull();
    });

    it('a blank initiative adds with null', async () => {
      const props = await open();
      await userEvent.type(screen.getByLabelText('Entry name'), 'Trap{Enter}');
      expect(props.onAddManual).toHaveBeenCalledWith('Trap', null);
    });

    it('+ Add entry is an .add-box button', async () => {
      render(<InitiativeList {...base({ mode: 'edit' })} />);
      expect(screen.getByRole('button', { name: '+ Add entry' })).toHaveClass('add-box');
    });

    it.each(['x', '-1', '1000', '1.5'])('rejects initiative %j: no call, a message', async (value) => {
      const props = await open();
      await userEvent.type(screen.getByLabelText('Entry initiative'), value);
      await userEvent.type(screen.getByLabelText('Entry name'), 'Wolves{Enter}');
      expect(props.onAddManual).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('whole number from 0 to 999');
      expect(screen.getByLabelText('Entry initiative')).toHaveFocus();
    });

    it('row-click selection still works while the add row is open', async () => {
      const props = await open();
      await userEvent.click(rows()[0]);
      expect(props.onSelect).toHaveBeenCalledWith('a');
      expect(screen.getByLabelText('Entry name')).toBeInTheDocument();
    });

    it('is axe clean with a tooltip on every button', async () => {
      const { container } = await open();
      expect((await axe(container)).violations).toEqual([]);
      expectEveryButtonHasTooltip(container);
    });
  });

  describe('Remove (Edit)', () => {
    it('Edit rows have Remove X which confirms then calls onRemove, and does not select the row', async () => {
      const props = base({ mode: 'edit' });
      render(<InitiativeList {...props} />);
      await userEvent.click(screen.getByRole('button', { name: 'Remove Goblin' }));
      expect(screen.getByText('Remove Goblin?')).toBeInTheDocument();
      expect(props.onRemove).not.toHaveBeenCalled();
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
      expect(props.onRemove).toHaveBeenCalledWith('a');
      expect(props.onSelect).not.toHaveBeenCalled();
    });

    it('Run rows have no Remove button', () => {
      render(<InitiativeList {...base()} />);
      expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    });
  });

  it('heading is Combatants in edit, Turn order in run', () => {
    const { unmount } = render(<InitiativeList {...base({ mode: 'edit' })} />);
    expect(screen.getByRole('heading', { name: 'Combatants' })).toBeInTheDocument();
    unmount();
    render(<InitiativeList {...base({ mode: 'run' })} />);
    expect(screen.getByRole('heading', { name: 'Turn order' })).toBeInTheDocument();
  });

  it('an empty list is only 1rem tall; a filled one keeps the four-row minimum', () => {
    const { unmount } = render(<InitiativeList {...base({ combatants: [] })} />);
    const empty = screen.getByRole('list', { name: 'Turn order' });
    expect(empty).toHaveClass('min-h-4');
    expect(empty.className).not.toMatch(/4\*var/);
    unmount();
    render(<InitiativeList {...base()} />);
    expect(screen.getByRole('list', { name: 'Turn order' }).className).toMatch(/min-h-\[calc\(4\*var/);
  });

  it('+ Add entry exists only in Edit', () => {
    render(<InitiativeList {...base({ mode: 'run' })} />);
    expect(screen.queryByRole('button', { name: '+ Add entry' })).toBeNull();
  });

  it('narrow: a Combatant select lists every entry and selects on change', async () => {
    const props = base({ narrow: true, activeId: 'a' });
    render(<InitiativeList {...props} />);
    expect(screen.queryByRole('list', { name: 'Turn order' })).toBeNull();
    const select = screen.getByRole('combobox', { name: 'Combatant' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['5 Goblin (active turn)', '3 Trap']);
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

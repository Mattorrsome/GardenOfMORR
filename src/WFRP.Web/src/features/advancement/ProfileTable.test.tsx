import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { outlawAdvancement } from './__fixtures__/advancement';
import { ProfileTable } from './ProfileTable';
import { advancementSchema, type AdvancementActionResponse } from './schemas';

const advancement = advancementSchema.parse(outlawAdvancement);

function renderTable(overrides: { blocked?: string | null; pending?: boolean; characteristics?: typeof advancement.characteristics } = {}) {
  const run = vi.fn();
  const utils = render(
    <ProfileTable
      rows={advancement.profile}
      buy={{
        characteristics: overrides.characteristics ?? advancement.characteristics,
        blocked: overrides.blocked ?? null,
        pending: overrides.pending ?? false,
        run,
        xpAvailable: 900,
      }}
    />,
  );
  return { run, ...utils };
}

/** The wide markup (the phone copy is a second table, hidden by CSS jsdom does not apply). */
const main = () => screen.getByRole('table', { name: 'Main' });

describe('ProfileTable', () => {
  it('renders Main and Secondary blocks with four rows; SB shows — in Advance and Taken', () => {
    renderTable();
    const secondary = screen.getByRole('table', { name: 'Secondary' });
    for (const table of [main(), secondary]) {
      const heads = within(table).getAllByRole('rowheader').map((h) => h.textContent);
      expect(heads).toEqual(['Starting', 'Advance', 'Taken', 'Current']);
    }
    const sbColumn = within(secondary).getAllByRole('columnheader').findIndex((h) => h.textContent === 'SB');
    const cell = (row: string) => within(within(secondary).getByRole('rowheader', { name: row }).closest('tr')!).getAllByRole('cell')[sbColumn];
    expect(cell('Advance')).toHaveTextContent('—');
    expect(cell('Taken')).toHaveTextContent('—');
    expect(cell('Current')).toHaveTextContent('3');
    expect(within(main()).getByRole('rowheader', { name: 'Current' }).closest('tr')).toHaveTextContent('46');
  });

  it('+ buys one step and − undoes the latest', async () => {
    const user = userEvent.setup();
    const { run } = renderTable();

    await user.click(within(main()).getByRole('button', { name: 'Buy BS +5%' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'characteristic', key: 'BS' }, expect.any(Function));
    const r = { advancement: { ...advancement, xp: { total: 1000, spent: 200, available: 800 } }, xpCost: 100, requiresGmApproval: false, isSpecialTraining: false } as unknown as AdvancementActionResponse;
    expect(run.mock.lastCall![2](r)).toBe('Bought BS +5%. 800 XP left.');

    await user.click(within(main()).getByRole('button', { name: 'Undo WS +5%' }));
    expect(run).toHaveBeenLastCalledWith('/purchases/0/undo', {}, expect.any(Function));
    expect(run.mock.lastCall![2]({ ...r, xpCost: -100 })).toBe('Undid WS +5%. 100 XP refunded.');
  });

  it('Taken is one line: − value +, in both tables', () => {
    renderTable({ characteristics: [{ key: 'WS', ceiling: 10, taken: 5, cost: 100, canBuy: true, affordable: true, undoIndex: 0, step: 5 }] });
    expect(main()).toHaveClass('table-fixed');
    expect(screen.getByRole('table', { name: 'Secondary' })).toHaveClass('table-fixed');
    const phone = screen.getByRole('table', { name: 'Profile' });
    for (const table of [main(), phone]) {
      const undo = within(table).getByRole('button', { name: 'Undo WS +5%' });
      const buy = within(table).getByRole('button', { name: 'Buy WS +5%' });
      const line = undo.closest('.flex-nowrap')!;
      expect(line).toBe(buy.closest('.flex-nowrap'));
      expect(line.closest('td')!.querySelector('.flex-col')).toBeNull();
      const value = within(line as HTMLElement).getByText('5');
      expect(undo.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(value.compareDocumentPosition(buy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('stepper buttons are bare glyphs', () => {
    renderTable();
    const buy = within(main()).getByRole('button', { name: 'Buy BS +5%' });
    expect(buy).toHaveClass('step-button');
    expect(buy).not.toHaveClass('btn');
    expect(buy).toHaveTextContent('+');
    expect(within(main()).getByRole('button', { name: 'Undo WS +5%' })).toHaveTextContent('−');
  });

  it('a missing − or + keeps its slot', () => {
    renderTable({
      characteristics: [
        { key: 'BS', ceiling: 10, taken: 0, cost: 100, canBuy: true, affordable: true, undoIndex: null, step: 5 },
        { key: 'WS', ceiling: 10, taken: 10, cost: 100, canBuy: false, affordable: true, undoIndex: 1, step: 5 },
      ],
    });
    const slot = (name: string) => within(main()).getByRole('button', { name }).closest('.flex-nowrap')!;
    const first = slot('Buy BS +5%').firstElementChild!;
    expect(first).toHaveAttribute('aria-hidden', 'true');
    expect(first).toHaveClass('invisible');
    const last = slot('Undo WS +5%').lastElementChild!;
    expect(last).toHaveAttribute('aria-hidden', 'true');
    expect(last).toHaveClass('invisible');
  });

  it('marks a characteristic at its ceiling', () => {
    renderTable({ characteristics: [{ key: 'WS', ceiling: 10, taken: 10, cost: 100, canBuy: false, affordable: true, undoIndex: 1, step: 5 }] });
    expect(within(main()).getByText('At the ceiling')).toBeInTheDocument();
    expect(within(main()).queryByRole('button', { name: 'Buy WS +5%' })).toBeNull();
  });

  it('an unaffordable + is aria-disabled with the needs-XP tooltip', async () => {
    const user = userEvent.setup();
    const { run } = renderTable({ characteristics: [{ key: 'BS', ceiling: 10, taken: 0, cost: 1000, canBuy: true, affordable: false, undoIndex: null, step: 5 }] });
    const buy = within(main()).getByRole('button', { name: 'Buy BS +5%' });

    expect(buy).toHaveAttribute('aria-disabled', 'true');
    await user.hover(buy);
    expect(buy).toHaveAccessibleDescription('Needs 1000 XP, 900 available');
    await user.click(buy);
    expect(run).not.toHaveBeenCalled();
  });

  it('blocked disables every button with the note as tooltip', async () => {
    const user = userEvent.setup();
    const { run } = renderTable({ blocked: 'Pick your open Creation choices first.' });
    const buttons = within(main()).getAllByRole('button');

    expect(buttons.length).toBeGreaterThan(1);
    for (const b of buttons) {
      expect(b).toHaveAttribute('aria-disabled', 'true');
      await user.hover(b);
      expect(b).toHaveAccessibleDescription('Pick your open Creation choices first.');
      await user.unhover(b);
    }
    await user.click(buttons[0]);
    expect(run).not.toHaveBeenCalled();
  });

  it('ignores a second click while a purchase is pending', async () => {
    const user = userEvent.setup();
    const { run } = renderTable({ pending: true });
    for (const b of within(main()).getAllByRole('button')) expect(b).toHaveAttribute('aria-disabled', 'true');

    await user.click(within(main()).getByRole('button', { name: 'Buy BS +5%' }));
    expect(run).not.toHaveBeenCalled();
  });

  it('a draft table has no buttons', () => {
    render(<ProfileTable rows={advancement.profile} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('the Starting tooltip names the talent', async () => {
    const user = userEvent.setup();
    renderTable();
    const starting = within(within(main()).getByRole('rowheader', { name: 'Starting' }).closest('tr')!).getByText('35');
    await user.hover(starting);
    expect(starting).toHaveAccessibleDescription('Includes Savvy +5%');
  });

  it('phone table is table-fixed and its abbreviated header keeps the full word', () => {
    renderTable();
    const phone = screen.getByRole('table', { name: 'Profile' });
    expect(phone).toHaveClass('table-fixed');
    expect(within(phone).getByRole('columnheader', { name: 'Characteristic' })).toHaveTextContent('Char.Characteristic');
    expect(within(phone).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Char.Characteristic', 'StartStarting', 'Adv.Advance', 'TakenTaken', 'Curr.Current',
    ]);
    for (const name of ['Starting', 'Advance', 'Taken', 'Current']) {
      expect(within(phone).getByRole('columnheader', { name })).toBeInTheDocument();
    }
  });

  it('phone headers never break mid-word: smaller font, no overflow-wrap anywhere', () => {
    renderTable();
    const phone = screen.getByRole('table', { name: 'Profile' });
    for (const th of within(phone).getAllByRole('columnheader')) {
      expect(th.className).not.toMatch(/overflow-wrap:anywhere/);
      expect(th).toHaveClass('text-[length:var(--fs-micro)]', 'whitespace-nowrap');
      expect(th).not.toHaveClass('text-sm');
    }
  });

  it.each([375, 1280])('axe clean at %ipx', async (width) => {
    const run = vi.fn();
    const { container } = render(
      <div style={{ width }}>
        <ProfileTable rows={advancement.profile} buy={{ characteristics: advancement.characteristics, blocked: null, pending: false, run, xpAvailable: 900 }} />
      </div>,
    );
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

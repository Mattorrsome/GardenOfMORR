import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Tooltip } from '../shared/Tooltip';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { FilteredList, ListDialog, type ListItem } from './ListDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const items: ListItem[] = [
  { kind: 'skill', key: 's-swim', name: 'Swim' },
  { kind: 'talent', key: 't-etiquette', name: 'Etiquette' },
  { kind: 'skill', key: 's-gamble', name: 'Gamble' },
  { kind: 'talent', key: 't-dodge', name: 'Dodge Blow' },
  { kind: 'skill', key: 's-gossip', name: 'Gossip' },
];
const kinds = [
  { kind: 'skill', label: 'Skills' },
  { kind: 'talent', label: 'Talents' },
];

function setup() {
  const children = vi.fn(() => <FilteredList searchLabel="Search skills and talents" kinds={kinds} items={items} row={() => null} />);
  const view = render(
    <ListDialog trigger="Special Training…" tooltip="Pick one" title="Special Training">
      {children}
    </ListDialog>,
  );
  return { children, ...view };
}
const names = (list: HTMLElement) => within(list).getAllByRole('listitem').map((li) => li.textContent);

describe('ListDialog', () => {
  it('the trigger opens a modal and nothing is mounted before', async () => {
    const user = userEvent.setup();
    const { children } = setup();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(children).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    expect(screen.getByRole('dialog', { name: 'Special Training' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search skills and talents' })).toHaveFocus();
  });

  it('shows every item at once, A–Z under a heading per kind', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    expect(screen.getByRole('heading', { name: 'Skills (3)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Talents (2)' })).toBeInTheDocument();
    expect(names(screen.getByRole('list', { name: 'Skills' }))).toEqual(['Gamble', 'Gossip', 'Swim']);
    expect(screen.getByText('5 matches')).toBeInTheDocument();
  });

  it('search and pills filter together', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    await user.type(screen.getByRole('searchbox'), 'g');
    expect(screen.getByText('3 matches')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Talents' }));
    expect(screen.getByRole('radio', { name: 'Talents' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('1 match')).toBeInTheDocument();
    expect(names(screen.getByRole('list', { name: 'Talents' }))).toEqual(['Dodge Blow']);
    expect(screen.queryByRole('list', { name: 'Skills' })).toBeNull();
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Nothing matches.')).toBeInTheDocument();
  });

  it('count is a polite live region', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    expect(screen.getByText('5 matches')).toHaveAttribute('aria-live', 'polite');
  });

  // jsdom has no native Escape handling: the test calls dialog.close(), which is what Escape does.
  it('Close and Escape return focus to the trigger; reopening starts clean', async () => {
    const user = userEvent.setup();
    setup();
    const trigger = screen.getByRole('button', { name: 'Special Training…' });
    await user.click(trigger);
    await user.click(screen.getAllByRole('button', { name: 'Close' })[1]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.type(screen.getByRole('searchbox'), 'sw');
    await user.click(screen.getByRole('radio', { name: 'Skills' }));
    document.querySelector('dialog')!.close();
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
  });

  it('each row is a flex line with the name taking the slack', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    const li = within(screen.getByRole('list', { name: 'Skills' })).getAllByRole('listitem')[0];
    expect(li).toHaveClass('flex', 'items-center', 'gap-2', 'border-b', 'border-table-rule', 'py-1');
    expect(li.firstElementChild).toHaveClass('flex-1');
  });

  it('list scrolls inside the dialog', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    const wrapper = screen.getByRole('list', { name: 'Skills' }).closest('div')!;
    expect(wrapper).toHaveClass('flex-1', 'min-h-0', 'overflow-y-auto');
    expect(wrapper).not.toHaveClass('max-h-[55vh]');
    expect(screen.getByRole('dialog')).toHaveClass('max-h-[90vh]');
    expect(screen.getByRole('heading', { name: 'Skills (3)' })).toHaveClass('sticky', 'top-0');
  });

  it('closes on a backdrop press and release, not on a drag out', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    const dialog = screen.getByRole('dialog');
    dialog.getBoundingClientRect = () => ({ left: 10, right: 20, top: 10, bottom: 20 }) as DOMRect;
    const fire = (type: string, target: Element, x: number) =>
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: x }));
    await act(async () => {
      fire('mousedown', screen.getByRole('searchbox'), 15);
      fire('click', dialog, 0);
    });
    expect(screen.queryByRole('dialog')).not.toBeNull();
    await act(async () => {
      fire('mousedown', dialog, 0);
      fire('click', dialog, 0);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has a corner Close; ownFooter hides the built-in Close', async () => {
    const user = userEvent.setup();
    render(
      <ListDialog trigger="Open" tooltip="t" title="T" ownFooter>
        {() => <p>body</p>}
      </ListDialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('corner-close');
  });

  it('clicking a row buys it like its button; a row with no button does nothing; the button does not double fire', async () => {
    const user = userEvent.setup();
    const buy = vi.fn();
    render(
      <ListDialog trigger="Open" tooltip="t" title="T">
        {() => (
          <FilteredList searchLabel="s" kinds={kinds} items={items} row={(i) => (i.name === 'Swim'
            ? <Tooltip text="Buy"><button type="button" onClick={() => buy(i.name)}>Buy</button></Tooltip> : null)} />
        )}
      </ListDialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByText('Swim'));
    expect(buy).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Buy' }));
    expect(buy).toHaveBeenCalledTimes(2);
    await user.click(screen.getByText('Gossip'));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Swim').closest('li')).toHaveClass('has-[button]:cursor-pointer');
    expect(screen.getByText('Swim').closest('li')).not.toHaveAttribute('role');
  });

  it('axe clean and every button has a tooltip', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(screen.getByRole('button', { name: 'Special Training…' }));
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

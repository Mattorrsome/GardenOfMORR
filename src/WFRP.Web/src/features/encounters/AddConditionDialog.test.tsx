import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { AddConditionDialog } from './AddConditionDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const setup = (conditions: string[] = []) => {
  const onAdd = vi.fn();
  const view = render(<AddConditionDialog label="Bandit A" conditions={conditions} onAdd={onAdd} />);
  return { onAdd, view };
};
const open = () => userEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
const dialog = () => document.querySelector('dialog') as HTMLDialogElement;

describe('AddConditionDialog', () => {
  it('Add sits left of Cancel and the dialog scrolls below lg', async () => {
    setup();
    await open();
    const [primary, cancel] = screen.getAllByRole('button').filter((b) => ['Add', 'Cancel'].includes(b.textContent ?? ''));
    expect(primary).toHaveClass('btn-primary');
    expect(cancel).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(primary!.compareDocumentPosition(cancel!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dialog()).toHaveClass('dialog-frame');
  });


  it('Add adds the trimmed text and closes', async () => {
    const { onAdd } = setup();
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), '  Stunned ');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith('Stunned');
    expect(dialog()).not.toHaveAttribute('open');
  });

  it('Enter adds', async () => {
    const { onAdd } = setup();
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), 'Prone{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Prone');
  });

  it('a case-insensitive duplicate is ignored but the dialog still closes', async () => {
    const { onAdd } = setup(['Prone']);
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), 'prone{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    expect(dialog()).not.toHaveAttribute('open');
  });

  it('empty does nothing and stays open', async () => {
    const { onAdd } = setup();
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), '   {Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).not.toHaveBeenCalled();
    expect(dialog()).toHaveAttribute('open');
  });

  it('Cancel and the corner close dismiss without adding; the text resets on reopen', async () => {
    const { onAdd } = setup();
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), 'Half');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(dialog()).not.toHaveAttribute('open');
    await open();
    expect(screen.getByRole('textbox', { name: 'Condition' })).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(dialog()).not.toHaveAttribute('open');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { view } = setup();
    await open();
    expect((await axe(view.container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(view.container);
  });
});

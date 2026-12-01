import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ConfirmDialog } from './ConfirmDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function setup() {
  const onConfirm = vi.fn();
  const view = render(
    <ConfirmDialog
      trigger={(open) => (
        <button type="button" onClick={open}>
          Remove it
        </button>
      )}
      title="Remove it?"
      confirmLabel="Remove"
      confirmTooltip="Remove it for good"
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm, view };
}

describe('ConfirmDialog', () => {
  it('confirm calls onConfirm once and closes', async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove it?' })).getByRole('button', { name: 'Remove' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Cancel closes without confirming and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove it' })).toHaveFocus();
  });

  it('Escape closes without confirming', async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    // jsdom has no native cancel-on-Escape; fire the close event the browser would.
    screen.getByRole('dialog').dispatchEvent(new Event('close'));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Remove it' })).toHaveFocus();
  });

  it('is axe clean open', async () => {
    const user = userEvent.setup();
    const { view } = setup();
    await user.click(screen.getByRole('button', { name: 'Remove it' }));
    expect((await axe(view.container)).violations).toEqual([]);
  });
});

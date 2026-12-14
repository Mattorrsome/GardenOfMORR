import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EndCombatDialog } from './EndCombatDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const TITLE = 'End combat?';
const setup = (onConfirm: () => Promise<unknown>) => {
  render(
    <EndCombatDialog
      onConfirm={onConfirm}
      trigger={(open) => (
        <button type="button" onClick={open}>
          End combat
        </button>
      )}
    />,
  );
  return userEvent.setup();
};

function Harness({ onConfirm }: { onConfirm: () => Promise<unknown> }) {
  const [over, setOver] = useState(false);
  return (
    <>
      <h1 tabIndex={-1}>Fallback</h1>
      <EndCombatDialog
        onConfirm={() => onConfirm().then(() => setOver(true))}
        fallbackFocus={() => document.querySelector<HTMLElement>('h1')}
        trigger={(open) => (
          <button type="button" disabled={over} onClick={open}>
            End combat
          </button>
        )}
      />
    </>
  );
}

describe('EndCombatDialog', () => {
  it('only End combat? is a heading, with the body text', async () => {
    const user = setup(() => Promise.resolve());
    await user.click(screen.getByRole('button', { name: 'End combat' }));
    const dialog = screen.getByRole('dialog', { name: TITLE });
    expect(within(dialog).getAllByRole('heading')).toHaveLength(1);
    expect(within(dialog).getByText('Wounds, initiative and conditions reset for everyone. The log and notes stay.')).toBeInTheDocument();
  });

  it('focus falls back when the opener is disabled once combat ends', async () => {
    render(<Harness onConfirm={() => Promise.resolve()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'End combat' }));
    await user.click(within(screen.getByRole('dialog', { name: TITLE })).getByRole('button', { name: 'End combat' }));
    await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Fallback' })).toHaveFocus());
  });

  it('confirms with the exact text; confirm calls onConfirm and closes; Cancel does nothing', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const user = setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'End combat' }));
    const dialog = screen.getByRole('dialog', { name: TITLE });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'End combat' }));
    await user.click(within(screen.getByRole('dialog', { name: TITLE })).getByRole('button', { name: 'End combat' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a refusal shows inline and keeps the dialog open', async () => {
    const user = setup(() => Promise.reject(new Error('Combat is not running.')));
    await user.click(screen.getByRole('button', { name: 'End combat' }));
    const dialog = screen.getByRole('dialog', { name: TITLE });
    await user.click(within(dialog).getByRole('button', { name: 'End combat' }));
    expect(await within(dialog).findByText('Combat is not running.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument();
  });
});

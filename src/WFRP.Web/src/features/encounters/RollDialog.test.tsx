import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RollDialog } from './RollDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function setup(onSubmit: () => Promise<string> | string = () => Promise.resolve('r1')) {
  const submit = vi.fn(onSubmit);
  const onClose = vi.fn();
  render(
    <RollDialog
      heading="Test"
      rollTooltip="Roll it"
      onSubmit={submit}
      onClose={onClose}
      renderResult={(v, actions) => (
        <div>
          <p>{v}</p>
          <button type="button" className="btn" onClick={() => actions.reroll(() => Promise.resolve('r2'))}>Again</button>
        </div>
      )}
    >
      <p>options</p>
    </RollDialog>,
  );
  return { submit, onClose, dialog: screen.getByRole('dialog', { hidden: true }) };
}

  it('scrolls below lg so the footer stays reachable', () => {
    expect(setup().dialog).toHaveClass('dialog-frame');
  });

describe('RollDialog', () => {
  it('stays open after a successful roll and shows the result', async () => {
    const { dialog, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await tick(500);
    expect(screen.getByText('r1')).toBeInTheDocument();
    expect(dialog).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Roll again' })).toBeInTheDocument();
  });

  it('shows the spinner for at least 500 ms', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await tick(499);
    expect(screen.getByText('Rolling…').closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByText('r1')).not.toBeInTheDocument();
    await tick(1);
    expect(screen.getByText('r1')).toBeInTheDocument();
  });

  it('a second click while pending sends once', async () => {
    const { submit } = setup();
    const roll = screen.getByRole('button', { name: 'Roll' });
    fireEvent.click(roll);
    fireEvent.click(roll);
    expect(submit).toHaveBeenCalledTimes(1);
    await tick(500);
  });

  it('a refusal shows its message and keeps the previous result', async () => {
    let n = 0;
    setup(() => (n++ === 0 ? Promise.resolve('r1') : Promise.reject(new Error('No'))));
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await tick(500);
    fireEvent.click(screen.getByRole('button', { name: 'Roll again' }));
    await tick(500);
    expect(screen.getByText('No')).toBeInTheDocument();
    expect(screen.getByText('r1')).toBeInTheDocument();
  });

  it('a string from onSubmit is a local warning, nothing sent', async () => {
    const { dialog } = setup(() => 'Pick a location.');
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(screen.getByText('Pick a location.')).toBeInTheDocument();
    expect(screen.queryByText('Rolling…')).not.toBeInTheDocument();
    expect(dialog).toHaveAttribute('open');
  });

  it('reroll action replaces the shown result', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await tick(500);
    fireEvent.click(screen.getByRole('button', { name: 'Again' }));
    await tick(500);
    expect(screen.getByText('r2')).toBeInTheDocument();
    expect(screen.queryByText('r1')).not.toBeInTheDocument();
  });

  it.each(['corner', 'Cancel'])('closes on %s, calls onClose and refocuses the opener', async (which) => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: which === 'corner' ? 'Close' : 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('closes on a backdrop press and release', async () => {
    const { dialog, onClose } = setup();
    dialog.getBoundingClientRect = () => ({ left: 10, right: 20, top: 10, bottom: 20 }) as DOMRect;
    await act(async () => {
      dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }));
      dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    });
    expect(onClose).toHaveBeenCalled();
  });
});

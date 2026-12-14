import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { InitiativeDialog } from './InitiativeDialog';
import type { Combatant } from './schemas';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const hans = { id: 'c1', label: 'Hans' } as Combatant;

describe('InitiativeDialog', () => {
  it('a successful submit does not reopen the dialog when the close event arrives late', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const close = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
      setTimeout(() => this.dispatchEvent(new Event('close')), 0);
    };
    try {
      render(<InitiativeDialog combatants={[hans]} onSubmit={() => Promise.resolve()} onClose={vi.fn()} />);
      await userEvent.type(screen.getByLabelText('Initiative for Hans'), '30');
      await userEvent.click(screen.getByRole('button', { name: 'Set and run' }));
      await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
      expect(showModal).toHaveBeenCalledTimes(1);
    } finally {
      HTMLDialogElement.prototype.close = close;
      showModal.mockRestore();
    }
  });

  it('primary sits left of Cancel and the dialog scrolls below lg', () => {
    render(<InitiativeDialog combatants={[hans]} onSubmit={() => Promise.resolve()} onClose={vi.fn()} />);
    const [primary, cancel] = screen.getAllByRole('button').filter((b) => ['Set and run', 'Cancel'].includes(b.textContent ?? ''));
    expect(primary).toHaveClass('btn-primary');
    expect(cancel).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect(primary!.compareDocumentPosition(cancel!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('dialog')).toHaveClass('dialog-frame');
  });

  it('uses the given submit label', () => {
    render(<InitiativeDialog combatants={[hans]} submitLabel="Set and start" onSubmit={() => Promise.resolve()} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Set and start' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set and run' })).not.toBeInTheDocument();
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { BackButton, BuilderBar } from './BuilderBar';

beforeAll(() => {
  // jsdom may lack the modal API.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

describe('BackButton', () => {
  it('Back leaves straight away when nothing is unsaved', async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<BackButton label="Back to Characters" onBack={onBack} />);

    await user.click(screen.getByRole('button', { name: 'Back to Characters' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Back asks first when there are unsaved changes', async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<BackButton label="Back to Characters" onBack={onBack} dirty />);

    await user.click(screen.getByRole('button', { name: 'Back to Characters' }));
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(onBack).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
  });

  it('Discard leaves', async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<BackButton label="Back to Characters" onBack={onBack} dirty />);

    await user.click(screen.getByRole('button', { name: 'Back to Characters' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('Escape on the dialog keeps the user on the page', async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<BackButton label="Back to Characters" onBack={onBack} dirty />);
    const back = screen.getByRole('button', { name: 'Back to Characters' });

    await user.click(back);
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;
    // What a browser does on Escape: a cancel event, then the dialog closes.
    fireEvent(dialog, new Event('cancel'));
    dialog.close();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
    expect(back).toHaveFocus();
  });
});

describe('BuilderBar', () => {
  it('groups Back, its controls and its actions, and is axe-clean with the dialog open', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <BuilderBar back={<BackButton label="Back to NPCs" onBack={() => {}} dirty />} actions={<button type="button">Save</button>}>
        <label>
          Name <input />
        </label>
      </BuilderBar>,
    );

    const bar = screen.getByRole('group', { name: 'Page actions' });
    expect(within(bar).getByRole('button', { name: 'Back to NPCs' })).toHaveClass('icon-button');
    expect(within(bar).getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Save' })).toBeInTheDocument();
    // Back, then the page's own controls, then its actions.
    const order = [screen.getByRole('button', { name: 'Back to NPCs' }), screen.getByRole('textbox', { name: 'Name' }), screen.getByRole('button', { name: 'Save' })];
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    expectEveryButtonHasTooltip(screen.getByRole('dialog'));
    expect((await axe(container)).violations).toEqual([]);
  });

  it('pads both ends so Back and Save sit off the edge', () => {
    render(
      <BuilderBar back={<span />} actions={<span />}>
        x
      </BuilderBar>,
    );
    expect(screen.getByRole('group', { name: 'Page actions' })).toHaveClass('px-3');
  });

  it('below sm the actions wrap to their own full-width row, Save last', () => {
    render(
      <BuilderBar back={<button type="button">Back</button>} actions={<><button type="button">Preview</button><button type="button">Export</button><button type="button">Save</button></>}>
        <label>
          Name <input />
        </label>
      </BuilderBar>,
    );
    const bar = screen.getByRole('group', { name: 'Page actions' });
    const save = within(bar).getByRole('button', { name: 'Save' });
    expect(save.parentElement).toHaveClass('w-full', 'justify-end', 'sm:w-auto');
    expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Back', 'Preview', 'Export', 'Save']);
  });
});

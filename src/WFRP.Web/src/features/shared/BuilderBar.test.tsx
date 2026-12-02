import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BackButton, BuilderBar } from './BuilderBar';

describe('BackButton', () => {
  it('Back leaves straight away when nothing is unsaved', async () => {
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<BackButton label="Back to Characters" onBack={onBack} />);

    await user.click(screen.getByRole('button', { name: 'Back to Characters' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('BuilderBar', () => {
  it('groups Back, its controls and its actions', () => {
    render(
      <BuilderBar back={<BackButton label="Back to NPCs" onBack={() => {}} />} actions={<button type="button">Save</button>}>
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

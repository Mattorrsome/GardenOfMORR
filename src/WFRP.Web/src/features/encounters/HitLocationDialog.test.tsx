import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { HitLocationDialog, rollRange } from './HitLocationDialog';
import type { HitLocationRow } from './schemas';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const biped: HitLocationRow[] = [
  { rollMin: 1, rollMax: 15, location: 'Head', armourPoints: 0, soak: 3 },
  { rollMin: 16, rollMax: 35, location: 'Right Arm', armourPoints: 0, soak: 3 },
  { rollMin: 36, rollMax: 55, location: 'Left Arm', armourPoints: 0, soak: 3 },
  { rollMin: 56, rollMax: 80, location: 'Body', armourPoints: 1, soak: 4 },
  { rollMin: 81, rollMax: 90, location: 'Right Leg', armourPoints: 0, soak: 3 },
  { rollMin: 91, rollMax: 100, location: 'Left Leg', armourPoints: 0, soak: 3 },
];

function setup() {
  return render(
    <HitLocationDialog
      rows={biped}
      trigger={(open) => (
        <button type="button" onClick={open}>
          Hit locations
        </button>
      )}
    />,
  );
}

describe('rollRange', () => {
  it('pads to two digits and writes 100 as 00', () => {
    expect(rollRange(1, 15)).toBe('01–15');
    expect(rollRange(91, 100)).toBe('91–00');
    expect(rollRange(100, 100)).toBe('00');
  });
});

describe('HitLocationDialog', () => {
  it('lists every row with its roll range, location and AP', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Hit locations' }));
    const dialog = screen.getByRole('dialog', { name: 'Hit locations' });
    expect(within(dialog).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Roll', 'Location', 'AP']);
    const rows = within(dialog).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(within(rows[3]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['56–80', 'Body', '1']);
    expect(within(rows[5]).getAllByRole('cell')[0]).toHaveTextContent('91–00');
  });

  it('heading text is exactly "Hit locations"', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Hit locations' }));
    expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveTextContent(/^Hit locations$/);
  });

  it('close returns focus to the trigger', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Hit locations' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hit locations' })).toHaveFocus();
  });

  it('gives the Close button a tooltip', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Hit locations' }));
    await user.hover(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Close this dialog');
  });

  it('is axe clean when open', async () => {
    const user = userEvent.setup();
    const view = setup();
    await user.click(screen.getByRole('button', { name: 'Hit locations' }));
    expect((await axe(view.container)).violations).toEqual([]);
  });
});

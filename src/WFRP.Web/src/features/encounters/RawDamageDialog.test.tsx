import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
 import { RawDamageDialog } from './RawDamageDialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const combatant = { id: 'c1', label: 'Bandit A' } as never;

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Roll damage' }));
  await user.type(screen.getByLabelText('Raw damage'), '5');
  await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
  await user.click(screen.getByRole('button', { name: 'Apply damage' }));
}

describe('RawDamageDialog', () => {
  it('heading is exactly Add Damage', async () => {
    const user = userEvent.setup();
    render(<RawDamageDialog combatant={combatant} locations={[{ location: 'Body', armourPoints: 1, soak: 5 }]} toughnessBonus={4} onApply={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveTextContent(/^Add Damage$/);
  });

  it('opens a modal labelled "Roll damage" from an icon button; Escape-close returns focus', async () => {
    const user = userEvent.setup();
    render(<RawDamageDialog combatant={combatant} locations={[{ location: 'Body', armourPoints: 1, soak: 5 }]} toughnessBonus={4} onApply={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Roll damage' });
    expect(trigger).toHaveClass('icon-button');
    await user.click(trigger);
    screen.getByRole('dialog', { name: 'Add Damage' }).dispatchEvent(new Event('close'));
    expect(trigger).toHaveFocus();
  });

  it('closes on a successful apply', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(async (): Promise<string | null> => null);
    render(<RawDamageDialog combatant={combatant} locations={[{ location: 'Body', armourPoints: 1, soak: 5 }]} toughnessBonus={4} onApply={onApply} />);
    await fill(user);
    expect(onApply).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a refusal keeps it open with the message', async () => {
    const user = userEvent.setup();
    render(<RawDamageDialog combatant={combatant} locations={[{ location: 'Body', armourPoints: 1, soak: 5 }]} toughnessBonus={4} onApply={async () => 'Nope.'} />);
    await fill(user);
    expect(await screen.findByText('Nope.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Add Damage' })).toBeInTheDocument();
  });

  it('is axe clean when open', async () => {
    const user = userEvent.setup();
    const view = render(<RawDamageDialog combatant={combatant} locations={[{ location: 'Body', armourPoints: 1, soak: 5 }]} toughnessBonus={4} onApply={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    expect((await axe(view.container)).violations).toEqual([]);
  });
});

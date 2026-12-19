import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { RawDamageForm } from './RawDamageForm';

const locations = ['Head', 'Right Arm', 'Left Arm', 'Body', 'Right Leg', 'Left Leg'].map((location, i) => ({ location, armourPoints: i, soak: 4 + i }));
const combatant = { id: 'c1', label: 'Bandit A' } as never;

function setup(onApply = vi.fn(async (): Promise<string | null> => null)) {
  const view = render(<RawDamageForm combatant={combatant} locations={locations} toughnessBonus={4} onApply={onApply} onCancel={vi.fn()} />);
  return { onApply, view, user: userEvent.setup() };
}

describe('RawDamageForm', () => {
  it("location options show armour: 'Right Arm 1'", () => {
    setup();
    expect(screen.getByRole('option', { name: 'Right Arm 1' })).toHaveValue('Right Arm');
  });

  it('Apply and Cancel share one footer row', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Apply damage' }).parentElement!.parentElement).toBe(screen.getByRole('button', { name: 'Cancel' }).parentElement!.parentElement);
  });

  it('is labelled "Apply raw damage to {label}"', () => {
    setup();
    expect(screen.getByRole('form', { name: 'Apply raw damage to Bandit A' })).toBeInTheDocument();
  });

  it.each(['', '-1', '2.5', 'abc'])('amount %j warns, focuses the amount and sends nothing', async (amount) => {
    const { user, onApply } = setup();
    if (amount) await user.type(screen.getByLabelText('Raw damage'), amount);
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('Enter raw damage as a whole number, 0 or more.')).toBeInTheDocument();
    expect(screen.getByLabelText('Raw damage')).toHaveFocus();
  });

  it('amount 0 is valid and is sent', async () => {
    const { user, onApply } = setup();
    await user.type(screen.getByLabelText('Raw damage'), '0');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("lists a placeholder then the combatant's own locations", () => {
    setup();
    expect(within(screen.getByLabelText('Hit location')).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Pick a location…', ...locations.map((l) => `${l.location} ${l.armourPoints}`),
    ]);
  });

  it('warns and focuses the select instead of submitting with no location', async () => {
    const { user, onApply } = setup();
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('Pick a hit location, or tick Ignore armour.')).toBeInTheDocument();
    expect(screen.getByLabelText('Hit location')).toHaveFocus();
  });

  it('posts the chosen location', async () => {
    const { user, onApply } = setup();
    await user.type(screen.getByLabelText('Raw damage'), '11');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Left Leg');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).toHaveBeenCalledWith({ combatantId: 'c1', amount: 11, location: 'Left Leg', unarmed: false, ignoreArmour: false });
  });

  it('Ignore armour disables the select and sends no location', async () => {
    const { user, onApply } = setup();
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.click(screen.getByLabelText('Ignore armour'));
    expect(screen.getByLabelText('Hit location')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).toHaveBeenCalledWith({ combatantId: 'c1', amount: 7, location: null, unarmed: false, ignoreArmour: true });
  });

  it('a refusal shows the server message; a later success clears it', async () => {
    const onApply = vi.fn(async (): Promise<string | null> => 'Not a hit location.').mockResolvedValueOnce('Not a hit location.').mockResolvedValue(null);
    const { user } = setup(onApply);
    const form = screen.getByRole('form');
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(await within(form).findByText('Not a hit location.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    await vi.waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent(/^$/));
  });

  it('a second submit while the first is pending sends nothing', async () => {
    let resolve!: (v: string | null) => void;
    const onApply = vi.fn(() => new Promise<string | null>((r) => (resolve = r)));
    const { user } = setup(onApply);
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    resolve(null);
    await vi.waitFor(() => expect(screen.getByLabelText('Raw damage')).toHaveValue(''));
    await user.type(screen.getByLabelText('Raw damage'), '3');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    expect(onApply).toHaveBeenCalledTimes(2);
  });

  it('controls use the shared control height', () => {
    setup();
    expect(screen.getByLabelText('Raw damage')).toHaveClass('control-h');
    expect(screen.getByLabelText('Hit location')).toHaveClass('control-h');
    expect(screen.getByRole('checkbox', { name: 'Ignore armour' }).closest('label')).toHaveClass('control-h');
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { view } = setup();
    expect((await axe(view.container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(view.container);
  });
});

describe('RawDamageForm soak line', () => {
  it('shows TB, armour and soak for the picked location', async () => {
    const { user } = setup();
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Right Arm');
    expect(screen.getByText('TB 4 · Armour 1 · Soak 5')).toBeInTheDocument();
  });

  it('Ignore armour shows TB alone as the soak', async () => {
    const { user } = setup();
    await user.click(screen.getByLabelText('Ignore armour'));
    expect(screen.getByText('TB 4 · Armour 0 · Soak 4')).toBeInTheDocument();
  });

  it('no location and not ignoring shows TB only', () => {
    setup();
    expect(screen.getByText('TB 4')).toBeInTheDocument();
  });

  it('hides the line when TB is unknown', () => {
    render(<RawDamageForm combatant={combatant} locations={locations} toughnessBonus={null} onApply={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByText(/TB \d/)).not.toBeInTheDocument();
  });
});

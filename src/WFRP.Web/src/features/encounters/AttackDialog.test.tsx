import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '../../lib/api-client';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { AttackDialog, type AttackTarget } from './AttackDialog';
import type { RollOutcome, RolledOutcome, WeaponPick } from './rolls';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const attackBase = { weapon: { name: 'Bow' }, characteristic: 'BS', target: 32, attackRoll: 12, degrees: 2, autoHit: false, modifier: 0 };
const hitOutcome = {
  kind: 'attack',
  result: { ...attackBase, hit: true, hitResult: { damageBeforeReduction: 7, location: 'Right Arm', unarmed: false, calledShot: false, targetToughnessBonus: 3, effectiveArmourPoints: 0, damageAfterReduction: 4 } },
} as unknown as RollOutcome;
const missOutcome = { kind: 'attack', result: { ...attackBase, attackRoll: 80, hit: false, hitResult: null } } as unknown as RollOutcome;
const attackChoice = { kind: 'attack', attackerId: 'c1', weaponSlug: 'hand-weapon', targetId: 'c2', aim: false, charge: false, calledShot: false, calledLocation: null } as const;
const hit: RolledOutcome = { choice: attackChoice, outcome: hitOutcome, text: 'Bandit A attacks Bandit B: hit.' };
const miss: RolledOutcome = { choice: attackChoice, outcome: missOutcome, text: 'Bandit A attacks Bandit B: miss.' };
const handWeapon: WeaponPick = { weaponSlug: 'hand-weapon', name: 'Hand Weapon', melee: true };
const bow: WeaponPick = { weaponSlug: 'bow', name: 'Bow', melee: false };
const targets: AttackTarget[] = [
  { id: 'c2', label: 'Bandit B', locations: ['Head', 'Body'] },
  { id: 'c3', label: 'Beast', locations: ['Head', 'Body', 'Tail'] },
];

function setup(over: { weapon?: WeaponPick; targets?: AttackTarget[]; initialTargetId?: string | null; onRoll?: (c: unknown) => Promise<RolledOutcome>; onApply?: (r: RolledOutcome) => Promise<string | null> } = {}) {
  const onRoll = vi.fn(over.onRoll ?? (() => Promise.resolve(hit)));
  const onApply = vi.fn(over.onApply ?? (() => Promise.resolve(null)));
  const onClose = vi.fn();
  const view = render(
    <AttackDialog
      label="Bandit A"
      weapon={over.weapon ?? handWeapon}
      targets={over.targets ?? targets}
      initialTargetId={over.initialTargetId === undefined ? 'c2' : over.initialTargetId}
      onRoll={onRoll}
      onApply={onApply}
      fortuneFor={() => null}
      onClose={onClose}
    />,
  );
  return { onRoll, onApply, onClose, ...view };
}

const none = { targetId: 'c2', aim: false, charge: false, calledShot: false, calledLocation: null };

describe('AttackDialog', () => {
  it('heading and target options', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Bandit A attacks with Hand Weapon' })).toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Target' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['No target', 'Bandit B', 'Beast']);
    expect(select).toHaveValue('c2');
  });

  it('Roll has focus; Enter rolls with no options', async () => {
    const { onRoll } = setup();
    expect(screen.getByRole('button', { name: 'Roll' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onRoll).toHaveBeenCalledWith(none);
  });

  it('Aim and Charge are mutually exclusive', async () => {
    setup();
    const aim = screen.getByRole('checkbox', { name: 'Aim +10' });
    const charge = screen.getByRole('checkbox', { name: 'Charge +10' });
    await userEvent.click(aim);
    expect(aim).toBeChecked();
    await userEvent.click(charge);
    expect(charge).toBeChecked();
    expect(aim).not.toBeChecked();
    await userEvent.click(aim);
    expect(aim).toBeChecked();
    expect(charge).not.toBeChecked();
  });

  it('Charge is disabled for a missile weapon and says why', () => {
    setup({ weapon: bow });
    const charge = screen.getByRole('checkbox', { name: 'Charge +10' });
    expect(charge).toBeDisabled();
    expect(charge).toHaveAccessibleDescription('Melee weapons only.');
  });

  it('called shot sends the chosen location and combines with Aim', async () => {
    const { onRoll } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Aim +10' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Called shot −20' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Called location' }), 'Head');
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(onRoll).toHaveBeenCalledWith({ ...none, aim: true, calledShot: true, calledLocation: 'Head' });
  });

  it('a called shot with no location warns and sends nothing', async () => {
    const { onRoll } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Called shot −20' }));
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(onRoll).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Pick a location for the called shot\./)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Called location' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Roll' })).toBeEnabled();
  });

  it('a target that drops out while open sends No target and no called shot', async () => {
    const { onRoll, onApply, rerender, onClose } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Called shot −20' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Called location' }), 'Head');
    rerender(<AttackDialog label="Bandit A" weapon={handWeapon} targets={[targets[1]!]} initialTargetId="c2" onRoll={onRoll} onApply={onApply} fortuneFor={() => null} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(onRoll).toHaveBeenCalledWith({ ...none, targetId: null, calledShot: false, calledLocation: null });
  });

  it('changing the target resets the called location', async () => {
    setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Called shot −20' }));
    const loc = screen.getByRole('combobox', { name: 'Called location' });
    await userEvent.selectOptions(loc, 'Head');
    expect(loc).toHaveValue('Head');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c3');
    const after = screen.getByRole('combobox', { name: 'Called location' });
    expect(after).toHaveValue('');
    expect(within(after).getAllByRole('option').map((o) => o.textContent)).toEqual(['Pick a location…', 'Head', 'Body', 'Tail']);
  });

  it('No target rolls with targetId null', async () => {
    const { onRoll } = setup();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Target' }), '');
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(onRoll).toHaveBeenCalledWith({ ...none, targetId: null });
  });

  it('No target disables Called shot and says why', async () => {
    setup();
    const called = screen.getByRole('checkbox', { name: 'Called shot −20' });
    expect(called).toBeEnabled();
    await userEvent.click(called);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Called location' }), 'Head');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Target' }), '');
    expect(called).not.toBeChecked();
    expect(called).toBeDisabled();
    expect(called).toHaveAccessibleDescription('Pick a target to call a shot.');
    expect(screen.queryByRole('combobox', { name: 'Called location' })).not.toBeInTheDocument();
  });

  it('an empty target list still offers No target, selected', () => {
    setup({ targets: [], initialTargetId: null });
    const select = screen.getByRole('combobox', { name: 'Target' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['No target']);
    expect(select).toHaveValue('');
  });

  it('a refusal shows the rule text and keeps the dialog open', async () => {
    const { onClose } = setup({ onRoll: () => Promise.reject(new ApiError(400, 'out-of-reach', 'The target is out of reach.')) });
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText(/The target is out of reach\./)).toBeInTheDocument();
    expect(dialog).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Roll is disabled while the request is pending', async () => {
    let resolve!: () => void;
    const { onRoll } = setup({ onRoll: () => new Promise<RolledOutcome>((r) => (resolve = () => r(hit))) });
    const roll = screen.getByRole('button', { name: 'Roll' });
    await userEvent.click(roll);
    expect(roll).toBeDisabled();
    await userEvent.click(roll);
    expect(onRoll).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });

  it('a hit shows Apply N damage to Target inside the dialog and the dialog stays open', async () => {
    const { onApply, onClose } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    const apply = await screen.findByRole('button', { name: 'Apply 4 damage to Bandit B' });
    expect(screen.getByRole('dialog')).toHaveAttribute('open');
    await userEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith(hit);
    expect(await screen.findByText('Damage applied.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Roll again replacing a hit with a miss removes Apply', async () => {
    let n = 0;
    setup({ onRoll: () => Promise.resolve(n++ === 0 ? hit : miss) });
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await screen.findByRole('button', { name: 'Apply 4 damage to Bandit B' });
    await userEvent.click(screen.getByRole('button', { name: 'Roll again' }));
    expect(await screen.findByText(/miss\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
  });

  const working = 'Bow (BS 32) Attack:Rolled 12, a hit, 2 degrees.Location: Right Arm.Base damage 7.Damage Reduction: 3.Total 7-3 = 4 dmg.';
  const workingText = () => screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === working);

  it('shows the working one step per line, not the live form', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await screen.findByRole('button', { name: 'Apply 4 damage to Bandit B' });
    expect(workingText().querySelectorAll('br')).toHaveLength(5);
    expect([...workingText().querySelectorAll('strong')].map((b) => b.textContent)).toEqual(['32', '12', '2', '7', '3', '4 dmg']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c3');
    expect(workingText()).toBeInTheDocument();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Called shot −20' }));
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

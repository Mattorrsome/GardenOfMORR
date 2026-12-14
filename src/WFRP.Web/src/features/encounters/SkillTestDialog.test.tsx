import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '../../lib/api-client';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { SkillTestDialog } from './SkillTestDialog';
import type { FortuneOffer, RollOutcome, RolledOutcome, SkillPick } from './rolls';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const outcome = { kind: 'skill', result: { subject: { name: 'Hans' }, skill: 'Perception', characteristic: 'Int', trained: true, difficulty: 'average', modifier: 0, roll: 12, target: 34, success: true, degrees: 2 } } as RollOutcome;
const choice = { kind: 'skill', attackerId: 'c1', skillSlug: 'perception', specialisation: null, difficulty: 'average' } as const;
const rolled: RolledOutcome = { choice, outcome, text: 'Hans, Perception test (Average +0): rolled 12 against 34, passed by 2 degrees.' };
const failedRolled: RolledOutcome = {
  choice,
  outcome: { kind: 'skill', result: { ...(outcome as { result: object }).result, roll: 80, success: false, degrees: 5 } } as RollOutcome,
  text: 'Hans, Perception test (Average +0): rolled 80 against 34, failed by 5 degrees.',
};
const perception: SkillPick = { skillSlug: 'perception', specialisation: null, name: 'Perception', characteristic: 'Int', characteristicValue: 34, effectiveValue: 34 };

function setup(over: { skill?: SkillPick; onRoll?: (d: string) => Promise<RolledOutcome>; fortuneFor?: (r: RolledOutcome) => FortuneOffer | null } = {}) {
  const onRoll = vi.fn(over.onRoll ?? (() => Promise.resolve(rolled)));
  const onClose = vi.fn();
  const view = render(<SkillTestDialog label="Hans" skill={over.skill ?? perception} onRoll={onRoll} fortuneFor={over.fortuneFor ?? (() => null)} onClose={onClose} />);
  return { onRoll, onClose, ...view };
}

describe('SkillTestDialog', () => {
  it('heading shows the server values', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Perception test, Hans (Int 34, trained: target 34)' })).toBeInTheDocument();
  });

  it('a null characteristic reads "(Int –)"', () => {
    setup({ skill: { ...perception, characteristicValue: null, effectiveValue: null } });
    expect(screen.getByRole('heading', { name: 'Perception test, Hans (Int –)' })).toBeInTheDocument();
  });

  it('lists the seven difficulties in order with Average checked', () => {
    setup();
    const group = screen.getByRole('radiogroup', { name: 'Difficulty' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Very Easy +30', 'Easy +20', 'Routine +10', 'Average +0', 'Challenging −10', 'Hard −20', 'Very Hard −30']);
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.textContent)).toEqual(['Average +0']);
  });

  it('Roll has focus on open, so Enter rolls Average', async () => {
    const { onRoll } = setup();
    expect(screen.getByRole('button', { name: 'Roll' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onRoll).toHaveBeenCalledWith('average');
  });

  it('picking Hard sends hard', async () => {
    const { onRoll } = setup();
    await userEvent.click(screen.getByRole('radio', { name: 'Hard −20' }));
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(onRoll).toHaveBeenCalledWith('hard');
  });

  it('a refusal shows the rule text and keeps the dialog open', async () => {
    const { onClose } = setup({ onRoll: () => Promise.reject(new ApiError(400, 'advanced-untrained', 'Advanced skills cannot be attempted untrained.')) });
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText(/Advanced skills cannot be attempted untrained\./)).toBeInTheDocument();
    expect(dialog).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Roll is disabled while the request is pending', async () => {
    let resolve!: () => void;
    const { onRoll } = setup({ onRoll: () => new Promise<RolledOutcome>((r) => (resolve = () => r(rolled))) });
    const roll = screen.getByRole('button', { name: 'Roll' });
    await userEvent.click(roll);
    expect(roll).toBeDisabled();
    await userEvent.click(roll);
    expect(onRoll).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });

  it('Enter twice while pending rolls once', async () => {
    let resolve!: () => void;
    const { onRoll } = setup({ onRoll: () => new Promise<RolledOutcome>((r) => (resolve = () => r(rolled))) });
    await userEvent.keyboard('{Enter}{Enter}');
    expect(onRoll).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });

  it('a successful roll does not reopen the dialog when the close event arrives late', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const close = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
      setTimeout(() => this.dispatchEvent(new Event('close')), 0);
    };
    try {
      setup();
      await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
      await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
      expect(showModal).toHaveBeenCalledTimes(1);
    } finally {
      HTMLDialogElement.prototype.close = close;
      showModal.mockRestore();
    }
  });

  it('a resolved roll stays open and shows the working', async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(await screen.findByText(/rolled 12 against 34, passed by 2 degrees/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAttribute('open');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a failed test offers Spend Fortune: re-roll (2 left)', async () => {
    const onReroll = vi.fn(() => Promise.resolve(rolled));
    setup({ onRoll: () => Promise.resolve(failedRolled), fortuneFor: () => ({ left: 2, onReroll }) });
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(await screen.findByText(/failed by 5 degrees/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Spend Fortune: re-roll (2 left)' })).toBeInTheDocument();
  });

  it('a passed test offers no re-roll', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await screen.findByText(/passed by 2 degrees/);
    expect(screen.queryByRole('button', { name: /Spend Fortune/ })).not.toBeInTheDocument();
  });

  it('Cancel closes without rolling and returns focus to the opener', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { onRoll, onClose } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onRoll).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = setup();
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

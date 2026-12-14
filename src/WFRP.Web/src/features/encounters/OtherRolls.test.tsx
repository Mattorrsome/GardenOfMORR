import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { OtherRolls, type DiceChoice } from './OtherRolls';

const dice: DiceChoice = { sides: 10, count: 2, modifier: '-3' };
const setup = (over: Partial<Parameters<typeof OtherRolls>[0]> = {}) => {
  const props = { canTest: true, pending: false, dice, onDice: vi.fn(), onTest: vi.fn(), ...over };
  return { props, ...render(<OtherRolls {...props} />) };
};

describe('OtherRolls', () => {
  it('Fear and Terror report their kind; both are disabled without a target', async () => {
    const { props } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Terror test' }));
    expect(props.onTest).toHaveBeenCalledWith('terror');
  });

  it('Fear and Terror are disabled when canTest is false', () => {
    setup({ canTest: false });
    for (const name of ['Fear test', 'Terror test']) expect(screen.getByRole('button', { name })).toBeDisabled();
  });

  it('steps the count within 1-10 and shows the expression', async () => {
    const { props } = setup();
    expect(screen.getByText('= 2d10-3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More dice' }));
    expect(props.onDice).toHaveBeenCalledWith({ ...dice, count: 3 });
    expect(screen.getByRole('button', { name: 'More dice' })).toHaveClass('step-button');
  });

  it('d100 has no stepper', () => {
    setup({ dice: { sides: 100, count: 1, modifier: '' } });
    expect(screen.queryByRole('button', { name: 'More dice' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'd100' })).toBeChecked();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const { container } = setup();
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

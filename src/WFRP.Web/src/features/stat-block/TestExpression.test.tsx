import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TestExpression, TestLineText } from './TestExpression';

describe('TestExpression', () => {
  it('reads Char + bonus = total, with the total in <strong>', () => {
    const { container } = render(<TestExpression characteristic="S" bonus={20} total={61} />);
    expect(container.textContent).toBe('S + 20% = 61%');
    expect(container.querySelector('strong')?.textContent).toBe('61%');
  });

  it('drops a 0% bonus', () => {
    const { container } = render(<TestExpression characteristic="Ag" bonus={0} total={37} />);
    expect(container.textContent).toBe('Ag = 37%');
  });

  it('writes a penalty with a minus sign', () => {
    const { container } = render(<TestExpression characteristic="WS" bonus={-10} total={17} />);
    expect(container.textContent).toBe('WS − 10% = 17%');
  });

  it('halves an untrained basic skill', () => {
    const { container } = render(<TestExpression characteristic="Int" halved bonus={20} total={35} />);
    expect(container.textContent).toBe('½ Int + 20% = 35%');
  });
});

describe('TestLineText', () => {
  it('names the skill and its condition', () => {
    const { container } = render(
      <TestLineText line={{ skill: 'Concealment', characteristic: 'Ag', halved: false, bonus: 20, total: 57, condition: 'rural' }} />,
    );
    expect(container.textContent).toBe('Concealment (rural): Ag + 20% = 57%');
    expect(container.querySelector('strong')?.textContent).toBe('57%');
  });

  it('puts a characteristic line\'s condition after the characteristic', () => {
    const { container } = render(
      <TestLineText line={{ skill: null, characteristic: 'WS', halved: false, bonus: 5, total: 30, condition: 'vs Dwarfs' }} />,
    );
    expect(container.textContent).toBe('WS (vs Dwarfs) + 5% = 30%');
  });

  it('reads plain Skill: when there is no condition', () => {
    const { container } = render(
      <TestLineText line={{ skill: 'Perception', characteristic: 'Int', halved: true, bonus: 20, total: 35, condition: null }} />,
    );
    expect(container.textContent).toBe('Perception: ½ Int + 20% = 35%');
  });
});

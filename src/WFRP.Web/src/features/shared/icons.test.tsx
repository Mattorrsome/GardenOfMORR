import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CollapseAllIcon, DiceIcon, ExpandAllIcon, PickIcon } from './icons';

describe('shared icons', () => {
  it.each([
    ['DiceIcon', DiceIcon],
    ['PickIcon', PickIcon],
    ['ExpandAllIcon', ExpandAllIcon],
    ['CollapseAllIcon', CollapseAllIcon],
  ])('%s is hidden from assistive tech (its button carries the name)', (_, Icon) => {
    const { container } = render(<Icon />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('ExpandAllIcon and CollapseAllIcon draw eight arrows without shared ids', () => {
    for (const Icon of [ExpandAllIcon, CollapseAllIcon]) {
      const { container } = render(<Icon />);
      expect(container.querySelectorAll('path[transform]')).toHaveLength(8);
      expect(container.querySelector('use, [id]')).toBeNull();
    }
  });
});

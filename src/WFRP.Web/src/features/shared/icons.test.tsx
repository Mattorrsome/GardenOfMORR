import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BackIcon, CollapseAllIcon, DeleteIcon, DiceIcon, EditIcon, ExpandAllIcon, ExportIcon, PickIcon } from './icons';

describe('shared icons', () => {
  it.each([
    ['EditIcon', EditIcon],
    ['ExportIcon', ExportIcon],
    ['DeleteIcon', DeleteIcon],
    ['BackIcon', BackIcon],
  ])('%s is a decorative svg', (_name, Icon) => {
    const { container } = render(<Icon />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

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

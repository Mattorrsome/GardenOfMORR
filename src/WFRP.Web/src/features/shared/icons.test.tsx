import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BackIcon, CloseIcon, CollapseAllIcon, DeleteIcon, DiceIcon, EditIcon, ExpandAllIcon, ExportIcon, PickIcon } from './icons';

describe('shared icons', () => {
  it.each([
    ['EditIcon', EditIcon],
    ['ExportIcon', ExportIcon],
    ['DeleteIcon', DeleteIcon],
    ['BackIcon', BackIcon],
    ['CloseIcon', CloseIcon],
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

  it('every icon draws in currentColor so hover can recolour it', () => {
    for (const Icon of [DiceIcon, EditIcon, ExportIcon, DeleteIcon, BackIcon, CloseIcon, PickIcon, ExpandAllIcon, CollapseAllIcon]) {
      const { container, unmount } = render(<Icon />);
      for (const el of container.querySelectorAll('svg, svg *')) {
        for (const attr of ['fill', 'stroke']) {
          const v = el.getAttribute(attr);
          if (v !== null) expect(['currentColor', 'none']).toContain(v);
        }
      }
      unmount();
    }
  });

  it('DiceIcon is a line-art d10 in currentColor', () => {
    const { container } = render(<DiceIcon />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('stroke', 'currentColor');
    expect(svg).toHaveAttribute('fill', 'none');
    expect(container.querySelectorAll('path, polyline, line').length).toBeGreaterThanOrEqual(5);
    expect(container).not.toHaveTextContent('⚄');
  });

  it('ExpandAllIcon and CollapseAllIcon draw eight arrows without shared ids', () => {
    for (const Icon of [ExpandAllIcon, CollapseAllIcon]) {
      const { container } = render(<Icon />);
      expect(container.querySelectorAll('path[transform]')).toHaveLength(8);
      expect(container.querySelector('use, [id]')).toBeNull();
    }
  });
});

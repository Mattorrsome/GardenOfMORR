import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AnatomyIcon, RawDamageIcon, BackIcon, CloseIcon, CollapseScrollIcon, DeleteIcon, DiceIcon, EditIcon, ExpandScrollIcon, ExportIcon, PickIcon } from './icons';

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
    ['ExpandScrollIcon', ExpandScrollIcon],
    ['CollapseScrollIcon', CollapseScrollIcon],
    ['PickIcon', PickIcon],
    ['RawDamageIcon', RawDamageIcon],
    ['AnatomyIcon', AnatomyIcon],
  ])('%s is hidden from assistive tech (its button carries the name)', (_, Icon) => {
    const { container } = render(<Icon />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('every icon draws in currentColor so hover can recolour it', () => {
    for (const Icon of [DiceIcon, ExpandScrollIcon, CollapseScrollIcon, EditIcon, ExportIcon, DeleteIcon, BackIcon, CloseIcon, PickIcon, AnatomyIcon]) {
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

  it('RawDamageIcon is a token-coloured drop with a minus, no literal colours', () => {
    const { container } = render(<RawDamageIcon />);
    const paths = container.querySelectorAll('path');
    expect(paths).toHaveLength(2);
    expect(paths[0]).toHaveClass('fill-blood', 'stroke-blood-dark');
    expect(paths[1]).toHaveClass('stroke-parchment-light');
    expect(container.innerHTML).not.toMatch(/#|rgb|hsl/);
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

  it('DiceIcon is tilted onto its side', () => {
    const { container } = render(<DiceIcon />);
    const m = /rotate\((-?\d+(?:\.\d+)?) 12 12\)/.exec(container.querySelector('svg > g')?.getAttribute('transform') ?? '');
    expect(m).not.toBeNull();
    expect(Math.abs(Number(m![1]))).toBeGreaterThanOrEqual(10);
    expect(Math.abs(Number(m![1]))).toBeLessThanOrEqual(20);
  });

  it('scroll icons are line art and differ', () => {
    const a = render(<ExpandScrollIcon />).container;
    const b = render(<CollapseScrollIcon />).container;
    for (const c of [a, b]) {
      const svg = c.querySelector('svg');
      expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
      expect(svg).toHaveAttribute('fill', 'none');
      expect(svg).toHaveAttribute('stroke', 'currentColor');
    }
    expect(a.innerHTML).not.toEqual(b.innerHTML);
  });

  it('expand all is a furled scroll (rollers close together) with out-pointing arrows on the right', () => {
    const rects = [...render(<ExpandScrollIcon />).container.querySelectorAll('rect')];
    expect(rects).toHaveLength(2);
    const [top, bottom] = rects.map((r) => Number(r.getAttribute('y')));
    expect(bottom - top).toBeLessThanOrEqual(8);
  });
});

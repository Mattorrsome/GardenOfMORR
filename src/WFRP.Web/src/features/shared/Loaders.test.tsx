import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ChaosStarLoader } from './ChaosStarLoader';
import { LocalLoader } from './LocalLoader';
import { PageLoader } from './PageLoader';

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('loaders', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('PageLoader renders nothing until 200ms, then the status label', () => {
    render(<PageLoader />);
    advance(199);
    expect(screen.queryByRole('status')).toBeNull();
    advance(1);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  });

  it('PageLoader is axe clean', async () => {
    const { container } = render(<PageLoader />);
    advance(200);
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('LocalLoader keeps children and shows status after 200ms while busy', () => {
    const { container, rerender } = render(<LocalLoader busy>rows here</LocalLoader>);
    expect(screen.getByText('rows here')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    advance(200);
    expect(screen.getByText('rows here')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Updating…');
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    rerender(<LocalLoader busy={false}>rows here</LocalLoader>);
    advance(300);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('LocalLoader fades only under motion-safe and its badge sits on a parchment background', () => {
    const { container } = render(<LocalLoader busy>rows here</LocalLoader>);
    advance(200);
    expect(container.innerHTML).toContain('motion-safe:transition-opacity');
    expect(container.innerHTML).not.toMatch(/(^|[ "])transition-opacity/);
    expect(screen.getByRole('status').parentElement).toHaveClass('bg-parchment-light');
  });

  it('LocalLoader with nothing to keep centres the star, its label beneath', () => {
    const { container } = render(<LocalLoader busy label="Loading…">{null}</LocalLoader>);
    advance(200);
    expect(container.firstElementChild).toHaveClass('flex-col', 'items-center');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading…');
    expect(status.previousElementSibling?.tagName.toLowerCase()).toBe('svg');
  });

  it('LocalLoader is axe clean', async () => {
    const { container } = render(<LocalLoader busy>rows here</LocalLoader>);
    advance(200);
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('loader labels are blood-dark', () => {
    const { unmount } = render(<LocalLoader busy>rows here</LocalLoader>);
    advance(200);
    expect(screen.getByRole('status')).toHaveClass('text-blood-dark');
    unmount();
    const bare = render(<LocalLoader busy label="Loading…">{null}</LocalLoader>);
    advance(200);
    expect(screen.getByRole('status')).toHaveClass('text-blood-dark');
    bare.unmount();
    render(<PageLoader />);
    advance(200);
    expect(screen.getByRole('status')).toHaveClass('text-blood-dark');
  });

  // 2026-12-20: in a scrolled pane, stale content kept for height pushed a centred loader out of
  // view (plain pane, no loader). Cover now swaps the content for the first-load loader block.
  it('cover swaps the stale content for the loader, then brings the content back', () => {
    const { rerender } = render(<LocalLoader busy cover>rows here</LocalLoader>);
    advance(199);
    expect(screen.getByText('rows here')).toBeVisible();
    advance(1);
    expect(screen.queryByText('rows here')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Updating…');
    rerender(<LocalLoader busy={false} cover>rows here</LocalLoader>);
    advance(300);
    expect(screen.getByText('rows here')).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('cover loader is axe clean', async () => {
    const { container } = render(<LocalLoader busy cover>rows here</LocalLoader>);
    advance(200);
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('ChaosStarLoader is aria-hidden: eight spinning arrows, a skull outside the spinning group', () => {
    const { container } = render(
      <>
        <ChaosStarLoader size="page" />
        <ChaosStarLoader size="local" />
      </>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    svgs.forEach((svg) => {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      const spin = svg.querySelector('g.chaos-star-spin');
      expect(spin?.querySelectorAll('path')).toHaveLength(8);
      const skull = svg.querySelector('g.chaos-skull');
      expect(skull).not.toBeNull();
      expect(spin?.contains(skull)).toBe(false);
    });
    expect(svgs[0]).toHaveClass('h-24');
    expect(svgs[1]).toHaveClass('h-[22px]');
    expect(container.innerHTML).not.toContain('hourglass');
  });

  it('ChaosStarLoader is all dark blood red, no gold', () => {
    const { container } = render(<ChaosStarLoader size="page" />);
    expect(container.innerHTML).not.toMatch(/gold/);
    expect(container.innerHTML).not.toMatch(/(stroke|fill)-blood(?!-dark)/);
    expect(container.innerHTML).toMatch(/blood-dark/);
  });
});

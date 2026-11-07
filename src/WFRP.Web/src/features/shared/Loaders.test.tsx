import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Hourglass } from './Hourglass';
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

  it('LocalLoader is axe clean', async () => {
    const { container } = render(<LocalLoader busy>rows here</LocalLoader>);
    advance(200);
    vi.useRealTimers();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('Hourglass is aria-hidden with a unique clipPath id per instance', () => {
    const { container } = render(
      <>
        <Hourglass size="page" />
        <Hourglass size="local" />
      </>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs[0]).toHaveAttribute('aria-hidden', 'true');
    const ids = [...container.querySelectorAll('clipPath')].map((c) => c.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

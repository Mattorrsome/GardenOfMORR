import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDelayedFlag } from './useDelayedFlag';

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('useDelayedFlag', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never turns on when active ends within the delay', () => {
    const { result, rerender } = renderHook(({ a }) => useDelayedFlag(a), {
      initialProps: { a: true },
    });
    advance(150);
    rerender({ a: false });
    advance(1000);
    expect(result.current).toBe(false);
  });

  it('turns on after 200ms of being active', () => {
    const { result } = renderHook(() => useDelayedFlag(true));
    advance(199);
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);
  });

  it('stays on for at least 300ms once shown', () => {
    const { result, rerender } = renderHook(({ a }) => useDelayedFlag(a), {
      initialProps: { a: true },
    });
    advance(210);
    expect(result.current).toBe(true);
    rerender({ a: false });
    advance(289);
    expect(result.current).toBe(true);
    advance(1);
    expect(result.current).toBe(false);
  });
});

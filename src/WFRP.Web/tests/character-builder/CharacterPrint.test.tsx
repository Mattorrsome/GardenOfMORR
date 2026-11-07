import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { CharacterPrint } from '../../src/features/character-builder/CharacterPrint';
import { casterStatBlock } from '../../src/features/stat-block/__fixtures__/characterStatBlock';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stubFetch(response: { ok: boolean; status: number; body: unknown } | Promise<never>) {
  const fetchMock = vi.fn(async () => {
    const r = await response;
    return { ok: r.ok, status: r.status, statusText: 'x', json: async () => r.body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

let container: HTMLElement;
const renderPrint = () => {
  ({ container } = renderWithProviders(<CharacterPrint />, { route: '/characters/char-1/print', path: '/characters/:id/print' }));
};
// The print root is the route's outermost element; it carries the attribute only once ready or failed.
const readyRoot = () => container.firstElementChild;

/** Tailwind `print:hidden` on the element or any ancestor. */
const hiddenInPrint = (el: Element | null): boolean =>
  el !== null && (el.classList.contains('print:hidden') || hiddenInPrint(el.parentElement));

describe('CharacterPrint', () => {
  it('never shows the held hourglass together with the stat block or the ready mark', async () => {
    vi.useFakeTimers();
    let resolve!: (v: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => { resolve = r; })));
    renderPrint();
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    resolve({ ok: true, status: 200, statusText: 'x', json: async () => casterStatBlock() });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText('Loading…')).toBeInTheDocument(); // held to its minimum
    expect(readyRoot()).not.toHaveAttribute('data-print-ready');
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    expect(readyRoot()).toHaveAttribute('data-print-ready', 'true');
    expect(screen.getByRole('heading', { level: 3, name: 'Grethe Vogel' })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('reads the /statblock projection and marks itself ready only after it loaded', async () => {
    const fetchMock = stubFetch({ ok: true, status: 200, body: casterStatBlock() });
    renderPrint();

    expect(readyRoot()).not.toHaveAttribute('data-print-ready'); // still loading
    await waitFor(() => expect(readyRoot()).toHaveAttribute('data-print-ready', 'true'));

    expect(fetchMock).toHaveBeenCalledWith('/api/characters/char-1/statblock', expect.anything());
    expect(screen.getByRole('heading', { level: 3, name: 'Grethe Vogel' })).toBeInTheDocument();
    expect(screen.getByText('Throw a dart of magical force.')).toBeInTheDocument();
    expect(screen.getByText('Injuries:')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Lost Arm' })).toHaveLength(2);
    expect(screen.getAllByText('Cannot wield two-handed weapons.')).toHaveLength(2);
  });

  it('marks itself not-ready with a visible error when the projection fails to load', async () => {
    stubFetch({ ok: false, status: 500, body: { code: 'boom', message: 'nope' } });
    renderPrint();

    await waitFor(() => expect(readyRoot()).toHaveAttribute('data-print-ready', 'false'));
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load this character for printing.");
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('marks itself not-ready when the response fails the Zod boundary', async () => {
    stubFetch({ ok: true, status: 200, body: { id: 'char-1', name: 'Grethe' } });
    renderPrint();

    await waitFor(() => expect(readyRoot()).toHaveAttribute('data-print-ready', 'false'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('has no interactive chrome in print beyond the stat block itself: the Print button is print:hidden, no links', async () => {
    stubFetch({ ok: true, status: 200, body: casterStatBlock() });
    renderPrint();
    await waitFor(() => expect(readyRoot()).toHaveAttribute('data-print-ready', 'true'));

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    const chrome = screen.getAllByRole('button').filter((b) => !b.hasAttribute('aria-expanded'));
    expect(chrome.length).toBeGreaterThan(0);
    for (const button of chrome) {
      expect(hiddenInPrint(button)).toBe(true);
    }
  });

  it('the Print button opens the browser print dialog', async () => {
    stubFetch({ ok: true, status: 200, body: casterStatBlock() });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderPrint();
    await waitFor(() => expect(readyRoot()).toHaveAttribute('data-print-ready', 'true'));

    await userEvent.setup().click(screen.getByRole('button', { name: 'Print' }));

    expect(print).toHaveBeenCalledOnce();
  });
});

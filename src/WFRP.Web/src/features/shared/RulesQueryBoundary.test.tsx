import { QueryClient, QueryClientProvider, keepPreviousData, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { RulesQueryBoundary } from './RulesQueryBoundary';

function Harness({ fn, keyPart = 'a', title = 'Page' }: { fn: () => Promise<string>; keyPart?: string; title?: string }) {
  const query = useQuery({ queryKey: ['t', keyPart], queryFn: fn, placeholderData: keepPreviousData });
  return <RulesQueryBoundary query={query} title={title || undefined}>{(d) => <p>{d}</p>}</RulesQueryBoundary>;
}

function setup(fn: () => Promise<string>, keyPart = 'a', title = 'Page') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const ui = (k: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness fn={fn} keyPart={k} title={title} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(ui(keyPart));
  return { rerender: (k: string) => view.rerender(ui(k)) };
}

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('RulesQueryBoundary', () => {
  afterEach(() => vi.useRealTimers());

  it('pending shows the page loader after 200ms, never the local one', () => {
    vi.useFakeTimers();
    setup(() => new Promise(() => {}));
    expect(screen.queryByRole('status')).toBeNull();
    advance(200);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText('Updating…')).toBeNull();
  });

  it('404 shows Not found without Try again', async () => {
    setup(() => Promise.reject(new ApiError(404, 'statblock_not_found', 'No such statblock.')));
    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('other errors show the code and Try again refetches', async () => {
    const fn = vi.fn(() => Promise.reject(new ApiError(500, 'boom_code', 'Kaboom.')));
    setup(fn);
    expect(await screen.findByText('Error code: boom_code')).toBeInTheDocument();
    expect(screen.getByText('Kaboom.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
  });

  it('without a title the error heading is level 2', async () => {
    setup(() => Promise.reject(new ApiError(500, 'boom_code', 'Kaboom.')), 'a', '');
    expect(await screen.findByRole('heading', { level: 2, name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('placeholder data keeps old children, aria-busy, and Updating… after 200ms', async () => {
    const { rerender } = setup(() => Promise.resolve('old rows'), 'a');
    expect(await screen.findByText('old rows')).toBeInTheDocument();
    vi.useFakeTimers();
    rerender('b');
    expect(screen.getByText('old rows')).toBeInTheDocument();
    advance(200);
    expect(screen.getByText('Updating…')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByText('old rows').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('page loader stays at least 300ms once shown (resolve at 250ms: present at 400, gone by 550)', async () => {
    vi.useFakeTimers();
    setup(() => new Promise<string>((r) => setTimeout(() => r('data'), 250)));
    await act(() => vi.advanceTimersByTimeAsync(260));
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    await act(() => vi.advanceTimersByTimeAsync(140));
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText('data')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('data')).toBeInTheDocument();
  });

  it('a load under 200ms never shows the loader', async () => {
    vi.useFakeTimers();
    setup(() => new Promise<string>((r) => setTimeout(() => r('data'), 100)));
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('data')).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider, keepPreviousData, useQuery } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { RulesQueryBoundary } from './RulesQueryBoundary';

function Harness({ fn, keyPart = 'a' }: { fn: () => Promise<string>; keyPart?: string }) {
  const query = useQuery({ queryKey: ['t', keyPart], queryFn: fn, placeholderData: keepPreviousData });
  return <RulesQueryBoundary query={query} title="Page">{(d) => <p>{d}</p>}</RulesQueryBoundary>;
}

function setup(fn: () => Promise<string>, keyPart = 'a') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const ui = (k: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness fn={fn} keyPart={k} />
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
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('other errors show the code and Try again refetches', async () => {
    const fn = vi.fn(() => Promise.reject(new ApiError(500, 'boom_code', 'Kaboom.')));
    setup(fn);
    expect(await screen.findByText('Error code: boom_code')).toBeInTheDocument();
    expect(screen.getByText('Kaboom.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('placeholder data keeps old children, aria-busy, and Updating… after 200ms', async () => {
    const { rerender } = setup(() => Promise.resolve('old rows'), 'a');
    expect(await screen.findByText('old rows')).toBeInTheDocument();
    vi.useFakeTimers();
    rerender('b');
    expect(screen.getByText('old rows')).toBeInTheDocument();
    advance(200);
    expect(screen.getByText('Updating…')).toBeInTheDocument();
    expect(screen.getByText('old rows').closest('[aria-busy="true"]')).not.toBeNull();
  });
});

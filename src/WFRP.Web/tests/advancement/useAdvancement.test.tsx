import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outlawAdvancement, outlawCharacter } from '../../src/features/advancement/__fixtures__/advancement';
import { advancementSchema } from '../../src/features/advancement/schemas';
import { advancementKey, useAdvancementAction, useAdvancementWriting, useFieldPut } from '../../src/features/advancement/useAdvancement';

const id = outlawCharacter.id;

function stubFetch(respond: (url: string, method: string) => unknown) {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    const body = url.includes('antiforgery-token') ? { token: 't' } : respond(url, method);
    return { ok: true, status: 200, json: async () => body };
  }));
  return calls;
}

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => vi.unstubAllGlobals());

describe('advancement schemas and hooks', () => {
  it('parses a recorded /advancement response', () => {
    const parsed = advancementSchema.parse(outlawAdvancement);
    expect(parsed.profile.find((r) => r.key === 'WS')?.current).toBe(46);
  });

  it('an action writes the character and the projection into the cache and announces', async () => {
    const saved = { ...outlawCharacter, version: 8 };
    stubFetch(() => ({ character: saved, advancement: outlawAdvancement, xpCost: 100, requiresGmApproval: false, isSpecialTraining: false }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onDone = vi.fn();
    const { result } = renderHook(() => useAdvancementAction(id, onDone), { wrapper: wrapper(client) });

    act(() => result.current.run('/advance', { kind: 'characteristic', key: 'WS' },
      (r) => `Bought WS +5%. ${r.advancement.xp?.available} XP left.`));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][1]).toBe('Bought WS +5%. 900 XP left.');
    expect(client.getQueryData<typeof saved>(['character', id])?.version).toBe(8);
    expect(client.getQueryData(advancementKey(id))).toEqual(advancementSchema.parse(outlawAdvancement));
  });

  it('ignores run while a request is pending', async () => {
    const calls = stubFetch(() => ({ character: outlawCharacter, advancement: outlawAdvancement, xpCost: 100, requiresGmApproval: false, isSpecialTraining: false }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onDone = vi.fn();
    const { result } = renderHook(() => useAdvancementAction(id, onDone), { wrapper: wrapper(client) });

    act(() => {
      result.current.run('/advance', { kind: 'characteristic', key: 'WS' }, () => 'one');
      result.current.run('/advance', { kind: 'characteristic', key: 'WS' }, () => 'two');
    });

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  // One reply per call, in order; a Promise holds the response until it resolves.
  function stubReplies(...replies: ({ status: number; body: unknown } | Promise<{ status: number; body: unknown }>)[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('antiforgery-token')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
      const reply = await replies.shift()!;
      return { ok: reply.status < 300, status: reply.status, statusText: 'x', json: async () => reply.body };
    }));
  }
  const refusal = { status: 400, body: { code: 'insufficient-xp', message: 'Not enough XP.', field: 'xp' } };
  const bought = { status: 200, body: { character: outlawCharacter, advancement: outlawAdvancement, xpCost: 100, requiresGmApproval: false, isSpecialTraining: false } };

  it('a field PUT in flight marks the character as writing', async () => {
    let release!: () => void;
    stubReplies(new Promise((resolve) => {
      release = () => resolve({ status: 200, body: { ...outlawCharacter, version: 9 } });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({ put: useFieldPut(id, outlawCharacter), writing: useAdvancementWriting(id) }), { wrapper: wrapper(client) });

    expect(result.current.writing).toBe(false);
    act(() => result.current.put.save((d) => d));
    await waitFor(() => expect(result.current.writing).toBe(true));
    act(() => release());
    await waitFor(() => expect(result.current.writing).toBe(false));
  });

  it('a refused buy re-enables every action', async () => {
    stubReplies(refusal);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => ({ action: useAdvancementAction(id, vi.fn()), writing: useAdvancementWriting(id) }), { wrapper: wrapper(client) });

    act(() => result.current.action.run('/advance', { kind: 'characteristic', key: 'WS' }, () => ''));
    await waitFor(() => expect(result.current.action.error).not.toBeNull());
    expect(result.current.writing).toBe(false);
  });

  it('run calls its onSuccess only on success', async () => {
    stubReplies(refusal, bought);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useAdvancementAction(id, vi.fn()), { wrapper: wrapper(client) });

    act(() => result.current.run('/advance', { kind: 'characteristic', key: 'WS' }, () => '', onSuccess));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(onSuccess).not.toHaveBeenCalled();
    act(() => result.current.run('/advance', { kind: 'characteristic', key: 'WS' }, () => '', onSuccess));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });
});

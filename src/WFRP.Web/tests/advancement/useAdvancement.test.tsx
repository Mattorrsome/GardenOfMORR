import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outlawAdvancement, outlawCharacter } from '../../src/features/advancement/__fixtures__/advancement';
import { advancementSchema } from '../../src/features/advancement/schemas';
import { advancementKey, useAdvancementAction } from '../../src/features/advancement/useAdvancement';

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
});

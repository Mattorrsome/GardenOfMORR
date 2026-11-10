import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiGet, ResponseShapeError, retryTransient } from './api-client';

describe('retryTransient', () => {
  it('never retries a client error or a bad response shape', () => {
    expect(retryTransient(0, new ApiError(404, 'statblock_not_found', 'gone'))).toBe(false);
    expect(retryTransient(0, new ResponseShapeError('/api/x', 'bad'))).toBe(false);
  });

  it('retries server and network errors up to three times', () => {
    expect(retryTransient(0, new ApiError(503, 'unknown_error', 'down'))).toBe(true);
    expect(retryTransient(2, new TypeError('Failed to fetch'))).toBe(true);
    expect(retryTransient(3, new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('apiGet', () => {
  it('always revalidates with the server, so a body cached under an old year-long policy is never reused', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await apiGet('/api/statblocks/gor', z.object({}));
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-cache' });
    vi.unstubAllGlobals();
  });
});

import { describe, expect, it } from 'vitest';
import { ApiError, ResponseShapeError, retryTransient } from './api-client';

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

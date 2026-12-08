import { z } from 'zod';

// Same-origin in production (WFRP.Api serves WFRP.Web as static files per the spine); an empty
// base lets fetch resolve against the current origin. VITE_API_URL only matters for `npm run dev`,
// where Vite's own server proxies /api instead (see vite.config.ts) — see .env.local to override.
const BASE_URL = import.meta.env.VITE_API_URL ?? '';

/** A non-2xx response. Carries the server's ErrorEnvelope (AD-3) when the body parses as one. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly field?: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A 409 `edit_conflict`: someone else's write landed since this copy was read (story 29b). The
 * only fix is to reload the server copy; nothing is retried or merged. */
export class ConflictError extends ApiError {
  constructor(message: string) {
    super(409, 'edit_conflict', message, null);
    this.name = 'ConflictError';
  }
}

/** A 2xx response whose body didn't match the expected shape — seed regression or contract drift. */
export class ResponseShapeError extends Error {
  constructor(path: string, issues: string) {
    super(`Unexpected response shape from ${path}: ${issues}`);
    this.name = 'ResponseShapeError';
  }
}

/** TanStack Query `retry`: a 4xx or a bad response shape fails the same way every time, so only
 * server and network errors are worth retrying. */
export const retryTransient = (failureCount: number, error: Error): boolean =>
  failureCount < 3 && !(error instanceof ResponseShapeError) && !(error instanceof ApiError && error.status < 500);

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    credentials: 'include', // the API's cookie session — never a token this client stores itself
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { code?: string; message?: string; field?: string | null }
      | null;
    if (response.status === 409 && body?.code === 'edit_conflict') {
      throw new ConflictError(body.message ?? response.statusText);
    }
    if (response.status === 401 && !body?.message) {
      throw new ApiError(401, 'signed_out', 'You are signed out. Sign in and try again.');
    }
    throw new ApiError(
      response.status,
      body?.code ?? 'unknown_error',
      body?.message ?? response.statusText,
      body?.field ?? null,
    );
  }

  return response.status === 204 ? undefined : response.json();
}

/** GETs `path` and validates the body against `schema` — the Zod boundary AD-13 requires. */
export async function apiGet<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  // `no-cache` revalidates every read (a cheap 304 when unchanged), even for a body a browser holds
  // from before rules responses dropped their year-long max-age -- that body would otherwise be
  // reused, in an old shape, until it expired.
  const json = await request(path, { cache: 'no-cache' });
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new ResponseShapeError(path, result.error.message);
  }
  return result.data;
}

const antiforgeryTokenSchema = z.object({ token: z.string() });

/** Not state-changing itself — just hands the caller the token pair it needs to make one. */
export async function fetchAntiforgeryToken(): Promise<string> {
  return (await apiGet('/api/auth/antiforgery-token', antiforgeryTokenSchema)).token;
}

/** `ifMatch`: the `version` the caller read. The write is then refused with a {@link ConflictError}
 * if the document changed since; omitted, the write is last-write-wins. */
type WriteOptions = { ifMatch?: number };

const writeHeaders = (token: string, options?: WriteOptions): Record<string, string> =>
  options?.ifMatch === undefined ? { 'X-XSRF-TOKEN': token } : { 'X-XSRF-TOKEN': token, 'If-Match': `"${options.ifMatch}"` };

/** PUTs `body` to `path` with a freshly-fetched anti-forgery token attached; with `schema`, the
 * response body is validated and returned (the saved row, carrying its new version). */
export async function apiPut(path: string, body: unknown, options?: WriteOptions): Promise<void>;
export async function apiPut<T>(path: string, body: unknown, options: WriteOptions | undefined, schema: z.ZodType<T>): Promise<T>;
export async function apiPut<T>(path: string, body: unknown, options?: WriteOptions, schema?: z.ZodType<T>): Promise<T | void> {
  const token = await fetchAntiforgeryToken();
  const json = await request(path, {
    method: 'PUT',
    headers: writeHeaders(token, options),
    body: JSON.stringify(body),
  });
  if (!schema) return;
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new ResponseShapeError(path, result.error.message);
  }
  return result.data;
}

/** DELETEs `path` with a freshly-fetched anti-forgery token attached (204, no body). */
export async function apiDelete(path: string, options?: WriteOptions): Promise<void> {
  const token = await fetchAntiforgeryToken();
  await request(path, { method: 'DELETE', headers: writeHeaders(token, options) });
}

/** POSTs `body` to `path` with a freshly-fetched anti-forgery token attached, and validates the
 * response against `schema` -- same shape as `apiPut`, the story-17 note's own words ("mirrors
 * apiPut's antiforgery-token-fetch-then-request shape"), plus the Zod boundary `apiGet` has. */
export async function apiPost<T>(path: string, body: unknown, schema: z.ZodType<T>, options?: WriteOptions): Promise<T> {
  const token = await fetchAntiforgeryToken();
  const json = await request(path, {
    method: 'POST',
    headers: writeHeaders(token, options),
    body: JSON.stringify(body),
  });
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new ResponseShapeError(path, result.error.message);
  }
  return result.data;
}

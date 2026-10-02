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

/** A 2xx response whose body didn't match the expected shape — seed regression or contract drift. */
export class ResponseShapeError extends Error {
  constructor(path: string, issues: string) {
    super(`Unexpected response shape from ${path}: ${issues}`);
    this.name = 'ResponseShapeError';
  }
}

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
  const json = await request(path);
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

/** PUTs `body` to `path` with a freshly-fetched anti-forgery token attached. */
export async function apiPut(path: string, body: unknown): Promise<void> {
  const token = await fetchAntiforgeryToken();
  await request(path, {
    method: 'PUT',
    headers: { 'X-XSRF-TOKEN': token },
    body: JSON.stringify(body),
  });
}

/** DELETEs `path` with a freshly-fetched anti-forgery token attached (204, no body). */
export async function apiDelete(path: string): Promise<void> {
  const token = await fetchAntiforgeryToken();
  await request(path, { method: 'DELETE', headers: { 'X-XSRF-TOKEN': token } });
}

/** POSTs `body` to `path` with a freshly-fetched anti-forgery token attached, and validates the
 * response against `schema` -- same shape as `apiPut`, the story-17 note's own words ("mirrors
 * apiPut's antiforgery-token-fetch-then-request shape"), plus the Zod boundary `apiGet` has. */
export async function apiPost<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
  const token = await fetchAntiforgeryToken();
  const json = await request(path, {
    method: 'POST',
    headers: { 'X-XSRF-TOKEN': token },
    body: JSON.stringify(body),
  });
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new ResponseShapeError(path, result.error.message);
  }
  return result.data;
}

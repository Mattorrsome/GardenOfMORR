import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError, ResponseShapeError } from '../../lib/api-client';

/**
 * Loading / error / data states shared by every rules query. A Zod rejection (seed regression,
 * contract drift) and a non-2xx `ErrorEnvelope` both render a named, visible message here —
 * never a blank screen.
 */
export function RulesQueryBoundary<T>({
  query,
  title,
  children,
}: {
  query: UseQueryResult<T>;
  /** Set when the boundary wraps a whole page whose h1 lives in `children`, so the error state
   * still has a page title ("Not found" on a 404). */
  title?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) {
    return <p>Loading…</p>;
  }

  if (query.isError) {
    const error = query.error;
    // ApiError's own `code` (the server's ErrorEnvelope.Code, e.g. "statblock_not_found") is the
    // more useful "name" for a failed request; ResponseShapeError has no server code, so its
    // class name stands in for one.
    const label = error instanceof ApiError ? error.code : error instanceof Error ? error.name : 'Error';
    const message =
      error instanceof ResponseShapeError || error instanceof ApiError
        ? error.message
        : 'Something went wrong loading this page.';
    const alert = (
      <p role="alert">
        {label}: {message}
      </p>
    );
    return title ? (
      <section className="mx-auto max-w-4xl">
        <h1>{error instanceof ApiError && error.status === 404 ? 'Not found' : title}</h1>
        {alert}
      </section>
    ) : (
      alert
    );
  }

  return <>{children(query.data as T)}</>;
}

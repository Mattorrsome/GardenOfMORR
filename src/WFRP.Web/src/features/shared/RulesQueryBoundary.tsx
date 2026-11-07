import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError, ResponseShapeError } from '../../lib/api-client';
import { ErrorPanel } from './ErrorPanel';
import { errorCode, isNotFound } from './errorCopy';
import { LocalLoader } from './LocalLoader';
import { FadeIn, PageLoader } from './PageLoader';

/**
 * Loading / error / data states shared by every rules query. A Zod rejection (seed regression,
 * contract drift) and a non-2xx `ErrorEnvelope` both render a named, visible error panel —
 * never a blank screen.
 */
export function RulesQueryBoundary<T>({
  query,
  title,
  children,
}: {
  query: UseQueryResult<T>;
  /** Set when the boundary wraps a whole page whose h1 lives in `children`: the error panel then
   * takes the page's h1 ("Not found" on a 404); otherwise it is an h2 inside the page. */
  title?: string;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <PageLoader />;

  if (query.isError) {
    const error = query.error;
    const notFound = isNotFound(error);
    return (
      <ErrorPanel
        kind={notFound ? 'not-found' : 'general'}
        code={errorCode(error)}
        text={error instanceof ResponseShapeError || error instanceof ApiError ? error.message : undefined}
        onRetry={notFound ? undefined : () => void query.refetch()}
        headingLevel={title ? 1 : 2}
      />
    );
  }

  return (
    <FadeIn>
      <LocalLoader busy={query.isPlaceholderData}>{children(query.data as T)}</LocalLoader>
    </FadeIn>
  );
}

import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError, ResponseShapeError } from '../../lib/api-client';
import { ErrorPanel } from './ErrorPanel';
import { errorCode, isNotFound } from './errorCopy';
import { LocalLoader } from './LocalLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { FadeIn, PageLoader } from './PageLoader';

/**
 * Loading / error / data states shared by every rules query. A Zod rejection (seed regression,
 * contract drift) and a non-2xx `ErrorEnvelope` both render a named, visible error panel —
 * never a blank screen.
 */
export function RulesQueryBoundary<T>({
  query,
  title,
  ownLocalLoader,
  local,
  cover,
  children,
}: {
  query: UseQueryResult<T>;
  /** Set when the boundary wraps a whole page whose h1 lives in `children`: the error panel then
   * takes the page's h1 ("Not found" on a 404); otherwise it is an h2 inside the page. */
  title?: string;
  /** The page wraps only its results in a LocalLoader (via `busy`), so inputs are never dimmed. */
  ownLocalLoader?: boolean;
  /** A change on a working page (not a page load): pending shows the local loader, never the page one. */
  local?: boolean;
  /** Passed to the LocalLoader: swaps the stale content for the loader (for a scrolling pane). */
  cover?: boolean;
  children: (data: T, busy: boolean) => ReactNode;
}) {
  const held = usePageHold(query.isPending && !local);
  if (held) return <PageLoader />;
  if (query.isPending) return <div className="min-h-10"><LocalLoader busy>{null}</LocalLoader></div>;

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
      {ownLocalLoader ? (
        children(query.data as T, query.isPlaceholderData)
      ) : (
        <LocalLoader busy={query.isPlaceholderData} cover={cover}>{children(query.data as T, false)}</LocalLoader>
      )}
    </FadeIn>
  );
}

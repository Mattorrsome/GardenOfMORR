import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { StatBlock } from '../stat-block/StatBlock';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode } from '../shared/errorCopy';
import { PageLoader } from '../shared/PageLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { toStatBlockData } from './StatBlockAdapter';

/**
 * `/bestiary/:slug/print?talents=1&qualities=1&spells=1[&books=…]`: what `export.png` screenshots
 * (`[data-export-root]`). The compact card (AD-12: the same `StatBlock`, `variant="compact"`); the three
 * params tick which sections carry their descriptions. `data-print-ready` is the renderer's
 * signal: `"true"` once loaded and validated, `"false"` on failure, absent while loading.
 */
export function BestiaryPrint() {
  const { slug } = useParams<{ slug: string }>();
  const [search] = useSearchParams();
  const books = search.get('books');
  const ticks = { talents: search.get('talents') === '1', qualities: search.get('qualities') === '1', spells: search.get('spells') === '1' };
  const query = useQuery({
    queryKey: ['statblock', slug, books],
    queryFn: () =>
      apiGet(
        `/api/statblocks/${encodeURIComponent(slug!)}${books === null ? '' : `?${new URLSearchParams({ books })}`}`,
        statBlockDetailSchema,
      ),
    enabled: Boolean(slug),
  });
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Print stat block');
  const data = query.data ? toStatBlockData(query.data) : null;

  // Loader, content and the ready mark never overlap: content waits out the loader's minimum.
  const held = usePageHold(query.isPending);

  return (
    <div data-export-root data-print-ready={held ? undefined : query.isSuccess ? 'true' : query.isError ? 'false' : undefined} className="p-4">
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        Print stat block
      </h1>
      {held ? <PageLoader /> : null}
      {!held && query.isError ? (
        <ErrorPanel
          kind="general"
          text="We couldn't load this stat block."
          code={errorCode(query.error)}
          onRetry={() => void query.refetch()}
          headingLevel={2}
        />
      ) : null}
      {!held && data ? (
        <>
          <h2 className="sr-only">Stat block</h2>
          <StatBlock data={data} variant="compact" descriptions={ticks} />
        </>
      ) : null}
    </div>
  );
}

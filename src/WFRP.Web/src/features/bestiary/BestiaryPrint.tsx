import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { entryId, StatBlock } from '../stat-block/StatBlock';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode } from '../shared/errorCopy';
import { PageLoader } from '../shared/PageLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { toStatBlockData } from './StatBlockAdapter';

/**
 * `/bestiary/:slug/print?skills=1&talents=1[&books=…]`: what `export.png` screenshots
 * (`[data-export-root]`). The same `StatBlock` (AD-12) on the parchment, special rules and spells
 * open, skills/talents open only when asked, weapons closed. `data-print-ready` is the renderer's
 * signal: `"true"` once loaded and validated, `"false"` on failure, absent while loading.
 */
export function BestiaryPrint() {
  const { slug } = useParams<{ slug: string }>();
  const [search] = useSearchParams();
  const books = search.get('books');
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
          <StatBlock
            data={data}
            initialOpenIds={[
              ...data.specialRules.map((r) => r.slug),
              ...(data.spells ?? []).filter((s) => s.description).map((s) => s.slug),
              ...(search.get('skills') === '1' ? data.skills.map(entryId) : []),
              ...(search.get('talents') === '1' ? data.talents.map((t) => t.slug) : []),
            ]}
          />
        </>
      ) : null}
    </div>
  );
}

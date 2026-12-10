import { useParams, useSearchParams } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode } from '../shared/errorCopy';
import { PageLoader } from '../shared/PageLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { StatBlock } from '../stat-block/StatBlock';
import { useCharacterStatBlock } from './useCharacterStatBlock';

/**
 * `/characters/:id/print?talents=1&qualities=1&spells=1`: the compact `StatBlock` of the saved
 * character's projection and nothing else -- the page `export.png` screenshots through Playwright.
 *
 * `data-print-ready` is the renderer's signal, never a timer: `"true"` once the projection has
 * loaded and passed its Zod boundary, `"false"` (plus a visible error) if it failed, absent while
 * loading.
 */
export function CharacterPrint() {
  const { id } = useParams<{ id: string }>();
  const [search] = useSearchParams();
  const ticks = { talents: search.get('talents') === '1', qualities: search.get('qualities') === '1', spells: search.get('spells') === '1' };
  const query = useCharacterStatBlock(id);
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Print character');

  // Loader, content and the ready mark never overlap: content waits out the loader's minimum.
  const held = usePageHold(query.isPending);

  return (
    <div data-export-root data-print-ready={held ? undefined : query.isSuccess ? 'true' : query.isError ? 'false' : undefined}>
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        {query.data?.name ?? 'Print character'}
      </h1>
      {held ? <PageLoader /> : null}
      {!held && query.isError ? (
        <ErrorPanel
          kind="general"
          text="We couldn't load this character for printing."
          code={errorCode(query.error)}
          onRetry={() => void query.refetch()}
          headingLevel={2}
        />
      ) : null}
      {!held && query.isSuccess ? (
        <>
          <h2 className="sr-only">Stat block</h2>
          <StatBlock data={query.data} variant="compact" descriptions={ticks} />
        </>
      ) : null}
    </div>
  );
}

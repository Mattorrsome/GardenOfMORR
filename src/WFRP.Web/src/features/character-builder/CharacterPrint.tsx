import { useParams } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode } from '../shared/errorCopy';
import { PageLoader } from '../shared/PageLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { StatBlock } from '../stat-block/StatBlock';
import { useCharacterStatBlock } from './useCharacterStatBlock';
import { Tooltip } from '../shared/Tooltip';

/**
 * `/characters/:id/print`: the unmodified `StatBlock` from the saved character's projection, with
 * nothing else on the page but a `Print` button that is itself `print:hidden`. This is the exact
 * view a browser prints AND the view `export.pdf` renders through Playwright (one layout). The
 * `print:` variants on `StatBlock`/`Disclosure` force every disclosure open -- no JS clicks.
 *
 * `data-print-ready` is the renderer's signal, never a timer: `"true"` once the projection has
 * loaded and passed its Zod boundary, `"false"` (plus a visible error) if it failed, absent while
 * loading.
 */
export function CharacterPrint() {
  const { id } = useParams<{ id: string }>();
  const query = useCharacterStatBlock(id);
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Print character');

  // Loader, content and the ready mark never overlap: content waits out the loader's minimum.
  const held = usePageHold(query.isPending);

  return (
    <div data-export-root data-print-ready={held ? undefined : query.isSuccess ? 'true' : query.isError ? 'false' : undefined}>
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        {query.data?.name ?? 'Print character'}
      </h1>
      <div className="mb-3 print:hidden">
        <Tooltip text="Open the print dialog for this character sheet">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink"
          >
            Print
          </button>
        </Tooltip>
      </div>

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
          <StatBlock data={query.data} />
        </>
      ) : null}
    </div>
  );
}

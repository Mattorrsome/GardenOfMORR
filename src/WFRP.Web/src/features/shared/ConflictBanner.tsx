import { ConflictError } from '../../lib/api-client';
import { InlineFrame } from './InlineError';
import { Tooltip } from './Tooltip';

/**
 * Story 29b's one 409 UX: the document changed somewhere else, so this write was refused. Reload
 * fetches the server copy (and its new `version`) and discards local edits -- no merge, no
 * "overwrite anyway", no silent retry. Renders nothing for any other error.
 */
export function ConflictBanner({ error, onReload }: { error: unknown; onReload: () => void }) {
  if (!(error instanceof ConflictError)) return null;
  return (
    <InlineFrame>
      <p>This was changed somewhere else since you opened it, so your change was not saved. Reload to get the latest copy; your unsaved changes here will be lost.</p>
      <Tooltip text="Discard your edits and fetch the latest copy">
        <button type="button" onClick={onReload} className="min-h-11 text-terracotta underline underline-offset-[0.15em]">
          Reload
        </button>
      </Tooltip>
    </InlineFrame>
  );
}

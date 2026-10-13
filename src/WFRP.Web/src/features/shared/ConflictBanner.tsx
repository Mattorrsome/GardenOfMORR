import { ConflictError } from '../../lib/api-client';

/**
 * Story 29b's one 409 UX: the document changed somewhere else, so this write was refused. Reload
 * fetches the server copy (and its new `version`) and discards local edits -- no merge, no
 * "overwrite anyway", no silent retry. Renders nothing for any other error.
 */
export function ConflictBanner({ error, onReload }: { error: unknown; onReload: () => void }) {
  if (!(error instanceof ConflictError)) return null;
  return (
    <div role="alert" className="mb-3 border-l-2 border-blood bg-parchment-light px-3 py-2">
      <p>This was changed somewhere else since you opened it, so your change was not saved. Reload to get the latest copy; your unsaved changes here will be lost.</p>
      <button type="button" onClick={onReload} className="min-h-11 text-terracotta underline underline-offset-[0.15em]">
        Reload
      </button>
    </div>
  );
}

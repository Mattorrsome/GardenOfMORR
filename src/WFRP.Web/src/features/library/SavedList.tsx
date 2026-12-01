import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { z } from 'zod';
import { ApiError, ConflictError, apiDelete, apiGet } from '../../lib/api-client';
import { characterSummarySchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { raceLabel } from '../npc-maker/npcDraftAdapter';
import { ConflictBanner } from '../shared/ConflictBanner';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog } from '../shared/ExportDialog';
import { DeleteIcon, EditIcon } from '../shared/icons';
import { InlineError } from '../shared/InlineError';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { Tooltip } from '../shared/Tooltip';

type Summary = z.infer<typeof characterSummarySchema>;

const COPY = {
  npc: { heading: 'NPCs', base: '/npcs', newLabel: 'New NPC', newTip: 'Start a new NPC', empty: 'No saved NPCs yet.' },
  pc: { heading: 'Characters', base: '/characters', newLabel: 'New Character', newTip: 'Start a new character', empty: 'No saved characters yet.' },
} as const;

const TH = 'border-b-2 border-table-rule bg-table-header-bg px-2 py-1 text-left font-display font-normal tracking-[0.03em] text-table-header-fg';
const TD = 'border-b border-table-rule px-2 py-1 align-middle';
/** Race and Edited give way on a phone, so the row never scrolls sideways. */
const WIDE = 'hidden sm:table-cell';

const formatDate = (utc: string) => new Date(utc).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A kind's saved library: search, open, export, delete (spec: saved-library). */
export function SavedList({ kind }: { kind: 'pc' | 'npc' }) {
  const copy = COPY[kind];
  const headingRef = usePageHeading<HTMLHeadingElement>(copy.heading);
  const qc = useQueryClient();
  const queryKey = ['characters', 'list', kind];
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<Summary | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const query = useQuery({
    queryKey,
    queryFn: () => apiGet(`/api/characters?kind=${kind}`, z.array(characterSummarySchema)),
    staleTime: 0,
  });
  const remove = useMutation({
    mutationFn: ({ id, version }: Summary) => apiDelete(`/api/characters/${id}`, { ifMatch: version }),
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    // Already gone elsewhere: nothing left to delete, so drop the row.
    onError: (e, { id }) => {
      if (e instanceof ApiError && e.status === 404) qc.setQueryData<Summary[]>(queryKey, (rows) => rows?.filter((r) => r.id !== id));
    },
  });

  const close = () => dialog.current?.close();
  const newLink = (
    <Tooltip text={copy.newTip}>
      <Link to={`${copy.base}/new`} className="btn btn-primary">
        {copy.newLabel}
      </Link>
    </Tooltip>
  );

  return (
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>
        {copy.heading}
      </h1>
      <ConflictBanner
        error={remove.error}
        onReload={() => {
          remove.reset();
          void query.refetch();
        }}
      />
      {remove.error instanceof ConflictError || (remove.error instanceof ApiError && remove.error.status === 404) ? null : (
        <InlineError error={remove.error} action="delete" />
      )}
      <RulesQueryBoundary query={query}>
        {(items) => {
          const shown = items.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
          return items.length === 0 ? (
            <>
              <p>{copy.empty}</p>
              {newLink}
            </>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <label>
                  <span className="mr-2">Search by name</span>
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="border border-ink bg-parchment-light px-1" />
                </label>
                {newLink}
              </div>
              <table className="w-full border-collapse">
                <caption className="sr-only">{copy.heading}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Name</th>
                    <th scope="col" className={`${TH} ${WIDE}`}>Race</th>
                    <th scope="col" className={`${TH} ${WIDE}`}>Career</th>
                    <th scope="col" className={`${TH} ${WIDE}`}>Edited</th>
                    <th scope="col" className={`${TH} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const href = `${copy.base}/${r.id}`;
                    const career = r.unreadable
                      ? r.unreadable === 'newer_version'
                        ? "Can't open — saved by a newer version"
                        : "Can't open — this save couldn't be read"
                      : (r.careerName ?? '—');
                    return (
                      <tr key={r.id} className="even:bg-table-cell-alt">
                        <th scope="row" className={`${TD} text-left font-semibold [overflow-wrap:anywhere]`}>
                          {r.unreadable ? r.name : <Link to={href}>{r.name}</Link>}
                          {/* A phone has no room for a Career column beside three 44px icons
                              (live check 2026-11-16); exactly one of the two copies is displayed. */}
                          <span className="block font-normal text-[length:var(--fs-small)] text-ink-muted sm:hidden">{career}</span>
                        </th>
                        <td className={`${TD} ${WIDE}`}>{r.race ? raceLabel(r.race) : '—'}</td>
                        <td className={`${TD} ${WIDE}`}>{career}</td>
                        <td className={`${TD} ${WIDE} text-ink-muted`}>{formatDate(r.updatedUtc)}</td>
                        <td className={`${TD} text-right whitespace-nowrap`}>
                          <span className="inline-flex gap-2">
                            {r.unreadable ? null : (
                              <>
                                <Tooltip text={`Edit ${r.name}`} announce={false}>
                                  <Link to={href} className="icon-button" aria-label={`Edit ${r.name}`}>
                                    <EditIcon />
                                  </Link>
                                </Tooltip>
                                <ExportDialog trigger="icon" name={r.name} formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl(r.id)} />
                              </>
                            )}
                            <Tooltip text={`Delete ${r.name} for good, after you confirm`} announce={false}>
                              <button
                                type="button"
                                className="icon-button btn-danger"
                                aria-label={`Delete ${r.name}`}
                                onClick={() => {
                                  setPending(r);
                                  dialog.current?.showModal();
                                }}
                              >
                                <DeleteIcon />
                              </button>
                            </Tooltip>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          );
        }}
      </RulesQueryBoundary>
      <dialog
        ref={dialog}
        aria-labelledby="delete-saved-title"
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => setPending(null)}
      >
        <p id="delete-saved-title" className="mb-3">
          Delete {pending?.name}? This can't be undone.
        </p>
        <div className="flex justify-end gap-2">
          <Tooltip text="Keep it and close this dialog">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text="Permanently delete it">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (pending) remove.mutate(pending);
                close();
              }}
            >
              Delete
            </button>
          </Tooltip>
        </div>
      </dialog>
    </section>
  );
}

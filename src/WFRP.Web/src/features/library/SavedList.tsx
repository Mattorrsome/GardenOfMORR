import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { z } from 'zod';
import { ApiError, ConflictError, apiDelete, apiGet } from '../../lib/api-client';
import { characterSummarySchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { raceLabel } from '../npc-maker/npcDraftAdapter';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ConflictBanner } from '../shared/ConflictBanner';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog, NPC_EXPORT_FORMATS } from '../shared/ExportDialog';
import { DeleteIcon, EditIcon } from '../shared/icons';
import { InlineError } from '../shared/InlineError';
import { NoMatchStatus } from '../shared/RulesListPage';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { Tooltip } from '../shared/Tooltip';
import { useFocusAfterDelete } from '../shared/useFocusAfterDelete';

type Summary = z.infer<typeof characterSummarySchema>;

const COPY = {
  npc: { heading: 'NPCs', base: '/npcs', newLabel: 'New NPC', newTip: 'Start a new NPC', empty: 'No saved NPCs yet.', noMatch: 'No NPCs match.' },
  pc: { heading: 'Characters', base: '/characters', newLabel: 'New Character', newTip: 'Start a new character', empty: 'No saved characters yet.', noMatch: 'No characters match.' },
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
  const searchId = useId();
  const { listRef, focusAfterDelete } = useFocusAfterDelete();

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

  const newLink = (
    <Tooltip text={copy.newTip}>
      <Link to={`${copy.base}/new`} className="btn btn-primary">
        {copy.newLabel}
      </Link>
    </Tooltip>
  );

  return (
    <section ref={listRef} className="mx-auto max-w-4xl">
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
              <div className="mb-3">{newLink}</div>
              <div className="mb-3 flex flex-col">
                <div className="flex control-h items-center gap-2">
                  <label htmlFor={searchId} className="title-label text-[length:var(--fs-h3)]">Search by name</label>
                  <NoMatchStatus text={shown.length === 0 ? copy.noMatch : null} />
                </div>
                <input id={searchId} type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="control-h border border-table-rule bg-parchment-light px-2 py-1 text-ink" />
              </div>
              {shown.length > 0 ? (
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
                  {shown.map((r, i) => {
                    const href = `${copy.base}/${r.id}`;
                    const career = r.unreadable
                      ? r.unreadable === 'newer_version'
                        ? "Can't open — saved by a newer version"
                        : "Can't open — this save couldn't be read"
                      : (r.careerName ?? '—');
                    return (
                      <tr key={r.id} className="even:bg-table-cell-alt">
                        <th scope="row" className={`${TD} text-left font-bold [overflow-wrap:anywhere]`}>
                          {r.unreadable ? r.name : <Link to={href} data-row-focus>{r.name}</Link>}
                          {/* A phone has no room for a Career column beside three icon buttons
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
                                <ExportDialog trigger="icon" name={r.name} formats={kind === 'pc' ? CHARACTER_EXPORT_FORMATS : NPC_EXPORT_FORMATS} urlFor={characterExportUrl(r.id)} />
                              </>
                            )}
                            <ConfirmDialog
                              title={`Delete ${r.name}? This can't be undone.`}
                              confirmLabel="Delete"
                              confirmTooltip="Permanently delete it"
                              onConfirm={() =>
                                remove.mutate(r, {
                                  onSuccess: () => focusAfterDelete(i),
                                  // Already gone: the row was dropped too, so focus moves the same way.
                                  onError: (e) => {
                                    if (e instanceof ApiError && e.status === 404) focusAfterDelete(i);
                                  },
                                })
                              }
                              trigger={(open) => (
                                <Tooltip text={`Delete ${r.name} for good, after you confirm`} announce={false}>
                                  <button type="button" className="icon-button btn-danger" aria-label={`Delete ${r.name}`} onClick={open} data-row-focus={r.unreadable ? true : undefined}>
                                    <DeleteIcon />
                                  </button>
                                </Tooltip>
                              )}
                            />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              ) : null}
            </>
          );
        }}
      </RulesQueryBoundary>
    </section>
  );
}

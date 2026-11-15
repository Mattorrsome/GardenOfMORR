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
import { InlineError } from '../shared/InlineError';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { Tooltip } from '../shared/Tooltip';

type Summary = z.infer<typeof characterSummarySchema>;

const COPY = {
  npc: { heading: 'NPCs', base: '/npcs', newLabel: 'New NPC', empty: 'No saved NPCs yet.' },
  pc: { heading: 'Characters', base: '/characters', newLabel: 'New character', empty: 'No saved characters yet.' },
} as const;

const btn = 'min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink';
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
    <Link to={`${copy.base}/new`} className="inline-flex min-h-11 items-center border border-woodcut bg-blood-dark px-3 text-parchment no-underline">
      {copy.newLabel}
    </Link>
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
              <ul className="list-none p-0">
                {shown.map((r) => (
                  <li key={r.id} className="py-1">
                    {r.unreadable ? (
                      <>
                        <span className="font-semibold">{r.name}</span> <span>{r.unreadable === 'newer_version' ? "Can't open — saved by a newer version" : "Can't open — this save couldn't be read"}</span>
                      </>
                    ) : (
                      <>
                        <Link to={`${copy.base}/${r.id}`}>{r.name}</Link>{' '}
                        <span>{[r.race && raceLabel(r.race), r.careerName].filter(Boolean).join(' · ')}</span>{' '}
                        <span className="text-ink-muted">Edited {formatDate(r.updatedUtc)}</span>{' '}
                        <ExportDialog name={r.name} formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl(r.id)} />
                      </>
                    )}{' '}
                    <Tooltip text="Delete this for good, after you confirm">
                      <button
                        type="button"
                        className="min-h-11 px-2 text-terracotta underline"
                        onClick={() => {
                          setPending(r);
                          dialog.current?.showModal();
                        }}
                      >
                        Delete {r.name}
                      </button>
                    </Tooltip>
                  </li>
                ))}
              </ul>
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
            <button type="button" className={btn} onClick={close}>
              Cancel
            </button>
          </Tooltip>
          <Tooltip text="Permanently delete it">
            <button
              type="button"
              className="min-h-11 border border-woodcut bg-blood-dark px-3 text-parchment"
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

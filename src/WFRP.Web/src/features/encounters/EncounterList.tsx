import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { apiDelete, apiGet, apiPost } from '../../lib/api-client';
import { usePageHeading } from '../../lib/usePageHeading';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ConflictBanner } from '../shared/ConflictBanner';
import { DeleteIcon, EditIcon } from '../shared/icons';
import { NoMatchStatus } from '../shared/RulesListPage';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { encounterListSchema, encounterResponseSchema } from './schemas';
import { InlineError } from '../shared/InlineError';
import { RandomNameButton } from '../shared/RandomNameButton';
import { Tooltip } from '../shared/Tooltip';
import { useFocusAfterDelete } from '../shared/useFocusAfterDelete';

const TH = 'border-b-2 border-table-rule bg-table-header-bg px-2 py-1 text-left font-display font-normal tracking-[0.03em] text-table-header-fg';
const TD = 'border-b border-table-rule px-2 py-1 align-middle';
/** Combatants gives way on a phone, so the row never scrolls sideways. */
const WIDE = 'hidden sm:table-cell';

export function EncounterList() {
  const headingRef = usePageHeading<HTMLHeadingElement>('Encounters');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [blank, setBlank] = useState(false);
  const nameId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const { listRef, focusAfterDelete } = useFocusAfterDelete();
  const query = useQuery({
    queryKey: ['encounters'],
    queryFn: () => apiGet('/api/encounters', encounterListSchema),
    staleTime: 0,
  });
  const create = useMutation({
    mutationFn: (n: string) => apiPost('/api/encounters', { name: n }, encounterResponseSchema),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['encounters'] });
      navigate(`/encounters/${created.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => apiDelete(`/api/encounters/${id}`, { ifMatch: version }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['encounters'] }),
  });

  return (
    <section ref={listRef} className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>
        Encounters
      </h1>
      <form
        className="mb-3 flex flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
          else {
            setBlank(true);
            inputRef.current?.focus();
          }
        }}
      >
        <div className="flex control-h items-center gap-2">
          <label htmlFor={nameId} className="title-label text-[length:var(--fs-h3)]">Encounter name</label>
          <NoMatchStatus text={blank ? 'Name the encounter first.' : null} />
        </div>
        <div className="flex gap-2">
          <input
            id={nameId}
            ref={inputRef}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setBlank(false);
            }}
            maxLength={200}
            className="control-h min-w-0 flex-1 border border-table-rule bg-parchment-light px-2 py-1 text-ink"
          />
          <RandomNameButton tableCode="WFRPCore:encounter-locations" label="Roll a random encounter name" onName={(n) => { setName(n); setBlank(false); }} />
          <Tooltip text="Create an empty encounter with this name">
            <button type="submit" className="btn btn-primary">
              New encounter
            </button>
          </Tooltip>
        </div>
      </form>
      <InlineError error={create.error} action="create the encounter" />
      <ConflictBanner
        error={remove.error}
        onReload={() => {
          remove.reset();
          void query.refetch();
        }}
      />
      <RulesQueryBoundary query={query}>
        {(items) =>
          items.length === 0 ? (
            <p>No encounters yet.</p>
          ) : (
            <table className="w-full border-collapse">
              <caption className="sr-only">Encounters</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Name</th>
                  <th scope="col" className={TH}>Round</th>
                  <th scope="col" className={`${TH} ${WIDE}`}>Combatants</th>
                  <th scope="col" className={`${TH} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((e, i) => (
                  <tr key={e.id} className="even:bg-table-cell-alt">
                    <th scope="row" className={`${TD} text-left font-bold [overflow-wrap:anywhere]`}>
                      <Link to={`/encounters/${e.id}`} data-row-focus>{e.name}</Link>
                    </th>
                    <td className={TD}>{e.round}</td>
                    <td className={`${TD} ${WIDE}`}>{e.combatantCount}</td>
                    <td className={`${TD} text-right whitespace-nowrap`}>
                      <span className="inline-flex gap-2">
                        <Tooltip text={`Edit ${e.name}`} announce={false}>
                          <Link to={`/encounters/${e.id}`} className="icon-button" aria-label={`Edit ${e.name}`}>
                            <EditIcon />
                          </Link>
                        </Tooltip>
                        <ConfirmDialog
                          title={`Delete ${e.name}? This can't be undone.`}
                          confirmLabel="Delete"
                          confirmTooltip="Permanently delete this encounter"
                          onConfirm={() => remove.mutate({ id: e.id, version: e.version }, { onSuccess: () => focusAfterDelete(i) })}
                          trigger={(open) => (
                            <Tooltip text={`Delete ${e.name} for good, after you confirm`} announce={false}>
                              <button type="button" className="icon-button btn-danger" aria-label={`Delete ${e.name}`} onClick={open}>
                                <DeleteIcon />
                              </button>
                            </Tooltip>
                          )}
                        />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </RulesQueryBoundary>
    </section>
  );
}

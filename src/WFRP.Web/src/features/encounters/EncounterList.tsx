import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { apiDelete, apiGet, apiPost } from '../../lib/api-client';
import { usePageHeading } from '../../lib/usePageHeading';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ConflictBanner } from '../shared/ConflictBanner';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { encounterListSchema, encounterResponseSchema } from './schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

export function EncounterList() {
  const headingRef = usePageHeading<HTMLHeadingElement>('Encounters');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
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
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>
        Encounters
      </h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <label>
          <span className="mr-2">Encounter name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className="border border-ink bg-parchment-light px-1" />
        </label>
        <Tooltip text="Create an empty encounter with this name" className="relative ml-2 inline-block">
          <button type="submit" className="btn btn-primary">
            New encounter
          </button>
        </Tooltip>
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
            <ul className="list-none p-0">
              {items.map((e) => (
                <li key={e.id} className="py-1">
                  <Link to={`/encounters/${e.id}`}>{e.name}</Link>: round {e.round}, {e.combatantCount} combatants{' '}
                  <ConfirmDialog
                    title={`Delete ${e.name}?`}
                    confirmLabel="Delete"
                    confirmTooltip="Permanently delete this encounter"
                    onConfirm={() => remove.mutate({ id: e.id, version: e.version })}
                    trigger={(open) => (
                      <Tooltip text="Delete this encounter for good, after you confirm">
                        <button type="button" className="btn btn-danger" onClick={open}>
                          Delete {e.name}
                        </button>
                      </Tooltip>
                    )}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </RulesQueryBoundary>
    </section>
  );
}

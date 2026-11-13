import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api-client';
import { characterResponseSchema, rulesListSchema, statBlockSummarySchema } from '../../lib/schemas';
import { z } from 'zod';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { Tooltip } from '../shared/Tooltip';

const characterList = z.array(characterResponseSchema);
const statBlockList = rulesListSchema(statBlockSummarySchema);

/** Saved characters from `GET /api/characters`, stat blocks from the bestiary list with `q`.
 * The server mints ids and derives `wounds.max`; this panel only names the reference. */
export function AddCombatantPanel({ onAdd }: { onAdd: (body: unknown) => void }) {
  const [q, setQ] = useState('');
  const [count, setCount] = useState(1);
  const characters = useQuery({
    queryKey: ['characters-for-encounter'],
    queryFn: () => apiGet('/api/characters', characterList),
    staleTime: 0,
  });
  const blocks = useQuery({
    queryKey: ['statblocks', q],
    queryFn: () => apiGet(`/api/statblocks${q ? `?q=${encodeURIComponent(q)}` : ''}`, statBlockList),
    // Keep the last list while a new search loads -- the list dims in place instead of collapsing.
    placeholderData: keepPreviousData,
  });

  return (
    <section aria-labelledby="add-heading">
      <h2 id="add-heading">Add combatants</h2>
      <h3>Saved characters</h3>
      <InlineError error={characters.error} action="load characters" />
      <LocalLoader busy={characters.isPending}>
        <ul className="m-0 min-h-11 list-none p-0">
          {characters.data?.map((c) => (
            <li key={c.id}>
              {c.name}{' '}
              <Tooltip text="Add this character to the encounter">
                <button
                  type="button"
                  className="min-h-11 px-2"
                  onClick={() => onAdd({ ref: { type: 'character', id: c.id } })}
                >
                  Add {c.name}
                </button>
              </Tooltip>
            </li>
          ))}
        </ul>
      </LocalLoader>
      <h3>Bestiary</h3>
      <label className="mr-3">
        <span className="mr-1">Search stat blocks</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} className="border border-ink bg-parchment-light px-1" />
      </label>
      <label>
        <span className="mr-1">Copies</span>
        <input
          type="number"
          min={1}
          max={20}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
          className="w-16 border border-ink bg-parchment-light px-1"
        />
      </label>
      <InlineError error={blocks.error} action="load stat blocks" />
      <LocalLoader busy={blocks.isFetching}>
        <ul className="m-0 max-h-64 min-h-11 list-none overflow-y-auto p-0">
          {blocks.data?.items.slice(0, 50).map((s) => (
            <li key={s.slug}>
              {s.name}{' '}
              <Tooltip text="Add this stat block to the encounter, once per copy">
                <button
                  type="button"
                  className="min-h-11 px-2"
                  onClick={() => onAdd({ ref: { type: 'statblock', slug: s.slug }, count })}
                >
                  Add {s.name}
                </button>
              </Tooltip>
            </li>
          ))}
        </ul>
      </LocalLoader>
    </section>
  );
}

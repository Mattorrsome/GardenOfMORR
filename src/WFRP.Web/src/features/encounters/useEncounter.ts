import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost, apiPut } from '../../lib/api-client';
import { characterResponseSchema } from '../../lib/schemas';
import {
  damageResultSchema,
  encounterResponseSchema,
  type DamageResult,
  type EncounterDocument,
  type EncounterResponse,
} from './schemas';

export const encounterKey = (id: string | undefined) => ['encounter', id] as const;

/** A user document, not immutable rules data: normal staleness, unlike the app default. */
export function useEncounter(id: string | undefined) {
  return useQuery({
    queryKey: encounterKey(id),
    queryFn: () => apiGet(`/api/encounters/${id}`, encounterResponseSchema),
    enabled: Boolean(id),
    staleTime: 0,
  });
}

/**
 * The single serialised write queue. TanStack runs mutations that share a `scope.id` one at a time,
 * so every write for an encounter goes out in order; each job reads the LATEST cached document when
 * it actually runs (never the one captured when it was queued), and every response replaces local
 * state. The server document is the truth -- nothing is stored in the browser.
 */
export function useEncounterWriter(id: string) {
  const qc = useQueryClient();
  const key = encounterKey(id);

  const mutation = useMutation({
    scope: { id: `encounter-${id}` },
    mutationFn: (job: (current: EncounterResponse) => Promise<EncounterResponse | DamageResult | void>) => {
      const current = qc.getQueryData<EncounterResponse>(key);
      if (!current) throw new Error('Encounter not loaded');
      return job(current);
    },
    onSuccess: (result) => {
      if (result && 'encounter' in result) qc.setQueryData(key, result.encounter);
      else if (result) qc.setQueryData(key, result);
      else void qc.invalidateQueries({ queryKey: key });
    },
    onError: () => void qc.invalidateQueries({ queryKey: key }),
  });

  /** Whole-document PUT of `edit(latestDocument)`. Never rejects: a failure (a 409 included) is
   * surfaced through `error`, which the runner renders. */
  const edit = (change: (doc: EncounterDocument) => EncounterDocument) =>
    mutation
      .mutateAsync(async (current) => {
        await apiPut(`/api/encounters/${id}`, change(current.document), { ifMatch: current.version });
        return apiGet(`/api/encounters/${id}`, encounterResponseSchema);
      })
      .catch(() => undefined);

  const addCombatant = (body: unknown) =>
    mutation.mutateAsync(() => apiPost(`/api/encounters/${id}/combatants`, body, encounterResponseSchema));

  const applyDamage = (body: unknown) =>
    mutation.mutateAsync(() => apiPost(`/api/encounters/${id}/damage`, body, damageResultSchema)) as Promise<DamageResult>;

  /** Fortune spends and accepted Insanity Points: re-fetch the character, change one field, PUT it
   * through its own schema (no new character endpoint). Queued behind encounter writes. If-Match is the
   * GET's version, so a builder save in between is a 409, never silently overwritten. */
  const writeCharacterState = (characterId: string, change: (state: Record<string, unknown>) => void) =>
    mutation.mutateAsync(async () => {
      const response = await apiGet(`/api/characters/${characterId}`, characterResponseSchema);
      const document = structuredClone(response.document);
      change(document.state as Record<string, unknown>);
      await apiPut(`/api/characters/${characterId}`, document, { ifMatch: response.version });
    });

  /** The 409 banner's Reload: drop the error and replace local state with the server copy. */
  const reload = () => {
    mutation.reset();
    return qc.refetchQueries({ queryKey: key });
  };

  return { edit, addCombatant, applyDamage, writeCharacterState, reload, error: mutation.error, isPending: mutation.isPending };
}

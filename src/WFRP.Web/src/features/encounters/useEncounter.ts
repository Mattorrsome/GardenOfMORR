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

  /** Whole-document PUT of `edit(latestDocument)`. */
  const edit = (change: (doc: EncounterDocument) => EncounterDocument) =>
    mutation.mutateAsync(async (current) => {
      await apiPut(`/api/encounters/${id}`, change(current.document));
      return apiGet(`/api/encounters/${id}`, encounterResponseSchema);
    });

  const addCombatant = (body: unknown) =>
    mutation.mutateAsync(() => apiPost(`/api/encounters/${id}/combatants`, body, encounterResponseSchema));

  const applyDamage = (body: unknown) =>
    mutation.mutateAsync(() => apiPost(`/api/encounters/${id}/damage`, body, damageResultSchema)) as Promise<DamageResult>;

  /** Fortune spends and accepted Insanity Points: re-fetch the character, change one field, PUT it
   * through its own schema (no new character endpoint). Queued behind encounter writes. */
  const writeCharacterState = (characterId: string, change: (state: Record<string, unknown>) => void) =>
    mutation.mutateAsync(async () => {
      const response = await apiGet(`/api/characters/${characterId}`, characterResponseSchema);
      const document = structuredClone(response.document);
      change(document.state as Record<string, unknown>);
      await apiPut(`/api/characters/${characterId}`, document);
    });

  return { edit, addCombatant, applyDamage, writeCharacterState, error: mutation.error, isPending: mutation.isPending };
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost, apiPut } from '../../lib/api-client';
import type { AddCombatantItem } from './AddCombatantsDialog';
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
    // Structural sharing rebuilds changed objects and drops the valid counter key "__proto__".
    structuralSharing: false,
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

  const addCombatants = (items: AddCombatantItem[]) =>
    mutation.mutateAsync(() => apiPost(`/api/encounters/${id}/combatants/batch`, { items }, encounterResponseSchema)) as Promise<EncounterResponse>;

  const post = (path: string, body: unknown) =>
    mutation.mutateAsync((current) =>
      apiPost(`/api/encounters/${id}${path}`, body, encounterResponseSchema, { ifMatch: current.version }),
    ) as Promise<EncounterResponse>;

  /** Rejects with an ApiError coded `initiative_required` (field: the PC ids) when combat needs values. */
  const setMode = (mode: 'edit' | 'run', initiatives?: Record<string, number>) => post('/mode', { mode, initiatives });
  const start = () => post('/start', undefined);
  const end = () => post('/end', undefined);
  const setInitiative = (combatantId: string, initiative: number) =>
    mutation.mutateAsync((current) =>
      apiPut(`/api/encounters/${id}/combatants/${combatantId}/initiative`, { initiative }, { ifMatch: current.version }, encounterResponseSchema),
    ) as Promise<EncounterResponse>;
  const fortuneInitiative = (combatantId: string) => post(`/combatants/${combatantId}/initiative/fortune`, undefined);
  const addManual = (label: string, initiative: number | null) =>
    post('/combatants', { ref: { type: 'manual' }, label, ...(initiative === null ? {} : { initiative }) });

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

  return { edit, addCombatants, setMode, start, end, setInitiative, fortuneInitiative, addManual, applyDamage, writeCharacterState, reload, error: mutation.error, isPending: mutation.isPending };
}

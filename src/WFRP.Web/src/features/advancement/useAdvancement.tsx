import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { apiGet, apiPost, apiPut } from '../../lib/api-client';
import { characterResponseSchema, type CharacterResponse } from '../../lib/schemas';
import { characterStatBlockKey } from '../character-builder/useCharacterStatBlock';
import { advancementActionResponseSchema, advancementSchema, type AdvancementActionResponse } from './schemas';

export const advancementKey = (id: string | undefined) => ['character-advancement', id] as const;

/** The mutation key every advancement write carries (buys, career actions, the tab's PUTs). */
export const advancementWriteKey = (id: string | undefined) => ['advancement-write', id] as const;

/** True while any advancement write for this character is in flight: every action button and the
 * Creation steps wait for it, so no second write races it from a stale version. */
export function useAdvancementWriting(id: string | undefined): boolean {
  return useIsMutating({ mutationKey: advancementWriteKey(id) }) > 0 && id !== undefined;
}

/** The saved character's advancement projection; always refetched (it changes with every action). */
export function useAdvancement(id: string | undefined) {
  return useQuery({
    queryKey: advancementKey(id),
    queryFn: () => apiGet(`/api/characters/${id}/advancement`, advancementSchema),
    enabled: id !== undefined,
    staleTime: 0,
  });
}

/** Writes an action's saved character and fresh projection into the caches; the preview refetches. */
function useWriteBack(id: string) {
  const queryClient = useQueryClient();
  return (character: CharacterResponse) => {
    queryClient.setQueryData(['character', id], character);
    void queryClient.invalidateQueries({ queryKey: characterStatBlockKey(id) });
  };
}

/** One advancement POST at a time (`path` is relative to `/api/characters/{id}`); `run` is a no-op while one is in flight. */
export function useAdvancementAction(id: string, onDone: (r: AdvancementActionResponse, message: string) => void) {
  const queryClient = useQueryClient();
  const writeBack = useWriteBack(id);
  const inFlight = useRef(false);
  const mutation = useMutation({
    mutationKey: advancementWriteKey(id),
    mutationFn: ({ path, body }: { path: string; body: object; message: (r: AdvancementActionResponse) => string }) =>
      apiPost(`/api/characters/${id}${path}`, body, advancementActionResponseSchema),
    onSuccess: (r, { message }) => {
      writeBack(r.character);
      queryClient.setQueryData(advancementKey(id), r.advancement);
      onDone(r, message(r));
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });
  return {
    run(path: string, body: object, message: (r: AdvancementActionResponse) => string, onSuccess?: () => void) {
      if (inFlight.current) return;
      inFlight.current = true;
      mutation.mutate({ path, body, message }, { onSuccess });
    },
    pending: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}

/** A polite live region and the text it last announced. */
export function useAnnouncer() {
  const [message, setMessage] = useState('');
  const region: ReactNode = (
    <p role="status" aria-live="polite" className="sr-only">
      {message}
    </p>
  );
  return { message, announce: setMessage, region };
}

/** The at-once PUTs the tab makes (Award XP, Trappings, the name when locked): `edit` gets a copy of the saved document. */
export function useFieldPut(id: string, saved: CharacterResponse, onSaved?: () => void) {
  const queryClient = useQueryClient();
  const writeBack = useWriteBack(id);
  const mutation = useMutation({
    mutationKey: advancementWriteKey(id),
    mutationFn: (edit: (doc: Record<string, unknown>) => Record<string, unknown>) =>
      apiPut(`/api/characters/${id}`, edit(structuredClone(saved.document)), { ifMatch: saved.version }, characterResponseSchema),
    onSuccess: (updated) => {
      onSaved?.();
      writeBack(updated);
      void queryClient.invalidateQueries({ queryKey: advancementKey(id) });
    },
  });
  return { save: mutation.mutate, pending: mutation.isPending, error: mutation.error };
}

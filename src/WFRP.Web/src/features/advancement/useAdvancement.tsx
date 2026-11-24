import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { apiGet, apiPost, apiPut } from '../../lib/api-client';
import { characterResponseSchema, type CharacterResponse } from '../../lib/schemas';
import { characterStatBlockKey } from '../character-builder/useCharacterStatBlock';
import { advancementActionResponseSchema, advancementSchema, type AdvancementActionResponse } from './schemas';

export const advancementKey = (id: string | undefined) => ['character-advancement', id] as const;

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
    run(path: string, body: object, message: (r: AdvancementActionResponse) => string) {
      if (inFlight.current) return;
      inFlight.current = true;
      mutation.mutate({ path, body, message });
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

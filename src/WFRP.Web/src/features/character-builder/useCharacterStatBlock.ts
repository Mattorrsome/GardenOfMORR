import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../lib/api-client';
import { characterStatBlockSchema } from '../../lib/schemas';
import { characterStatBlockToData } from './characterStatBlockAdapter';

/** The one query key for a saved character's projection -- the builder preview and the print route
 * both read it, so preview, print and export cannot differ. Invalidate it after any write. */
export const characterStatBlockKey = (id: string | undefined) => ['character-statblock', id] as const;

/** A user document, not immutable rules data: normal staleness (`staleTime: 0`), unlike the app default. */
export function useCharacterStatBlock(id: string | undefined) {
  return useQuery({
    queryKey: characterStatBlockKey(id),
    queryFn: () => apiGet(`/api/characters/${id}/statblock`, characterStatBlockSchema),
    select: characterStatBlockToData,
    enabled: Boolean(id),
    staleTime: 0,
  });
}

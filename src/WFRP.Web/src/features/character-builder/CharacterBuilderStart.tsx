import { EMPTY_CHARACTER_DRAFT } from './characterDraftAdapter';
import { CharacterBuilder } from './CharacterBuilder';

/**
 * `/characters/new` (CAP-8): the entry point for a new PC. Unlike `NpcMakerStart.tsx`, there is
 * no 4-path picker and no vampire toggle -- a PC has exactly one entry path, "from scratch"
 * (this story's own Boundaries & Constraints) -- so this screen enters the builder immediately,
 * inline on the same route. It adds no title or wrapper of its own (2026-11-15 feedback): the
 * builder's Name box is the title, and a new character's page is laid out like a saved one's.
 */
export function CharacterBuilderStart() {
  return <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />;
}

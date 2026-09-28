import { usePageHeading } from '../../lib/usePageHeading';
import { EMPTY_CHARACTER_DRAFT } from './characterDraftAdapter';
import { CharacterBuilder } from './CharacterBuilder';

/**
 * `/characters/new` (CAP-8): the entry point for a new PC. Unlike `NpcMakerStart.tsx`, there is
 * no 4-path picker and no vampire toggle -- a PC has exactly one entry path, "from scratch"
 * (this story's own Boundaries & Constraints) -- so this screen enters the builder immediately,
 * inline on the same route, the same "no separate URL for the chosen path" idiom `NpcMakerStart`
 * uses for its own "from scratch" card.
 */
export function CharacterBuilderStart() {
  const headingRef = usePageHeading<HTMLHeadingElement>('New Character');

  return (
    <section className="mx-auto max-w-3xl">
      <h1 ref={headingRef} tabIndex={-1}>
        New Character
      </h1>
      <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />
    </section>
  );
}

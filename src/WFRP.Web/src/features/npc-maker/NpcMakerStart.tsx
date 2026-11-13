import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost } from '../../lib/api-client';
import { npcDraftSchema, rulesListSchema, statBlockDetailSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { EMPTY_NPC_DRAFT, fromStatBlockDetail } from './npcDraftAdapter';
import { NpcMakerBuilder } from './NpcMakerBuilder';
import type { NpcDraft } from '../../lib/schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';

type EntryPath = 'scratch' | 'vampire' | 'template' | 'bestiary';

const listSchema = rulesListSchema(statBlockSummarySchema);

const CARD = 'min-h-11 border border-woodcut p-4 text-left';
const CARD_TITLE = 'block font-display text-[length:var(--fs-h3)] uppercase tracking-[0.04em]';

const ENTRY_CARDS: { path: EntryPath; title: string; cost: string; kind?: string }[] = [
  { path: 'scratch', title: 'As PC from Scratch', cost: '9 steps' },
  { path: 'template', title: 'From a NPC template', cost: 'pick a template', kind: 'NPC' },
  { path: 'bestiary', title: 'From a bestiary entry', cost: 'pick a creature', kind: 'Creature' },
  { path: 'vampire', title: 'From Scratch as A Vampire', cost: "From Night's Dark Masters" },
];

/** A stat block picker for the two stat-block entry paths -- same list shape as the bestiary
 * browser, narrowed by `kind`. */
function StatBlockPicker({ kind, onPick }: { kind: string; onPick: (draft: NpcDraft, label: string) => void }) {
  const query = useQuery({
    queryKey: ['statblocks', 'npc-maker-picker', kind],
    queryFn: () => apiGet(`/api/statblocks?kind=${encodeURIComponent(kind)}`, listSchema),
  });

  // The list only ever offers real slugs, but a stat block can vanish between listing and picking
  // (deleted book, race condition) -- the same 404 `/statblocks/{slug}` (BestiaryDetail) already
  // surfaces via RulesQueryBoundary, reused here since this lookup isn't itself a useQuery.
  const [pickError, setPickError] = useState<unknown>(null);
  // Two picks clicked in quick succession race their fetches -- without this, whichever response
  // lands second wins even if it was the FIRST click, silently seeding the wrong creature.
  const latestRequestId = useRef(0);

  const load = async (slug: string, name: string) => {
    const requestId = ++latestRequestId.current;
    setPickError(null);
    try {
      const detail = await apiGet(`/api/statblocks/${encodeURIComponent(slug)}`, statBlockDetailSchema);
      if (requestId !== latestRequestId.current) return; // superseded by a newer pick
      onPick(fromStatBlockDetail(detail), name);
    } catch (err) {
      if (requestId !== latestRequestId.current) return;
      setPickError(err);
    }
  };

  return (
    <RulesQueryBoundary query={query}>
      {(data) =>
        data.items.length === 0 ? (
          <p>No stat blocks match.</p>
        ) : (
          <>
            {/* A heading can't sit inside a button, so the name's button stretches over the whole card. */}
            <ul className="grid gap-3">
              {data.items.map((s: StatBlockSummary) => (
                <li key={s.slug} className={`${CARD} relative hover:bg-parchment-mid`}>
                  <h2 className={CARD_TITLE}>
                    {/* No `relative` on the wrapper: the button's ::after must stretch over the whole card. */}
                    <Tooltip text={`Start an NPC from ${s.name}`} announce={false} className="inline-block">
                      <button
                        type="button"
                        onClick={() => void load(s.slug, s.name)}
                        className="min-h-11 text-left text-terracotta after:absolute after:inset-0"
                      >
                        {s.name}
                      </button>
                    </Tooltip>
                  </h2>
                  {s.description ? <p className="mt-1 text-[length:var(--fs-small)] text-ink-muted">{s.description}</p> : null}
                </li>
              ))}
            </ul>
            <InlineError error={pickError} action="start this NPC" />
          </>
        )
      }
    </RulesQueryBoundary>
  );
}

/**
 * `/npcs/new`: the four entry paths (EXPERIENCE.md "NPC Maker start"). Choosing a path enters the
 * builder *inline, on this same route* -- the mockup's own URL bar shows `/npcs/new` for the
 * two-pane builder too. Changing path afterwards means starting over, stated on the page rather
 * than discovered (`entry-card`, DESIGN.md).
 */
export function NpcMakerStart() {
  const headingRef = usePageHeading<HTMLHeadingElement>('NPC Maker');
  const [entryPath, setEntryPath] = useState<EntryPath | null>(null);
  const [vampireError, setVampireError] = useState<unknown>(null);
  const [seed, setSeed] = useState<{ draft: NpcDraft; label: string } | null>(null);

  const startOver = () => {
    setEntryPath(null);
    setSeed(null);
    setVampireError(null);
  };

  const pick = async (path: EntryPath) => {
    // NDM Chapter VII's customisation method has no designed UI entry point yet, so the vampire
    // path rolls a full vampire NPC up front -- the same async-seed-then-enter-builder shape the
    // stat-block paths use via `StatBlockPicker`'s `load()`.
    if (path === 'vampire') {
      setVampireError(null);
      try {
        const draft = await apiPost('/api/npcs/generate', { draft: EMPTY_NPC_DRAFT, randomiseAll: true, vampire: true }, npcDraftSchema);
        setEntryPath(path);
        setSeed({ draft, label: 'From Scratch as A Vampire' });
      } catch (err) {
        setVampireError(err);
      }
      return;
    }

    setEntryPath(path);
    if (path === 'scratch') {
      setSeed({ draft: EMPTY_NPC_DRAFT, label: 'As PC from Scratch' });
    }
  };

  if (entryPath && seed) {
    return <NpcMakerBuilder initialDraft={seed.draft} initialName="" entryLabel={seed.label} />;
  }

  if (entryPath === 'template' || entryPath === 'bestiary') {
    const card = ENTRY_CARDS.find((c) => c.path === entryPath)!;
    return (
      <section className="mx-auto max-w-2xl">
        <h1 ref={headingRef} tabIndex={-1}>
          NPC Maker
        </h1>
        <p className="mb-2 text-[length:var(--fs-small)] text-ink-muted">
          {card.title}.{' '}
          <Tooltip text="Go back and pick a different starting point">
            <button type="button" onClick={startOver} className="min-h-11 text-terracotta underline underline-offset-[0.15em]">Start over</button>
          </Tooltip>
        </p>
        <StatBlockPicker kind={card.kind!} onPick={(draft, label) => setSeed({ draft, label: `${card.title} — ${label}` })} />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 ref={headingRef} tabIndex={-1}>
        NPC Maker
      </h1>

      <p className="mb-1">Create a New Warhammer Fantasy Roleplay Second Edition NPC</p>
      <p className="mb-3">How would you like to start?</p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ENTRY_CARDS.map((card) => (
          <Tooltip key={card.path} text={`Start an NPC: ${card.title}`} announce={false} className="relative block">
            <button
              type="button"
              onClick={() => void pick(card.path)}
              className={`${CARD} h-full w-full bg-parchment-light text-ink hover:bg-parchment-mid`}
            >
              <span className={CARD_TITLE}>{card.title}</span>
              <span className="block text-[length:var(--fs-small)] text-ink-muted">{card.cost}</span>
            </button>
          </Tooltip>
        ))}
      </div>

      <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
        Changing path after picking one means starting over.
      </p>
      <InlineError error={vampireError} action="generate a vampire" />
    </section>
  );
}

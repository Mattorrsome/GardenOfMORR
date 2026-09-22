import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, ApiError } from '../../lib/api-client';
import { rulesListSchema, statBlockDetailSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { EMPTY_NPC_DRAFT, fromStatBlockDetail } from './npcDraftAdapter';
import { NpcMakerBuilder } from './NpcMakerBuilder';
import type { NpcDraft } from '../../lib/schemas';

type EntryPath = 'scratch' | 'template' | 'bestiary' | 'creature';

const listSchema = rulesListSchema(statBlockSummarySchema);

const ENTRY_CARDS: { path: EntryPath; title: string; cost: string; kind?: string }[] = [
  { path: 'scratch', title: 'From scratch', cost: '9 steps' },
  { path: 'template', title: 'From a Common NPC template', cost: 'pick a template', kind: 'NPC' },
  { path: 'bestiary', title: 'From a bestiary stat block', cost: 'pick a creature', kind: 'Creature' },
  { path: 'creature', title: 'From a creature stat block + creature career', cost: 'pick a creature', kind: 'Creature' },
];

/** A stat block picker for the three non-scratch entry paths -- same list shape as the bestiary
 * browser, narrowed by `kind`. */
function StatBlockPicker({ kind, onPick }: { kind: string; onPick: (draft: NpcDraft, label: string) => void }) {
  const query = useQuery({
    queryKey: ['statblocks', 'npc-maker-picker', kind],
    queryFn: () => apiGet(`/api/statblocks?kind=${encodeURIComponent(kind)}`, listSchema),
  });

  // The list only ever offers real slugs, but a stat block can vanish between listing and picking
  // (deleted book, race condition) -- the same 404 `/statblocks/{slug}` (BestiaryDetail) already
  // surfaces via RulesQueryBoundary, reused here since this lookup isn't itself a useQuery.
  const [pickError, setPickError] = useState<string | null>(null);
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
      const label = err instanceof ApiError ? err.code : 'Error';
      const message = err instanceof Error ? err.message : 'Something went wrong loading this stat block.';
      setPickError(`${label}: ${message}`);
    }
  };

  return (
    <RulesQueryBoundary query={query}>
      {(data) =>
        data.items.length === 0 ? (
          <p>No stat blocks match.</p>
        ) : (
          <>
            <ul>
              {data.items.map((s: StatBlockSummary) => (
                <li key={s.slug}>
                  <button
                    type="button"
                    onClick={() => void load(s.slug, s.name)}
                    className="min-h-11 py-1 text-terracotta underline underline-offset-[0.15em]"
                  >
                    {s.name}
                  </button>
                </li>
              ))}
            </ul>
            {pickError ? <p role="alert">{pickError}</p> : null}
          </>
        )
      }
    </RulesQueryBoundary>
  );
}

/**
 * `/npcs/new`: the four entry paths plus the vampire toggle (EXPERIENCE.md "NPC Maker start").
 * Choosing a path enters the builder *inline, on this same route* -- the mockup's own URL bar
 * shows `/npcs/new` for the two-pane builder too. Changing path afterwards means starting over,
 * stated on the card rather than discovered (`entry-card`, DESIGN.md).
 */
export function NpcMakerStart() {
  const headingRef = usePageHeading<HTMLHeadingElement>('NPC Maker');
  const [entryPath, setEntryPath] = useState<EntryPath | null>(null);
  const [vampire, setVampire] = useState(false);
  const [vampireBlocked, setVampireBlocked] = useState(false);
  const [seed, setSeed] = useState<{ draft: NpcDraft; label: string } | null>(null);

  const startOver = () => {
    setEntryPath(null);
    setSeed(null);
    setVampireBlocked(false);
  };

  const pick = (path: EntryPath) => {
    if (vampire) {
      // "No generation call is made and the UI communicates the path isn't built yet" -- the
      // toggle blocks *here*, before any draft or `/api/npcs/generate` call exists.
      setVampireBlocked(true);
      return;
    }

    setEntryPath(path);
    if (path === 'scratch') {
      setSeed({ draft: EMPTY_NPC_DRAFT, label: 'From scratch' });
    }
  };

  if (entryPath && seed) {
    return <NpcMakerBuilder initialDraft={seed.draft} initialName="" entryLabel={seed.label} onStartOver={startOver} />;
  }

  if (entryPath && entryPath !== 'scratch') {
    const card = ENTRY_CARDS.find((c) => c.path === entryPath)!;
    return (
      <section className="mx-auto max-w-2xl">
        <h1 ref={headingRef} tabIndex={-1}>
          NPC Maker
        </h1>
        <p className="mb-2 text-[length:var(--fs-small)] text-ink-muted">
          {card.title}. <button type="button" onClick={startOver} className="min-h-11 text-terracotta underline underline-offset-[0.15em]">Start over</button>
        </p>
        <StatBlockPicker kind={card.kind!} onPick={(draft, label) => setSeed({ draft, label: `${card.title} — ${label}` })} />
        {entryPath === 'creature' ? (
          <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
            Creature-career picking isn&apos;t wired up yet — the starting career step stays
            unrolled until a real Career is chosen or rolled for the seeded race.
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 ref={headingRef} tabIndex={-1}>
        NPC Maker
      </h1>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ENTRY_CARDS.map((card) => (
          <button
            key={card.path}
            type="button"
            onClick={() => pick(card.path)}
            className="min-h-11 border border-woodcut bg-parchment-light p-4 text-left hover:bg-parchment-mid"
          >
            <span className="block text-[length:var(--fs-h3)] [font-variant-caps:all-small-caps]">{card.title}</span>
            <span className="block text-[length:var(--fs-small)] text-ink-muted">{card.cost}</span>
          </button>
        ))}
      </div>

      <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
        Changing path after picking one means starting over.
      </p>

      <label className="mt-4 flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={vampire} onChange={(e) => { setVampire(e.target.checked); setVampireBlocked(false); }} />
        Vampire (NDM)
      </label>
      {vampire ? (
        <p className="text-[length:var(--fs-small)] text-blood">This path isn&apos;t built yet.</p>
      ) : null}
      {vampireBlocked ? (
        <p role="alert" className="text-[length:var(--fs-small)] text-blood">
          Vampire generation is not available yet — no NPC was generated.
        </p>
      ) : null}
    </section>
  );
}

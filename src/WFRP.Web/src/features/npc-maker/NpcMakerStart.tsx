import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost, ApiError } from '../../lib/api-client';
import { npcDraftSchema, rulesListSchema, statBlockDetailSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { EMPTY_NPC_DRAFT, fromStatBlockDetail } from './npcDraftAdapter';
import { NpcMakerBuilder } from './NpcMakerBuilder';
import type { NpcDraft } from '../../lib/schemas';

type EntryPath = 'scratch' | 'template' | 'bestiary' | 'creature';

const listSchema = rulesListSchema(statBlockSummarySchema);

const CARD = 'min-h-11 border border-woodcut p-4 text-left';
const CARD_TITLE = 'block font-display text-[length:var(--fs-h3)] uppercase tracking-[0.04em]';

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
  const [vampireError, setVampireError] = useState<string | null>(null);
  const [seed, setSeed] = useState<{ draft: NpcDraft; label: string } | null>(null);

  const startOver = () => {
    setEntryPath(null);
    setSeed(null);
    setVampireError(null);
  };

  const pick = async (path: EntryPath) => {
    // The vampire toggle only wires up the randomised path (NDM Chapter VII's customisation
    // method has no designed UI entry point yet -- EXPERIENCE.md never covers it beyond the
    // toggle, so it ships as an API capability only). "From scratch" + the toggle rolls a full
    // vampire NPC up front, the same async-seed-then-enter-builder shape the other three entry
    // cards already use via `StatBlockPicker`'s `load()`.
    if (vampire && path === 'scratch') {
      setVampireError(null);
      try {
        const draft = await apiPost('/api/npcs/generate', { draft: EMPTY_NPC_DRAFT, randomiseAll: true, vampire: true }, npcDraftSchema);
        setEntryPath(path);
        setSeed({ draft, label: 'From scratch — As Vampire' });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Something went wrong generating this vampire.';
        setVampireError(message);
      }
      return;
    }

    // The three non-scratch paths seed from an existing stat block/template and have no vampire
    // overlay wiring -- proceeding would silently drop the vampire choice and hand back an
    // ordinary NPC. Cards are also `disabled` below for the same three paths; this is the
    // defense-in-depth guard for a programmatic `pick()` call.
    if (vampire && path !== 'scratch') {
      setVampireError('A vampire can only be rolled "From scratch" -- pick that, or turn off As Vampire.');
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
        {ENTRY_CARDS.map((card) => {
          const blocked = vampire && card.path !== 'scratch';
          return (
            <button
              key={card.path}
              type="button"
              disabled={blocked}
              onClick={() => void pick(card.path)}
              className={`${CARD} bg-parchment-light text-ink hover:bg-parchment-mid disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-parchment-light`}
            >
              <span className={CARD_TITLE}>{card.title}</span>
              <span className="block text-[length:var(--fs-small)] text-ink-muted">
                {blocked ? 'Not available as Vampire' : card.cost}
              </span>
            </button>
          );
        })}
        {/* A toggle, not an entry path: it overlays "From scratch" (the only path with vampire wiring). */}
        <button
          type="button"
          aria-pressed={vampire}
          onClick={() => { setVampire(!vampire); setVampireError(null); }}
          className={`${CARD} ${vampire ? 'border-l-4 border-l-blood bg-ink text-parchment' : 'bg-parchment-light text-ink hover:bg-parchment-mid'}`}
        >
          <span className={CARD_TITLE}>{vampire ? <span aria-hidden="true">✓ </span> : null}As Vampire</span>
          <span className={`block text-[length:var(--fs-small)] ${vampire ? 'text-parchment' : 'text-ink-muted'}`}>
            From Night&apos;s Dark Masters
          </span>
        </button>
      </div>

      <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
        Changing path after picking one means starting over.
      </p>
      {vampireError ? (
        <p role="alert" className="text-[length:var(--fs-small)] text-blood">
          Couldn&apos;t generate a vampire: {vampireError}
        </p>
      ) : null}
    </section>
  );
}

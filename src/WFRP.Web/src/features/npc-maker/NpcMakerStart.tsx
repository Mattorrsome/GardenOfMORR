import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { apiGet, apiPost } from '../../lib/api-client';
import { npcDraftSchema, rulesListSchema, statBlockDetailSchema, statBlockSummarySchema, type StatBlockSummary } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { EMPTY_NPC_DRAFT, fromStatBlockDetail } from './npcDraftAdapter';
import { NpcMakerBuilder } from './NpcMakerBuilder';
import type { NpcDraft } from '../../lib/schemas';
import { BackButton } from '../shared/BuilderBar';
import { LocalLoader } from '../shared/LocalLoader';
import { InlineError } from '../shared/InlineError';
import { NoMatchStatus } from '../shared/RulesListPage';
import { Tooltip } from '../shared/Tooltip';

/** Router state from a bestiary page's "Make NPC from this": seeds the Maker from that stat block. */
export type NpcStartState = { fromStatBlock: { slug: string; kind: 'Creature' | 'NPC' } };

type EntryPath = 'scratch' | 'vampire' | 'template' | 'bestiary';

const listSchema = rulesListSchema(statBlockSummarySchema);

const CARD = 'control-h border border-woodcut p-4 text-left';
const CARD_TITLE = 'block font-display text-[length:var(--fs-h3)] uppercase tracking-[0.04em]';

const ENTRY_CARDS: { path: EntryPath; title: string; cost: string; kind?: string }[] = [
  { path: 'scratch', title: 'From Scratch (as a PC)', cost: '9 Steps' },
  { path: 'template', title: 'From an NPC Template', cost: 'Pick a Template', kind: 'NPC' },
  { path: 'bestiary', title: 'From a Bestiary Entry', cost: 'Pick a Creature', kind: 'Creature' },
  { path: 'vampire', title: 'From Scratch as A Vampire', cost: "From Night's Dark Masters" },
];

/** A stat block picker for the two stat-block entry paths -- same list shape as the bestiary
 * browser, narrowed by `kind`. */
function StatBlockPicker({ kind, onPick, initialSlug }: { kind: string; onPick: (draft: NpcDraft) => void; initialSlug?: string }) {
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
  const [search, setSearch] = useState('');
  const searchId = useId();

  const load = async (slug: string) => {
    const requestId = ++latestRequestId.current;
    setPickError(null);
    try {
      const detail = await apiGet(`/api/statblocks/${encodeURIComponent(slug)}`, statBlockDetailSchema);
      if (requestId !== latestRequestId.current) return; // superseded by a newer pick
      onPick(fromStatBlockDetail(detail));
    } catch (err) {
      if (requestId !== latestRequestId.current) return;
      setPickError(err);
    }
  };

  // Once on mount (the ref keeps StrictMode's second effect run from fetching twice).
  const loadedInitial = useRef(false);
  // While the seed loads, the full list must not flash before the builder replaces it.
  const [seeding, setSeeding] = useState(!!initialSlug);
  useEffect(() => {
    if (initialSlug && !loadedInitial.current) {
      loadedInitial.current = true;
      void load(initialSlug).finally(() => setSeeding(false));
    }
  }, []);

  if (seeding) {
    return (
      <LocalLoader busy label="Loading…">
        <div className="min-h-24" />
      </LocalLoader>
    );
  }

  return (
    <RulesQueryBoundary query={query}>
      {(data) => {
        const needle = search.trim().toLowerCase();
        const filtered = data.items.filter((s: StatBlockSummary) => s.name.toLowerCase().includes(needle));
        return data.items.length === 0 ? (
          <p>No stat blocks match.</p>
        ) : (
          <>
            <div className="mb-4 flex flex-col">
              <div className="flex control-h items-center gap-2">
                <label htmlFor={searchId} className="title-label text-[length:var(--fs-h3)]">Search</label>
                <NoMatchStatus text={filtered.length === 0 ? 'No stat blocks match.' : null} />
              </div>
              <input
                id={searchId}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="control-h border border-table-rule bg-parchment-light px-2 py-1 text-ink"
              />
            </div>
            {/* A heading can't sit inside a button, so the name's button stretches over the whole card. */}
            <ul className="grid gap-3">
              {filtered.map((s: StatBlockSummary) => (
                <li key={s.slug} className={`${CARD} relative hover:bg-parchment-mid`}>
                  <h2 className={CARD_TITLE}>
                    {/* No `relative` on the wrapper: the button's ::after must stretch over the whole card. */}
                    <Tooltip text={`Start an NPC from ${s.name}`} announce={false} className="inline-block">
                      <button
                        type="button"
                        onClick={() => void load(s.slug)}
                        className="control-h text-left text-terracotta after:absolute after:inset-0"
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
        );
      }}
    </RulesQueryBoundary>
  );
}

/**
 * `/npcs/new`: the four entry paths (EXPERIENCE.md "NPC Maker start"). Choosing a path enters the
 * builder *inline, on this same route* -- the mockup's own URL bar shows `/npcs/new` for the
 * two-pane builder too. Changing path afterwards means starting over, stated on the page rather
 * than discovered (`entry-card`, DESIGN.md). The chosen path is not carried into the builder as a
 * label (2026-11-15 feedback); a pick page's Back returns to the four cards.
 */
export function NpcMakerStart() {
  const headingRef = usePageHeading<HTMLHeadingElement>('NPC Maker');
  const navigate = useNavigate();
  const from = (useLocation().state as NpcStartState | null)?.fromStatBlock;
  // Held in state so Back to Start Options can forget it: a later picker must not auto-load it again.
  const [initialSlug, setInitialSlug] = useState(from?.slug);
  const [entryPath, setEntryPath] = useState<EntryPath | null>(from ? (from.kind === 'Creature' ? 'bestiary' : 'template') : null);
  // history.state outlives reload/Back/Forward and would re-seed: clear it once consumed (same
  // pathname, so the unsaved-work blocker stays quiet). The ref makes it one-shot under StrictMode.
  const clearedState = useRef(false);
  useEffect(() => {
    if (from && !clearedState.current) {
      clearedState.current = true;
      navigate('/npcs/new', { replace: true, state: null });
    }
  }, []);
  const [vampireError, setVampireError] = useState<unknown>(null);
  const [seed, setSeed] = useState<NpcDraft | null>(null);

  const startOver = () => {
    setInitialSlug(undefined);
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
        setSeed(draft);
      } catch (err) {
        setVampireError(err);
      }
      return;
    }

    setEntryPath(path);
    if (path === 'scratch') {
      setSeed(EMPTY_NPC_DRAFT);
    }
  };

  if (entryPath && seed) {
    return <NpcMakerBuilder initialDraft={seed} initialName="" />;
  }

  if (entryPath === 'template' || entryPath === 'bestiary') {
    const card = ENTRY_CARDS.find((c) => c.path === entryPath)!;
    return (
      <section className="mx-auto max-w-2xl">
        <BackButton label="Back to Start Options" onBack={startOver} />
        <h1 ref={headingRef} tabIndex={-1}>
          NPC Maker
        </h1>
        <StatBlockPicker kind={card.kind!} onPick={setSeed} initialSlug={initialSlug} />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <BackButton label="Back to NPCs" onBack={() => navigate('/npcs')} />
      <h1 ref={headingRef} tabIndex={-1}>
        NPC Maker
      </h1>

      <p className="lead-ask mb-3">How would you like to start?</p>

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

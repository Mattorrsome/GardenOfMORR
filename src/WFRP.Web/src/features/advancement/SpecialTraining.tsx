import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, SpecPrompt, type BuyProps } from './ActionButton';
import { boughtMessage, undidMessage } from './messages';
import type { Advancement } from './schemas';

const skillsSchema = rulesListSchema(z.object({ slug: z.string(), name: z.string(), characteristic: z.string(), isGrouped: z.boolean() }));
const talentsSchema = rulesListSchema(z.object({ slug: z.string(), name: z.string(), maxTimes: z.number().nullable() }));

// ponytail: results capped at 20 and shown only once something is typed; a paged list if the cap bites.
const LIMIT = 20;

type Known = { skills: { slug: string; spec: string | null }[]; talents: Record<string, number> };
type Result = { kind: 'skill' | 'talent'; slug: string; name: string; characteristic: string | null; isGrouped: boolean };

/** Special Training (closed disclosure): a skill or talent from outside the current career for 200 XP.
 * The search only shortens the list -- the server still judges every purchase (AD-13). */
export function SpecialTraining({ purchases, known, buy }: { purchases: Advancement['specialTraining']; known: Known; buy?: BuyProps }) {
  const panelId = useId();
  const searchId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState<string | null>(null);

  const skills = useQuery({ queryKey: ['special-training', 'skills'], queryFn: () => apiGet('/api/skills', skillsSchema), staleTime: Infinity, enabled: open });
  const talents = useQuery({ queryKey: ['special-training', 'talents'], queryFn: () => apiGet('/api/talents', talentsSchema), staleTime: Infinity, enabled: open });

  const names = new Map<string, string>([
    ...(skills.data?.items ?? []).map((s) => [`skill:${s.slug}`, s.name] as const),
    ...(talents.data?.items ?? []).map((t) => [`talent:${t.slug}`, t.name] as const),
  ]);

  const q = query.trim().toLowerCase();
  const results: Result[] = q === '' ? [] : [
    ...(skills.data?.items ?? [])
      .filter((s) => s.name.toLowerCase().includes(q) && (s.isGrouped || !known.skills.some((k) => k.slug === s.slug)))
      .map((s) => ({ kind: 'skill' as const, slug: s.slug, name: s.name, characteristic: s.characteristic, isGrouped: s.isGrouped })),
    // A talent is taken once unless it says otherwise (the engine refuses a second time).
    ...(talents.data?.items ?? [])
      .filter((t) => t.name.toLowerCase().includes(q) && (known.talents[t.slug] ?? 0) < (t.maxTimes ?? 1))
      .map((t) => ({ kind: 'talent' as const, slug: t.slug, name: t.name, characteristic: null, isGrouped: false })),
  ].slice(0, LIMIT);

  const purchase = (r: Result, spec: string | null) => {
    const body = r.kind === 'skill'
      ? { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: r.slug, spec }
      : { kind: 'specialTraining', specialTrainingKind: 'talent', talentSlug: r.slug };
    buy!.run('/advance', body, boughtMessage(spec ? `${r.name} (${spec})` : r.name));
    setAsking(null);
  };

  return (
    <section className="mb-3">
      <Tooltip text={open ? 'Hide Special Training' : 'Show Special Training: skills and talents from outside this career'}>
        <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} data-state={open ? 'open' : 'closed'} onClick={() => setOpen(!open)}>
          Special Training <span aria-hidden="true" className="caret ml-1" />
        </button>
      </Tooltip>
      {open ? (
        <div id={panelId} className="mt-2">
          {purchases.length > 0 ? (
            <ul className="mb-2 flex flex-wrap gap-2">
              {purchases.map((p) => {
                const kind = p.kind === 'specialTrainingTalent' ? 'talent' : 'skill';
                const name = names.get(`${kind}:${p.target}`) ?? p.target;
                const label = p.spec ? `${name} (${p.spec})` : name;
                return (
                  <li key={p.index} className="inline-flex items-center gap-1 border border-woodcut bg-parchment-light px-2 py-1">
                    <span>{label}</span>
                    {buy ? (
                      <ActionButton glyph="remove" label={`Undo ${label}`} tooltip="Bought as Special Training: outside this career, 200 XP" buy={buy}
                        onRun={() => buy.run(`/purchases/${p.index}/undo`, {}, undidMessage(label))}>
                        <span aria-hidden="true">✕</span>
                      </ActionButton>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          <label htmlFor={searchId} className="mr-2 [font-variant-caps:all-small-caps]">
            Search skills and talents
          </label>
          <input id={searchId} type="search" className="control-h" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="mt-2">
            {results.map((r) => {
              const key = `${r.kind}:${r.slug}`;
              return (
                <li key={key} className="flex flex-wrap items-center gap-2 border-b border-table-rule py-1">
                  <span className="font-semibold">{r.name}</span>
                  {r.characteristic ? <span className="text-ink-muted">{r.characteristic}</span> : null}
                  <span>200 XP</span>
                  {buy ? (
                    <ActionButton label={`Buy ${r.name} as Special Training`} tooltip={`Buy ${r.name} as Special Training for 200 XP`} buy={buy}
                      expanded={r.isGrouped ? asking === key : undefined}
                      onRun={() => (r.isGrouped ? setAsking(asking === key ? null : key) : purchase(r, null))}>
                      Buy
                    </ActionButton>
                  ) : null}
                  {buy && asking === key ? <SpecPrompt buy={buy} onBuy={(spec) => purchase(r, spec)} /> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

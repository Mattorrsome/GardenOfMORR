import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { ActionButton, SpecPrompt, type BuyProps } from './ActionButton';
import { FilteredList, ListDialog } from './ListDialog';
import { boughtMessage, undidMessage } from './messages';
import type { Advancement } from './schemas';

const skillsSchema = rulesListSchema(z.object({ slug: z.string(), name: z.string(), characteristic: z.string(), isGrouped: z.boolean() }));
const talentsSchema = rulesListSchema(z.object({ slug: z.string(), name: z.string(), maxTimes: z.number().nullable() }));

type Known = { skills: { slug: string; spec: string | null }[]; talents: Record<string, number> };
type Result = { kind: 'skill' | 'talent'; key: string; slug: string; name: string; characteristic: string | null; isGrouped: boolean };

// Same keys in the section and the dialog body: one fetch, shared cache.
function useLists(enabled: boolean) {
  const skills = useQuery({ queryKey: ['special-training', 'skills'], queryFn: () => apiGet('/api/skills', skillsSchema), staleTime: Infinity, enabled });
  const talents = useQuery({ queryKey: ['special-training', 'talents'], queryFn: () => apiGet('/api/talents', talentsSchema), staleTime: Infinity, enabled });
  return { skills: skills.data?.items ?? [], talents: talents.data?.items ?? [], error: skills.error ?? talents.error, pending: skills.isPending || talents.isPending };
}

/** Special Training: the bought chips sit on the page; the full list of skills and talents from
 * outside the current career opens in a dialog for 200 XP each. The list only shortens the
 * choice -- the server still judges every purchase (AD-13). */
export function SpecialTraining({ purchases, known, buy }: { purchases: Advancement['specialTraining']; known: Known; buy?: BuyProps }) {
  // Chip names need the lists too, but only once something has been bought.
  const lists = useLists(purchases.length > 0);
  const names = new Map<string, string>([
    ...lists.skills.map((s) => [`skill:${s.slug}`, s.name] as const),
    ...lists.talents.map((t) => [`talent:${t.slug}`, t.name] as const),
  ]);

  return (
    <section className="mb-3">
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
      <ListDialog trigger="Special Training…" tooltip="Skills and talents from outside this career, 200 XP each" title="Special Training">
        {() => <Picker known={known} buy={buy} />}
      </ListDialog>
    </section>
  );
}

function Picker({ known, buy }: { known: Known; buy?: BuyProps }) {
  const lists = useLists(true);
  const [asking, setAsking] = useState<string | null>(null);
  const [messageAtOpen] = useState(buy?.message);
  const [errorAtOpen] = useState(buy?.error);

  const items: Result[] = [
    ...lists.skills
      .filter((s) => s.isGrouped || !known.skills.some((k) => k.slug === s.slug))
      .map((s) => ({ kind: 'skill' as const, key: `skill:${s.slug}`, slug: s.slug, name: s.name, characteristic: s.characteristic, isGrouped: s.isGrouped })),
    // A talent is taken once unless it says otherwise (the engine refuses a second time).
    ...lists.talents
      .filter((t) => (known.talents[t.slug] ?? 0) < (t.maxTimes ?? 1))
      .map((t) => ({ kind: 'talent' as const, key: `talent:${t.slug}`, slug: t.slug, name: t.name, characteristic: null, isGrouped: false })),
  ];

  const purchase = (r: Result, spec: string | null) => {
    const body = r.kind === 'skill'
      ? { kind: 'specialTraining', specialTrainingKind: 'skill', skillSlug: r.slug, spec }
      : { kind: 'specialTraining', specialTrainingKind: 'talent', talentSlug: r.slug };
    buy!.run('/advance', body, boughtMessage(spec ? `${r.name} (${spec})` : r.name));
    setAsking(null);
  };

  return (
    <>
      <InlineError error={lists.error} action="load the skills and talents" />
      {lists.pending ? <LocalLoader busy label="Loading…">{null}</LocalLoader> : null}
      {lists.pending || lists.error ? null : <FilteredList
        searchLabel="Search skills and talents"
        kinds={[{ kind: 'skill', label: 'Skills' }, { kind: 'talent', label: 'Talents' }]}
        items={items}
        row={(r) => (
          <span className="ml-3 inline-flex flex-wrap items-center gap-2">
            {r.characteristic ? <span className="text-ink-muted">{r.characteristic}</span> : null}
            <span>200 XP</span>
            {buy ? (
              <ActionButton label={`Buy ${r.name} as Special Training`} tooltip={`Buy ${r.name} as Special Training for 200 XP`} buy={buy}
                expanded={r.isGrouped ? asking === r.key : undefined}
                onRun={() => (r.isGrouped ? setAsking(asking === r.key ? null : r.key) : purchase(r, null))}>
                Buy
              </ActionButton>
            ) : null}
            {buy && asking === r.key ? <SpecPrompt buy={buy} onBuy={(spec) => purchase(r, spec)} /> : null}
          </span>
        )}
      />}
      <p role="status" className="mt-2">{buy?.message !== messageAtOpen ? buy?.message : null}</p>
      <InlineError error={buy?.error !== errorAtOpen ? buy?.error : null} action="buy" />
    </>
  );
}

import { useQueries, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, type RunAction } from './ActionButton';
import { trappingsAddedMessage } from './messages';
import { PickGroups, type Picks } from './PickGroups';
import { entryGroupSchema } from './schemas';

type Doc = Record<string, unknown>;
type Equipment = {
  weapons: { weaponSlug: string; craftsmanship: string; equipped: boolean }[];
  armour: { armourSlug: string; craftsmanship: string }[];
  trappings: { trappingSlug: string; quantity: number }[];
};
type Text = { text: string; quantity: number };
type Kind = 'weapons' | 'armour' | 'trappings';

/** The stat block's resolved names (the server title-cases an unresolved slug, so nothing here does). */
export type ItemNames = Record<Kind, { slug: string; name: string }[]>;

/** Adding the starting career's trappings late (Plan 2 decided 7): its trapping picks, then the POST. */
export type AddStarting = { careerName: string; careerSlug: string; characterId: string; run: RunAction; pending: boolean };

const itemList = rulesListSchema(z.object({ slug: z.string(), name: z.string() }));
const SOURCES: { kind: Kind; path: string }[] = [
  { kind: 'weapons', path: '/api/weapons' },
  { kind: 'armour', path: '/api/armour' },
  { kind: 'trappings', path: '/api/trappings' },
];
// ponytail: results capped at 20 and shown only once something is typed; a paged list if the cap bites.
const LIMIT = 20;

const equipmentOf = (doc: Doc) => {
  const e = (doc.equipment ?? {}) as Partial<Equipment>;
  return { weapons: e.weapons ?? [], armour: e.armour ?? [], trappings: e.trappings ?? [] };
};
const textsOf = (doc: Doc) => (doc.textTrappings as Text[] | undefined) ?? [];

/** Mutates `doc`'s equipment list `kind` (created when missing) and returns `doc`. */
function editList<K extends Kind>(doc: Doc, kind: K, change: (rows: Equipment[K]) => Equipment[K]): Doc {
  const equipment = (doc.equipment ?? (doc.equipment = {})) as Partial<Equipment>;
  equipment[kind] = change(equipment[kind] ?? ([] as Equipment[K]));
  return doc;
}

const withQuantity = (name: string, quantity: number) => (quantity > 1 ? `${name} ×${quantity}` : name);

/** Everything the character carries, one list; every change saves at once through `onSave` (locked or
 * not, never blocked). Add searches the three item lists or takes free text. */
export function TrappingsSection({ document, names, onSave, addStarting, pending = false }: {
  document: Doc; names: ItemNames | null; onSave: (edit: (doc: Doc) => Doc) => void; addStarting?: AddStarting; pending?: boolean;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const equipment = equipmentOf(document);
  const nameOf = (kind: Kind, slug: string) => names?.[kind].find((n) => n.slug === slug)?.name ?? slug;

  const rows = [
    ...equipment.weapons.map((w, i) => ({ key: `w${i}`, label: nameOf('weapons', w.weaponSlug), name: nameOf('weapons', w.weaponSlug), remove: (d: Doc) => editList(d, 'weapons', (r) => r.filter((_, j) => j !== i)) })),
    ...equipment.armour.map((a, i) => ({ key: `a${i}`, label: nameOf('armour', a.armourSlug), name: nameOf('armour', a.armourSlug), remove: (d: Doc) => editList(d, 'armour', (r) => r.filter((_, j) => j !== i)) })),
    ...equipment.trappings.map((t, i) => ({
      key: `t${i}`, label: withQuantity(nameOf('trappings', t.trappingSlug), t.quantity), name: nameOf('trappings', t.trappingSlug),
      remove: (d: Doc) => editList(d, 'trappings', (r) => r.filter((_, j) => j !== i)),
    })),
    ...textsOf(document).map((t, i) => ({
      key: `x${i}`, label: withQuantity(t.text, t.quantity), name: t.text,
      remove: (d: Doc) => ({ ...d, textTrappings: textsOf(d).filter((_, j) => j !== i) }),
    })),
  ];

  return (
    <section aria-labelledby={`${panelId}-h`} className="mb-3">
      <h3 id={`${panelId}-h`}>Trappings</h3>
      {rows.length > 0 ? (
        <ul aria-label="Trappings" className="mb-2 flex flex-col gap-1">
          {rows.map((r) => {
            const { name } = r;
            return (
              <li key={r.key} className="flex items-center justify-between gap-2 border-b border-table-rule py-1">
                <span>{r.label}</span>
                <ActionButton glyph="remove" label={`Remove ${name}`} tooltip={`Remove ${name} from the trappings`} buy={{ blocked: null, pending }} onRun={() => onSave(r.remove)}>
                  <span aria-hidden="true">✕</span>
                </ActionButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mb-2 text-ink-muted">Carries nothing yet.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Tooltip text={open ? 'Hide the add panel' : 'Add a weapon, armour, trapping or anything else'}>
          <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} data-state={open ? 'open' : 'closed'} onClick={() => setOpen(!open)}>
            Add item <span aria-hidden="true" className="caret ml-1" />
          </button>
        </Tooltip>
        {addStarting ? <StartingTrappings add={addStarting} /> : null}
      </div>
      {open ? <AddPanel id={panelId} onSave={onSave} pending={pending} /> : null}
    </section>
  );
}

function AddPanel({ id, onSave, pending }: { id: string; onSave: (edit: (doc: Doc) => Doc) => void; pending: boolean }) {
  const searchId = useId();
  const textId = useId();
  const quantityId = useId();
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [quantity, setQuantity] = useState('1');
  const queries = useQueries({ queries: SOURCES.map((s) => ({ queryKey: ['rules', s.path], queryFn: () => apiGet(s.path, itemList), staleTime: Infinity })) });
  const lists = SOURCES.map((s, i) => ({ kind: s.kind, query: queries[i] }));
  const count = Number(quantity);
  const quantityOk = Number.isInteger(count) && count >= 1;

  const q = query.trim().toLowerCase();
  const results = q === '' ? [] : lists
    .flatMap((l) => (l.query.data?.items ?? []).filter((i) => i.name.toLowerCase().includes(q)).map((i) => ({ ...i, kind: l.kind })))
    .slice(0, LIMIT);
  const KIND_LABEL: Record<Kind, string> = { weapons: 'weapon', armour: 'armour', trappings: 'trapping' };

  const add = (kind: Kind, slug: string) =>
    onSave((d) =>
      kind === 'weapons' ? editList(d, 'weapons', (r) => [...r, { weaponSlug: slug, craftsmanship: 'Common', equipped: false }])
        : kind === 'armour' ? editList(d, 'armour', (r) => [...r, { armourSlug: slug, craftsmanship: 'Common' }])
          : editList(d, 'trappings', (r) => [...r, { trappingSlug: slug, quantity: count }]));

  return (
    <div id={id} className="mt-2 border border-woodcut bg-parchment-light p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label htmlFor={quantityId} className="[font-variant-caps:all-small-caps]">
          Quantity
        </label>
        <input id={quantityId} type="number" min={1} step={1} className="control-h w-20" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </div>
      <label htmlFor={searchId} className="mr-2 [font-variant-caps:all-small-caps]">
        Search items
      </label>
      <input id={searchId} type="search" className="mb-2 control-h" value={query} onChange={(e) => setQuery(e.target.value)} />
      {lists.map((l) => <InlineError key={l.kind} error={l.query.error} action={`load the ${l.kind}`} />)}
      {results.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-2">
          {results.map((r) => (
            <li key={`${r.kind}:${r.slug}`}>
              <ActionButton variant="btn-sm" label={`Add ${r.name}`} tooltip={`Add ${r.name} (${KIND_LABEL[r.kind]})`} buy={{ blocked: null, pending }}
                unusable={r.kind === 'trappings' && !quantityOk ? 'Type a quantity of 1 or more first' : null}
                onRun={() => add(r.kind, r.slug)}>
                {r.name}
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={textId} className="[font-variant-caps:all-small-caps]">
          Text trapping
        </label>
        <input id={textId} type="text" className="control-h" value={text} onChange={(e) => setText(e.target.value)} />
        <ActionButton variant="" label="Add text trapping" tooltip="Add this text as a trapping" buy={{ blocked: null, pending }}
          unusable={!text.trim() ? 'Type the trapping first' : !quantityOk ? 'Type a quantity of 1 or more first' : null}
          onRun={() => {
            const entry = { text: text.trim(), quantity: count };
            onSave((d) => ({ ...d, textTrappings: [...textsOf(d), entry] }));
            setText('');
          }}>
          Add text
        </ActionButton>
      </div>
    </div>
  );
}

/** "Add {Career} trappings": a caret panel with the career's trapping picks (none preselected, AD-16). */
function StartingTrappings({ add }: { add: AddStarting }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<Picks>({});
  const groups = useQuery({
    queryKey: ['career-entry-groups', add.characterId, add.careerSlug],
    queryFn: () => apiGet(`/api/characters/${add.characterId}/career-options/${add.careerSlug}/groups`, z.array(entryGroupSchema)),
    enabled: open,
    staleTime: 0,
  });
  const trappingGroups = (groups.data ?? []).filter((g) => g.key.startsWith('trapping:'));
  return (
    <>
      <Tooltip text={open ? 'Hide the starting trappings' : `Add the trappings ${add.careerName} starts with`}>
        <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} data-state={open ? 'open' : 'closed'} onClick={() => setOpen(!open)}>
          Add {add.careerName} trappings <span aria-hidden="true" className="caret ml-1" />
        </button>
      </Tooltip>
      {open ? (
        <div id={panelId} className="mt-2 w-full border border-woodcut bg-parchment-light p-3">
          <InlineError error={groups.error} action="load the career's choices" />
          {trappingGroups.length > 0 ? <PickGroups groups={trappingGroups} value={picks} onChange={setPicks} /> : null}
          <div className="mt-2 flex justify-end">
            <ActionButton variant="btn-primary" label="Add trappings" tooltip={`Add the trappings ${add.careerName} starts with`}
              buy={{ blocked: null, pending: add.pending }} unusable={groups.isPending ? 'Loading the career’s choices' : null}
              onRun={() => add.run('/career/trappings', { picks }, trappingsAddedMessage(add.careerName))}>
              Add trappings
            </ActionButton>
          </div>
        </div>
      ) : null}
    </>
  );
}

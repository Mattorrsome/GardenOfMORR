import { useQueries, useQuery } from '@tanstack/react-query';
import { useCallback, useId, useRef, useState } from 'react';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { rulesListSchema } from '../../lib/schemas';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, type RunAction } from './ActionButton';
import { FilteredList, ListDialog } from './ListDialog';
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
export type AddStarting = { careerName: string; careerSlug: string; characterId: string; run: RunAction; pending: boolean; error?: unknown };

const itemList = rulesListSchema(z.object({ slug: z.string(), name: z.string(), natural: z.boolean().optional() }));
const SOURCES: { kind: Kind; path: string }[] = [
  { kind: 'weapons', path: '/api/weapons' },
  { kind: 'armour', path: '/api/armour' },
  { kind: 'trappings', path: '/api/trappings' },
];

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
 * not, never blocked). Add opens a dialog with the three item lists in full, or takes free text. */
export function TrappingsSection({ document, names, onSave, addStarting, pending = false, allowNaturalWeapons = false }: {
  document: Doc; names: ItemNames | null; onSave: (edit: (doc: Doc) => Doc) => void; addStarting?: AddStarting; pending?: boolean; /** NPC Maker: creature weapons (claws, bite) stay in Add item; a PC never carries them. */ allowNaturalWeapons?: boolean;
}) {
  const panelId = useId();
  const addItem = useRef<HTMLDivElement>(null);
  // Stable, so its cleanup runs only when the starting-trappings button unmounts.
  const startingGone = useCallback(
    (area: HTMLDivElement) => () => {
      // `document` is the prop here; the page is globalThis.document. Only take focus if it was lost or inside the area.
      const { activeElement, body } = globalThis.document;
      if (activeElement === body || area.contains(activeElement)) addItem.current?.querySelector('button')?.focus();
    },
    [],
  );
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
        <div ref={addItem}>
          <ListDialog trigger="Add item…" tooltip="Add a weapon, armour, trapping or anything else" title="Add item">
            {(close) => <AddBody onSave={onSave} pending={pending} close={close} allowNatural={allowNaturalWeapons} />}
          </ListDialog>
        </div>
        {/* Once added the starting trappings' button goes away, taking focus with it: hand it to Add item. */}
        {addStarting ? (
          <div ref={startingGone}>
            <StartingTrappings add={addStarting} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function AddBody({ onSave, pending, close, allowNatural }: { onSave: (edit: (doc: Doc) => Doc) => void; pending: boolean; close: () => void; allowNatural: boolean }) {
  const textId = useId();
  const quantityId = useId();
  const [text, setText] = useState('');
  const [quantity, setQuantity] = useState('1');
  const queries = useQueries({ queries: SOURCES.map((s) => ({ queryKey: ['rules', s.path], queryFn: () => apiGet(s.path, itemList), staleTime: Infinity })) });
  const count = Number(quantity);
  const quantityOk = Number.isInteger(count) && count >= 1;

  const items = SOURCES.flatMap((s, i) => (queries[i].data?.items ?? []).filter((n) => allowNatural || !n.natural).map((n) => ({ kind: s.kind, key: `${s.kind}:${n.slug}`, slug: n.slug, name: n.name })));
  const KIND_LABEL: Record<Kind, string> = { weapons: 'weapon', armour: 'armour', trappings: 'trapping' };

  const add = (kind: Kind, slug: string) => {
    onSave((d) =>
      kind === 'weapons' ? editList(d, 'weapons', (r) => [...r, { weaponSlug: slug, craftsmanship: 'Common', equipped: false }])
        : kind === 'armour' ? editList(d, 'armour', (r) => [...r, { armourSlug: slug, craftsmanship: 'Common' }])
          : editList(d, 'trappings', (r) => [...r, { trappingSlug: slug, quantity: count }]));
    close();
  };

  return (
    <>
      {SOURCES.map((s, i) => <InlineError key={s.kind} error={queries[i].error} action={`load the ${s.kind}`} />)}
      {queries.some((q) => q.isPending) ? <LocalLoader busy label="Loading…">{null}</LocalLoader> : null}
      {queries.some((q) => q.isPending) || queries.every((q) => q.isError) ? null : <FilteredList
        searchLabel="Search items"
        toolbar={(
          <>
            <label htmlFor={quantityId} className="[font-variant-caps:all-small-caps]">
              Quantity
            </label>
            <input id={quantityId} type="number" min={1} step={1} className="control-h w-20" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </>
        )}
        kinds={[{ kind: 'weapons', label: 'Weapons' }, { kind: 'armour', label: 'Armour' }, { kind: 'trappings', label: 'Trappings' }]}
        items={items}
        row={(r) => (
          <>
            <ActionButton variant="btn-sm min-w-8" wrapperClassName="relative inline-block pr-[.3em]" label={`Add ${r.name}`} tooltip={`Add ${r.name} (${KIND_LABEL[r.kind]})`} buy={{ blocked: null, pending }}
              unusable={r.kind === 'trappings' && !quantityOk ? 'Type a quantity of 1 or more first' : null}
              onRun={() => add(r.kind, r.slug)}>
              Add
            </ActionButton>
          </>
        )}
      />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor={textId} className="[font-variant-caps:all-small-caps]">
          Text trapping
        </label>
        <input id={textId} type="text" className="control-h" value={text} onChange={(e) => setText(e.target.value)} />
        <ActionButton variant="" label="Add text trapping" tooltip="Add this text as a trapping" buy={{ blocked: null, pending }}
          unusable={!text.trim() ? 'Type the trapping first' : !quantityOk ? 'Type a quantity of 1 or more first' : null}
          onRun={() => {
            const entry = { text: text.trim(), quantity: count };
            onSave((d) => ({ ...d, textTrappings: [...textsOf(d), entry] }));
            close();
          }}>
          Add text
        </ActionButton>
      </div>
    </>
  );
}

/** "Add {Career} trappings": a dialog with the career's trapping picks (none preselected, AD-16). */
function StartingTrappings({ add }: { add: AddStarting }) {
  return (
    <ListDialog trigger={`Add ${add.careerName} trappings…`} tooltip={`Add the trappings ${add.careerName} starts with`} title={`Add ${add.careerName} trappings`} ownFooter>
      {(close) => <StartingBody add={add} close={close} />}
    </ListDialog>
  );
}

function StartingBody({ add, close }: { add: AddStarting; close: () => void }) {
  const [picks, setPicks] = useState<Picks>({});
  // Only a refusal that arrived after the dialog opened is shown, not one left over from before.
  const [errorAtOpen] = useState(add.error);
  const groups = useQuery({
    queryKey: ['career-entry-groups', add.characterId, add.careerSlug],
    queryFn: () => apiGet(`/api/characters/${add.characterId}/career-options/${add.careerSlug}/groups`, z.array(entryGroupSchema)),
    staleTime: 0,
  });
  const trappingGroups = (groups.data ?? []).filter((g) => g.key.startsWith('trapping:'));
  return (
    <>
      <InlineError error={groups.error} action="load the career's choices" />
      {trappingGroups.length > 0 ? <div className="min-h-0 overflow-y-auto"><PickGroups groups={trappingGroups} value={picks} onChange={setPicks} /></div> : null}
      <InlineError error={add.error === errorAtOpen ? null : add.error} action="add the trappings" />
      <div className="mt-2 flex justify-end gap-2">
        <Tooltip text="Close this dialog">
          <button type="button" className="btn" onClick={close}>
            Close
          </button>
        </Tooltip>
        <ActionButton variant="btn-primary" label="Add trappings" tooltip={`Add the trappings ${add.careerName} starts with`}
          buy={{ blocked: null, pending: add.pending }} unusable={groups.isPending ? 'Loading the career’s choices' : null}
          onRun={() => add.run('/career/trappings', { picks }, trappingsAddedMessage(add.careerName), close)}>
          Add trappings
        </ActionButton>
      </div>
    </>
  );
}

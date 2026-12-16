import { useId, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { characterSummarySchema, rulesListSchema, statBlockDetailSchema, statBlockSummarySchema } from '../../lib/schemas';
import { toStatBlockData } from '../bestiary/StatBlockAdapter';
import { useCharacterStatBlock } from '../character-builder/useCharacterStatBlock';
import { BuilderTabs } from '../shared/BuilderTabs';
import { DeleteIcon } from '../shared/icons';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { Tooltip } from '../shared/Tooltip';
import { StatBlock } from '../stat-block/StatBlock';

export type AddCombatantItem = {
  ref: { type: 'character'; id: string } | { type: 'statblock'; slug: string };
  count: number;
};

/** The server's per-item `MaxCount`. */
const MAX_COPIES = 20;

type BasketRow = AddCombatantItem & { key: string; name: string };
type Option = { key: string; name: string; note: string | null; disabled: boolean };

const characterList = z.array(characterSummarySchema);
const statBlockList = rulesListSchema(statBlockSummarySchema);

/**
 * Pick saved characters, saved NPCs and bestiary entries into a basket, then add the lot in one call.
 * The server mints ids, wounds and copy letters (AD-13); this only names references and counts.
 */
export function AddCombatantsDialog({ heldCharacterIds, onAdd }: {
  heldCharacterIds: string[];
  onAdd: (items: AddCombatantItem[]) => Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Tooltip className="relative block w-full" text="Pick characters, NPCs and bestiary entries to add">
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          className="btn w-full"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          Add combatants…
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[60rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-left text-[length:var(--fs-body)] text-ink backdrop:bg-ink/50"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
      >
        <h2 id={titleId} className="mb-3">Add combatants</h2>
        {open ? <Body heldCharacterIds={heldCharacterIds} onAdd={onAdd} close={() => dialog.current?.close()} /> : null}
      </dialog>
    </>
  );
}

/** Mounted only while open, so every opening starts with an empty basket, empty searches and the first highlight. */
function Body({ heldCharacterIds, onAdd, close }: {
  heldCharacterIds: string[];
  onAdd: (items: AddCombatantItem[]) => Promise<unknown>;
  close: () => void;
}) {
  const [tab, setTab] = useState('bestiary');
  const [basket, setBasket] = useState<BasketRow[]>([]);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const total = basket.reduce((n, r) => n + r.count, 0);

  const inBasket = (key: string) => basket.some((r) => r.key === key);
  // A saved character or NPC sits in the basket once; a bestiary entry gains a copy, to the cap.
  const addCharacter = (id: string, name: string) =>
    setBasket((b) => (b.some((r) => r.key === `c:${id}`) ? b : [...b, { key: `c:${id}`, name, ref: { type: 'character', id }, count: 1 }]));
  const addStatBlock = (slug: string, name: string) =>
    setBasket((b) =>
      b.some((r) => r.key === `s:${slug}`)
        ? b.map((r) => (r.key === `s:${slug}` ? { ...r, count: Math.min(MAX_COPIES, r.count + 1) } : r))
        : [...b, { key: `s:${slug}`, name, ref: { type: 'statblock', slug }, count: 1 }],
    );
  const step = (key: string, by: number) =>
    setBasket((b) => b.map((r) => (r.key === key ? { ...r, count: Math.max(1, Math.min(MAX_COPIES, r.count + by)) } : r)));

  const commit = () => {
    if (sending.current || total === 0) return;
    sending.current = true;
    setPending(true);
    setError(null);
    // ponytail: the server caps a batch at 50 items; the UI does not, a 51st pick surfaces the server's error.
    onAdd(basket.map(({ ref, count }) => ({ ref, count }))).then(close, (e) => {
      sending.current = false;
      setPending(false);
      setError(e);
    });
  };

  const tabs = [
    { id: 'characters', label: 'Characters', kind: 'pc' as const, searchLabel: 'Search characters', empty: 'No saved characters' },
    { id: 'npcs', label: 'NPCs', kind: 'npc' as const, searchLabel: 'Search NPCs', empty: 'No saved NPCs' },
  ];

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
        <BuilderTabs
          label="Combatant source"
          selected={tab}
          onSelect={setTab}
          tabs={[
            ...tabs.map((t) => ({
              id: t.id,
              label: t.label,
              panel: (
                <SavedTab
                  kind={t.kind}
                  searchLabel={t.searchLabel}
                  emptyText={t.empty}
                  previewOn={tab === t.id}
                  heldCharacterIds={heldCharacterIds}
                  inBasket={inBasket}
                  onAdd={addCharacter}
                />
              ),
            })),
            { id: 'bestiary', label: 'Bestiary', panel: <BestiaryTab previewOn={tab === 'bestiary'} onAdd={addStatBlock} /> },
          ]}
        />
        <BasketPanel basket={basket} step={step} remove={(key) => setBasket((b) => b.filter((r) => r.key !== key))} />
      </div>
      <div className="mt-4 flex flex-wrap items-start justify-end gap-3">
        <div className="flex-1">
          <InlineError error={error} action="add combatants" />
        </div>
        <Tooltip text="Close without adding anything">
          <button type="button" className="btn" onClick={close}>Cancel</button>
        </Tooltip>
        <Tooltip text="Add everything in the basket to the encounter">
          <button type="button" className="btn btn-primary" disabled={total === 0 || pending} onClick={commit}>
            Add {total}
          </button>
        </Tooltip>
      </div>
    </>
  );
}

function BasketPanel({ basket, step, remove }: { basket: BasketRow[]; step: (key: string, by: number) => void; remove: (key: string) => void }) {
  const id = useId();
  return (
    // sm:h-0 + min-h-full: as tall as the picker beside it, never taller; a long basket scrolls inside.
    <section aria-labelledby={id} className="overflow-auto border border-table-rule bg-parchment-light px-3 py-2 sm:h-0 sm:min-h-full">
      <h3 id={id} className="mb-2">Adding</h3>
      {basket.length === 0 ? <p>Nothing picked yet.</p> : null}
      <ul className="m-0 list-none p-0">
        {basket.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-1 py-1">
            <span className="flex-1">{r.name}</span>
            {r.ref.type === 'statblock' ? (
              <>
                <Tooltip text="One fewer copy">
                  <button type="button" className="btn btn-sm" aria-label={`One fewer ${r.name}`} disabled={r.count <= 1} onClick={() => step(r.key, -1)}>−</button>
                </Tooltip>
                <span aria-live="polite">×{r.count}</span>
                <Tooltip text="One more copy">
                  <button type="button" className="btn btn-sm" aria-label={`One more ${r.name}`} disabled={r.count >= MAX_COPIES} onClick={() => step(r.key, 1)}>+</button>
                </Tooltip>
              </>
            ) : null}
            <Tooltip text="Take this out of the basket">
              <button type="button" className="icon-button btn-danger" aria-label={`Remove ${r.name}`} onClick={() => remove(r.key)}>
                <DeleteIcon />
              </button>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SavedTab({ kind, searchLabel, emptyText, previewOn, heldCharacterIds, inBasket, onAdd }: {
  kind: 'pc' | 'npc';
  searchLabel: string;
  emptyText: string;
  previewOn: boolean;
  heldCharacterIds: string[];
  inBasket: (key: string) => boolean;
  onAdd: (id: string, name: string) => void;
}) {
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['characters', 'list', kind],
    queryFn: () => apiGet(`/api/characters?kind=${kind}`, characterList),
    staleTime: 0,
  });
  const text = search.trim().toLowerCase();
  const rows = (list.data ?? []).filter((c) => c.name.toLowerCase().includes(text));
  const items: Option[] = rows.map((c) => {
    // A saved NPC already in the encounter stays addable; the server letters the copy.
    const note = c.unreadable ? "Can't be opened"
      : inBasket(`c:${c.id}`) ? 'Adding'
      : kind === 'pc' && heldCharacterIds.includes(c.id) ? 'In encounter'
      : null;
    return { key: c.id, name: c.name, note, disabled: note !== null };
  });
  return (
    <SourceTab
      searchLabel={searchLabel}
      items={items}
      search={search}
      onSearch={setSearch}
      busy={list.isFetching}
      error={list.error}
      errorAction="load saved characters"
      emptyText={list.data && list.data.length === 0 ? emptyText : 'No matches'}
      onAdd={(key) => onAdd(key, rows.find((c) => c.id === key)!.name)}
      preview={previewOn ? (key) => <CharacterPreview id={key} /> : null}
    />
  );
}

function BestiaryTab({ previewOn, onAdd }: { previewOn: boolean; onAdd: (slug: string, name: string) => void }) {
  const [search, setSearch] = useState('');
  const q = search.trim();
  const list = useQuery({
    queryKey: ['statblocks', q],
    queryFn: () => apiGet(`/api/statblocks${q ? `?q=${encodeURIComponent(q)}` : ''}`, statBlockList),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.items ?? [];
  return (
    <SourceTab
      searchLabel="Search the bestiary"
      autoFocus
      items={rows.map((s) => ({ key: s.slug, name: s.name, note: null, disabled: false }))}
      search={search}
      onSearch={setSearch}
      busy={list.isFetching}
      error={list.error}
      errorAction="load the bestiary"
      emptyText="No matches"
      booksExplicitlyEmpty={list.data?.booksExplicitlyEmpty}
      onAdd={(key) => onAdd(key, rows.find((s) => s.slug === key)!.name)}
      preview={previewOn ? (key) => <BestiaryPreview slug={key} /> : null}
    />
  );
}

function CharacterPreview({ id }: { id: string }) {
  const q = useCharacterStatBlock(id);
  return (
    <LocalLoader busy={q.isFetching}>
      <InlineError error={q.error} action="load this stat block" />
      {q.data ? <StatBlock data={q.data} variant="compact" /> : null}
    </LocalLoader>
  );
}

function BestiaryPreview({ slug }: { slug: string }) {
  const q = useQuery({
    queryKey: ['statblock', slug],
    queryFn: () => apiGet(`/api/statblocks/${encodeURIComponent(slug)}`, statBlockDetailSchema),
    select: toStatBlockData,
  });
  return (
    <LocalLoader busy={q.isFetching}>
      <InlineError error={q.error} action="load this stat block" />
      {q.data ? <StatBlock data={q.data} variant="compact" /> : null}
    </LocalLoader>
  );
}

/** One tab's filter combobox, listbox and preview. Focus stays in the filter; the arrows move the
 * highlight (aria-activedescendant), Enter or a click adds it. */
function SourceTab({ searchLabel, autoFocus, items, search, onSearch, busy, error, errorAction, emptyText, booksExplicitlyEmpty, onAdd, preview }: {
  searchLabel: string;
  autoFocus?: boolean;
  items: Option[];
  search: string;
  onSearch: (s: string) => void;
  busy: boolean;
  error: unknown;
  errorAction: string;
  emptyText: string;
  booksExplicitlyEmpty?: boolean;
  onAdd: (key: string) => void;
  preview: ((key: string) => ReactNode) | null;
}) {
  const id = useId();
  const [highlight, setHighlight] = useState(0);
  const active = Math.min(highlight, Math.max(0, items.length - 1));
  const current = items[active] ?? null;
  const optionId = (i: number) => `${id}-option-${i}`;
  const pick = (i: number) => {
    const o = items[i];
    if (o && !o.disabled) onAdd(o.key);
  };
  const move = (i: number) => {
    setHighlight(i);
    document.getElementById(optionId(i))?.scrollIntoView?.({ block: 'nearest' }); // jsdom has no scrollIntoView
  };

  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <label htmlFor={`${id}-search`}>{searchLabel}</label>
        <input
          id={`${id}-search`}
          type="search"
          role="combobox"
          autoComplete="off"
          autoFocus={autoFocus}
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-expanded={items.length > 0}
          aria-activedescendant={current ? optionId(active) : undefined}
          value={search}
          onChange={(e) => {
            onSearch(e.target.value);
            setHighlight(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (items.length) move(Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              pick(active);
            }
          }}
          className="control-h flex-1 border border-table-rule bg-parchment-light px-2 py-1 text-ink"
        />
      </div>
      <InlineError error={error} action={errorAction} />
      {/* Height leaves room for the dialog's title, tabs, search and footer, so only the list and preview scroll. */}
      <div className="grid h-[max(10rem,min(26rem,calc(100dvh-21rem)))] gap-4 sm:grid-cols-[14rem_1fr]">
        <div className="overflow-auto border border-table-rule bg-parchment-light">
          <LocalLoader busy={busy}>
            {booksExplicitlyEmpty ? (
              <p className="p-2">
                No books are switched on. <Link to="/settings" className="text-terracotta underline underline-offset-[0.15em]">Choose books</Link>
              </p>
            ) : items.length === 0 && !busy && !error ? (
              <p role="status" className="p-2">{emptyText}</p>
            ) : null}
            <div role="listbox" id={`${id}-list`} aria-label={searchLabel} hidden={items.length === 0}>
              {items.map((o, i) => (
                // Options are never focused (focus stays in the search), so they take no key handlers.
                <div
                  key={o.key}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={o.disabled ? 'true' : undefined}
                  onMouseMove={() => i !== active && setHighlight(i)}
                  onClick={() => pick(i)}
                  className={`flex justify-between gap-2 px-2 ${o.disabled ? 'cursor-not-allowed' : 'cursor-pointer'} ${i === active ? 'bg-ink text-parchment' : ''}`}
                >
                  <span>{o.name}</span>
                  {o.note ? <span className={`text-[length:var(--fs-micro)] italic ${i === active ? 'text-parchment-mid' : 'text-ink-faint'}`}>{o.note}</span> : null}
                </div>
              ))}
            </div>
          </LocalLoader>
        </div>
        <div className="overflow-auto border border-table-rule bg-parchment-light px-4 py-3">
          {current && preview ? preview(current.key) : null}
        </div>
      </div>
    </>
  );
}

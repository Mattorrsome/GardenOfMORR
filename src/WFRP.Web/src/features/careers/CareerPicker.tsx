import { useId, useRef, useState } from 'react';
import type { CareerGraphNode } from '../../lib/schemas';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { Tooltip } from '../shared/Tooltip';
import { CareerSnapshot } from './CareerSnapshot';

/** One option in the list; `refusal` greys it out and is shown in place of the note. */
export type PickerItem = { slug: string; name: string; note?: string | null; refusal?: string | null };
export type PickerGroup = { heading: string; items: PickerItem[] };

/** The book's two career tiers, in its order. */
export function byCareerType(careers: CareerGraphNode[]): PickerGroup[] {
  return ['Basic', 'Advanced'].map((type) => ({
    heading: `${type} careers`,
    items: careers.filter((c) => c.type === type).map((c) => ({ slug: c.slug, name: c.name })),
  }));
}

/**
 * A button showing the current pick that opens a modal career list (Dragonbane's picker): a Filter
 * combobox above the caller's groups, the active career's entry in brief beside them. Focus stays in
 * the filter; arrows move the active option (aria-activedescendant), Enter or a click picks it.
 */
export function CareerPicker({ label, heading, placeholder, groups, value, onPick }: {
  label: string;
  heading: string;
  placeholder: string;
  groups: PickerGroup[];
  value: string | null;
  onPick: (slug: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const backdrop = useBackdropClose(() => dialog.current?.close());
  const current = groups.flatMap((g) => g.items).find((c) => c.slug === value);

  return (
    <div className="flex flex-col text-[length:var(--fs-small)]">
      <span aria-hidden="true">{label}</span>
      <Tooltip text={heading}>
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          aria-label={`${label}: ${current?.name ?? placeholder}`}
          data-state="closed"
          className="btn min-w-56 justify-start gap-2"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          <span aria-hidden="true" className="caret" />
          <span className={current ? '' : 'italic'}>{current?.name ?? placeholder}</span>
        </button>
      </Tooltip>
      {/* dialog-frame lets Close hang over the corner; the width leaves room for its outer half. */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[52rem] max-w-[calc(100vw-3.5rem)] dialog-frame border-4 border-double border-woodcut bg-parchment p-5 text-left text-[length:var(--fs-body)] text-ink backdrop:bg-ink/50"
        onMouseDown={backdrop.onMouseDown}
        onClick={backdrop.onClick}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
      >
        <CornerClose onClick={() => dialog.current?.close()} tooltip="Close without changing anything" />
        <h3 id={titleId} className="mb-3">{heading}</h3>
        {open ? (
          <CareerListPanel
            titleId={titleId}
            groups={groups}
            value={value}
            onPick={(slug) => {
              dialog.current?.close();
              if (slug !== value) onPick(slug);
            }}
            onCancel={() => dialog.current?.close()}
          />
        ) : null}
      </dialog>
    </div>
  );
}

/** Mounted only while open, so each opening starts with an empty filter on the current pick. */
export function CareerListPanel({ titleId, groups: allGroups, value, onPick, onCancel }: {
  titleId: string;
  groups: PickerGroup[];
  value: string | null;
  onPick: (slug: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [filter, setFilter] = useState('');
  const text = filter.trim().toLowerCase();
  const groups = allGroups
    .map((g) => ({ ...g, items: g.items.filter((c) => c.name.toLowerCase().includes(text)) }))
    .filter((g) => g.items.length > 0);
  // Every option in display order: the arrow keys step through this.
  const options = groups.flatMap((g) => g.items);
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((c) => c.slug === value)));
  const activeCareer = options[active] ?? null;
  const optionId = (c: PickerItem) => `${id}-option-${c.slug}`;
  const listRef = useRef<HTMLDivElement>(null);

  const moveTo = (i: number) => {
    setActive(i);
    // jsdom has no scrollIntoView.
    listRef.current?.querySelector(`#${CSS.escape(optionId(options[i]))}`)?.scrollIntoView?.({ block: 'nearest' });
  };

  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <label htmlFor={`${id}-filter`}>Filter</label>
        <input
          id={`${id}-filter`}
          type="search"
          role="combobox"
          autoComplete="off"
          autoFocus
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-expanded={options.length > 0}
          aria-activedescendant={activeCareer ? optionId(activeCareer) : undefined}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (options.length) moveTo(Math.max(0, Math.min(options.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (activeCareer && !activeCareer.refusal) onPick(activeCareer.slug);
            }
          }}
          className="control-h flex-1 border border-table-rule bg-parchment-light px-2 py-1 text-ink"
        />
      </div>
      {/* Height leaves room for the dialog's title, filter and footer, so only the list and preview scroll. */}
      <div className="grid h-[max(10rem,min(28rem,calc(100dvh-16rem)))] gap-4 sm:grid-cols-[16rem_1fr]">
        <div ref={listRef} className="overflow-auto border border-table-rule bg-parchment-light">
          {options.length === 0 ? <p role="status" className="p-2">No matches</p> : null}
          <div role="listbox" id={`${id}-list`} aria-labelledby={titleId} hidden={options.length === 0}>
            {groups.map((g, gi) => (
              <div key={g.heading} role="group" aria-labelledby={`${id}-group-${gi}`}>
                <div role="presentation" id={`${id}-group-${gi}`} className="sticky top-0 bg-parchment-shade px-2 font-[family-name:var(--font-display)]">
                  {g.heading}
                </div>
                {g.items.map((c) => {
                  const i = options.indexOf(c);
                  const note = c.refusal ?? (c.slug === value ? 'current' : c.note);
                  return (
                    // Options are never focused (focus stays in the filter), so they take no key handlers.
                    <div
                      key={c.slug}
                      id={optionId(c)}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => i !== active && setActive(i)}
                      aria-disabled={c.refusal ? true : undefined}
                      onClick={() => !c.refusal && onPick(c.slug)}
                      className={`flex justify-between gap-2 px-2 ${c.refusal ? 'cursor-not-allowed' : 'cursor-pointer'} ${i === active ? 'bg-ink text-parchment' : ''}`}
                    >
                      <span>{c.name}</span>
                      {note ? <span className={`text-[length:var(--fs-micro)] italic ${i === active ? 'text-parchment-mid' : 'text-ink-faint'}`}>{note}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="overflow-auto border border-table-rule bg-parchment-light px-4 py-3">
          {activeCareer ? <CareerSnapshot slug={activeCareer.slug} /> : null}
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Tooltip text="Close without changing anything">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </Tooltip>
      </div>
    </>
  );
}

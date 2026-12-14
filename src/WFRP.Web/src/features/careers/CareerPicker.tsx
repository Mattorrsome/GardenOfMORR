import { useId, useRef, useState, type MouseEvent } from 'react';
import type { CareerGraphNode } from '../../lib/schemas';
import { Tooltip } from '../shared/Tooltip';
import { CareerSnapshot } from './CareerSnapshot';

/** The book's two career tiers, in its order; the picker groups its options by them. */
const CAREER_TYPES = ['Basic', 'Advanced'];

/** The event hit the dialog element itself outside its box: the backdrop. */
export function onBackdrop(e: MouseEvent<HTMLDialogElement>): boolean {
  if (e.target !== e.currentTarget) return false;
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
}

/**
 * A button showing the current pick that opens a modal career list (Dragonbane's picker): a Filter
 * combobox above Basic/Advanced groups, the active career's entry in brief beside them. Focus stays in
 * the filter; arrows move the active option (aria-activedescendant), Enter or a click picks it.
 */
export function CareerPicker({ label, heading, placeholder, careers, value, onPick, tag }: {
  label: string;
  heading: string;
  placeholder: string;
  careers: CareerGraphNode[];
  value: string | null;
  onPick: (slug: string) => void;
  /** A short note beside an option ("direct exit"); null for none. */
  tag?: (career: CareerGraphNode) => string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const backdropPress = useRef(false);
  const current = careers.find((c) => c.slug === value);

  return (
    <div className="flex flex-col text-[length:var(--fs-small)]">
      <span aria-hidden="true">{label}</span>
      <Tooltip text={heading}>
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          aria-label={`${label}: ${current?.name ?? placeholder}`}
          className="btn min-w-56 justify-between gap-4"
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
        >
          <span className={current ? '' : 'italic'}>{current?.name ?? placeholder}</span>
          <span aria-hidden="true">▾</span>
        </button>
      </Tooltip>
      {/* overflow-visible lets Close hang over the corner; the width leaves room for its outer half. */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[52rem] max-w-[calc(100vw-3.5rem)] overflow-visible border-4 border-double border-woodcut bg-parchment p-5 text-left text-[length:var(--fs-body)] text-ink backdrop:bg-ink/50"
        onMouseDown={(e) => {
          backdropPress.current = onBackdrop(e);
        }}
        onClick={(e) => {
          // Press and release both on the backdrop, so a selection dragged out of the box keeps it open.
          if (backdropPress.current && onBackdrop(e)) dialog.current?.close();
          backdropPress.current = false;
        }}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
      >
        <Tooltip text="Close without changing anything" className="absolute -top-1 -right-1 z-10 translate-x-1/2 -translate-y-1/2">
          <button type="button" aria-label="Close" className="block size-11 cursor-pointer rounded-full" onClick={() => dialog.current?.close()}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-full">
              <circle cx="10" cy="10" r="8.75" strokeWidth="2.5" className="fill-parchment stroke-blood-dark" />
              <path d="M6.8 6.8L13.2 13.2M13.2 6.8L6.8 13.2" strokeWidth="2.2" strokeLinecap="round" className="stroke-blood-dark" />
            </svg>
          </button>
        </Tooltip>
        <h3 id={titleId} className="mb-3">{heading}</h3>
        {open ? (
          <PickerBody
            titleId={titleId}
            careers={careers}
            value={value}
            tag={tag}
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
function PickerBody({ titleId, careers, value, tag, onPick, onCancel }: {
  titleId: string;
  careers: CareerGraphNode[];
  value: string | null;
  tag?: (career: CareerGraphNode) => string | null;
  onPick: (slug: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [filter, setFilter] = useState('');
  const text = filter.trim().toLowerCase();
  const groups = CAREER_TYPES.map((type) => ({
    type,
    items: careers.filter((c) => c.type === type && c.name.toLowerCase().includes(text)),
  })).filter((g) => g.items.length > 0);
  // Every option in display order: the arrow keys step through this.
  const options = groups.flatMap((g) => g.items);
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((c) => c.slug === value)));
  const activeCareer = options[active] ?? null;
  const optionId = (c: CareerGraphNode) => `${id}-option-${c.slug}`;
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
              if (activeCareer) onPick(activeCareer.slug);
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
            {groups.map((g) => (
              <div key={g.type} role="group" aria-labelledby={`${id}-group-${g.type}`}>
                <div role="presentation" id={`${id}-group-${g.type}`} className="sticky top-0 bg-parchment-shade px-2 font-[family-name:var(--font-display)]">
                  {g.type} careers
                </div>
                {g.items.map((c) => {
                  const i = options.indexOf(c);
                  const note = c.slug === value ? 'current' : tag?.(c);
                  return (
                    // Options are never focused (focus stays in the filter), so they take no key handlers.
                    <div
                      key={c.slug}
                      id={optionId(c)}
                      role="option"
                      aria-selected={i === active}
                      onMouseMove={() => i !== active && setActive(i)}
                      onClick={() => onPick(c.slug)}
                      className={`flex cursor-pointer justify-between gap-2 px-2 ${i === active ? 'bg-ink text-parchment' : ''}`}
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

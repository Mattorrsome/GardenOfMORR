import { useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { CornerClose } from '../shared/CornerClose';
import { useBackdropClose } from '../shared/dialogBackdrop';
import { Tooltip } from '../shared/Tooltip';

/**
 * A button that opens a modal holding a long pick list. `children` mounts only while open, so
 * reopening always starts clean; closing (Close, Escape) puts focus back on the trigger.
 */
export function ListDialog({
  trigger,
  tooltip,
  title,
  ownFooter = false,
  children,
}: {
  trigger: string;
  tooltip: string;
  title: string;
  /** The body renders its own Close row (via `children(close)`), so the built-in one is omitted. */
  ownFooter?: boolean;
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  // flushSync mounts the body first, so the search box exists to take focus (showModal alone
  // would focus the first focusable, e.g. Quantity). No effect needed, as in CareerDialogs.
  const show = () => {
    flushSync(() => setOpen(true));
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  };

  const close = () => dialog.current?.close();
  const backdrop = useBackdropClose(close);

  return (
    <>
      <Tooltip text={tooltip}>
        <button ref={opener} type="button" className="btn" aria-haspopup="dialog" onClick={show}>
          {trigger}
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        // open:flex-col lets the list shrink to fit the dialog's height, so only the list scrolls.
        className="m-auto max-h-[90vh] w-[34rem] max-w-[calc(100vw-3.5rem)] dialog-frame open:flex open:flex-col border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        {...backdrop}
        onClose={() => {
          setOpen(false);
          opener.current?.focus();
        }}
      >
        <CornerClose onClick={close} />
        <h2 id={titleId} className="mb-3">
          {title}
        </h2>
        {open && children(close)}
        {ownFooter ? null : (
          <div className="mt-3 flex justify-end">
          <Tooltip text="Close this dialog">
            <button type="button" className="btn" onClick={close}>
              Close
            </button>
          </Tooltip>
        </div>
        )}
      </dialog>
    </>
  );
}

export type ListItem = { kind: string; key: string; name: string };

/** Search box + kind pills over a list shown in full, A-Z under one sticky heading per kind. */
export function FilteredList<T extends ListItem>({
  searchLabel,
  kinds,
  items,
  row,
  toolbar,
}: {
  /** Shown on the search row, right of the search box. */
  toolbar?: ReactNode;
  searchLabel: string;
  kinds: { kind: string; label: string }[];
  items: T[];
  row: (item: T) => ReactNode;
}): ReactElement {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<string | null>(null);

  const needle = query.trim().toLowerCase();
  const shown = items.filter((i) => (kind === null || i.kind === kind) && i.name.toLowerCase().includes(needle));
  const groups = kinds
    .map((k) => ({ ...k, items: shown.filter((i) => i.kind === k.kind).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex items-center gap-2">
        <input
          type="search"
          aria-label={searchLabel}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-0 flex-1 border border-woodcut bg-parchment px-2 py-1 text-ink"
        />
        {toolbar}
      </div>
      <div role="radiogroup" aria-label="Show" className="mb-2 flex flex-wrap gap-1">
        {[{ kind: null, label: 'All' }, ...kinds].map((k) => (
          <Tooltip key={k.kind ?? 'all'} text={k.kind === null ? 'Show everything' : `Show only ${k.label.toLowerCase()}`}>
          <button
            type="button"
            role="radio"
            aria-checked={kind === k.kind}
            className="pill"
            onClick={() => setKind(k.kind)}
          >
            {k.label}
          </button>
          </Tooltip>
        ))}
      </div>
      <p aria-live="polite" className="mb-1 text-sm">
        {shown.length} {shown.length === 1 ? 'match' : 'matches'}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.length === 0 && <p>Nothing matches.</p>}
        {groups.map((g) => (
          <section key={g.kind}>
            <h3 className="sticky top-0 bg-parchment">
              {g.label} ({g.items.length})
            </h3>
            <ul aria-label={g.label}>
              {g.items.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center gap-2 border-b border-table-rule py-1 has-[button]:cursor-pointer"
                  // Mouse convenience only: keyboard users keep the row's own button. Clicking the row presses it,
                  // so its blocked/pending rules apply; a click already on a control is left alone.
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button, input, label')) return;
                    e.currentTarget.querySelector('button')?.click();
                  }}
                >
                  <span className="flex-1">{item.name}</span>
                  {row(item)}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

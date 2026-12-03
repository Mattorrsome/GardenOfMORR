import { useEffect, useRef, useState } from 'react';

/**
 * After a confirmed delete on a list page, keep the keyboard user's place: focus the row that took
 * the deleted row's place (or the one before, if it was last), else the page's h1. Rows mark their
 * focus target with `data-row-focus`; attach `listRef` to the page section that holds the h1 and the
 * rows. Call `focusAfterDelete(index)` once the refreshed list is in the cache.
 */
export function useFocusAfterDelete() {
  const listRef = useRef<HTMLElement>(null);
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    if (pending === null) return;
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row-focus]') ?? [])];
    (rows[Math.min(pending, rows.length - 1)] ?? listRef.current?.querySelector<HTMLElement>('h1'))?.focus();
    setPending(null);
  }, [pending]);

  return { listRef, focusAfterDelete: setPending };
}

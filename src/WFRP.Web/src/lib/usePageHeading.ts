import { useEffect, useRef } from 'react';

/**
 * WCAG 2.4.2 (page titled) / 2.4.3 (focus order): every route sets `document.title` and moves
 * focus to its own top-level heading on navigation, rather than leaving focus wherever the last
 * route left it. Attach the returned ref (with `tabIndex={-1}`) to that route's `<h1>`.
 */
export function usePageHeading<T extends HTMLElement>(title: string) {
  const ref = useRef<T>(null);

  useEffect(() => {
    document.title = `${title} · GardenOfMORR`;
    ref.current?.focus();
  }, [title]);

  return ref;
}

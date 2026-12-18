import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/**
 * WCAG 2.4.2 (page titled) / 2.4.3 (focus order): every route sets `document.title` and moves
 * focus to its own top-level heading on navigation, rather than leaving focus wherever the last
 * route left it. Attach the returned ref (with `tabIndex={-1}`) to that route's `<h1>`.
 *
 * Focus moves once per path, when the heading mounts -- a callback ref, so a heading a page renders
 * only after its data loads is focused as it appears (2026-11-18: an effect keyed on the title found
 * such a heading only on the next title change, the first letter typed into a name, and took focus
 * from the input). A title change on the same path updates `document.title` only.
 */
export function usePageHeading<T extends HTMLElement>(title: string) {
  const { pathname } = useLocation();
  const focusedFor = useRef<string | null>(null);

  useEffect(() => {
    document.title = `${title} · The Garden of MORR`;
  }, [title]);

  return useCallback(
    (heading: T | null) => {
      if (heading && focusedFor.current !== pathname) {
        heading.focus();
        focusedFor.current = pathname;
      }
    },
    [pathname],
  );
}

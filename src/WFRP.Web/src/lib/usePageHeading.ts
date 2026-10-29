import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/**
 * WCAG 2.4.2 (page titled) / 2.4.3 (focus order): every route sets `document.title` and moves
 * focus to its own top-level heading on navigation, rather than leaving focus wherever the last
 * route left it. Attach the returned ref (with `tabIndex={-1}`) to that route's `<h1>`.
 *
 * Focus moves once per path, as soon as the heading is mounted (a page may render it only after
 * its data loads). A title change on the same path -- a builder titling itself after the name
 * being typed -- updates `document.title` only; refocusing would yank focus out of that input.
 */
export function usePageHeading<T extends HTMLElement>(title: string) {
  const ref = useRef<T>(null);
  const { pathname } = useLocation();
  const focusedFor = useRef<string | null>(null);

  useEffect(() => {
    document.title = `${title} · GardenOfMORR`;
    if (focusedFor.current !== pathname && ref.current) {
      ref.current.focus();
      focusedFor.current = pathname;
    }
  }, [title, pathname]);

  return ref;
}

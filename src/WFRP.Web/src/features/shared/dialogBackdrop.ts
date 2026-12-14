import { useRef, type MouseEvent } from 'react';

/** The event hit the dialog element itself outside its box: the backdrop. */
export function onBackdrop(e: MouseEvent<HTMLDialogElement>): boolean {
  if (e.target !== e.currentTarget) return false;
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
}

/** Handlers for a `<dialog>`: press and release both on the backdrop calls `close`, so a selection
 * dragged out of the box keeps it open. */
export function useBackdropClose(close: () => void) {
  const press = useRef(false);
  return {
    onMouseDown: (e: MouseEvent<HTMLDialogElement>) => {
      press.current = onBackdrop(e);
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      if (press.current && onBackdrop(e)) close();
      press.current = false;
    },
  };
}

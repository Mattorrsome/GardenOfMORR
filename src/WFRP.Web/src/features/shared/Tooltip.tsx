import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

/**
 * A rule-text tooltip on hover and keyboard focus (2026-11-12 feedback). WCAG 1.4.13: Escape
 * dismisses it from anywhere, it sits flush inside the hover area so the pointer can move onto it,
 * and hover and focus are tracked apart so one leaving never closes the other. Rendered only while
 * open, so a hidden copy never duplicates the text; `aria-describedby` points at it then.
 * Focus opens it only for keyboard focus (a press-then-focus is ignored): Chrome focuses a clicked button, which
 * would leave the box stuck open. `className` REPLACES the default `relative inline-block` wrapper
 * classes (NpcMakerStart relies on that).
 */
export function Tooltip({ text, children, announce = true, className = 'relative inline-block' }: { text: string; children: ReactElement<{ 'aria-describedby'?: string }>; announce?: boolean; className?: string }) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = hovered || focused;
  const boxRef = useRef<HTMLSpanElement>(null);
  // A press focuses the button in Chrome; that focus must not open the box (keyboard focus only).
  const pointerFocus = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHovered(false);
        setFocused(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Keep the box inside the nearest clipping ancestor (the steps pane scrolls) or the viewport:
  // shift it left by however far it overruns, less an 8px gutter.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let clip = box.parentElement?.parentElement ?? null;
    while (clip && getComputedStyle(clip).overflowX === 'visible') clip = clip.parentElement;
    const bound = Math.min(clip ? clip.getBoundingClientRect().right : Infinity, window.innerWidth);
    const overrun = box.getBoundingClientRect().right - (bound - 8);
    box.style.left = overrun > 0 ? `${-overrun}px` : '';
  }, [open]);

  const describedBy = [children.props['aria-describedby'], announce && open ? id : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <span
      data-tooltip=""
      className={className}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        pointerFocus.current = false;
      }}
      onMouseDown={() => (pointerFocus.current = true)}
      // Focus from a press lands before mouseup; clear here so a press with no focus (already
      // focused, disabled, macOS) can't swallow a later keyboard focus.
      onMouseUp={() => (pointerFocus.current = false)}
      onKeyDown={() => (pointerFocus.current = false)}
      onFocus={() => {
        setFocused(!pointerFocus.current);
        pointerFocus.current = false;
      }}
      onBlur={() => setFocused(false)}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      {open ? (
        <span ref={boxRef} className="absolute left-0 top-full z-10 block pt-1">
          <span
            role={announce ? "tooltip" : undefined}
            id={announce ? id : undefined}
            aria-hidden={announce ? undefined : true}
            className="block w-max max-w-[min(18rem,calc(100vw-2rem))] border border-woodcut bg-parchment-light px-2 py-1 text-left text-[0.75rem] font-normal leading-[var(--lh-body)] text-ink"
          >
            {text}
          </span>
        </span>
      ) : null}
    </span>
  );
}

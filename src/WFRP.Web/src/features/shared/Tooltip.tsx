import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

const GUTTER = 8;

/**
 * Where a tooltip box goes, in viewport coordinates: flush below its trigger, above it when there
 * is no room below (and there is room above), and shifted sideways to stay `GUTTER` px inside the
 * viewport. A box wider than the viewport hugs the left gutter.
 */
export function placeTooltip(
  trigger: { top: number; bottom: number; left: number },
  box: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number; above: boolean } {
  const fitsBelow = trigger.bottom + box.height <= viewport.height - GUTTER;
  const above = !fitsBelow && trigger.top - box.height >= GUTTER;
  return {
    above,
    top: above ? trigger.top - box.height : trigger.bottom,
    left: Math.max(GUTTER, Math.min(trigger.left, viewport.width - GUTTER - box.width)),
  };
}

/**
 * A rule-text tooltip on hover and keyboard focus (2026-11-12 feedback). WCAG 1.4.13: Escape
 * dismisses it from anywhere, it sits flush against its trigger so the pointer can move onto it,
 * and hover and focus are tracked apart so one leaving never closes the other. Rendered only while
 * open, so a hidden copy never duplicates the text; `aria-describedby` points at it then.
 * Focus opens it only for keyboard focus (a press-then-focus is ignored): Chrome focuses a clicked button, which
 * would leave the box stuck open. `className` REPLACES the default `relative inline-block` wrapper
 * classes (NpcMakerStart relies on that).
 *
 * The box is `position: fixed` and placed by `placeTooltip` (2026-11-15 feedback), so it takes no
 * part in any ancestor's layout: opening one never grows a scroll area or moves content, and a
 * scrolling pane or a dialog cannot clip it. It stays a DOM child of the wrapper, so hovering it
 * keeps it open and a modal dialog's top layer still shows it.
 *
 * Hover waits ~500 ms before the box shows (2026-12-01 feedback), via the CSS `tooltip-hover-delay`
 * class; focus never waits. Leaving before then unmounts the box, which cancels the reveal.
 */
export function Tooltip({ text, children, announce = true, className = 'relative inline-block' }: { text: string; children: ReactElement<{ 'aria-describedby'?: string }>; announce?: boolean; className?: string }) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [above, setAbove] = useState(false);
  const open = hovered || focused;
  const wrapRef = useRef<HTMLSpanElement>(null);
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

  // Place the box against its trigger before paint, and again whenever anything scrolls (capture:
  // a pane's scroll does not bubble) or the window resizes -- tabbing to an off-screen button
  // scrolls it into view with its tooltip already open.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const wrap = wrapRef.current;
      const box = boxRef.current;
      if (!wrap || !box) return;
      // Measure from the corner: at its final spot near the right edge the box would be squeezed.
      box.style.top = '0px';
      box.style.left = '0px';
      const spot = placeTooltip(wrap.getBoundingClientRect(), box.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
      box.style.top = `${spot.top}px`;
      box.style.left = `${spot.left}px`;
      setAbove(spot.above);
    };
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [open, text]);

  const describedBy = [children.props['aria-describedby'], announce && open ? id : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <span
      ref={wrapRef}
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
        // The gap is padding on the trigger's side, inside the hover area: no margin to fall through.
        <span ref={boxRef} className={`fixed z-50 block ${above ? 'pb-1' : 'pt-1'}${hovered && !focused ? ' tooltip-hover-delay' : ''}`}>
          <span
            role={announce ? "tooltip" : undefined}
            id={announce ? id : undefined}
            aria-hidden={announce ? undefined : true}
            className="block w-max max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal border border-woodcut bg-parchment-light px-2 py-1 text-left text-[0.75rem] font-normal leading-[var(--lh-body)] text-ink"
          >
            {text}
          </span>
        </span>
      ) : null}
    </span>
  );
}

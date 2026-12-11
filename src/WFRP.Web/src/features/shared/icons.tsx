import type { ReactNode } from 'react';

/** Icon glyphs for `.icon-button`s. Each is `aria-hidden`: the button's own `aria-label` names it. */

/** An isometric d10 (pentagonal trapezohedron), the site's "roll" mark, sized to sit inside the square icon slab. */
export function DiceIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <g transform="rotate(-15 12 12)">
        <path d="M12 2L21.5 11L20 15L12 22L4 15L2.5 11Z" />
        <path d="M12 2L16.5 12L12 15.5L7.5 12Z" />
        <path d="M16.5 12L21.5 11" />
        <path d="M16.5 12L20 15" />
        <path d="M7.5 12L2.5 11" />
        <path d="M7.5 12L4 15" />
        <path d="M12 15.5V22" />
      </g>
    </svg>
  );
}

/** Open scroll: rolled ends far apart, three text lines. */
const openScroll = (
  <>
    <rect x="2" y="3" width="14" height="3" rx="1.5" />
    <rect x="2" y="18" width="14" height="3" rx="1.5" />
    <path d="M3.5 6v12 M14.5 6v12 M6 9.5h6 M6 12h6 M6 14.5h6" />
  </>
);

/** Furled scroll: rollers nearly together with rod ends, a strip of parchment between. */
const furledScroll = (
  <>
    <rect x="3" y="6.5" width="11" height="3" rx="1.5" />
    <rect x="3" y="14.5" width="11" height="3" rx="1.5" />
    <path d="M1 8h2 M14 8h2 M1 16h2 M14 16h2 M4.5 9.5v5 M12.5 9.5v5 M6.5 12h4" />
  </>
);

function ScrollIcon({ scroll, arrows }: { scroll: ReactNode; arrows: string }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {scroll}
      <path d={arrows} />
    </svg>
  );
}

/** A furled scroll with arrows pointing out vertically: expand all. */
export const ExpandScrollIcon = () => <ScrollIcon scroll={furledScroll} arrows="M20.5 10V4 M18.5 6L20.5 4l2 2 M20.5 14v6 M18.5 18l2 2 2-2" />;

/** An open scroll with arrows pointing in vertically: collapse all. */
export const CollapseScrollIcon = () => <ScrollIcon scroll={openScroll} arrows="M20.5 4v6 M18.5 8l2 2 2-2 M20.5 20v-6 M18.5 16l2-2 2 2" />;

/** A 16-unit line icon for the slab icon buttons (saved-list rows, the builder bar's Back). */
function LineIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** A pencil: open for editing. */
export const EditIcon = () => <LineIcon d="M3 13l1-4 7-7 3 3-7 7z M10 3l3 3" />;

/** An arrow into a tray: export. */
export const ExportIcon = () => <LineIcon d="M8 2v8 M4.5 7L8 10.5 11.5 7 M3 13h10" />;

/** A bin: delete. */
export const DeleteIcon = () => <LineIcon d="M3 4h10 M6 4V2.5h4V4 M4.5 4l.7 9.5h5.6L11.5 4 M6.8 6.5v5 M9.2 6.5v5" />;

/** A cross: clear. */
export const CloseIcon = () => <LineIcon d="M4 4l8 8 M12 4l-8 8" />;

/** A left arrow: back. */
export const BackIcon = () => <LineIcon d="M13 8H3 M7 4L3 8l4 4" />;

/** A quill: "pick by hand" (write it in yourself). Feather outline after Lucide's `feather` (ISC). */
export function PickIcon() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.67 19a2 2 0 0 0 1.416-.588l6.154-6.172a6 6 0 0 0-8.49-8.49L5.586 9.914A2 2 0 0 0 5 11.328V18a1 1 0 0 0 1 1z" />
      <path d="M16 8 2 22" />
      <path d="M17.5 15H9" />
    </svg>
  );
}

/** A blood drop with a minus: raw damage. Coloured from tokens, so it keeps its colour on the slab. */
export function RawDamageIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2.5C8 8.5 5.5 12 5.5 15.3a6.5 6.5 0 0 0 13 0C18.5 12 16 8.5 12 2.5z" className="fill-blood stroke-blood-dark" strokeWidth="1.6" />
      <path d="M9 15.5h6" className="stroke-parchment-light" strokeWidth="2.2" />
    </svg>
  );
}

/** A standing figure: the hit-location table. */
export function AnatomyIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="4.5" r="2.3" />
      <path d="M12 7v7 M6 9.5h12 M12 14l-3.5 7.5 M12 14l3.5 7.5" />
    </svg>
  );
}

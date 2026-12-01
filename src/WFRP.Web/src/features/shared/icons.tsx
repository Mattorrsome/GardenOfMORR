/** Icon glyphs for `.icon-button`s. Each is `aria-hidden`: the button's own `aria-label` names it. */

const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315];

/** An isometric d10 (pentagonal trapezohedron), the site's "roll" mark, sized to sit inside the square icon slab. */
export function DiceIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2L21.5 11L20 15L12 22L4 15L2.5 11Z" />
      <path d="M12 2L16.5 12L12 15.5L7.5 12Z" />
      <path d="M16.5 12L21.5 11" />
      <path d="M16.5 12L20 15" />
      <path d="M7.5 12L2.5 11" />
      <path d="M7.5 12L4 15" />
      <path d="M12 15.5V22" />
    </svg>
  );
}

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

/** Eight arrows round a hub; `arrow` is one arrow pointing up, rotated into place (no `<use>`:
 * its target id would repeat on every instance). */
function ChaosStar({ arrow }: { arrow: string }) {
  return (
    <svg aria-hidden="true" width="30" height="30" viewBox="-12 -12 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <circle r="2.6" />
      {ROTATIONS.map((rot) => (
        <path key={rot} d={arrow} transform={`rotate(${rot})`} />
      ))}
    </svg>
  );
}

/** Arrows pointing out: open everything. */
export function ExpandAllIcon() {
  return <ChaosStar arrow="M0 -2.6V-10.5M-2 -8.3L0 -10.5L2 -8.3" />;
}

/** Arrows pointing in: close everything. */
export function CollapseAllIcon() {
  return <ChaosStar arrow="M0 -4.2V-10.5M-2 -6.4L0 -4.2L2 -6.4" />;
}

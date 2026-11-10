/** Icon glyphs for `.icon-button`s. Each is `aria-hidden`: the button's own `aria-label` names it. */

const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315];

/** A die face, the site's "roll" mark; `size` is a font-size class (Randomise all is bigger). */
export function DiceIcon({ size = 'text-[2.1rem]' }: { size?: string }) {
  return (
    <span aria-hidden="true" className={`${size} leading-none`}>
      ⚄
    </span>
  );
}

/** A list with its first line ticked: "pick by hand". */
export function PickIcon() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6l2 2 3-3" />
      <path d="M11 6h10" />
      <path d="M11 12h10" />
      <path d="M11 18h10" />
      <circle cx="5" cy="12" r="1" />
      <circle cx="5" cy="18" r="1" />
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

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

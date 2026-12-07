const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Shaft plus open arrowhead pointing up; the cardinal arrows run a little longer than the diagonals.
 * Rotated into place (no `<use>`: its id would repeat per instance). */
const LONG = 'M0 -10.5 V-18 M-3.6 -14.4 L0 -19 L3.6 -14.4';
const SHORT = 'M0 -10.5 V-16 M-3.4 -12.4 L0 -17 L3.4 -12.4';

/** Decorative spinner art, all dark blood red: a Chaos star that turns (CSS in tailwind.css) round a skull that stays still. */
export function ChaosStarLoader({ size }: { size: 'page' | 'local' }) {
  return (
    <svg
      viewBox="-20 -20 40 40"
      className={`shrink-0 ${size === 'page' ? 'h-24' : 'h-[22px]'}`}
      aria-hidden="true"
    >
      <g className="chaos-star-spin">
        {ROTATIONS.map((rot) => (
          <path
            key={rot}
            d={rot % 90 === 0 ? LONG : SHORT}
            transform={`rotate(${rot})`}
            className="stroke-blood-dark"
            fill="none"
            strokeWidth={size === 'page' ? 2 : 3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
      <g className="chaos-skull">
        <circle r="9" fill="none" className="stroke-blood-dark" strokeWidth="1.2" />
        {/* Eyes, nose and teeth are holes (evenodd), so whatever sits behind the loader shows through. */}
        <g transform="translate(0 -0.5) scale(0.55)">
          <path
            fillRule="evenodd"
            className="fill-blood-dark"
            d="M-12 2 a12 12 0 1 1 24 0 v4 h-4 v5 h-16 v-5 h-4 z
               M-8.6 1 a3.6 4 0 1 0 7.2 0 a3.6 4 0 1 0 -7.2 0 z
               M1.4 1 a3.6 4 0 1 0 7.2 0 a3.6 4 0 1 0 -7.2 0 z
               M0 5.5 l-1.8 3 h3.6 z
               M-5.65 7.5 h1.3 v3.5 h-1.3 z M-2.35 7.5 h1.3 v3.5 h-1.3 z M1.05 7.5 h1.3 v3.5 h-1.3 z M4.35 7.5 h1.3 v3.5 h-1.3 z"
          />
        </g>
      </g>
    </svg>
  );
}

const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Shaft plus open arrowhead pointing up; the cardinal arrows run a little longer than the diagonals.
 * Rotated into place (no `<use>`: its id would repeat per instance). */
const LONG = 'M0 -10.5 V-18 M-3.6 -14.4 L0 -19 L3.6 -14.4';
const SHORT = 'M0 -10.5 V-16 M-3.4 -12.4 L0 -17 L3.4 -12.4';

/** Decorative spinner art: a Chaos star that turns (CSS in tailwind.css) round a skull that stays still. */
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
            className="stroke-blood"
            fill="none"
            strokeWidth={size === 'page' ? 2 : 3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
      <g className="chaos-skull">
        <circle r="9" className="fill-gold stroke-blood-dark" strokeWidth="1" />
        <g transform="translate(0 -0.5) scale(0.55)">
          <path d="M-12 2 a12 12 0 1 1 24 0 v4 h-4 v5 h-16 v-5 h-4 z" className="fill-blood-dark" />
          <ellipse cx="-5" cy="1" rx="3.6" ry="4" className="fill-gold" />
          <ellipse cx="5" cy="1" rx="3.6" ry="4" className="fill-gold" />
          <path d="M0 5.5 l-1.8 3 h3.6 z" className="fill-gold" />
          <path d="M-5 11 v-3.5 M-1.7 11 v-3.5 M1.7 11 v-3.5 M5 11 v-3.5" className="stroke-gold" strokeWidth="1.3" />
        </g>
      </g>
    </svg>
  );
}

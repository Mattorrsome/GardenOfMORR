import { useId } from 'react';

function Skull({ transform }: { transform: string }) {
  return (
    <g transform={transform}>
      <path d="M-12 2 a12 12 0 1 1 24 0 v4 h-4 v5 h-16 v-5 h-4 z" className="fill-blood-dark" />
      <ellipse cx="-5" cy="1" rx="3.6" ry="4" className="fill-gold" />
      <ellipse cx="5" cy="1" rx="3.6" ry="4" className="fill-gold" />
      <circle cx="-5" cy="1.6" r="1.3" className="fill-band" />
      <circle cx="5" cy="1.6" r="1.3" className="fill-band" />
      <path d="M0 5.5 l-1.8 3 h3.6 z" className="fill-gold" />
      <path
        d="M-5 11 v-3.5 M-1.7 11 v-3.5 M1.7 11 v-3.5 M5 11 v-3.5"
        className="stroke-gold"
        strokeWidth="1.3"
      />
    </g>
  );
}

/** Decorative spinner art: a skull-capped hourglass that drains, then turns (CSS in tailwind.css). */
export function Hourglass({ size }: { size: 'page' | 'local' }) {
  const clipId = `hourglass-clip-${useId()}`;
  return (
    <svg
      viewBox="0 0 80 160"
      className={`hourglass-turn shrink-0 ${size === 'page' ? 'h-24' : 'h-[22px]'}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M19.5 30 C19.5 60 37 70 37 80 C37 90 19.5 100 19.5 130 L60.5 130 C60.5 100 43 90 43 80 C43 70 60.5 60 60.5 30 Z" />
        </clipPath>
      </defs>
      <Skull transform="translate(40 12)" />
      <g clipPath={`url(#${clipId})`}>
        <rect className="hourglass-drain fill-blood" x="15" y="48" width="50" height="32" />
        <rect className="hourglass-stream fill-blood" x="39.3" y="80" width="1.4" height="50" />
        <rect className="hourglass-fill fill-blood" x="15" y="106" width="50" height="24" />
      </g>
      <path
        d="M18 30 C18 60 36 70 36 80 C36 90 18 100 18 130 M62 30 C62 60 44 70 44 80 C44 90 62 100 62 130"
        fill="none"
        className="stroke-woodcut"
        strokeWidth="2.5"
      />
      <rect x="12" y="25" width="56" height="5" rx="2" className="fill-blood-dark" />
      <rect x="12" y="130" width="56" height="5" rx="2" className="fill-blood-dark" />
      <Skull transform="translate(40 148) rotate(180)" />
    </svg>
  );
}

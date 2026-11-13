import { useId, type ReactNode } from 'react';
import { Tooltip } from './Tooltip';

/** One labelled `<select>` inside a step's Pick panel; posts on change. */
export function PickSelect({
  label,
  value,
  onPick,
  children,
}: {
  label: string;
  value: string | number | null;
  onPick: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center gap-2">
      <label htmlFor={id} className="[font-variant-caps:all-small-caps]">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onPick(e.target.value)}
      >
        <option value="" disabled>
          Choose…
        </option>
        {children}
      </select>
    </div>
  );
}

/** A short fixed list (sex, race) as pill buttons in a radio group; a click posts it (2026-11-12
 * feedback). Same `role="radio"` button idiom as the career-choice options. */
export function PickPills({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
  onPick: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <Tooltip key={o.value} text={`Set ${label.toLowerCase()} to ${o.label}`} announce={false}>
          <button
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => {
              if (o.value !== value) onPick(o.value);
            }}
            className={`min-h-11 rounded-full border border-woodcut px-4 ${o.value === value ? 'bg-blood font-bold text-parchment-light' : 'bg-parchment text-ink'}`}
          >
            {o.label}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

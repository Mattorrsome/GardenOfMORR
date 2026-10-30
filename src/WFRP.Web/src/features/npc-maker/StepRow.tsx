import { useId, useState, type ReactNode } from 'react';
import type { NpcChoiceGroup } from '../../lib/schemas';

export interface StepRowProps {
  number: number;
  label: string;
  /** The current resolved value, formatted for display -- an en dash-free plain string; "not
   * rolled yet" reads as an empty value, never a fabricated placeholder. */
  value: string;
  /** `true` once the step carries a real value (`--ink-muted`, DESIGN.md step-row); `false` for
   * "not rolled yet" or "N unresolved" (`--blood`). */
  isResolved: boolean;
  /** Step 6 (racial skills & talents) has no dice control -- automatic, shown not rolled. */
  onRoll?: () => void;
  rollDisabled?: boolean;
  stale?: { reason: string; onRestore?: () => void; restoreLabel?: string };
  /** Hand-pick controls (EXPERIENCE.md "Override") -- shown in a disclosure, closed by default. */
  picker?: ReactNode;
  children?: ReactNode;
}

/** One row of the NPC Maker's step stack (DESIGN.md § step-row): number/label/value/dice-glyph,
 * the stale banner, and a slot for a nested choice-group picker. Shared by all nine steps. */
export function StepRow({ number, label, value, isResolved, onRoll, rollDisabled, stale, picker, children }: StepRowProps) {
  const [picking, setPicking] = useState(false);
  const panelId = useId();

  return (
    <div className="border-b border-parchment-shade px-2 py-2 odd:bg-parchment even:bg-parchment-mid">
      <div className="grid grid-cols-[20px_1fr_auto_auto_44px] items-baseline gap-2 text-[length:var(--fs-ui)]">
        <span className="text-[length:var(--fs-micro)] text-ink-faint" aria-hidden="true">
          {number}
        </span>
        <span className="[font-variant-caps:all-small-caps]">{label}</span>
        <span className={isResolved ? 'text-ink' : 'text-blood'}>{value}</span>
        {picker ? (
          <button
            type="button"
            onClick={() => setPicking((open) => !open)}
            aria-expanded={picking}
            aria-controls={panelId}
            aria-label={`Pick ${label}`}
            className="min-h-11 text-terracotta underline underline-offset-[0.15em]"
          >
            Pick
          </button>
        ) : (
          <span />
        )}
        {onRoll ? (
          <button
            type="button"
            onClick={onRoll}
            disabled={rollDisabled}
            aria-label={`Randomise ${label}`}
            className="flex min-h-11 min-w-11 items-center justify-center text-terracotta disabled:text-ink-faint"
          >
            <span aria-hidden="true">⚄</span>
          </button>
        ) : (
          <span className="text-center text-ink-faint" aria-hidden="true">
            —
          </span>
        )}
      </div>

      {stale ? (
        <p className="mt-1 text-[length:var(--fs-small)] text-blood">
          {stale.reason}{' '}
          {stale.onRestore ? (
            <button type="button" onClick={stale.onRestore} className="min-h-11 text-terracotta underline underline-offset-[0.15em]">
              {stale.restoreLabel ?? 'Re-roll'}
            </button>
          ) : null}
        </p>
      ) : null}

      {/* Panel always present so aria-controls never points at a missing id (Disclosure.tsx idiom). */}
      {picker ? (
        <div id={panelId} hidden={!picking} className="mt-2 border-l-2 border-terracotta bg-parchment-light px-2 py-2 text-[length:var(--fs-small)]">
          {picking ? picker : null}
        </div>
      ) : null}

      {children}
    </div>
  );
}

/** The career-choices step's nested picker (mockup `.groups`/`.pick`/`.chosen`). Each group is a
 * radio group over its alternatives -- one real `<button role="radio">` per option, never a bare
 * clickable `<span>`, so it is reachable and operable without a mouse. */
export function ChoiceGroupPicker({
  groups,
  onPick,
}: {
  groups: NpcChoiceGroup[];
  onPick: (kind: NpcChoiceGroup['kind'], groupIndex: number, slug: string) => void;
}) {
  if (groups.length === 0) {
    return null;
  }

  return (
    <div className="mt-2 border-l-2 border-blood bg-parchment-light px-2 py-2 text-[length:var(--fs-small)]">
      {groups.map((group) => (
        <div
          key={`${group.kind}:${group.groupIndex}`}
          role="radiogroup"
          aria-label={`${group.kind} choice group ${group.groupIndex + 1}`}
          className="my-1"
        >
          {group.options.map((option, i) => (
            <span key={option.slug}>
              <button
                type="button"
                role="radio"
                aria-checked={group.chosenSlug === option.slug}
                onClick={() => onPick(group.kind, group.groupIndex, option.slug)}
                className={`min-h-11 underline underline-offset-[0.15em] ${
                  group.chosenSlug === option.slug ? 'font-bold text-ink no-underline' : 'text-terracotta'
                }`}
              >
                {option.label}
              </button>
              {i < group.options.length - 1 ? <span className="mx-1 italic text-ink-muted">or</span> : null}
            </span>
          ))}
          {group.options.length > 1 ? <em className="ml-1 text-ink-muted">— pick one</em> : null}
        </div>
      ))}
    </div>
  );
}

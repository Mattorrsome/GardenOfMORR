import { useId, useState, type ReactNode } from 'react';
import { Tooltip } from '../shared/Tooltip';
import type { AdvancementActionResponse } from './schemas';

export type RunAction = (path: string, body: object, message: (r: AdvancementActionResponse) => string, onSuccess?: () => void) => void;

/** What every buy/undo control needs from the tab. `blocked` (the dirty note, or open Creation
 * choices) and `pending` disable them all; the caller decides `blocked`, the server everything else. */
export type BuyProps = { blocked: string | null; pending: boolean; run: RunAction; xpAvailable: number | null; message?: string; error?: unknown };

/** A buy/undo button: `aria-disabled` (never `disabled`, so it keeps focus and its tooltip) while
 * blocked, pending or `unusable`, and then its click does nothing. */
export function ActionButton({ label, children, tooltip, unusable = null, buy, onRun, expanded, id, variant = 'btn-sm min-w-8', glyph, look, className = '', wrapperClassName }: {
  label: string; children: ReactNode; tooltip: string; unusable?: string | null; buy: Pick<BuyProps, 'blocked' | 'pending'>; onRun: () => void;
  expanded?: boolean; id?: string; variant?: string; glyph?: 'step' | 'remove' | 'add'; look?: 'choice'; className?: string;
  /** Replaces the tooltip wrapper's default `relative inline-block`. */
  wrapperClassName?: string;
}) {
  const reason = buy.blocked ?? unusable;
  const disabled = reason !== null || buy.pending;
  return (
    <Tooltip text={reason ?? tooltip} className={wrapperClassName}>
      <button
        type="button"
        id={id}
        className={`${look === 'choice' ? 'choice-button' : glyph === 'remove' ? 'remove-button' : glyph === 'add' ? 'add-button' : glyph === 'step' ? 'step-button' : `btn ${variant}`} ${className}`.trim()}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-expanded={expanded}
        onClick={() => {
          if (!disabled) onRun();
        }}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** An "any" specialisation typed before buying; Buy stays unusable until the text is non-blank. */
export function SpecPrompt({ buy, onBuy }: { buy: BuyProps; onBuy: (spec: string) => void }) {
  const id = useId();
  const [spec, setSpec] = useState('');
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <label htmlFor={id} className="[font-variant-caps:all-small-caps]">
        Specialisation
      </label>
      <input id={id} type="text" className="min-h-8 w-36" value={spec} onChange={(e) => setSpec(e.target.value)} />
      <ActionButton label="Buy" tooltip="Buy with this specialisation" unusable={spec.trim() ? null : 'Type the specialisation first'} buy={buy} onRun={() => onBuy(spec.trim())}>
        Buy
      </ActionButton>
    </span>
  );
}

import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Tooltip } from './Tooltip';

type Tab = { id: string; label: string; panel: ReactNode };

/** WAI-ARIA APG tabs, automatic activation: arrows (wrapping), Home and End move and select. Every
 * panel stays mounted so a tab switch keeps its state; the inactive ones are `hidden`. */
export function BuilderTabs({ label, tabs, selected, onSelect }: { label: string; tabs: Tab[]; selected: string; onSelect: (id: string) => void }) {
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabId = (id: string) => `${base}-tab-${id}`;
  const panelId = (id: string) => `${base}-panel-${id}`;

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : e.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    onSelect(tabs[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div>
      <div role="tablist" aria-label={label} className="mb-3 flex flex-wrap gap-2">
        {tabs.map((t, i) => (
          <Tooltip key={t.id} text={`Show the ${t.label} tab`} announce={false}>
            <button
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={tabId(t.id)}
              aria-selected={t.id === selected}
              aria-controls={panelId(t.id)}
              tabIndex={t.id === selected ? 0 : -1}
              className="pill"
              onClick={() => onSelect(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {t.label}
            </button>
          </Tooltip>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={panelId(t.id)} aria-labelledby={tabId(t.id)} hidden={t.id !== selected}>
          {t.panel}
        </div>
      ))}
    </div>
  );
}

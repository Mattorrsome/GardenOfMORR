import { useId, useState } from 'react';
import type { LogLine } from './schemas';
import { Tooltip } from '../shared/Tooltip';

function Line({ line }: { line: LogLine }) {
  return (
    <>
      <time dateTime={line.ts} className="tabular-nums">
        {line.ts.slice(11, 16)}
      </time>{' '}
      {line.text}
      {line.source === 'manual' ? <span className="ml-2 border border-ink px-1 text-[length:var(--fs-micro)]">manual</span> : null}
    </>
  );
}

/** Log bar docked to the viewport bottom: latest line + entry always; full history (newest first) on expand. */
export function EncounterLog({ log, onAdd }: { log: LogLine[]; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const latest = log[log.length - 1];
  return (
    <section aria-labelledby="log-heading" className="encounter-log-bar sticky bottom-0 z-10 border-t border-woodcut bg-parchment-light px-2 py-1">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="log-heading" className="m-0">
          Log
        </h2>
        <p className="m-0 min-w-0 flex-1">{latest ? <Line line={latest} /> : 'No log entries yet.'}</p>
        <Tooltip text="Show or hide the full log, newest first">
          <button type="button" aria-expanded={open} aria-controls={panelId} data-state={open ? 'open' : 'closed'} onClick={() => setOpen((o) => !o)} className="btn">
            <span aria-hidden="true" className="caret" />
            {open ? 'Hide history' : 'Show history'}
          </button>
        </Tooltip>
      </div>
      <div id={panelId} hidden={!open}>
        <div tabIndex={0} role="region" aria-label="Log history" className="max-h-[40vh] overflow-y-auto">
          <ol className="m-0 list-none p-0">
            {/* ponytail: display-only reversal (AD-13 whitelist); keys use the original index */}
            {log
              .map((line, i) => ({ line, i }))
              .reverse()
              .map(({ line, i }) => (
                <li key={`${line.ts}-${i}`} className="py-0.5">
                  <Line line={line} />
                </li>
              ))}
          </ol>
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = text.trim();
          if (!trimmed) return;
          onAdd(trimmed);
          setText('');
        }}
      >
        <label>
          <span className="mr-2">Log entry</span>
          <input
            data-log-input
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-80 max-w-full border border-ink bg-parchment-light px-1"
          />
        </label>
        <Tooltip text="Write this note into the encounter log" className="relative ml-2 inline-block">
          <button type="submit" className="btn">
            Add to log
          </button>
        </Tooltip>
      </form>
    </section>
  );
}

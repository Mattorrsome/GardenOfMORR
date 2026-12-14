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
      {line.source === 'manual' ? <span className="ml-2 border border-band-ink px-1">manual</span> : null}
    </>
  );
}

/**
 * Dark log band docked to the viewport bottom: latest line always; full history (newest first) on
 * expand; the entry box only while Add to log is pressed (`/` presses it from the runner).
 */
export function EncounterLog({ log, onAdd }: { log: LogLine[]; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const panelId = useId();
  const latest = log[log.length - 1];
  return (
    <section
      aria-label="Encounter log"
      className="encounter-log-bar fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-5xl flex-col bg-band px-3 py-1 text-band-ink text-[length:var(--fs-micro)]"
    >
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
      <div className="flex items-center gap-x-3">
        <p className="m-0 min-w-0 flex-1">{latest ? <Line line={latest} /> : 'No log entries yet.'}</p>
        <Tooltip text="Add to log (/)">
          <button type="button" data-log-toggle aria-pressed={adding} onClick={() => setAdding((a) => !a)} className="btn btn-sm">
            Add to log
          </button>
        </Tooltip>
        <Tooltip text="Show or hide the full log, newest first">
          <button
            type="button"
            aria-label="Show history"
            aria-expanded={open}
            aria-controls={panelId}
            data-state={open ? 'open' : 'closed'}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex min-h-6 min-w-6 items-center justify-center"
          >
            <span aria-hidden="true" className="caret" />
          </button>
        </Tooltip>
      </div>
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = text.trim();
            if (!trimmed) return;
            onAdd(trimmed);
            setText('');
          }}
        >
          <input
            data-log-input
            autoFocus
            aria-label="Log entry"
            placeholder="Log entry… (Enter to add)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="mt-1 block w-full border border-parchment-shade bg-parchment-light px-1 text-ink"
          />
        </form>
      ) : null}
    </section>
  );
}

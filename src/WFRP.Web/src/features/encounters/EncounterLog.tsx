import { useState } from 'react';
import type { LogLine } from './schemas';
import { Tooltip } from '../shared/Tooltip';

export function EncounterLog({ log, onAdd }: { log: LogLine[]; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <section aria-labelledby="log-heading">
      <h2 id="log-heading">Log</h2>
      <ol className="m-0 list-none p-0">
        {log.map((line, i) => (
          <li key={`${line.ts}-${i}`} className="py-0.5">
            <time dateTime={line.ts} className="tabular-nums">
              {line.ts.slice(11, 16)}
            </time>{' '}
            {line.text}
            {line.source === 'manual' ? <span className="ml-2 border border-ink px-1 text-[length:var(--fs-micro)]">manual</span> : null}
          </li>
        ))}
      </ol>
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
          <button type="submit" className="min-h-11 px-2">
            Add to log
          </button>
        </Tooltip>
      </form>
    </section>
  );
}

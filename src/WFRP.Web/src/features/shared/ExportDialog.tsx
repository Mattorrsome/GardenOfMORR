import { useId, useRef, useState } from 'react';
import { Tooltip } from './Tooltip';

const btn = 'min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink';

/** A failed export request, carrying the server envelope's message. */
class EnvelopeError extends Error {}

function failureMessage(e: unknown) {
  if (e instanceof EnvelopeError) return e.message;
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Copying was blocked by the browser — use Download.';
  return 'Export failed.';
}

export type ExportFormat = { key: string; label: string; ext: 'md' | 'txt' | 'pdf' | 'png' };

export const CHARACTER_EXPORT_FORMATS: ExportFormat[] = [
  { key: 'md', label: 'Markdown', ext: 'md' },
  { key: 'txt', label: 'Plain text', ext: 'txt' },
  { key: 'pdf', label: 'PDF', ext: 'pdf' },
  { key: 'png', label: 'Image (PNG)', ext: 'png' },
];

export const characterExportUrl = (id: string) => (ext: ExportFormat['ext']) => `/api/characters/${encodeURIComponent(id)}/export.${ext}`;

/** Export via the server export endpoints (AD-12/AD-13: no client rendering). PDF is Download only. */
export function ExportDialog({
  name,
  formats,
  urlFor,
  options = [],
}: {
  name: string;
  formats: ExportFormat[];
  urlFor: (ext: ExportFormat['ext'], opts: Record<string, boolean>) => string;
  options?: { key: string; label: string }[];
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [ext, setFormat] = useState(formats[0].ext);
  const [opts, setOpts] = useState<Record<string, boolean>>(() => Object.fromEntries(options.map((o) => [o.key, false])));
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  // ponytail: no `books` param — BestiaryDetail's own fetch sends none (ruling R3); the session cookie covers signed-in users.
  const url = urlFor(ext, opts);
  const canWriteItem = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

  /** Fetches the export; a failure rejects with the envelope message (429/503). */
  async function fetchExport(): Promise<Response> {
    const res = await fetch(url);
    if (res.ok) return res;
    const env = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new EnvelopeError(env?.message ?? 'Export failed.');
  }

  /** Everything up to the action's first await runs inside the click, which WebKit's clipboard requires. */
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setStatus('Preparing…');
    try {
      setStatus(await action());
    } catch (e) {
      setStatus(failureMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const copy = () =>
    run(async () => {
      if (canWriteItem()) {
        const mime = ext === 'png' ? 'image/png' : 'text/plain';
        // The item carries the pending body, so clipboard.write starts synchronously in the gesture.
        const body = fetchExport().then(async (res) => new Blob([ext === 'png' ? await res.blob() : await res.text()], { type: mime }));
        try {
          await navigator.clipboard.write([new ClipboardItem({ [mime]: body })]);
        } catch (e) {
          await body; // a failed fetch's envelope outranks the clipboard's own generic rejection
          throw e;
        }
      } else {
        await navigator.clipboard.writeText(await (await fetchExport()).text());
      }
      return 'Copied.';
    });

  const download = () =>
    run(async () => {
      const res = await fetchExport();
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = href;
      a.download = res.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/i)?.[1] ?? `${name}.${ext}`;
      a.click();
      // Revoked once the click's download has picked the URL up, not synchronously.
      setTimeout(() => URL.revokeObjectURL(href), 0);
      return '';
    });

  const noClipboard = () => {
    if (ext === 'png' ? !canWriteItem() : !canWriteItem() && !navigator.clipboard?.writeText) {
      setStatus(ext === 'png' ? "Copying images isn't supported in this browser — use Download." : 'Copying is not supported in this browser — use Download.');
      return true;
    }
    return false;
  };

  return (
    <>
      <Tooltip text="Choose a format and export this entry">
        <button
          ref={trigger}
          type="button"
          className="min-h-11 px-2 text-terracotta underline"
          onClick={() => {
            setStatus('');
            dialog.current?.showModal();
          }}
        >
          Export
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={`export-${id}`}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
      >
        <h3 id={`export-${id}`} className="mb-3">
          Export {name}
        </h3>
        <fieldset className="mb-3 border border-woodcut px-3 py-2">
          <legend className="px-1 font-semibold">Format</legend>
          {formats.map((f) => (
            <label key={f.key} className="block leading-8">
              <input type="radio" name={`format-${id}`} checked={ext === f.ext} onChange={() => setFormat(f.ext)} /> {f.label}
            </label>
          ))}
        </fieldset>
        {options.length > 0 && (
          <>
            <fieldset className="mb-3 border border-woodcut px-3 py-2">
              <legend className="px-1 font-semibold">Include descriptions for</legend>
              {options.map((o) => (
                <label key={o.key} className="block leading-8">
                  <input type="checkbox" checked={opts[o.key]} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.checked })} /> {o.label}
                </label>
              ))}
            </fieldset>
            <p className="mb-3 text-sm">Special rules and weapon Special text are always included.</p>
          </>
        )}
        <p role="status" className="mb-3 min-h-6 text-sm">
          {status}
        </p>
        <div className="flex justify-end gap-2">
          <Tooltip text="Close this dialog without exporting">
            <button type="button" className={btn} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          {/* aria-disabled, not disabled: focus stays on the clicked button while the request runs. */}
          {ext !== 'pdf' && (
            <Tooltip text="Copy the export to your clipboard">
              <button type="button" className={btn} aria-disabled={busy} onClick={() => !busy && !noClipboard() && copy()}>
                Copy
              </button>
            </Tooltip>
          )}
          <Tooltip text="Save the export as a file">
            <button
              type="button"
              className="inline-flex min-h-11 items-center border border-woodcut bg-blood-dark px-3 text-parchment no-underline"
              aria-disabled={busy}
              onClick={download}
            >
              Download
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

import { useRef, useState } from 'react';
import { Tooltip } from '../shared/Tooltip';

const btn = 'min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink';

/** A failed export request, carrying the server envelope's message. */
class EnvelopeError extends Error {}

function failureMessage(e: unknown) {
  if (e instanceof EnvelopeError) return e.message;
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Copying was blocked by the browser — use Download.';
  return 'Export failed.';
}

/** Export a stat block as Markdown or PNG via the server export endpoints (AD-12/AD-13: no client rendering). */
export function ExportDialog({ slug, name }: { slug: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [format, setFormat] = useState<'md' | 'png'>('md');
  const [skills, setSkills] = useState(false);
  const [talents, setTalents] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  // ponytail: no `books` param — BestiaryDetail's own fetch sends none (ruling R3); the session cookie covers signed-in users.
  const url = `/api/statblocks/${encodeURIComponent(slug)}/export.${format}?skills=${skills}&talents=${talents}`;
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
        const mime = format === 'md' ? 'text/plain' : 'image/png';
        // The item carries the pending body, so clipboard.write starts synchronously in the gesture.
        const body = fetchExport().then(async (res) => new Blob([format === 'md' ? await res.text() : await res.blob()], { type: mime }));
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
      a.download = res.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/i)?.[1] ?? `${slug}.${format}`;
      a.click();
      // Revoked once the click's download has picked the URL up, not synchronously.
      setTimeout(() => URL.revokeObjectURL(href), 0);
      return '';
    });

  const noClipboard = () => {
    if (format === 'png' ? !canWriteItem() : !canWriteItem() && !navigator.clipboard?.writeText) {
      setStatus(format === 'png' ? "Copying images isn't supported in this browser — use Download." : 'Copying is not supported in this browser — use Download.');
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
        aria-labelledby={`export-${slug}`}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
      >
        <h3 id={`export-${slug}`} className="mb-3">
          Export {name}
        </h3>
        <fieldset className="mb-3 border border-woodcut px-3 py-2">
          <legend className="px-1 font-semibold">Format</legend>
          <label className="block leading-8">
            <input type="radio" name={`format-${slug}`} checked={format === 'md'} onChange={() => setFormat('md')} /> Text (Markdown)
          </label>
          <label className="block leading-8">
            <input type="radio" name={`format-${slug}`} checked={format === 'png'} onChange={() => setFormat('png')} /> Image (PNG)
          </label>
        </fieldset>
        <fieldset className="mb-3 border border-woodcut px-3 py-2">
          <legend className="px-1 font-semibold">Include descriptions for</legend>
          <label className="block leading-8">
            <input type="checkbox" checked={skills} onChange={(e) => setSkills(e.target.checked)} /> Skills
          </label>
          <label className="block leading-8">
            <input type="checkbox" checked={talents} onChange={(e) => setTalents(e.target.checked)} /> Talents
          </label>
        </fieldset>
        <p className="mb-3 text-sm">Special rules and weapon Special text are always included.</p>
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
          <Tooltip text="Copy the export to your clipboard">
            <button type="button" className={btn} aria-disabled={busy} onClick={() => !busy && !noClipboard() && copy()}>
              Copy
            </button>
          </Tooltip>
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

import { useId, useRef, useState } from 'react';
import { ExportIcon } from './icons';
import { PickPills } from './pickers';
import { Tooltip } from './Tooltip';

/** A failed export request, carrying the server envelope's message. */
class EnvelopeError extends Error {}

function failureMessage(e: unknown) {
  if (e instanceof EnvelopeError) return e.message;
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Copying was blocked by the browser — use Download.';
  return 'Export failed.';
}

export type ExportFormat = { key: string; label: string; ext: 'md' | 'txt' | 'pdf' | 'png' };

/** NPCs and bestiary entries have no PDF; the character sheet is a PC-only export. */
export const NPC_EXPORT_FORMATS: ExportFormat[] = [
  { key: 'png', label: 'Image (PNG)', ext: 'png' },
  { key: 'md', label: 'Markdown', ext: 'md' },
  { key: 'txt', label: 'Plain text', ext: 'txt' },
];

export const CHARACTER_EXPORT_FORMATS: ExportFormat[] = [...NPC_EXPORT_FORMATS, { key: 'pdf', label: 'PDF (character sheet)', ext: 'pdf' }];

export const DESCRIPTION_OPTIONS = [
  { key: 'talents', label: 'Talents' },
  { key: 'qualities', label: 'Weapon qualities' },
  { key: 'spells', label: 'Spells' },
];

/** The three description ticks as query params; the PDF takes none. */
export const descriptionQuery = (o: Record<string, boolean>) => DESCRIPTION_OPTIONS.map((d) => `${d.key}=${!!o[d.key]}`).join('&');

export const characterExportUrl = (id: string) => (ext: ExportFormat['ext'], o: Record<string, boolean>) =>
  `/api/characters/${encodeURIComponent(id)}/export.${ext}${ext === 'pdf' ? '' : `?${descriptionQuery(o)}`}`;

const STORE = 'export-descriptions';

function loadOpts(): Record<string, boolean> {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {};
  } catch {
    // unreadable or blocked storage: start unticked
  }
  return Object.fromEntries(DESCRIPTION_OPTIONS.map((o) => [o.key, saved[o.key] === true]));
}

/**
 * Export via the server export endpoints (AD-12/AD-13: no client rendering). PNG, Markdown and text
 * can be copied or downloaded; the PDF (a PC's character sheet) is Download only and takes no ticks.
 * Nothing in the dialog moves: the format is a row of pills, the footer is always Cancel / Copy /
 * Download (Copy greys out for PDF rather than leaving), and the status line keeps its height.
 * `trigger="icon"` is the saved-list row's icon button; the default is the worded "Export".
 */
export function ExportDialog({
  name,
  formats,
  urlFor,
  hasSpells = true,
  trigger: triggerKind = 'button',
}: {
  name: string;
  formats: ExportFormat[];
  urlFor: (ext: ExportFormat['ext'], opts: Record<string, boolean>) => string;
  /** False hides the Spells box (the creature casts nothing); omitted shows it. */
  hasSpells?: boolean;
  trigger?: 'button' | 'icon';
}) {
  const icon = triggerKind === 'icon';
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [ext, setFormat] = useState(formats[0].ext);
  const [opts, setOpts] = useState(loadOpts);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const options = DESCRIPTION_OPTIONS.filter((o) => hasSpells || o.key !== 'spells');

  function tick(key: string, on: boolean) {
    const next = { ...opts, [key]: on };
    setOpts(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // storage blocked: the tick still applies for this dialog
    }
  }

  // ponytail: no `books` param — BestiaryDetail's own fetch sends none (ruling R3); the session cookie covers signed-in users.
  const url = urlFor(ext, hasSpells ? opts : { ...opts, spells: false });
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
      <Tooltip text={icon ? `Export ${name}` : 'Choose a format and export this entry'} announce={!icon}>
        <button
          ref={trigger}
          type="button"
          className={icon ? 'icon-button' : 'btn'}
          aria-label={icon ? `Export ${name}` : undefined}
          onClick={() => {
            setStatus('');
            dialog.current?.showModal();
          }}
        >
          {icon ? <ExportIcon /> : 'Export'}
        </button>
      </Tooltip>
      <dialog
        ref={dialog}
        aria-labelledby={`export-${id}`}
        className="m-auto w-[22rem] max-w-[calc(100vw-2rem)] whitespace-normal border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onClose={() => trigger.current?.focus()}
      >
        <h3 id={`export-${id}`} className="mb-3">
          Export {name}
        </h3>
        {/* The pills' radiogroup carries the name "Format"; this is its visible copy. */}
        <p aria-hidden="true" className="mb-1 [font-variant-caps:all-small-caps]">
          Format
        </p>
        <div className="mb-3">
          <PickPills
            label="Format"
            value={ext}
            options={formats.map((f) => ({ value: f.ext, label: f.label }))}
            onPick={(value) => setFormat(value as ExportFormat['ext'])}
          />
        </div>
        {ext !== 'pdf' && (
          <fieldset className="mb-3 border border-woodcut px-3 py-2">
            <legend className="px-1 font-semibold">Include descriptions</legend>
            {options.map((o) => (
              <label key={o.key} className="block leading-8">
                <input type="checkbox" checked={opts[o.key]} onChange={(e) => tick(o.key, e.target.checked)} /> {o.label}
              </label>
            ))}
          </fieldset>
        )}
        <p role="status" className="mb-3 min-h-12 text-sm">
          {status}
        </p>
        <div className="flex justify-end gap-2">
          <Tooltip text="Close this dialog without exporting">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </Tooltip>
          {/* aria-disabled, not disabled: focus stays on the clicked button while the request runs.
              Copy stays mounted for PDF (which can't go on the clipboard) so the footer never shifts. */}
          <Tooltip text={ext === 'pdf' ? 'PDF can only be downloaded' : 'Copy the export to your clipboard'}>
            <button
              type="button"
              className="btn"
              aria-disabled={busy || ext === 'pdf'}
              onClick={() => ext !== 'pdf' && !busy && !noClipboard() && copy()}
            >
              Copy
            </button>
          </Tooltip>
          <Tooltip text="Save the export as a file">
            <button
              type="button"
              className="btn btn-primary"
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

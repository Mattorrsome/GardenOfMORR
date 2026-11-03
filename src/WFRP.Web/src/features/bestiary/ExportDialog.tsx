import { useRef, useState } from 'react';

const btn = 'min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink';

/** Export a stat block as Markdown or PNG via the server export endpoints (AD-12/AD-13: no client rendering). */
export function ExportDialog({ slug, name }: { slug: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [format, setFormat] = useState<'md' | 'png'>('md');
  const [skills, setSkills] = useState(false);
  const [talents, setTalents] = useState(false);
  const [status, setStatus] = useState('');

  // ponytail: no `books` param — BestiaryDetail's own fetch sends none (ruling R3); the session cookie covers signed-in users.
  const url = `/api/statblocks/${encodeURIComponent(slug)}/export.${format}?skills=${skills}&talents=${talents}`;

  /** Fetches the export; on failure sets the envelope message and returns null. */
  async function fetchExport(): Promise<Response | null> {
    const res = await fetch(url);
    if (res.ok) return res;
    const env = (await res.json().catch(() => null)) as { message?: string } | null;
    setStatus(env?.message ?? 'Export failed.');
    return null;
  }

  async function run(action: (res: Response) => Promise<string>) {
    setStatus('');
    try {
      const res = await fetchExport();
      if (res) setStatus(await action(res));
    } catch {
      setStatus('Export failed.');
    }
  }

  const copy = () =>
    run(async (res) => {
      if (format === 'md') await navigator.clipboard.writeText(await res.text());
      else await navigator.clipboard.write([new ClipboardItem({ 'image/png': await res.blob() })]);
      return 'Copied.';
    });

  const download = () =>
    run(async (res) => {
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = href;
      a.download = `${slug}.${format}`;
      a.click();
      URL.revokeObjectURL(href);
      return '';
    });

  const noClipboard = () => {
    if (format === 'png' ? typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write : !navigator.clipboard?.writeText) {
      setStatus(format === 'png' ? "Copying images isn't supported in this browser — use Download." : 'Copying is not supported in this browser — use Download.');
      return true;
    }
    return false;
  };

  return (
    <>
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
          <button type="button" className={btn} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className={btn} onClick={() => !noClipboard() && copy()}>
            Copy
          </button>
          <button type="button" className="inline-flex min-h-11 items-center border border-woodcut bg-blood-dark px-3 text-parchment no-underline" onClick={download}>
            Download
          </button>
        </div>
      </dialog>
    </>
  );
}

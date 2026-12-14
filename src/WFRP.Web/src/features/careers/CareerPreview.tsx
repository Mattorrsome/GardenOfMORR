import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Tooltip } from '../shared/Tooltip';
import { onBackdrop } from './CareerPicker';
import { CareerSnapshot } from './CareerSnapshot';

export type PreviewCareer = { slug: string; name: string };
export type OpenPreview = (career: PreviewCareer, opener: HTMLElement) => void;

/** A pill that previews `career`'s entry in a dialog (2026-12-09 feedback). */
export function PreviewPill({ career, onOpen }: { career: PreviewCareer; onOpen: OpenPreview }) {
  return (
    <Tooltip text={`Preview ${career.name}`} announce={false}>
      <button type="button" aria-haspopup="dialog" className="pill" onClick={(e) => onOpen(career, e.currentTarget)}>
        {career.name}
      </button>
    </Tooltip>
  );
}

/** Re-selects the graph on a career (dropping any "Path to", which belonged to the old one). */
export type SelectHref = (slug: string) => string;

/** One preview dialog for a group of careers. Its footer: Entry, then (with `select`, for a career
 * other than `select.current`) Select career, on the left; Close on the right (2026-12-10 feedback). */
export function useCareerPreview(select?: { current: string; hrefFor: SelectHref }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [preview, setPreview] = useState<PreviewCareer | null>(null);
  const backdropPress = useRef(false);
  const open: OpenPreview = (career, from) => {
    opener.current = from;
    setPreview(career);
    dialog.current?.showModal();
  };
  const element = (
      <dialog
        ref={dialog}
        aria-label={preview?.name}
        onMouseDown={(e) => {
          backdropPress.current = onBackdrop(e);
        }}
        onClick={(e) => {
          // Press and release both on the backdrop, so a selection dragged out of the box keeps it open.
          if (backdropPress.current && onBackdrop(e)) dialog.current?.close();
          backdropPress.current = false;
        }}
        // open:flex-col lets the snapshot shrink to fit, so it scrolls instead of the dialog.
        className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] open:flex open:flex-col border-4 border-double border-woodcut bg-parchment p-5 text-left text-[length:var(--fs-body)] text-ink backdrop:bg-ink/50"
        onClose={() => {
          setPreview(null);
          opener.current?.focus();
        }}
      >
        <div className="max-h-[60vh] overflow-auto border border-table-rule bg-parchment-light px-4 py-3">
          {preview ? <CareerSnapshot slug={preview.slug} fullEntryLink={false} /> : null}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {preview ? (
              <Tooltip text={`Open the full ${preview.name} entry`}>
                <Link to={`/careers/${encodeURIComponent(preview.slug)}`} className="btn">
                  Entry
                </Link>
              </Tooltip>
            ) : null}
            {select && preview && preview.slug !== select.current ? (
              <Tooltip text={`Show ${preview.name}'s entries and exits`}>
                <Link to={select.hrefFor(preview.slug)} className="btn" onClick={() => dialog.current?.close()}>
                  Select career
                </Link>
              </Tooltip>
            ) : null}
          </div>
          <Tooltip text="Close this preview">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </Tooltip>
        </div>
      </dialog>
  );
  return [open, element] as const;
}

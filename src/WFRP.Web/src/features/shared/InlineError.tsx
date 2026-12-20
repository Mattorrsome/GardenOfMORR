import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../../lib/api-client';
import { SignInLinks } from './SignInLinks';
import { useToast } from './Toast';

/** The shared inline look: the page still works, but something needs the reader's eye (a failed
 * action, an offer). A heavy blood border so it is never missed; `title` heads it when given. */
export function InlineFrame({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div role="alert" className="mb-3 border-2 border-blood bg-parchment-light px-4 py-3 text-[length:var(--fs-body)] font-semibold shadow">
      {title ? <h2 className="font-display text-[length:var(--fs-h3)] text-blood">{title}</h2> : null}
      {children}
    </div>
  );
}

export function InlineError({ error, action }: { error: unknown; action: string }) {
  const toast = useToast();
  const marker = useRef<HTMLSpanElement>(null);
  const lastPushed = useRef<unknown>(null);
  const [inDialog, setInDialog] = useState(false);
  // A native modal puts everything outside it inert, so a toast raised there would be unreachable: stay inline.
  const failed = error != null;
  useLayoutEffect(() => setInDialog(marker.current?.closest('dialog') != null), [failed]);
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error';
  // A failed action is a toast (2026-12-18 feedback); a failed load stays in-flow, as does the 401 offer (it carries sign-in links).
  const toasted = toast != null && error != null && !inDialog && !action.startsWith('load') && !(error instanceof ApiError && error.status === 401);
  useEffect(() => {
    if (error == null) lastPushed.current = null;
    if (!toasted || lastPushed.current === error || marker.current?.closest('dialog')) return;
    lastPushed.current = error;
    toast.push({ kind: 'error', text: `Couldn't ${action}: ${message}` });
  }, [toasted, error, toast, action, message]);
  return (
    <>
      {error == null ? null : <span ref={marker} hidden />}
      {error == null || toasted ? null : error instanceof ApiError && error.status === 401 ? (
        <InlineFrame>
          <p>You're signed out. Sign in in the new tab, then come back here and save again — nothing on this page is lost.</p>
          <div className="flex flex-wrap gap-x-4">
            <SignInLinks newTab className="inline-flex control-h items-center text-terracotta underline underline-offset-[0.15em]" />
          </div>
        </InlineFrame>
      ) : (
        <InlineFrame>
          <p>
            Couldn't {action}: {message}
          </p>
        </InlineFrame>
      )}
    </>
  );
}

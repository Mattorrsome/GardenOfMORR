import { useId } from 'react';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPut } from '../../lib/api-client';
import { bookSettingSchema, type BookSetting } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { InlineError } from '../shared/InlineError';

const booksSchema = z.array(bookSettingSchema);
const SETTINGS_QUERY_KEY = ['settings', 'books'];

const initiativeSchema = z.object({ playersRollInitiative: z.boolean() });
const INITIATIVE_QUERY_KEY = ['settings', 'initiative'];

/** GET/PUT `/api/settings/initiative` — independent of the books query; invalidates only its own key. */
function InitiativeSetting() {
  const helpId = useId();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: INITIATIVE_QUERY_KEY,
    queryFn: () => apiGet('/api/settings/initiative', initiativeSchema),
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: (playersRollInitiative: boolean) => apiPut('/api/settings/initiative', { playersRollInitiative }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: INITIATIVE_QUERY_KEY }),
  });

  return (
    <RulesQueryBoundary query={query}>
      {({ playersRollInitiative }) => (
        <fieldset className="mt-4 flex flex-col gap-1">
          <legend>Encounters</legend>
          <label className="flex control-h items-center gap-2">
            <input
              aria-describedby={helpId}
              type="checkbox"
              checked={playersRollInitiative}
              disabled={mutation.isPending}
              onChange={(e) => mutation.mutate(e.target.checked)}
            />
            Players roll their own initiative
          </label>
          <p id={helpId} className="text-[length:var(--fs-small)] text-ink-muted">
            When on, player characters' initiative is left blank for you to type in. NPCs and monsters are always rolled.
          </p>
          <InlineError error={mutation.error} action="save" />
        </fieldset>
      )}
    </RulesQueryBoundary>
  );
}

/** GET/PUT `/api/settings/books` — the HTTP surface `UserBookPreference` was missing (story 12). */
export function BookSettings() {
  const queryClient = useQueryClient();
  const headingRef = usePageHeading<HTMLHeadingElement>('Settings');

  const query = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => apiGet('/api/settings/books', booksSchema),
    staleTime: 0, // the caller's own mutable settings, not immutable rules content
  });

  const mutation = useMutation({
    mutationFn: (books: { code: string; enabled: boolean }[]) => apiPut('/api/settings/books', { books }),
    onSuccess: () => {
      // Every rules list/detail query is filtered server-side by this preference (AD-10) — the
      // acceptance criterion is that toggling a book here is reflected without a manual refresh,
      // so everything gets invalidated, not just this screen's own query.
      void queryClient.invalidateQueries();
    },
  });

  // Read the latest cached value at click time rather than closing over the render's `books`
  // prop: two toggles fired before the first PUT/refetch resolves would otherwise both build
  // their payload from the same pre-toggle snapshot, and the second silently reverts the first.
  // Disabling the checkboxes while a mutation is in flight (below) belt-and-suspenders this.
  const toggle = (code: string, enabled: boolean) => {
    const current = queryClient.getQueryData<BookSetting[]>(SETTINGS_QUERY_KEY) ?? [];
    mutation.mutate(current.map((b) => ({ code: b.code, enabled: b.code === code ? enabled : b.enabled })));
  };

  return (
    <RulesQueryBoundary query={query}>
      {(books) => (
        <section className="mx-auto max-w-xl">
          <h1 ref={headingRef} tabIndex={-1}>
            Settings
          </h1>
          <p className="mb-3">Only switched-on books appear in the Bestiary, Careers and the builders. Changes save as you tick.</p>
          <fieldset className="flex flex-col gap-2">
            <legend>Active source books</legend>
            {books.map((book) => (
              <label key={book.code} className="flex control-h items-center gap-2">
                <input
                  type="checkbox"
                  checked={book.enabled}
                  disabled={mutation.isPending}
                  onChange={(e) => toggle(book.code, e.target.checked)}
                />
                {book.title}
              </label>
            ))}
          </fieldset>
          <InitiativeSetting />
          <InlineError error={mutation.error} action="save" />
          {/* Always mounted so assistive tech registers the live region before the first save. */}
          <p role="status" className="mt-2 text-[length:var(--fs-small)] text-ink-muted">
            {mutation.isSuccess ? 'Saved' : ''}
          </p>
        </section>
      )}
    </RulesQueryBoundary>
  );
}

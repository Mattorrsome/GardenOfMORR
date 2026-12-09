import { useId, useRef, useState, type ReactNode } from 'react';
import { LocalLoader } from './LocalLoader';
import { Link } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { Tooltip } from './Tooltip';
import { CloseIcon } from './icons';

export interface FacetSpec<T> {
  key: string;
  label: string;
  /** Every value the item carries for this facet -- an item can sit under several chips. */
  valueOf: (item: T) => string[];
  /** Few, fixed values: show each as a toggle button instead of an "Add" picker. */
  buttons?: boolean;
}

export interface Column<T> {
  header: string;
  /** Hidden below `sm`, so a phone's table never scrolls sideways. */
  wide?: boolean;
  cell: (item: T) => ReactNode;
}

export interface RulesListPageProps<T> {
  heading: string;
  items: T[];
  booksExplicitlyEmpty: boolean;
  facets: FacetSpec<T>[];
  columns: Column<T>[];
  rowHref: (item: T) => string;
  rowKey: (item: T) => string;
  noMatchesText: string;
  searchLabel: string;
  search: string;
  onSearchChange: (value: string) => void;
  /** Results are refetching (placeholder data): only the results dim, never the inputs. */
  busy?: boolean;
  /** False when the host page renders the h1 itself (e.g. above tabs). */
  ownHeading?: boolean;
}

/** The always-mounted no-match line beside a Search label: reserving it means nothing jumps when it appears. */
export function NoMatchStatus({ text }: { text: string | null }) {
  return (
    <p role="status" className="m-0 ml-auto italic text-blood-dark text-[length:var(--fs-small)]">
      {text ? (
        <>
          <span aria-hidden="true">⚠</span> {text}
        </>
      ) : null}
    </p>
  );
}

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip text={label} announce={false}>
      <button type="button" className="icon-button" aria-label={label} onClick={onClick}>
        <CloseIcon />
      </button>
    </Tooltip>
  );
}

/**
 * Shared table + search + facet-chip shell for the bestiary and career list screens
 * (EXPERIENCE.md IA: lists are tables, not cards). `items` is the search-filtered, book-filtered
 * result the server already returned; facet filtering happens here, client-side, so the chip bar
 * always offers every value present in that result — including ones the current facet selection
 * is currently hiding, which is what makes a chip "removable".
 */
export function RulesListPage<T>({
  heading,
  items,
  booksExplicitlyEmpty,
  facets,
  columns,
  rowHref,
  rowKey,
  noMatchesText,
  searchLabel,
  search,
  onSearchChange,
  busy = false,
  ownHeading = true,
}: RulesListPageProps<T>) {
  // Selected values per facet. Values within a facet match any; facets combine with all.
  const [active, setActive] = useState<Record<string, string[]>>({});
  const inputId = useId();
  const searchRef = useRef<HTMLInputElement>(null); // the clear button unmounts with its click; focus goes here, not <body>
  const headingRef = usePageHeading<HTMLHeadingElement>(heading); // still sets the document title; only the h1 is skipped

  // A selection whose value no longer appears in the current result (a search that no longer
  // surfaces it, a book toggled off) is ignored rather than stranding the table at zero rows with
  // no chip left to clear it; it comes back if the value does.
  // A zero-result search (no rows at all) keeps each facet's last options so the boxes neither vanish nor jump.
  const lastOptions = useRef<Record<string, string[]>>({});
  const groups = facets.map((facet) => {
    const fresh = [...new Set(items.flatMap(facet.valueOf))].sort();
    if (fresh.length > 0) lastOptions.current[facet.key] = fresh;
    const options = fresh.length > 0 || items.length > 0 ? fresh : (lastOptions.current[facet.key] ?? []);
    const selected = (active[facet.key] ?? []).filter((v) => options.includes(v));
    return { ...facet, options, selected, unselected: options.filter((v) => !selected.includes(v)) };
  });

  const filtered = items.filter((item) =>
    groups.every((g) => g.selected.length === 0 || g.valueOf(item).some((v) => g.selected.includes(v))),
  );

  const setGroup = (key: string, values: string[]) => setActive((prev) => ({ ...prev, [key]: values }));
  const anySelected = groups.some((g) => g.selected.length > 0);
  const single = facets.length === 1;

  return (
    <section className="mx-auto max-w-4xl">
      {ownHeading ? <h1 ref={headingRef} tabIndex={-1}>{heading}</h1> : null}

      <div className="mb-4 flex flex-col">
        <div className="flex control-h items-center gap-2">
          {/* Looks like the facet titles below, but stays a label, not a heading. */}
          <label htmlFor={inputId} className="title-label text-[length:var(--fs-h3)]">{searchLabel}</label>
          {booksExplicitlyEmpty || filtered.length === 0 ? null : <span className="text-ink-muted text-[length:var(--fs-small)]">{filtered.length} shown</span>}
          <NoMatchStatus text={!booksExplicitlyEmpty && filtered.length === 0 ? noMatchesText : null} />
          {!single && (anySelected || search !== '') ? (
            <ClearButton
              label="Clear all filters and search"
              onClick={() => {
                setActive({});
                onSearchChange('');
                searchRef.current?.focus();
              }}
            />
          ) : null}
        </div>
        <input
          id={inputId}
          ref={searchRef}
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="control-h border border-table-rule bg-parchment-light px-2 py-1 text-ink"
        />
      </div>

      {facets.length > 0 && !booksExplicitlyEmpty ? (
        <div className="mb-4 grid items-start gap-4 sm:grid-cols-2">
          {groups.map((g) => {
            const lower = g.label.toLowerCase();
            return (
              <div key={g.key} role="group" aria-labelledby={`facet-${g.key}`} className="border border-woodcut bg-parchment-light p-3">
                <div className="flex control-h items-center justify-between gap-2">
                  <h2 id={`facet-${g.key}`} className="m-0 text-[length:var(--fs-h3)]">{g.label}</h2>
                  {g.selected.length > 0 || (single && search !== '') ? (
                    <ClearButton
                      label={single ? `Clear ${lower} and search` : `Clear ${lower}`}
                      onClick={() => {
                        setGroup(g.key, []);
                        if (single) onSearchChange('');
                        searchRef.current?.focus();
                      }}
                    />
                  ) : null}
                </div>
                {g.buttons ? (
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {g.options.map((value) => {
                      const on = g.selected.includes(value);
                      return (
                        <li key={value}>
                          <Tooltip text={`${on ? 'Stop filtering by' : 'Filter by'} ${value}`} announce={false}>
                            <button
                              type="button"
                              aria-pressed={on}
                              onClick={() => setGroup(g.key, on ? g.selected.filter((v) => v !== value) : [...g.selected, value])}
                              className="btn text-[length:var(--fs-small)]"
                            >
                              {value}
                            </button>
                          </Tooltip>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {!g.buttons && g.unselected.length > 0 ? (
                  <label className="flex flex-col text-[length:var(--fs-small)]">
                    <span className="sr-only">Add {lower}</span>
                    <select
                      value=""
                      onChange={(e) => setGroup(g.key, [...g.selected, e.target.value])}
                      className="control-h border border-table-rule bg-parchment px-2 text-ink"
                    >
                      <option value="" disabled>
                        Add {lower}…
                      </option>
                      {g.unselected.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {!g.buttons && g.selected.length > 0 ? (
                  <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0">
                    {g.selected.map((value) => (
                      <li key={value}>
                        <Tooltip text={`Remove filter: ${value}`} announce={false}>
                          <button
                            type="button"
                            aria-label={`Remove filter: ${value}`}
                            onClick={() => setGroup(g.key, g.selected.filter((v) => v !== value))}
                            className="btn btn-sm"
                          >
                            {value} <span aria-hidden="true">×</span>
                          </button>
                        </Tooltip>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <LocalLoader busy={busy}>
      {booksExplicitlyEmpty ? (
        <p>
          No books are switched on. <Link to="/settings" className="text-terracotta underline underline-offset-[0.15em]">Choose books</Link>
        </p>
      ) : filtered.length === 0 ? null : (
        <table className="w-full border-collapse text-[length:var(--fs-small)]">
            <caption className="sr-only">{heading}</caption>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th
                    key={c.header}
                    scope="col"
                    className={`sticky top-0 z-10 border border-table-rule bg-table-header-bg px-2 py-1 text-left text-table-header-fg${c.wide ? ' hidden sm:table-cell' : ''}`}
                  >
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={rowKey(item)}>
                  {columns.map((c, i) => (
                    <td key={c.header} className={`border border-table-rule px-2 py-1${c.wide ? ' hidden sm:table-cell' : ''}`}>
                      {i === 0 ? (
                        <Link
                          to={rowHref(item)}
                          className="font-bold text-terracotta underline underline-offset-[0.15em]"
                        >
                          {c.cell(item)}
                        </Link>
                      ) : (
                        c.cell(item)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
      )}
      </LocalLoader>
    </section>
  );
}

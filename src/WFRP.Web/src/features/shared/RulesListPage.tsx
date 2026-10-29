import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';

export interface FacetSpec<T> {
  key: string;
  label: string;
  /** Every value the item carries for this facet -- an item can sit under several chips. */
  valueOf: (item: T) => string[];
}

export interface Column<T> {
  header: string;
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
}: RulesListPageProps<T>) {
  const [active, setActive] = useState<Record<string, string>>({});
  const headingRef = usePageHeading<HTMLHeadingElement>(heading);

  const facetOptions = useMemo(
    () =>
      facets.map((facet) => ({
        ...facet,
        options: [...new Set(items.flatMap(facet.valueOf))].sort(),
      })),
    [facets, items],
  );

  // A facet selection whose value no longer appears in the current result (a search that no
  // longer surfaces it, a book toggled off) would otherwise strand the table at zero rows with
  // no chip left to clear it — drop it instead of leaving it selected but invisible.
  useEffect(() => {
    setActive((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const facet of facetOptions) {
        if (next[facet.key] !== undefined && !facet.options.includes(next[facet.key])) {
          delete next[facet.key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [facetOptions]);

  const filtered = items.filter((item) =>
    facets.every((facet) => {
      const selected = active[facet.key];
      return !selected || facet.valueOf(item).includes(selected);
    }),
  );

  const toggleFacet = (key: string, value: string) =>
    setActive((prev) => {
      const next = { ...prev };
      if (next[key] === value) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    });

  return (
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>{heading}</h1>

      <label className="mb-4 flex max-w-xs flex-col text-[length:var(--fs-small)]">
        {searchLabel}
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="min-h-11 border border-table-rule bg-parchment-light px-2 py-1 text-ink"
        />
      </label>

      {facetOptions.some((f) => f.options.length > 0) ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {facetOptions.map((facet) =>
            facet.options.map((value) => {
              const pressed = active[facet.key] === value;
              return (
                <button
                  key={`${facet.key}:${value}`}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => toggleFacet(facet.key, value)}
                  className={`min-h-11 rounded-full border border-table-rule px-3 py-1 text-[length:var(--fs-small)] ${
                    pressed ? 'bg-terracotta text-parchment' : 'bg-parchment-light text-ink'
                  }`}
                >
                  {facet.label}: {value}
                  {pressed ? ' ×' : ''}
                </button>
              );
            }),
          )}
        </div>
      ) : null}

      {booksExplicitlyEmpty ? (
        <p>no books selected</p>
      ) : filtered.length === 0 ? (
        <p>{noMatchesText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[length:var(--fs-small)]">
            <caption className="sr-only">{heading}</caption>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th
                    key={c.header}
                    scope="col"
                    className="border border-table-rule bg-table-cell-bg px-2 py-1 text-left"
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
                    <td key={c.header} className="border border-table-rule px-2 py-1">
                      {i === 0 ? (
                        <Link
                          to={rowHref(item)}
                          className="text-terracotta underline underline-offset-[0.15em]"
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
        </div>
      )}
    </section>
  );
}

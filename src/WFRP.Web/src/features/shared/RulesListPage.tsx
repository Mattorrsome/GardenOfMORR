import { useState, type ReactNode } from 'react';
import { LocalLoader } from './LocalLoader';
import { Link } from 'react-router';
import { usePageHeading } from '../../lib/usePageHeading';
import { Tooltip } from './Tooltip';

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
}: RulesListPageProps<T>) {
  // Selected values per facet. Values within a facet match any; facets combine with all.
  const [active, setActive] = useState<Record<string, string[]>>({});
  const headingRef = usePageHeading<HTMLHeadingElement>(heading);

  // A selection whose value no longer appears in the current result (a search that no longer
  // surfaces it, a book toggled off) is ignored rather than stranding the table at zero rows with
  // no chip left to clear it; it comes back if the value does.
  const groups = facets.map((facet) => {
    const options = [...new Set(items.flatMap(facet.valueOf))].sort();
    const selected = (active[facet.key] ?? []).filter((v) => options.includes(v));
    return { ...facet, options, selected, unselected: options.filter((v) => !selected.includes(v)) };
  });

  const filtered = items.filter((item) =>
    groups.every((g) => g.selected.length === 0 || g.valueOf(item).some((v) => g.selected.includes(v))),
  );

  const setGroup = (key: string, values: string[]) => setActive((prev) => ({ ...prev, [key]: values }));
  const anySelected = groups.some((g) => g.selected.length > 0);

  return (
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>{heading}</h1>

      <label className="mb-4 flex flex-col">
        {/* Looks like the facet titles below, but stays a label, not a heading. */}
        <span className="title-label text-[length:var(--fs-h3)]">{searchLabel}</span>
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="min-h-11 border border-table-rule bg-parchment-light px-2 py-1 text-ink"
        />
      </label>

      {groups.some((g) => g.options.length > 0) ? (
        <div className="mb-4 grid items-start gap-4 sm:grid-cols-2">
          {groups.map((g) => {
            const lower = g.label.toLowerCase();
            return (
              <div key={g.key} role="group" aria-labelledby={`facet-${g.key}`} className="border border-woodcut bg-parchment-light p-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 id={`facet-${g.key}`} className="m-0 text-[length:var(--fs-h3)]">{g.label}</h2>
                  {g.selected.length > 0 ? (
                    <Tooltip text={`Remove every ${lower} filter`}>
                      <button type="button" onClick={() => setGroup(g.key, [])} className="min-h-11 text-[length:var(--fs-small)] text-terracotta underline">
                        Clear {lower}
                      </button>
                    </Tooltip>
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
                              className={`min-h-11 border border-woodcut px-3 text-[length:var(--fs-small)] ${on ? 'bg-woodcut text-parchment-light' : 'bg-parchment-light text-woodcut'}`}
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
                      className="min-h-11 border border-table-rule bg-parchment px-2 text-ink"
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
                            className="min-h-11 border border-ink bg-ink px-3 text-[length:var(--fs-small)] text-parchment"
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
          {anySelected ? (
            <Tooltip text="Remove every filter and show the whole list" className="relative inline-block justify-self-start sm:col-span-2">
              <button
                type="button"
                onClick={() => setActive({})}
                className="min-h-11 border border-woodcut bg-parchment-mid px-4 text-ink"
              >
                Clear all filters
              </button>
            </Tooltip>
          ) : null}
        </div>
      ) : null}

      <LocalLoader busy={busy}>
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
                    className="border border-table-rule bg-table-header-bg px-2 py-1 text-left text-table-header-fg"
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
      </LocalLoader>
    </section>
  );
}

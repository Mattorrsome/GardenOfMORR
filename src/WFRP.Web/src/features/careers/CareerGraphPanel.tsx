import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { Link, useSearchParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { careerGraphSchema, careerPathSchema, type CareerGraphNode } from '../../lib/schemas';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';

const linkClass = 'text-terracotta underline underline-offset-[0.15em]';
const fieldClass = 'control-h border border-table-rule bg-parchment-light px-2 py-1 text-ink';

function NoBooks() {
  return (
    <p>
      No books selected. Choose books in <Link to="/settings" className={linkClass}>settings</Link>.
    </p>
  );
}

/** One labelled column of the neighbourhood view. Each career re-selects via the URL. */
function Neighbours({ title, careers, hrefFor }: {
  title: string;
  careers: CareerGraphNode[];
  hrefFor: (slug: string) => string;
}) {
  const id = `exit-graph-${title.toLowerCase()}`;
  return (
    <div className="border border-table-rule bg-parchment-light p-3">
      <h3 id={id}>{title}</h3>
      <ul aria-labelledby={id}>
        {careers.length === 0 ? <li>None.</li> : careers.map((c) => (
          <li key={c.slug}>
            <Link to={hrefFor(c.slug)} className={linkClass}>{c.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function pathContent(result: z.infer<typeof careerPathSchema>) {
  if (result.booksExplicitlyEmpty) {
    return <NoBooks />;
  }
  const fromName = result.from?.name;
  const toName = result.to?.name;
  if (result.path === null) {
    return <p>No path from {fromName} to {toName}.</p>;
  }
  if (result.path.length === 1) {
    return <p>Already at {fromName}: no exits needed.</p>;
  }
  return (
    <ol aria-label={`Path from ${fromName} to ${toName}`} className="flex flex-wrap items-center gap-2">
      {result.path.map((step, i) => (
        <li key={step.slug} className="flex items-center gap-2">
          {i > 0 ? <span aria-hidden="true">→</span> : null}
          <Link to={`/careers/${encodeURIComponent(step.slug)}`} className={linkClass}>{step.name}</Link>
        </li>
      ))}
    </ol>
  );

}

function PathResult({ from, to }: { from: string; to: string }) {
  const query = useQuery({
    queryKey: ['career-path', from, to],
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiGet(`/api/careers/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, careerPathSchema),
  });

  // The status region wraps only the result, so the local loader's own status is never nested in it.
  return (
    <RulesQueryBoundary query={query} local>
      {(result) => <div role="status">{pathContent(result)}</div>}
    </RulesQueryBoundary>
  );
}

/**
 * CAP-12's exit graph as one career's neighbourhood: entries → career → exits, plus a served
 * shortest path. The graph arrives formed; the only client logic is looking edges up by slug.
 * Shortest path is a server round-trip (AD-13) — never computed here.
 */
export function CareerGraphPanel() {
  const [params, setParams] = useSearchParams();
  const graphQuery = useQuery({
    queryKey: ['career-graph'], // not ['careers', …]: the list keys on its search text
    queryFn: () => apiGet('/api/careers/graph', careerGraphSchema),
  });

  const withParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    return next;
  };
  const hrefFor = (slug: string) => `/careers?${withParam('career', slug)}`;

  return (
    <section aria-labelledby="exit-graph-heading" className="mx-auto max-w-4xl">
      <h2 id="exit-graph-heading" className="sr-only">Exit graph</h2>
      <RulesQueryBoundary query={graphQuery} local>
        {(graph) => {
          if (graph.booksExplicitlyEmpty) {
            return <NoBooks />;
          }
          const bySlug = new Map(graph.nodes.map((n) => [n.slug, n]));
          const selected = bySlug.get(params.get('career') ?? '');
          const destination = bySlug.get(params.get('to') ?? '');
          // Nodes arrive ordered by name, so filtering them keeps each list in name order.
          const entrySlugs = new Set(graph.edges.filter((e) => e.to === selected?.slug).map((e) => e.from));
          const exitSlugs = new Set(graph.edges.filter((e) => e.from === selected?.slug).map((e) => e.to));

          return (
            <>
              <div className="mb-4 flex flex-wrap gap-4">
                <label className="flex flex-col text-[length:var(--fs-small)]">
                  Career
                  <select
                    value={selected?.slug ?? ''}
                    onChange={(e) => setParams(withParam('career', e.target.value))}
                    className={fieldClass}
                  >
                    <option value="">Pick a career</option>
                    {graph.nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}</option>)}
                  </select>
                </label>
                {selected ? (
                  <label className="flex flex-col text-[length:var(--fs-small)]">
                    Path to
                    <select
                      value={destination?.slug ?? ''}
                      onChange={(e) => setParams(withParam('to', e.target.value))}
                      className={fieldClass}
                    >
                      <option value="">Choose a destination</option>
                      {graph.nodes.map((n) => <option key={n.slug} value={n.slug}>{n.name}</option>)}
                    </select>
                  </label>
                ) : null}
              </div>

              {selected ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Neighbours
                      title="Entries"
                      careers={graph.nodes.filter((n) => entrySlugs.has(n.slug))}
                      hrefFor={hrefFor}
                    />
                    <div className="border-2 border-ink bg-parchment-light p-3">
                      <h3 id="exit-graph-selected">Selected career</h3>
                      <ul aria-labelledby="exit-graph-selected">
                        <li aria-current="true">
                          <Link to={`/careers/${encodeURIComponent(selected.slug)}`} className={linkClass}>
                            {selected.name}
                          </Link>
                        </li>
                      </ul>
                    </div>
                    <Neighbours
                      title="Exits"
                      careers={graph.nodes.filter((n) => exitSlugs.has(n.slug))}
                      hrefFor={hrefFor}
                    />
                  </div>
                  <div className="mt-4">
                    {destination ? <PathResult from={selected.slug} to={destination.slug} /> : null}
                  </div>
                </>
              ) : (
                <p>Pick a career to see its entries and exits.</p>
              )}
            </>
          );
        }}
      </RulesQueryBoundary>
    </section>
  );
}

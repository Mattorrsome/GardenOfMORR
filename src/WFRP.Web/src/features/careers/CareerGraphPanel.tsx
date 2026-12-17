import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { Link, useSearchParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { careerGraphSchema, careerPathSchema, type CareerGraphNode } from '../../lib/schemas';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { byCareerType, CareerPicker } from './CareerPicker';
import { PreviewPill, useCareerPreview, type OpenPreview, type SelectHref } from './CareerPreview';

const linkClass = 'text-terracotta underline underline-offset-[0.15em]';

function NoBooks() {
  return (
    <p>
      No books selected. Choose books in <Link to="/settings" className={linkClass}>settings</Link>.
    </p>
  );
}


/** One labelled column of the neighbourhood view, its careers as preview pills. */
function Neighbours({ title, careers, onOpen }: {
  title: string;
  careers: CareerGraphNode[];
  onOpen: OpenPreview;
}) {
  const id = `exit-graph-${title.toLowerCase()}`;
  return (
    <div className="border border-table-rule bg-parchment-light p-3">
      <h3 id={id}>{title}</h3>
      <ul aria-labelledby={id} className="flex flex-wrap gap-2">
        {careers.length === 0 ? <li>None.</li> : careers.map((c) => (
          <li key={c.slug}>
            <PreviewPill career={c} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The served path as unselected preview pills. */
function PathChain({ path, fromName, toName, selectedSlug, hrefFor }: {
  path: CareerGraphNode[]; fromName?: string; toName?: string; selectedSlug: string; hrefFor: SelectHref;
}) {
  const [open, dialog] = useCareerPreview({ current: selectedSlug, hrefFor });
  return (
    <>
      <div role="status">
        <ol aria-label={`Path from ${fromName} to ${toName}`} className="flex flex-wrap items-center gap-2">
          {path.map((step, i) => (
            <li key={step.slug} className="flex items-center gap-2">
              {i > 0 ? <span aria-hidden="true">→</span> : null}
              <PreviewPill career={step} onOpen={open} />
            </li>
          ))}
        </ol>
      </div>
      {dialog}
    </>
  );
}

/** Entries → selected career → exits, every career a preview pill; the selected one centred. */
function Neighbourhood({ selected, entries, exits, hrefFor }: {
  selected: CareerGraphNode;
  entries: CareerGraphNode[];
  exits: CareerGraphNode[];
  hrefFor: SelectHref;
}) {
  const [open, dialog] = useCareerPreview({ current: selected.slug, hrefFor });
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Neighbours title="Entries" careers={entries} onOpen={open} />
      <div className="flex flex-col items-center border-2 border-ink bg-parchment-light p-3 text-center">
        <h3 id="exit-graph-selected">Selected career</h3>
        <ul aria-labelledby="exit-graph-selected" className="flex flex-1 items-center">
          <li aria-current="true">
            <PreviewPill career={selected} onOpen={open} />
          </li>
        </ul>
      </div>
      <Neighbours title="Exits" careers={exits} onOpen={open} />
      {dialog}
    </div>
  );
}

function pathContent(result: z.infer<typeof careerPathSchema>, selectedSlug: string, hrefFor: SelectHref) {
  if (result.booksExplicitlyEmpty) {
    return <div role="status"><NoBooks /></div>;
  }
  const fromName = result.from?.name;
  const toName = result.to?.name;
  if (result.path === null) {
    return <div role="status"><p>No path from {fromName} to {toName}.</p></div>;
  }
  if (result.path.length === 1) {
    return <div role="status"><p>Already at {fromName}: no exits needed.</p></div>;
  }
  return <PathChain path={result.path} fromName={fromName} toName={toName} selectedSlug={selectedSlug} hrefFor={hrefFor} />;
}

function PathResult({ from, to, hrefFor }: { from: string; to: string; hrefFor: SelectHref }) {
  const query = useQuery({
    queryKey: ['career-path', from, to],
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiGet(`/api/careers/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, careerPathSchema),
  });

  // Each result carries its own status region (the preview dialog sits outside it), so the local
  // loader's own status is never nested in one.
  return (
    <RulesQueryBoundary query={query} local>
      {(result) => pathContent(result, from, hrefFor)}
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
  // A new career drops "Path to": the destination was chosen for the old one.
  const selecting = (slug: string) => {
    const next = withParam('career', slug);
    next.delete('to');
    return next;
  };
  const hrefFor = (slug: string) => `/careers?${selecting(slug)}`;

  return (
    <section aria-labelledby="exit-graph-heading" className="mx-auto max-w-4xl">
      <h2 id="exit-graph-heading" className="sr-only">Exit graph</h2>
      <RulesQueryBoundary query={graphQuery} local>
        {(graph) => {
          if (graph.booksExplicitlyEmpty) {
            return <div role="status"><NoBooks /></div>;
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
                <CareerPicker
                  label="Career"
                  heading="Choose a career"
                  placeholder="Pick a career"
                  groups={byCareerType(graph.nodes)}
                  value={selected?.slug ?? null}
                  onPick={(slug) => setParams(selecting(slug))}
                />
                {selected ? (
                  <CareerPicker
                    label="Path to"
                    heading={`Path from ${selected.name} to…`}
                    placeholder="Choose a destination"
                    groups={byCareerType(graph.nodes).map((g) => ({ ...g, items: g.items.map((c) => ({ ...c, note: exitSlugs.has(c.slug) ? 'direct exit' : null })) }))}
                    value={destination?.slug ?? null}
                    onPick={(slug) => setParams(withParam('to', slug))}
                  />
                ) : null}
              </div>

              {selected ? (
                <>
                  <Neighbourhood
                    selected={selected}
                    entries={graph.nodes.filter((n) => entrySlugs.has(n.slug))}
                    exits={graph.nodes.filter((n) => exitSlugs.has(n.slug))}
                    hrefFor={hrefFor}
                  />
                  {/* Always rendered at one result line's height, so picking a destination never shifts the page. */}
                  <div data-testid="path-slot" className="mt-4 min-h-10">
                    {destination ? <PathResult from={selected.slug} to={destination.slug} hrefFor={hrefFor} /> : null}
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

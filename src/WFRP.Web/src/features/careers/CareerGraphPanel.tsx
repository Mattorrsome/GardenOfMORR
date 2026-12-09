import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { z } from 'zod';
import { Link, useSearchParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { careerGraphSchema, careerPathSchema, type CareerGraphNode } from '../../lib/schemas';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { Tooltip } from '../shared/Tooltip';
import { CareerPicker, onBackdrop } from './CareerPicker';
import { CareerSnapshot } from './CareerSnapshot';

const linkClass = 'text-terracotta underline underline-offset-[0.15em]';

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

/** The served path as unselected pills; a click previews that career's entry in a dialog (2026-12-09 feedback). */
function PathChain({ path, fromName, toName }: { path: CareerGraphNode[]; fromName?: string; toName?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [preview, setPreview] = useState<CareerGraphNode | null>(null);
  const backdropPress = useRef(false);
  return (
    <>
      <div role="status">
      <ol aria-label={`Path from ${fromName} to ${toName}`} className="flex flex-wrap items-center gap-2">
        {path.map((step, i) => (
          <li key={step.slug} className="flex items-center gap-2">
            {i > 0 ? <span aria-hidden="true">→</span> : null}
            <Tooltip text={`Preview ${step.name}`} announce={false}>
              <button
                type="button"
                aria-haspopup="dialog"
                className="pill"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setPreview(step);
                  dialog.current?.showModal();
                }}
              >
                {step.name}
              </button>
            </Tooltip>
          </li>
        ))}
      </ol>
      </div>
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
        className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] border-4 border-double border-woodcut bg-parchment p-5 text-left text-[length:var(--fs-body)] text-ink backdrop:bg-ink/50"
        onClose={() => {
          setPreview(null);
          opener.current?.focus();
        }}
      >
        <div className="max-h-[60vh] overflow-auto border border-table-rule bg-parchment-light px-4 py-3">
          {preview ? <CareerSnapshot slug={preview.slug} /> : null}
        </div>
        <div className="mt-4 flex justify-end">
          <Tooltip text="Close this preview">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </Tooltip>
        </div>
      </dialog>
    </>
  );
}

function pathContent(result: z.infer<typeof careerPathSchema>) {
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
  return <PathChain path={result.path} fromName={fromName} toName={toName} />;
}

function PathResult({ from, to }: { from: string; to: string }) {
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
      {pathContent}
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
                  careers={graph.nodes}
                  value={selected?.slug ?? null}
                  onPick={(slug) => setParams(withParam('career', slug))}
                />
                {selected ? (
                  <CareerPicker
                    label="Path to"
                    heading={`Path from ${selected.name} to…`}
                    placeholder="Choose a destination"
                    careers={graph.nodes}
                    value={destination?.slug ?? null}
                    onPick={(slug) => setParams(withParam('to', slug))}
                    tag={(c) => (exitSlugs.has(c.slug) ? 'direct exit' : null)}
                  />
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
                  {/* Always rendered at one result line's height, so picking a destination never shifts the page. */}
                  <div data-testid="path-slot" className="mt-4 min-h-10">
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

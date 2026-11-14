import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { StatBlock } from '../stat-block/StatBlock';
import { ExportDialog, type ExportFormat } from '../shared/ExportDialog';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { toStatBlockData } from './StatBlockAdapter';

const FORMATS: ExportFormat[] = [
  { key: 'md', label: 'Text (Markdown)', ext: 'md' },
  { key: 'png', label: 'Image (PNG)', ext: 'png' },
];
const OPTIONS = [
  { key: 'skills', label: 'Skills' },
  { key: 'talents', label: 'Talents' },
];

/** Reuses the story-11 `StatBlock` renderer unchanged (AD-12) via a pure adapter — no second renderer. */
export function BestiaryDetail() {
  const { slug } = useParams<{ slug: string }>();
  const query = useQuery({
    queryKey: ['statblock', slug],
    queryFn: () => apiGet(`/api/statblocks/${encodeURIComponent(slug!)}`, statBlockDetailSchema),
    enabled: Boolean(slug),
  });
  // The creature name is the visible h2; the page's h1 is screen-reader only, so every route still
  // has one to land focus on. StatBlock's own h3 would repeat the name, so it is hidden here.
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Bestiary');

  return (
    <RulesQueryBoundary query={query} title="Bestiary">
      {(data) => (
        <section className="mx-auto max-w-4xl">
          <h1 ref={headingRef} tabIndex={-1} className="sr-only">
            Bestiary
          </h1>
          <h2>{data.name}</h2>
          <StatBlock data={toStatBlockData(data)} showName={false} actions={<ExportDialog name={data.name} formats={FORMATS} urlFor={(ext, o) => `/api/statblocks/${encodeURIComponent(data.slug)}/export.${ext}?skills=${o.skills}&talents=${o.talents}`} options={OPTIONS} />} />
        </section>
      )}
    </RulesQueryBoundary>
  );
}

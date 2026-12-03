import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { StatBlock } from '../stat-block/StatBlock';
import { ExportDialog, type ExportFormat } from '../shared/ExportDialog';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { Tooltip } from '../shared/Tooltip';
import type { NpcStartState } from '../npc-maker/NpcMakerStart';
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
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ['statblock', slug],
    queryFn: () => apiGet(`/api/statblocks/${encodeURIComponent(slug!)}`, statBlockDetailSchema),
    enabled: Boolean(slug),
  });
  // The creature name is the page's one visible h1 (like CareerDetail); StatBlock's own h3 would
  // repeat it, so it is hidden here.
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Bestiary');

  return (
    <RulesQueryBoundary query={query} title="Bestiary">
      {(data) => {
        const kind = data.kind === 'Creature' || data.kind === 'NPC' ? data.kind : null;
        const actions = (
          <>
            <ExportDialog
              name={data.name}
              formats={FORMATS}
              urlFor={(ext, o) =>
                `/api/statblocks/${encodeURIComponent(data.slug)}/export.${ext}?skills=${o.skills}&talents=${o.talents}`
              }
              options={OPTIONS}
            />
            {kind && (
              <Tooltip text={`Start an NPC from ${data.name}`}>
                <button
                  type="button"
                  className="btn print:hidden"
                  onClick={() =>
                    navigate('/npcs/new', {
                      state: { fromStatBlock: { slug: data.slug, kind } } satisfies NpcStartState,
                    })
                  }
                >
                  Make NPC from this
                </button>
              </Tooltip>
            )}
          </>
        );
        return (
        <section className="mx-auto max-w-4xl">
          <h1 ref={headingRef} tabIndex={-1}>
            {data.name}
          </h1>
          <StatBlock data={toStatBlockData(data)} showName={false} actions={actions} />
        </section>
        );
      }}
    </RulesQueryBoundary>
  );
}

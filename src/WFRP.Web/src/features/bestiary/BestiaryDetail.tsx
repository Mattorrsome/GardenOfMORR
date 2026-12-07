import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { statBlockDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { StatBlock } from '../stat-block/StatBlock';
import { BackButton } from '../shared/BuilderBar';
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
                  Create NPC
                </button>
              </Tooltip>
            )}
          </>
        );
        return (
        <section className="mx-auto max-w-4xl">
          {/* Back sits on the h1's left, centred on its text (above the h1's padding + rule); the
              h1's matching side padding keeps the centred name clear of it. */}
          <div className="relative">
            <div className="absolute top-0 bottom-[calc(0.4rem+3px)] left-0 flex items-center">
              <BackButton label="Back to Bestiary" onBack={() => navigate('/bestiary')} />
            </div>
            <h1 ref={headingRef} tabIndex={-1} className="px-12">
              {data.name}
            </h1>
          </div>
          <StatBlock data={toStatBlockData(data)} showName={false} actions={actions} />
        </section>
        );
      }}
    </RulesQueryBoundary>
  );
}

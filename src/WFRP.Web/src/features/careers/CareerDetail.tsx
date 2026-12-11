import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { apiGet } from '../../lib/api-client';
import { careerDetailSchema } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton } from '../shared/BuilderBar';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { titleCase } from '../npc-maker/npcDraftAdapter';
import { Disclosure } from '../stat-block/Disclosure';
import { entryId, ProfileTable } from '../stat-block/StatBlock';
import { PreviewPill, useCareerPreview, type OpenPreview } from './CareerPreview';

/** Section headings get room above and below (2026-11-12 feedback). */
const H2 = 'mt-6 mb-2';

const MAIN = ['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel'];
const SECONDARY = ['A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP'];

/** The book's career profile: every column, `+N%` / `+N` where the scheme allows an advance, a dash where not. */
export function AdvanceScheme({ advances }: { advances: { stat: string; value: number }[] }) {
  const columns = (labels: string[], suffix?: string) =>
    labels.map((label) => ({ label, value: advances.find((a) => a.stat === label)?.value ?? null, prefix: '+', suffix }));
  return (
    <>
      <ProfileTable caption="Main Profile" columns={columns(MAIN, '%')} />
      <div className="h-[5px]" aria-hidden="true" />
      <ProfileTable caption="Secondary Profile" columns={columns(SECONDARY)} />
    </>
  );
}

interface ChoiceGroupsProps<T> {
  title: string;
  groups: { groupIndex: number; options: T[] }[];
  render: (option: T, groupIndex: number) => ReactNode;
}

/** Choice-group resolution is `WFRP.Rules`-only (AD-16) — this renders the shape as text, never resolves it. */
function ChoiceGroups<T>({ title, groups, render }: ChoiceGroupsProps<T>) {
  if (groups.length === 0) {
    return null;
  }
  return (
    <>
      <h2 className={H2}>{title}</h2>
      <ul>
        {groups.map((g) => (
          <li key={g.groupIndex}>
            {g.options.map((option, i) => (
              <span key={i}>
                {i > 0 ? ' or ' : ''}
                {render(option, g.groupIndex)}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}

type TalentLike = { slug: string; name: string; description: string };
type DiscloseFn = (id: string, name: string, description: string) => ReactNode;

/** One of `talent`,`wildcardFamily`, or a non-empty `from` is always populated for a real option
 * (AD-16); the explicit fallback exists so a shape this client hasn't seen yet renders visibly
 * rather than an empty, confusing `<span>`. */
function describeTalentOption(o: {
  talent: TalentLike | null;
  wildcardFamily: string | null;
  wildcardCount: number | null;
  chooseN: number | null;
  from: TalentLike[];
}, groupIndex: number, disclose: DiscloseFn): ReactNode {
  if (o.talent) {
    return disclose(`talent-${groupIndex}-${o.talent.slug}`, o.talent.name, o.talent.description);
  }
  if (o.wildcardFamily) {
    return `${o.wildcardFamily} (any ${o.wildcardCount ?? o.chooseN ?? 1})`;
  }
  if (o.from.length > 0) {
    return o.from.map((f, i) => (
      <span key={f.slug}>
        {i > 0 ? ' / ' : ''}
        {disclose(`talent-${groupIndex}-${f.slug}`, f.name, f.description)}
      </span>
    ));
  }
  return 'Unknown';
}

/** Each career previews in a dialog (2026-12-10 feedback); the dialog's Entry button opens its page. */
function CareerLinks({ title, careers, onOpen }: { title: string; careers: { slug: string; name: string }[]; onOpen: OpenPreview }) {
  const id = `career-${title.toLowerCase()}`;
  return (
    <div>
      <h2 id={id} className={H2}>{title}</h2>
      {careers.length === 0 ? (
        <p>None.</p>
      ) : (
        <ul aria-labelledby={id} className="flex flex-wrap gap-2">
          {careers.map((c) => (
            <li key={c.slug}>
              <PreviewPill career={c} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One career's entry; the detail page and the exit graph picker's snapshot share its cache. */
export const careerQuery = (slug: string) => ({
  queryKey: ['career', slug],
  queryFn: () => apiGet(`/api/careers/${encodeURIComponent(slug)}`, careerDetailSchema),
});

/** Keyed by slug so following an Exit link starts the next career with every disclosure closed. */
export function CareerDetail() {
  const { slug } = useParams<{ slug: string }>();
  return <CareerDetailBody key={slug} slug={slug} />;
}

function CareerDetailBody({ slug }: { slug: string | undefined }) {
  const query = useQuery({ ...careerQuery(slug ?? ''), enabled: Boolean(slug) });
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const disclose: DiscloseFn = (id, name, description) => (
    <Disclosure id={id} name={name} open={openIds.has(id)} onToggle={toggle} tooltip={description}>
      {description}
    </Disclosure>
  );
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Career');
  const navigate = useNavigate();
  const [preview, previewDialog] = useCareerPreview();

  return (
    <RulesQueryBoundary query={query} title="Career">
      {(career) => (
        <section className="mx-auto max-w-4xl">
          {/* Back sits on the h1's left, centred on its text (above the h1's padding + rule); the
              h1's matching side padding keeps the centred name clear of it. */}
          <div className="relative">
            <div className="absolute top-0 bottom-[calc(0.4rem+3px)] left-0 flex items-center">
              <BackButton label="Back to Careers" onBack={() => navigate('/careers')} />
            </div>
            <h1 ref={headingRef} tabIndex={-1} className="px-12">
              {career.name}
            </h1>
          </div>
          <p className="italic text-button-edge">{career.description}</p>
          {career.note ? <p>{career.note}</p> : null}
          <p>
            <b>Type:</b> {career.type} &middot; <b>Book:</b> {career.book}
            {career.raceRestriction ? (
              <>
                {' '}
                &middot; <b>Race:</b> <span>{career.raceRestriction.map(titleCase).join(', ')}</span>
              </>
            ) : null}
          </p>

          <h2 className={H2}>Advance Scheme</h2>
          <AdvanceScheme advances={career.advances} />

          <ChoiceGroups
            title="Skills"
            groups={career.skills}
            render={(o, gi) => (
              <>
                {disclose(`skill-${gi}-${entryId(o)}`, o.specialisation ? `${o.name} (${o.specialisation})` : o.name, o.description)}
              </>
            )}
          />
          <ChoiceGroups title="Talents" groups={career.talents} render={(o, gi) => describeTalentOption(o, gi, disclose)} />
          <ChoiceGroups title="Trappings" groups={career.trappings} render={(o) => o.text} />

          <div className="grid gap-x-6 sm:grid-cols-2">
            <CareerLinks title="Entries" careers={career.entries} onOpen={preview} />
            <CareerLinks title="Exits" careers={career.exits} onOpen={preview} />
          </div>
          {previewDialog}
          <p className="mt-4 flex justify-end">
            <Link to={`/careers?tab=graph&career=${encodeURIComponent(career.slug)}`} className="btn">
              See in exit graph
            </Link>
          </p>
        </section>
      )}
    </RulesQueryBoundary>
  );
}

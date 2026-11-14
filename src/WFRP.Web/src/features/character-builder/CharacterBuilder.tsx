import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { apiGet, apiPost, ConflictError } from '../../lib/api-client';
import {
  advanceResponseSchema,
  bookSettingSchema,
  characterDraftSchema,
  characterResponseSchema,
  characterStepOptionsSchema,
  type CharacterDraft,
} from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { ConflictBanner } from '../shared/ConflictBanner';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode, isNotFound } from '../shared/errorCopy';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { FadeIn, PageLoader } from '../shared/PageLoader';
import { StatBlock } from '../stat-block/StatBlock';
import { CharacteristicsSummary, ChoiceGroupPicker, RacialLists, RuleTextNames, StepRow } from '../npc-maker/StepRow';
import { DiceIcon } from '../shared/icons';
import { PickPills, PickSelect } from '../shared/pickers';
import { z } from 'zod';
import { EMPTY_CHARACTER_DRAFT, toCharacterDocument, toStatBlockData } from './characterDraftAdapter';
import { capitalise, characteristicLabel, raceLabel, titleCase } from '../npc-maker/npcDraftAdapter';
import { characterStatBlockKey, useCharacterStatBlock } from './useCharacterStatBlock';
import { Tooltip } from '../shared/Tooltip';


const ADVANCE_KEYS = ['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel', 'A', 'W', 'M', 'Mag'];

type PurchaseKind = 'characteristic' | 'skill' | 'skillMastery' | 'talent' | 'careerEntry' | 'specialTraining' | 'freeAdvance';

/**
 * The post-save advancement panel: every `AdvancePurchase` kind against the live saved document
 * (this story's Code Map). A `targetCareerSlug` is typed/pasted, never picked here -- the already-
 * shipped `/careers` browse UI (story 12) is the picker (this story's own "Never" list).
 */
function AdvancementPanel({ id, document: doc, onAdvanced, onReload }: {
  id: string;
  document: Record<string, unknown>;
  onAdvanced: (document: Record<string, unknown>) => void;
  onReload: () => void;
}) {
  const [kind, setKind] = useState<PurchaseKind>('characteristic');
  const [key, setKey] = useState('WS');
  const [skillSlug, setSkillSlug] = useState('');
  const [talentSlug, setTalentSlug] = useState('');
  const [targetCareerSlug, setTargetCareerSlug] = useState('');
  const [specialTrainingKind, setSpecialTrainingKind] = useState<'skill' | 'talent'>('skill');
  const [flags, setFlags] = useState<{ requiresGmApproval: boolean; isSpecialTraining: boolean; trappingsIncomplete: boolean; xpCost: number } | null>(null);

  const careerHistory = (doc.careerHistory as { careerSlug: string }[] | undefined) ?? [];
  const currentCareerSlug = careerHistory.at(-1)?.careerSlug ?? null;
  const xp = (doc.xp as { total: number; spent: number } | undefined) ?? { total: 0, spent: 0 };

  const advance = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { kind };
      if (kind === 'characteristic' || kind === 'freeAdvance') body.key = key;
      if (kind === 'skill' || kind === 'skillMastery') body.skillSlug = skillSlug;
      if (kind === 'talent') body.talentSlug = talentSlug;
      if (kind === 'careerEntry') body.targetCareerSlug = targetCareerSlug;
      if (kind === 'specialTraining') {
        body.specialTrainingKind = specialTrainingKind;
        if (specialTrainingKind === 'skill') body.skillSlug = skillSlug;
        else body.talentSlug = talentSlug;
      }
      return apiPost(`/api/characters/${id}/advance`, body, advanceResponseSchema);
    },
    onSuccess: (result) => {
      setFlags({
        requiresGmApproval: result.requiresGmApproval,
        isSpecialTraining: result.isSpecialTraining,
        trappingsIncomplete: result.trappingsIncomplete,
        xpCost: result.xpCost,
      });
      onAdvanced(result.character.document);
    },
  });

  return (
    <div className="border-t border-parchment-shade pt-3">
      <h2 className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">Advancement</h2>
      <p className="mb-2 text-[length:var(--fs-small)] text-ink-muted">
        Current career: {currentCareerSlug ?? 'none'} · xp available: {xp.total - xp.spent}
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-2">
          <span className="[font-variant-caps:all-small-caps]">Purchase</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as PurchaseKind)}>
            <option value="characteristic">Characteristic advance</option>
            <option value="skill">Skill purchase</option>
            <option value="skillMastery">Skill mastery</option>
            <option value="talent">Talent purchase</option>
            <option value="careerEntry">Career entry</option>
            <option value="specialTraining">Special training</option>
            <option value="freeAdvance">Free Advance</option>
          </select>
        </label>

        {(kind === 'characteristic' || kind === 'freeAdvance') && (
          <label className="flex min-h-11 items-center gap-2">
            <span className="[font-variant-caps:all-small-caps]">Characteristic</span>
            <select value={key} onChange={(e) => setKey(e.target.value)}>
              {ADVANCE_KEYS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </label>
        )}

        {(kind === 'skill' || kind === 'skillMastery') && (
          <label className="flex min-h-11 items-center gap-2">
            <span className="[font-variant-caps:all-small-caps]">Skill slug</span>
            <input value={skillSlug} onChange={(e) => setSkillSlug(e.target.value)} />
          </label>
        )}

        {kind === 'talent' && (
          <label className="flex min-h-11 items-center gap-2">
            <span className="[font-variant-caps:all-small-caps]">Talent slug</span>
            <input value={talentSlug} onChange={(e) => setTalentSlug(e.target.value)} />
          </label>
        )}

        {kind === 'careerEntry' && (
          <label className="flex min-h-11 items-center gap-2">
            <span className="[font-variant-caps:all-small-caps]">Target career slug</span>
            <input
              value={targetCareerSlug}
              onChange={(e) => setTargetCareerSlug(e.target.value)}
            />
          </label>
        )}

        {kind === 'specialTraining' && (
          <>
            <label className="flex min-h-11 items-center gap-2">
              <span className="[font-variant-caps:all-small-caps]">Kind</span>
              <select
                value={specialTrainingKind}
                onChange={(e) => setSpecialTrainingKind(e.target.value as 'skill' | 'talent')}
              >
                <option value="skill">Skill</option>
                <option value="talent">Talent</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <span className="[font-variant-caps:all-small-caps]">Slug</span>
              <input
                value={specialTrainingKind === 'skill' ? skillSlug : talentSlug}
                onChange={(e) => (specialTrainingKind === 'skill' ? setSkillSlug(e.target.value) : setTalentSlug(e.target.value))}
              />
            </label>
          </>
        )}
      </div>

      <Tooltip text="Spend experience points on this advance" className="relative mt-3 inline-block">
        <button
          type="button"
          onClick={() => advance.mutate()}
          disabled={advance.isPending}
          className="min-h-11 border border-woodcut bg-blood px-3 text-parchment-light"
        >
          Buy
        </button>
      </Tooltip>

      <ConflictBanner
        error={advance.error}
        onReload={() => {
          advance.reset();
          onReload();
        }}
      />
      {advance.error instanceof ConflictError ? null : <InlineError error={advance.error} action="advance" />}

      {flags ? (
        <p role="status" className="mt-2 text-[length:var(--fs-small)] text-ink-muted">
          Bought for {flags.xpCost} xp.
          {flags.requiresGmApproval ? ' Requires GM approval.' : ''}
          {flags.isSpecialTraining ? ' Special training.' : ''}
          {flags.trappingsIncomplete ? ' Trappings incomplete.' : ''}
        </p>
      ) : null}
    </div>
  );
}

/**
 * `/characters/:id` (also used inline by `CharacterBuilderStart` for a not-yet-saved draft):
 * dual-mode on the same route (this story's own rule) -- the from-scratch generation wizard
 * pre-save (mirrors `NpcMakerBuilder.tsx`'s two-pane layout/`StepRow` stack exactly, minus the
 * vampire/advance-count concerns NPCs have), and an advancement/spend panel post-save. Both modes
 * render the live preview through the unmodified `StatBlock` component (AD-12).
 */
export function CharacterBuilder({
  initialDraft,
  initialName,
}: {
  initialDraft?: CharacterDraft;
  initialName?: string;
} = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isExistingId = Boolean(id) && id !== 'new' && !initialDraft;

  const loadQuery = useQuery({
    queryKey: ['character', id],
    queryFn: () => apiGet(`/api/characters/${id}`, characterResponseSchema),
    enabled: isExistingId,
  });

  const [draft, setDraft] = useState<CharacterDraft>(initialDraft ?? EMPTY_CHARACTER_DRAFT);
  const [name, setName] = useState(initialName ?? '');
  const [document, setDocument] = useState<Record<string, unknown> | null>(null);
  // The post-save preview is the server's projection (`/statblock`), the same one print and export read.
  const previewQuery = useCharacterStatBlock(isExistingId ? id : undefined);

  // A saved NPC belongs on /npcs/:id: redirect before anything else renders or writes.
  const wrongKind = loadQuery.data !== undefined && loadQuery.data.document.kind !== 'pc';
  useEffect(() => {
    if (wrongKind) navigate(`/npcs/${id}`, { replace: true });
  }, [wrongKind, id, navigate]);

  useEffect(() => {
    if (loadQuery.data && !wrongKind) {
      setName(loadQuery.data.name);
      setDocument(loadQuery.data.document);
    }
  }, [loadQuery.data]);

  const headingRef = usePageHeading<HTMLHeadingElement>(name || 'New Character');

  const booksQuery = useQuery({
    queryKey: ['settings', 'books'],
    queryFn: () => apiGet('/api/settings/books', z.array(bookSettingSchema)),
    staleTime: 0,
  });

  const generate = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPost('/api/characters/generate', { draft, ...body }, characterDraftSchema),
    onSuccess: setDraft,
  });

  // Hand-pick values: immutable rules data, keyed by race (Table 2-5 starting careers).
  const optionsQuery = useQuery({
    queryKey: ['characters', 'options', draft.race],
    queryFn: () => apiGet(`/api/characters/options${draft.race ? `?race=${encodeURIComponent(draft.race)}` : ''}`, characterStepOptionsSchema),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const options = optionsQuery.data;

  const save = useMutation({
    mutationFn: async () => {
      const books = (booksQuery.data ?? []).filter((b) => b.enabled).map((b) => b.code);
      const document = toCharacterDocument(draft, name || 'Unnamed Character', books);
      return apiPost('/api/characters', document, characterResponseSchema);
    },
    onSuccess: (saved) => navigate(`/characters/${saved.id}`),
  });

  if (usePageHold(isExistingId && loadQuery.isPending) || wrongKind) return <PageLoader />;

  if (isExistingId && loadQuery.isError) {
    const notFound = isNotFound(loadQuery.error);
    return (
      <ErrorPanel
        kind={notFound ? 'not-found' : 'general'}
        text={notFound ? undefined : "We couldn't load this character."}
        code={errorCode(loadQuery.error)}
        onRetry={notFound ? undefined : () => void loadQuery.refetch()}
      />
    );
  }

  // ---- Post-save mode: the saved document drives the advancement panel + preview ------------
  if (isExistingId && document) {
    return (
      <FadeIn>
        <section aria-label="Character Builder">
          <h1 ref={headingRef} tabIndex={-1} className="sr-only">
            {name || 'Character'}
          </h1>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:pr-3">
              <AdvancementPanel id={id!} document={document} onAdvanced={(next) => {
                  setDocument(next);
                  void queryClient.invalidateQueries({ queryKey: characterStatBlockKey(id) });
                }} onReload={() => {
                  void loadQuery.refetch();
                  void queryClient.invalidateQueries({ queryKey: characterStatBlockKey(id) });
                }} />
            </div>
            <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:px-3">
              <h2 className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">Live preview</h2>
              <nav aria-label="Export" className="mb-2 flex flex-wrap gap-4 text-[length:var(--fs-small)]">
                <a href={`/api/characters/${id}/export.md`} className="inline-flex min-h-11 items-center">Export Markdown</a>
                <a href={`/api/characters/${id}/export.pdf`} className="inline-flex min-h-11 items-center">Export PDF</a>
                <Link to={`/characters/${id}/print`} className="inline-flex min-h-11 items-center">Print view</Link>
              </nav>
              <InlineError error={previewQuery.error} action="load the preview" />
              <LocalLoader busy={previewQuery.isFetching}>
                {previewQuery.data ? <StatBlock data={previewQuery.data} /> : <div className="min-h-32" />}
              </LocalLoader>
            </div>
          </div>
        </section>
      </FadeIn>
    );
  }

  // ---- Pre-save mode: the from-scratch generation wizard -------------------------------------
  const previewData = toStatBlockData(draft, name || 'Unnamed Character');
  const draftIsEmpty = draft.race === null && draft.sex === null && draft.careerSlug === null;
  const careerOverridden = draft.rolledCareerSlug !== null && draft.rolledCareerSlug !== draft.careerSlug;
  const rolledCareerName = draft.rolledCareerSlug
    ? options?.startingCareers.find((c) => c.slug === draft.rolledCareerSlug)?.name ?? titleCase(draft.rolledCareerSlug)
    : '';

  return (
    <FadeIn>
      <section aria-label="Character Builder">
        <h1 ref={headingRef} tabIndex={-1} className="sr-only">
          {name || 'New Character'}
        </h1>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:pr-3">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <label className="flex min-h-11 items-center gap-2">
                <span className="[font-variant-caps:all-small-caps]">Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <Tooltip text="Randomise all" announce={false}>
                <button
                  type="button"
                  onClick={() => generate.mutate({ randomiseAll: true })}
                  disabled={generate.isPending}
                  aria-label="Randomise all"
                  className="icon-button"
                >
                  <DiceIcon size="text-[2.6rem]" />
                </button>
              </Tooltip>
              <Tooltip text="Save this character to your account">
                <button
                  type="button"
                  onClick={() => save.mutate()}
                  disabled={save.isPending || draftIsEmpty || booksQuery.isPending}
                  className="min-h-11 border border-woodcut bg-parchment-mid px-3 text-ink"
                >
                  Save
                </button>
              </Tooltip>
            </div>

            {save.error instanceof ConflictError ? null : <InlineError error={save.error} action="save" />}
            <InlineError error={generate.error} action="roll" />

            {draft.pendingShallyaMercyOffer ? (
              <div role="alert" className="mb-3 border-l-2 border-blood bg-parchment-light px-3 py-2">
                <p>
                  Shallya&apos;s Mercy: replace {characteristicLabel(draft.pendingShallyaMercyOffer.characteristic)}{' '}
                  {draft.pendingShallyaMercyOffer.originalValue} with the racial average{' '}
                  {draft.pendingShallyaMercyOffer.replacementValue}?
                </p>
                <Tooltip text="Replace the rolled value with the racial average">
                  <button
                    type="button"
                    onClick={() => generate.mutate({ acceptShallyaMercyCharacteristic: draft.pendingShallyaMercyOffer!.characteristic })}
                    className="min-h-11 text-terracotta underline underline-offset-[0.15em]"
                  >
                    Accept
                  </button>
                </Tooltip>
              </div>
            ) : null}

            <div className="border-t border-parchment-shade">
              <StepRow
                number={1}
                label="Sex"
                value={draft.sex ? capitalise(draft.sex) : ''}
                isResolved={draft.sex !== null}
                onRoll={() => generate.mutate({ steps: ['sex'] })}
                picker={
                  options ? (
                    <PickPills
                      label="Sex"
                      value={draft.sex}
                      options={options.sexes.map((s) => ({ value: s, label: capitalise(s) }))}
                      onPick={(sex) => generate.mutate({ sex })}
                    />
                  ) : undefined
                }
              />
              <StepRow
                number={2}
                label="Race"
                value={draft.race ? raceLabel(draft.race) : ''}
                isResolved={draft.race !== null}
                onRoll={() => generate.mutate({ steps: ['race'] })}
                picker={
                  options ? (
                    <PickPills
                      label="Race"
                      value={draft.race}
                      options={options.races.map((r) => ({ value: r, label: raceLabel(r) }))}
                      onPick={(race) => generate.mutate({ race })}
                    />
                  ) : undefined
                }
              />
              <StepRow
                number={3}
                label="Characteristics"
                value={<CharacteristicsSummary c={draft.characteristics} />}
                isResolved={Boolean(draft.characteristics.ws)}
                onRoll={() => generate.mutate({ steps: ['characteristics'] })}
                rollDisabled={!draft.race}
                stale={draft.staleSteps.includes('characteristics') ? { reason: draft.staleReasons.characteristics ?? 'Choice Invalid due to Changes' } : undefined}
              />
              <StepRow
                number={4}
                label="Wounds & Fate"
                value={draft.characteristics.w !== null ? `${draft.characteristics.w} · ${draft.characteristics.fp}` : ''}
                isResolved={draft.characteristics.w !== null}
                onRoll={() => generate.mutate({ steps: ['woundsFate'] })}
                rollDisabled={!draft.race}
                stale={draft.staleSteps.includes('woundsFate') ? { reason: draft.staleReasons.woundsFate ?? 'Choice Invalid due to Changes' } : undefined}
              />
              <StepRow
                number={5}
                label="Random talents"
                value={<RuleTextNames kind="talent" slugs={draft.randomTalents} ruleTexts={draft.ruleTexts} name={(slug) => draft.ruleTexts[`talent:${slug}`]?.name ?? titleCase(slug)} />}
                isResolved={draft.randomTalents.length > 0}
                onRoll={() => generate.mutate({ steps: ['randomTalents'] })}
                rollDisabled={!draft.race}
                stale={draft.staleSteps.includes('randomTalents') ? { reason: draft.staleReasons.randomTalents ?? 'Choice Invalid due to Changes' } : undefined}
              />
              <StepRow
                number={6}
                label="Racial skills & talents"
                value={draft.racialSkills.length + draft.racialTalents.length > 0 ? `Applied — ${raceLabel(draft.race!)}` : ''}
                isResolved={draft.racialSkills.length + draft.racialTalents.length > 0}
                children={draft.race ? <RacialLists skills={draft.racialSkills.map((s) => s.skillSlug)} talents={draft.racialTalents.map((t) => t.talentSlug)} ruleTexts={draft.ruleTexts} titleCase={titleCase} /> : undefined}
              />
              <StepRow
                number={7}
                label="Starting career"
                value={draft.careerName ?? ''}
                isResolved={draft.careerSlug !== null}
                onRoll={() => generate.mutate({ steps: ['career'] })}
                rollDisabled={!draft.race}
                stale={
                  draft.staleSteps.includes('career')
                    ? { reason: draft.staleReasons.career ?? 'Choice Invalid due to Changes' }
                    : careerOverridden
                      ? {
                          reason: `Overridden — rolled ${rolledCareerName} on Table 2-5: Starting Career.`,
                          onRestore: () => generate.mutate({ careerSlug: draft.rolledCareerSlug }),
                          restoreLabel: 'Restore roll',
                        }
                      : undefined
                }
                picker={
                  options && draft.race && !optionsQuery.isPlaceholderData ? (
                    <PickSelect label="Starting career" value={draft.careerSlug} onPick={(careerSlug) => generate.mutate({ careerSlug })}>
                      {options.startingCareers.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </PickSelect>
                  ) : undefined
                }
              />
              <StepRow
                number={8}
                label="Career choices"
                value={draft.unresolvedGroupCount > 0 ? `${draft.unresolvedGroupCount} Unresolved` : 'Resolved'}
                isResolved={draft.unresolvedGroupCount === 0 && draft.careerChoiceGroups.length > 0}
                onRoll={() => generate.mutate({ steps: ['careerChoices'] })}
                rollDisabled={!draft.careerSlug}
              >
                <ChoiceGroupPicker
                  groups={draft.careerChoiceGroups}
                  ruleTexts={draft.ruleTexts}
                  onPick={(kind, groupIndex, slug) =>
                    generate.mutate({ careerChoiceSelections: { [`${kind}:${groupIndex}`]: slug } })
                  }
                />
              </StepRow>
              <StepRow
                number={9}
                label="Free Advance"
                value={draft.freeAdvanceKey ? characteristicLabel(draft.freeAdvanceKey) : ''}
                isResolved={draft.freeAdvanceKey !== null}
                onRoll={() => generate.mutate({ steps: ['freeAdvance'] })}
                rollDisabled={!draft.careerSlug}
              />
            </div>

            <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
              Unresolved choices never block save, preview, print or export. Saving opens the
              advancement panel for spending xp against the live character.
            </p>
          </div>

          <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:px-3">
            <h2 className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">Live preview</h2>
            <LocalLoader busy={generate.isPending}>
              <StatBlock data={previewData} />
            </LocalLoader>
          </div>
        </div>
      </section>
    </FadeIn>
  );
}

import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { apiGet, apiPost, apiPut, ConflictError } from '../../lib/api-client';
import {
  advanceResponseSchema,
  bookSettingSchema,
  characterDraftSchema,
  characterResponseSchema,
  characterStepOptionsSchema,
  type CharacterDraft,
  type CharacterResponse,
} from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton, BuilderBar } from '../shared/BuilderBar';
import { ConflictBanner } from '../shared/ConflictBanner';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode, isNotFound } from '../shared/errorCopy';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { FadeIn, PageLoader } from '../shared/PageLoader';
import { StatBlock } from '../stat-block/StatBlock';
import { DiceIcon } from '../shared/icons';
import { z } from 'zod';
import { EMPTY_CHARACTER_DRAFT, fromCharacterDocument, isCreationLocked, mergeForSave, toCharacterDocument, toStatBlockData } from './characterDraftAdapter';
import { PcSteps } from './PcSteps';
import { careerPicksFromDocument, characteristicLabel, selectionsForPicks } from '../npc-maker/npcDraftAdapter';
import { characterStatBlockKey, useCharacterStatBlock } from './useCharacterStatBlock';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog } from '../shared/ExportDialog';
import { Tooltip } from '../shared/Tooltip';


const ADVANCE_KEYS = ['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel', 'A', 'W', 'M', 'Mag'];

type PurchaseKind = 'characteristic' | 'skill' | 'skillMastery' | 'talent' | 'careerEntry' | 'specialTraining' | 'freeAdvance';

/**
 * The post-save advancement panel: every `AdvancePurchase` kind against the live saved document
 * (this story's Code Map). A `targetCareerSlug` is typed/pasted, never picked here -- the already-
 * shipped `/careers` browse UI (story 12) is the picker (this story's own "Never" list).
 */
function AdvancementPanel({ id, document: doc, disabled, onAdvanced, onReload }: {
  id: string;
  document: Record<string, unknown>;
  /** The creation steps have unsaved changes: a purchase would PUT-race them, so save first. */
  disabled: boolean;
  onAdvanced: (character: CharacterResponse) => void;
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
      onAdvanced(result.character);
    },
  });

  return (
    <div className="border-t border-parchment-shade pt-3">
      <h2 className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">Advancement</h2>
      <p className="mb-2 text-[length:var(--fs-small)] text-ink-muted">
        Current career: {currentCareerSlug ?? 'none'} · xp available: {xp.total - xp.spent}
      </p>

      {disabled ? <p className="mb-2 text-[length:var(--fs-small)] text-blood">Save your step changes before buying advances.</p> : null}
      <fieldset disabled={disabled} className="min-w-0">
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
            className="btn btn-primary"
          >
            Buy
          </button>
        </Tooltip>
      </fieldset>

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
 * `/characters/:id` (also used inline by `CharacterBuilderStart` for a not-yet-saved draft): the
 * nine creation steps (`PcSteps`, mirroring `NpcMakerBuilder.tsx`'s two-pane layout) with Save.
 * A saved PC reopens in the same steps (Save is then a PUT with If-Match) above the advancement
 * panel; once advancement has started (`isCreationLocked`) the steps are read-only. The preview is
 * the unmodified `StatBlock` (AD-12): the draft's before save or while steps have unsaved changes,
 * else the server's `/statblock` projection.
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
  // Steps re-rolled/re-picked since the draft was loaded or saved; blocks advancement until saved.
  const [dirty, setDirty] = useState(false);
  // Rebuild the steps from the document on first load, a conflict's Reload and after a purchase --
  // never after our own Save, which would drop what the user was looking at.
  const rehydrateNext = useRef(true);
  // The draft holds the whole saved document again (groups rebuilt, picks re-applied). Until then a
  // Save would PUT a document missing its career picks, so it stays blocked -- also if the reopen failed.
  const [reopened, setReopened] = useState(!isExistingId);
  // The saved row the steps were rebuilt from: Save merges onto it and sends its version, so a
  // background refetch can never move the If-Match past what the user is actually editing.
  const [base, setBase] = useState<typeof loadQuery.data>();
  // The post-save preview is the server's projection (`/statblock`), the same one print and export read.
  const previewQuery = useCharacterStatBlock(isExistingId ? id : undefined);

  // A saved NPC belongs on /npcs/:id: redirect before anything else renders or writes.
  const wrongKind = loadQuery.data !== undefined && loadQuery.data.document.kind !== 'pc';
  useEffect(() => {
    if (wrongKind) navigate(`/npcs/${id}`, { replace: true });
  }, [wrongKind, id, navigate]);

  const generate = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPost('/api/characters/generate', { draft, ...body }, characterDraftSchema),
    onSuccess: setDraft,
  });
  const edit = (body: Record<string, unknown>) => {
    setDirty(true);
    generate.mutate(body);
  };

  useEffect(() => {
    if (!loadQuery.data || wrongKind || !rehydrateNext.current) return;
    rehydrateNext.current = false;
    const fromDoc = fromCharacterDocument(loadQuery.data.document);
    const picks = careerPicksFromDocument(loadQuery.data.document);
    setBase(loadQuery.data);
    setDraft(fromDoc);
    setReopened(false);
    setName(loadQuery.data.name);
    setDirty(false);
    // The server re-totals racial skills and rebuilds the career's choice groups; the saved picks
    // are then matched back onto those groups (as `NpcMakerBuilder` does).
    // Locked steps are read-only: no groups to rebuild, so no (rate-limited) generate calls either.
    if (!isCreationLocked(loadQuery.data.document) && (fromDoc.race || fromDoc.careerSlug)) {
      generate
        .mutateAsync({ draft: fromDoc })
        .then((d) => {
          const careerChoiceSelections = selectionsForPicks(d.careerChoiceGroups, picks);
          return Object.keys(careerChoiceSelections).length ? generate.mutateAsync({ draft: d, careerChoiceSelections }) : d;
        })
        .then(() => setReopened(true))
        // Shown by the roll alert (`generate.error`).
        .catch(() => {});
    } else {
      setReopened(true);
    }
  }, [loadQuery.data]);

  const headingRef = usePageHeading<HTMLHeadingElement>(name || 'New Character');

  const booksQuery = useQuery({
    queryKey: ['settings', 'books'],
    queryFn: () => apiGet('/api/settings/books', z.array(bookSettingSchema)),
    staleTime: 0,
  });

  // Hand-pick values: immutable rules data, keyed by race (Table 2-5 starting careers).
  const optionsQuery = useQuery({
    queryKey: ['characters', 'options', draft.race],
    queryFn: () => apiGet(`/api/characters/options${draft.race ? `?race=${encodeURIComponent(draft.race)}` : ''}`, characterStepOptionsSchema),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  const saved = isExistingId ? loadQuery.data : undefined;
  const refreshPreview = () => void queryClient.invalidateQueries({ queryKey: characterStatBlockKey(id) });

  const save = useMutation({
    mutationFn: async () => {
      const books = (booksQuery.data ?? []).filter((b) => b.enabled).map((b) => b.code);
      const built = toCharacterDocument(draft, name || 'Unnamed Character', books);
      if (base) {
        const updated = await apiPut(`/api/characters/${id}`, mergeForSave(base.document, built), { ifMatch: base.version }, characterResponseSchema);
        return { updated };
      }
      return { created: await apiPost('/api/characters', built, characterResponseSchema) };
    },
    onSuccess: ({ created, updated }) => {
      if (created) return navigate(`/characters/${created.id}`);
      // The PUT returns the row at its new version: the next save's base, no refetch to wait on.
      setBase(updated);
      queryClient.setQueryData(['character', id], updated);
      setDirty(false);
      refreshPreview();
    },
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

  const locked = saved !== undefined && isCreationLocked(saved.document);
  const draftIsEmpty = draft.race === null && draft.sex === null && draft.careerSlug === null;

  return (
    <FadeIn>
      <section aria-label="Character Builder">
        <h1 ref={headingRef} tabIndex={-1} className="sr-only">
          {name || 'New Character'}
        </h1>

        {/* The one top bar, the same on the NPC page. A locked character (advancement started) keeps
            Back and Export only: saving would rebuild it from its creation steps and wipe its advances. */}
        <BuilderBar
          back={<BackButton label="Back to Characters" dirty={dirty} onBack={() => navigate('/characters')} />}
          actions={
            <>
              {saved ? (
                <>
                  <Link to={`/characters/${id}/print`} className="inline-flex min-h-11 items-center">
                    Print View
                  </Link>
                  <ExportDialog name={saved.name || 'Unnamed Character'} formats={CHARACTER_EXPORT_FORMATS} urlFor={characterExportUrl(saved.id)} />
                </>
              ) : null}
              {locked ? null : (
                <Tooltip text="Save this character to your account">
                  <button
                    type="button"
                    onClick={() => save.mutate()}
                    disabled={save.isPending || generate.isPending || !reopened || draftIsEmpty || booksQuery.isPending}
                    className="btn btn-primary"
                  >
                    Save
                  </button>
                </Tooltip>
              )}
            </>
          }
        >
          {locked ? null : (
            <>
              <label className="flex min-h-11 items-center gap-2">
                <span className="[font-variant-caps:all-small-caps]">Name</span>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setDirty(true);
                  }}
                />
              </label>
              <Tooltip text="Randomise all" announce={false}>
                <button
                  type="button"
                  onClick={() => edit({ randomiseAll: true })}
                  disabled={generate.isPending}
                  aria-label="Randomise all"
                  className="icon-button"
                >
                  <DiceIcon />
                </button>
              </Tooltip>
            </>
          )}
        </BuilderBar>

        <ConflictBanner
          error={save.error}
          onReload={() => {
            save.reset();
            rehydrateNext.current = true;
            void loadQuery.refetch();
          }}
        />
        {save.error instanceof ConflictError ? null : <InlineError error={save.error} action="save" />}
        <InlineError error={generate.error} action="roll" />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:pr-3">
            {locked ? (
              <p className="mb-3 text-[length:var(--fs-small)] text-ink-muted">Creation steps are locked once advancement has started.</p>
            ) : null}

            {!locked && draft.pendingShallyaMercyOffer ? (
              <div role="alert" className="mb-3 border-l-2 border-blood bg-parchment-light px-3 py-2">
                <p>
                  Shallya&apos;s Mercy: replace {characteristicLabel(draft.pendingShallyaMercyOffer.characteristic)}{' '}
                  {draft.pendingShallyaMercyOffer.originalValue} with the racial average{' '}
                  {draft.pendingShallyaMercyOffer.replacementValue}?
                </p>
                <Tooltip text="Replace the rolled value with the racial average">
                  <button
                    type="button"
                    onClick={() => edit({ acceptShallyaMercyCharacteristic: draft.pendingShallyaMercyOffer!.characteristic })}
                    className="btn btn-sm"
                  >
                    Accept
                  </button>
                </Tooltip>
              </div>
            ) : null}

            <PcSteps
              draft={draft}
              options={optionsQuery.data}
              careerOptionsReady={!optionsQuery.isPlaceholderData}
              edit={locked ? undefined : edit}
            />

            {saved ? (
              <div className="mt-3">
                <AdvancementPanel
                  id={id!}
                  document={saved.document}
                  disabled={dirty}
                  onAdvanced={(character) => {
                    // The response is the fresh row (new version): cached as-is, and the steps relock from it.
                    rehydrateNext.current = true;
                    queryClient.setQueryData(['character', id], character);
                    refreshPreview();
                  }}
                  onReload={() => {
                    rehydrateNext.current = true;
                    void loadQuery.refetch();
                    refreshPreview();
                  }}
                />
              </div>
            ) : (
              <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
                Unresolved choices never block save, preview, print or export. Saving opens the
                advancement panel for spending xp against the live character.
              </p>
            )}
          </div>

          <div className="lg:max-h-[80vh] lg:overflow-y-auto lg:px-3">
            <h2 className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">Live preview</h2>
            {saved && !dirty ? (
              <>
                <InlineError error={previewQuery.error} action="load the preview" />
                <LocalLoader busy={previewQuery.isFetching}>
                  {previewQuery.data ? <StatBlock data={previewQuery.data} /> : <div className="min-h-32" />}
                </LocalLoader>
              </>
            ) : (
              <LocalLoader busy={generate.isPending}>
                <StatBlock data={toStatBlockData(draft, name || 'Unnamed Character')} />
              </LocalLoader>
            )}
          </div>
        </div>
      </section>
    </FadeIn>
  );
}

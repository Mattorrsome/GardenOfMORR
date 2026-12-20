import { useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router';
import { apiGet, apiPost, apiPut, ConflictError } from '../../lib/api-client';
import { AdvancementTab } from '../advancement/AdvancementTab';
import { advancementKey, useAdvancement, useAdvancementWriting } from '../advancement/useAdvancement';
import { BuilderTabs } from '../shared/BuilderTabs';
import { PreviewPane, PreviewToggle, usePreviewShown } from '../shared/PreviewToggle';
import {
  bookSettingSchema,
  characterDraftSchema,
  characterResponseSchema,
  characterStepOptionsSchema,
  type CharacterDraft,
} from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton, BuilderBar } from '../shared/BuilderBar';
import { ConflictBanner } from '../shared/ConflictBanner';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode, isNotFound } from '../shared/errorCopy';
import { InlineError } from '../shared/InlineError';
import { useToast } from '../shared/Toast';
import { LocalLoader } from '../shared/LocalLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { FadeIn, PageLoader } from '../shared/PageLoader';
import { StatBlock } from '../stat-block/StatBlock';
import { RandomNameButton, RANDOMISE_OFF } from '../shared/RandomNameButton';
import { z } from 'zod';
import { EMPTY_CHARACTER_DRAFT, fromCharacterDocument, isCreationLocked, mergeForSave, toCharacterDocument, toStatBlockData } from './characterDraftAdapter';
import { PcSteps } from './PcSteps';
import { careerPicksFromDocument, characteristicLabel, raceLabel, selectionsForPicks } from '../npc-maker/npcDraftAdapter';
import { characterStatBlockKey, useCharacterStatBlock } from './useCharacterStatBlock';
import { CHARACTER_EXPORT_FORMATS, characterExportUrl, ExportDialog } from '../shared/ExportDialog';
import { Tooltip } from '../shared/Tooltip';

const MAIN_CHARACTERISTICS = ['ws', 'bs', 's', 't', 'ag', 'int', 'wp', 'fel'] as const;
import { useUnsavedGuard } from '../shared/useUnsavedGuard';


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
  const toast = useToast();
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
  // The Advancement tab wrote the row (a purchase, Award XP, Trappings): rebuild the steps from it.
  const wroteNext = useRef(false);
  // An action landed while Creation had unsaved edits: rebuild the steps once they are saved or dropped.
  const rehydratePending = useRef(false);
  // The steps as last loaded or saved: Save swaps only the creation-given equipment against it, keeping
  // what the Advancement tab added (spec goal 7).
  const baseDraft = useRef<CharacterDraft | null>(null);
  const [shown, setShown] = usePreviewShown();
  const previewId = useId();
  const [chosenTab, setChosenTab] = useState<string | null>((useLocation().state as { tab?: string } | null)?.tab ?? null);
  // The post-save preview is the server's projection (`/statblock`), the same one print and export read;
  // it loads only while shown (and refetches when shown again).
  const previewQuery = useCharacterStatBlock(isExistingId && shown ? id : undefined);
  const advancementQuery = useAdvancement(isExistingId ? id : undefined);
  // A purchase or tab write in flight holds the steps: an edit now would race it from a stale version.
  const writing = useAdvancementWriting(isExistingId ? id : undefined);

  // A saved NPC belongs on /npcs/:id: redirect before anything else renders or writes.
  const wrongKind = loadQuery.data !== undefined && loadQuery.data.document.kind !== 'pc';
  useEffect(() => {
    if (wrongKind) navigate(`/npcs/${id}`, { replace: true });
  }, [wrongKind, id, navigate]);

  const generate = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPost('/api/characters/generate', { draft, ...body }, characterDraftSchema),
    // A saved PC's money is never re-rolled: keep the loaded gc so the shown value is the saved one.
    onSuccess: (d) => setDraft((prev) => (isExistingId ? { ...d, startingGc: prev.startingGc } : d)),
  });
  const edit = (body: Record<string, unknown>) => {
    setDirty(true);
    generate.mutate(body);
  };

  useEffect(() => {
    if (!loadQuery.data || wrongKind) return;
    const wrote = wroteNext.current;
    wroteNext.current = false;
    if (wrote && !rehydrateNext.current && !isCreationLocked(loadQuery.data.document)) {
      // A tab write on an unlocked row (Award XP, Trappings) changes no creation field: only Save's
      // base moves -- no rebuild, so no rate-limited generate calls.
      setBase(loadQuery.data);
      return;
    }
    if (!rehydrateNext.current && !wrote && !(rehydratePending.current && !dirty)) return;
    if (dirty && !rehydrateNext.current) {
      // Never overwrite unsaved Creation edits (Review Focus 3): Save merges onto the new row instead.
      rehydratePending.current = true;
      setBase(loadQuery.data);
      return;
    }
    rehydrateNext.current = false;
    rehydratePending.current = false;
    const fromDoc = fromCharacterDocument(loadQuery.data.document);
    const picks = careerPicksFromDocument(loadQuery.data.document);
    setBase(loadQuery.data);
    setDraft(fromDoc);
    baseDraft.current = fromDoc;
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
        .then((d) => {
          baseDraft.current = d;
          setReopened(true);
        })
        // Shown by the roll alert (`generate.error`).
        .catch(() => {});
    } else {
      setReopened(true);
    }
  }, [loadQuery.data, dirty]);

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
      // The kit goes in on a new PC's first save only: a saved PC already holds it in its equipment.
      const built = toCharacterDocument(draft, name || 'Unnamed Character', books);
      // Locked (Call 4): the steps are read-only, so Save renames the stored document and nothing else.
      if (base && isCreationLocked(base.document)) {
        const document = { ...base.document, name: name || 'Unnamed Character' };
        return { updated: await apiPut(`/api/characters/${id}`, document, { ifMatch: base.version }, characterResponseSchema) };
      }
      if (base) {
        const builtNoKit = toCharacterDocument({ ...draft, startingKit: [] }, name || 'Unnamed Character', books);
        const updated = await apiPut(`/api/characters/${id}`, mergeForSave(base.document, builtNoKit, baseDraft.current ? toCharacterDocument({ ...baseDraft.current, startingKit: [] }, '', books) : builtNoKit), { ifMatch: base.version }, characterResponseSchema);
        baseDraft.current = draft;
        return { updated };
      }
      return { created: await apiPost('/api/characters', built, characterResponseSchema) };
    },
    onSuccess: ({ created, updated }) => {
      toast?.push({ kind: 'success', text: `Saved ${(created ?? updated)?.name || 'character'}` });
      if (created) {
        skipGuard();
        return navigate(`/characters/${created.id}`, { state: { tab: 'creation' } });
      }
      // The PUT returns the row at its new version: the next save's base, no refetch to wait on.
      setBase(updated);
      queryClient.setQueryData(['character', id], updated);
      setDirty(false);
      refreshPreview();
      void queryClient.invalidateQueries({ queryKey: advancementKey(id) });
    },
  });

  // Leaving loses edits since load/save, or a never-saved draft with content.
  const { dialog, skipGuard } = useUnsavedGuard(dirty || (!isExistingId && !(draft.race === null && draft.sex === null && draft.careerSlug === null)));

  if (usePageHold(isExistingId && loadQuery.isPending) || wrongKind) return <>{dialog}<PageLoader /></>;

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
  // Save stays unavailable (aria-disabled, so focus and the tooltip stay) while a step is stale or the
  // main characteristics are unrolled. Not in locked-rename mode, where the steps are read-only.
  const saveBlock =
    draftIsEmpty || locked
      ? null
      : draft.staleSteps.length > 0
        ? 'Re-roll or reselect the invalid steps first'
        : MAIN_CHARACTERISTICS.some((k) => draft.characteristics[k] === null)
          ? 'Roll the characteristics first'
          : null;
  const advancement = advancementQuery.data;
  // Default: Advancement for a saved character, Creation for a new one; the user's pick wins after.
  const tab = chosenTab ?? (saved ? 'advancement' : 'creation');
  const randomiseOff = tab === 'advancement' ? RANDOMISE_OFF : undefined;
  const reload = () => {
    rehydrateNext.current = true;
    void loadQuery.refetch();
    void advancementQuery.refetch();
    refreshPreview();
  };

  const creation = (
    <>
      {locked && advancement?.lockNote ? <p className="mb-3 text-[length:var(--fs-small)] text-ink-muted">{advancement.lockNote}</p> : null}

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

      <PcSteps draft={draft} options={optionsQuery.data} careerOptionsReady={!optionsQuery.isPlaceholderData} edit={locked || writing ? undefined : edit} saved={isExistingId} />

      {draft.unresolvedGroupCount > 0 ? (
        <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">You can save with choices still open.</p>
      ) : null}
    </>
  );

  return (
    <FadeIn>
      <section aria-label="Character Builder">
        {dialog}
        <h1 ref={headingRef} tabIndex={-1} className="sr-only">
          {name || 'New Character'}
        </h1>

        {/* The one top bar, the same on the NPC page. Locked (advancement started), Save renames only. */}
        <BuilderBar
          back={<BackButton label="Back to Characters" onBack={() => navigate('/characters')} />}
          actions={
            <>
              {locked || writing ? null : (
                <Tooltip text={randomiseOff ?? 'Roll every step at random'}>
                  <button
                    type="button"
                    aria-disabled={randomiseOff ? true : undefined}
                    onClick={() => {
                      if (!randomiseOff) edit({ randomiseAll: true });
                    }}
                    disabled={generate.isPending}
                    className="btn"
                  >
                    Randomise all
                  </button>
                </Tooltip>
              )}
              <PreviewToggle shown={shown} onToggle={() => setShown(!shown)} controls={previewId} />
              {saved ? (
                <ExportDialog
                  name={saved.name || 'Unnamed Character'}
                  formats={CHARACTER_EXPORT_FORMATS}
                  urlFor={characterExportUrl(saved.id)}
                  // Known once the preview's projection has loaded; until then the tick stays offered.
                  hasSpells={previewQuery.data ? (previewQuery.data.spells?.length ?? 0) > 0 : undefined}
                />
              ) : null}
              <Tooltip text={saveBlock ?? (locked ? 'Save the new name' : 'Save this character to your account')}>
                <button
                  type="button"
                  aria-disabled={saveBlock ? true : undefined}
                  onClick={() => {
                    if (!saveBlock) save.mutate();
                  }}
                  disabled={save.isPending || generate.isPending || !reopened || draftIsEmpty || booksQuery.isPending || writing}
                  className="btn btn-primary"
                >
                  Save
                </button>
              </Tooltip>
            </>
          }
        >
          <label className="flex control-h min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="[font-variant-caps:all-small-caps]">Name</span>
            <input
              className="min-w-0 flex-1 sm:flex-none"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDirty(true);
              }}
            />
          </label>
          {locked || writing ? null : (
            <RandomNameButton
              race={draft.race}
              sex={draft.sex}
              disabledReason={randomiseOff}
              onName={(n) => {
                setName(n);
                setDirty(true);
              }}
            />
          )}
        </BuilderBar>
        {draftIsEmpty && !saved ? <p className="mb-3 px-3 text-ink-muted">Roll or pick Sex and Race to begin — or roll everything with the d10.</p> : null}

        <ConflictBanner
          error={save.error}
          onReload={() => {
            save.reset();
            reload();
          }}
        />
        {save.error instanceof ConflictError ? null : <InlineError error={save.error} action="save" />}
        <InlineError error={generate.error} action="roll" />

        <div className={shown ? 'grid grid-cols-1 gap-6 lg:grid-cols-2' : ''}>
          <div>
            <BuilderTabs
              label="Character"
              selected={tab}
              onSelect={setChosenTab}
              tabs={[
                { id: 'creation', label: 'Creation', panel: creation },
                {
                  id: 'advancement',
                  label: 'Advancement',
                  panel: (
                    <AdvancementTab
                      id={saved ? id : undefined}
                      saved={saved}
                      draftProfile={draft.profile}
                      race={draft.race ? raceLabel(draft.race) : null}
                      dirty={dirty}
                      onWrite={() => {
                        wroteNext.current = true;
                      }}
                      active={tab === 'advancement'}
                      onConflictReload={reload}
                    />
                  ),
                },
              ]}
            />
          </div>

          <PreviewPane id={previewId} shown={shown} onClose={() => setShown(false)}>
            <div>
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
          </PreviewPane>
        </div>
      </section>
    </FadeIn>
  );
}

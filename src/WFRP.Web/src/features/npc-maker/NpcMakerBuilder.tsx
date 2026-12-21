import { useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router';
import { apiGet, apiPost, apiPut, ConflictError } from '../../lib/api-client';
import { bookSettingSchema, characterResponseSchema, npcDraftSchema, npcStepOptionsSchema, type NpcDraft } from '../../lib/schemas';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton, BuilderBar } from '../shared/BuilderBar';
import { ConflictBanner } from '../shared/ConflictBanner';
import { ErrorPanel } from '../shared/ErrorPanel';
import { errorCode, isNotFound } from '../shared/errorCopy';
import { LocalLoader } from '../shared/LocalLoader';
import { usePageHold } from '../../lib/useDelayedFlag';
import { FadeIn, PageLoader } from '../shared/PageLoader';
import { StatBlock } from '../stat-block/StatBlock';
import { z } from 'zod';
import { isCreationLocked } from '../character-builder/characterDraftAdapter';
import { capitalise, careerPicksFromDocument, characteristicLabel, EMPTY_NPC_DRAFT, fromCharacterDocument, mergeForSave, raceLabel, selectionsForPicks, titleCase, toCharacterDocument, toStatBlockData } from './npcDraftAdapter';
import { CharacteristicsSummary, ChoiceGroupPicker, noRandomTalentsText, RacialLists, RuleTextNames, StepRow } from './StepRow';
import { InlineError, InlineFrame } from '../shared/InlineError';
import { useToast } from '../shared/Toast';
import { RandomNameButton, RANDOMISE_OFF } from '../shared/RandomNameButton';
import { PickPills, PickSelect } from '../shared/pickers';
import { characterExportUrl, ExportDialog, NPC_EXPORT_FORMATS } from '../shared/ExportDialog';
import { Tooltip } from '../shared/Tooltip';
import { useUnsavedGuard } from '../shared/useUnsavedGuard';
import { AdvancementTab } from '../advancement/AdvancementTab';
import { advancementKey, useAdvancement, useAdvancementWriting } from '../advancement/useAdvancement';
import { BuilderTabs } from '../shared/BuilderTabs';
import { PreviewPane, PreviewToggle, usePreviewShown } from '../shared/PreviewToggle';

/** Eight number inputs (WS … Fel) bounded by the options' ranges; Apply posts only the filled keys
 * that differ from the draft. Uncontrolled and keyed on the draft value, so typing never loses
 * focus and a fresh server value replaces a stale typed one. A current value outside a new race's
 * range is shown as-is (the row is flagged stale), never clamped. */
function CharacteristicsPicker({
  ranges,
  current,
  onApply,
}: {
  ranges: Record<string, { min: number; max: number }>;
  current: NpcDraft['characteristics'];
  onApply: (picks: Record<string, number>) => void;
}) {
  const idPrefix = useId();
  const valueOf = (key: string) => current[key.toLowerCase() as keyof NpcDraft['characteristics']];
  return (
    <form
      // The server is the validator (invalid_characteristic → "Couldn't roll" alert); native
      // validation would also block Apply on a stale, untouched out-of-range value.
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const picks: Record<string, number> = {};
        for (const key of Object.keys(ranges)) {
          const raw = String(form.get(key) ?? '').trim();
          if (raw !== '' && Number(raw) !== valueOf(key)) picks[key] = Number(raw);
        }
        if (Object.keys(picks).length > 0) onApply(picks);
      }}
      className="flex w-full flex-wrap items-end gap-3"
    >
      {Object.entries(ranges).map(([key, { min, max }]) => (
        <div key={key} className="flex flex-col">
          <label htmlFor={`${idPrefix}-${key}`} className="[font-variant-caps:all-small-caps]">
            {key}
          </label>
          <input
            key={valueOf(key) ?? 'empty'}
            id={`${idPrefix}-${key}`}
            name={key}
            type="number"
            min={min}
            max={max}
            defaultValue={valueOf(key) ?? ''}
            aria-describedby={`${idPrefix}-${key}-range`}
            className="control-h w-16 text-center"
          />
          <span id={`${idPrefix}-${key}-range`} className="text-ink-muted">
            {min}–{max}
          </span>
        </div>
      ))}
      <Tooltip text="Apply these values to the NPC" className="relative ml-auto inline-block self-center">
        <button type="submit" className="btn btn-primary">
          Apply
        </button>
      </Tooltip>
    </form>
  );
}

/** One select per random talent the race gets; each excludes the others' picks (no duplicates),
 * and the set posts once every select has a value. */
function RandomTalentsPicker({
  count,
  talents,
  current,
  onPick,
}: {
  count: number;
  talents: { slug: string; name: string }[];
  current: string[];
  onPick: (slugs: string[]) => void;
}) {
  const [picks, setPicks] = useState<(string | null)[]>(() => Array.from({ length: count }, (_, i) => current[i] ?? null));
  return (
    <div className="flex flex-wrap gap-4">
      {picks.map((pick, i) => (
        <PickSelect
          key={i}
          label={`Talent ${i + 1}`}
          value={pick}
          onPick={(slug) => {
            const next = picks.map((p, j) => (j === i ? slug : p));
            setPicks(next);
            if (next.every((p) => p !== null)) onPick(next as string[]);
          }}
        >
          {talents
            .filter((t) => t.slug === pick || !picks.includes(t.slug))
            .map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
        </PickSelect>
      ))}
    </div>
  );
}

/** Nothing worth saving yet: no race, sex or career picked, and not seeded from a stat block (a Giant
 * Rat seed has none of the first three but is a whole NPC). Guards Save, the hint and the unsaved guard. */
const draftIsBlank = (draft: NpcDraft) =>
  draft.race === null && draft.sex === null && draft.careerSlug === null && !draft.statBlockSlug;

function optionsUrl(draft: NpcDraft): string {
  const params = new URLSearchParams();
  if (draft.race) params.set('race', draft.race);
  if (draft.vampire?.type) params.set('vampireType', draft.vampire.type);
  if (draft.careerSlug) params.set('careerSlug', draft.careerSlug);
  if (draft.statBlockSlug) params.set('statBlockSlug', draft.statBlockSlug);
  return `/api/npcs/options?${params}`;
}


/**
 * `/npcs/:id` (also used inline by `NpcMakerStart` for a not-yet-saved draft): two independently-
 * scrolling panes (EXPERIENCE.md "Desktop"), the always-visible nine-step stack on the left and
 * the live `StatBlock` preview -- the exact story-11 component (AD-12) -- on the right.
 *
 * Stateless server, stateful client: every dice click / override / choice pick POSTs the *whole*
 * current draft to `/api/npcs/generate` and replaces it with the response (this story's own
 * "stateless endpoint" rule) -- nothing here re-implements a table roll or a choice resolution.
 */
/** What Save hands `/npcs/:id` in router state: the draft and name it just saved, and the row
 * version that save produced -- browsers keep this state across reloads and Back. */
export type SavedNpcState = { draft: NpcDraft; name: string; version: number | undefined; tab?: string };

export function NpcMakerBuilder({
  initialDraft,
  initialName,
}: {
  initialDraft?: NpcDraft;
  initialName?: string;
} = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const isExistingId = Boolean(id) && id !== 'new' && !initialDraft;

  const loadQuery = useQuery({
    queryKey: ['character', id],
    queryFn: () => apiGet(`/api/characters/${id}`, characterResponseSchema),
    enabled: isExistingId,
  });

  // Save hands the draft it just saved to `/npcs/:id`: the document is lossy (no groups, no
  // option lists), so rebuilding from it would reset what the user was looking at.
  const carried = useLocation().state as SavedNpcState | null;
  const [draft, setDraft] = useState<NpcDraft>(carried?.draft ?? initialDraft ?? EMPTY_NPC_DRAFT);
  const [name, setName] = useState(carried?.name ?? initialName ?? '');
  // Edited since the last load or save: Back asks before discarding it (2026-11-15 feedback).
  const [dirty, setDirty] = useState(false);
  // Rebuild from the document on first load and on a conflict's Reload -- never after our own save.
  const rehydrateNext = useRef(!carried);
  const firstLoad = useRef(true);
  // The row version the draft is based on: Save's If-Match. A background refetch never moves it, so
  // a save made elsewhere since is a 409, not silently overwritten.
  const [baseVersion, setBaseVersion] = useState(carried?.version);
  // The Advancement tab wrote the row (a purchase, Trappings): rebuild the steps from it.
  const wroteNext = useRef(false);
  // An action landed while Creation had unsaved edits: rebuild once they are saved or dropped.
  const rehydratePending = useRef(false);
  // The steps as last loaded or saved: Save swaps only the creation-given equipment against it, keeping
  // what the Advancement tab added (spec goal 7).
  const baseDraft = useRef<NpcDraft | null>(carried?.draft ?? null);
  const [shown, setShown] = usePreviewShown();
  const previewId = useId();
  const [chosenTab, setChosenTab] = useState<string | null>(carried?.tab ?? null);
  const advancementQuery = useAdvancement(isExistingId ? id : undefined);
  // A purchase or tab write in flight holds the steps: an edit now would race it from a stale version.
  const writing = useAdvancementWriting(isExistingId ? id : undefined);
  const queryClient = useQueryClient();

  // A saved PC belongs on /characters/:id: redirect before any rehydrate/generate/save runs.
  const wrongKind = loadQuery.data !== undefined && loadQuery.data.document.kind === 'pc';
  useEffect(() => {
    if (wrongKind) navigate(`/characters/${id}`, { replace: true });
  }, [wrongKind, id, navigate]);

  useEffect(() => {
    if (!loadQuery.data || wrongKind) return;
    // A carried draft is only current while the row is still the version that save wrote; saved
    // again elsewhere since (another tab, a reload long after), the server copy wins.
    const carriedIsStale = firstLoad.current && carried !== null && carried.version !== loadQuery.data.version;
    firstLoad.current = false;
    const wrote = wroteNext.current;
    wroteNext.current = false;
    if (wrote && !rehydrateNext.current && !isCreationLocked(loadQuery.data.document)) {
      // A tab write on an unlocked row (Trappings) changes no creation field: only Save's If-Match
      // moves -- no rebuild, so no rate-limited generate calls.
      setBaseVersion(loadQuery.data.version);
      return;
    }
    if (wrote && dirty && !rehydrateNext.current) {
      // Never overwrite unsaved Creation edits (Review Focus 3); Save goes onto the new version.
      rehydratePending.current = true;
      setBaseVersion(loadQuery.data.version);
      return;
    }
    if (rehydrateNext.current || carriedIsStale || wrote || (rehydratePending.current && !dirty)) {
      rehydrateNext.current = false;
      rehydratePending.current = false;
      const reopened = fromCharacterDocument(loadQuery.data.document);
      const picks = careerPicksFromDocument(loadQuery.data.document);
      setBaseVersion(loadQuery.data.version);
      setDraft(reopened);
      baseDraft.current = reopened;
      setName(loadQuery.data.name);
      setDirty(false);
      // The server re-totals the racial skills, rebuilds the career's choice groups (and a bestiary
      // NPC's entry content from `statBlockSlug`); the saved picks are then matched back onto those groups.
      if (reopened.racialSkills.length || reopened.careerSlug || reopened.statBlockSlug) {
        generate
          .mutateAsync({ draft: reopened })
          .then((d) => {
            const careerChoiceSelections = selectionsForPicks(d.careerChoiceGroups, picks);
            return Object.keys(careerChoiceSelections).length ? generate.mutateAsync({ draft: d, careerChoiceSelections }) : d;
          })
          .then((d) => {
            baseDraft.current = d;
          })
          // Shown by the roll alert (`generate.error`).
          .catch(() => {});
      }
    }
  }, [loadQuery.data, dirty]);

  const previewHeadingId = useId();
  const headingRef = usePageHeading<HTMLHeadingElement>(name || 'NPC Maker');

  const booksQuery = useQuery({
    queryKey: ['settings', 'books'],
    queryFn: () => apiGet('/api/settings/books', z.array(bookSettingSchema)),
    staleTime: 0,
  });

  // Each step's legal hand-pick values -- immutable rules data per race/bloodline/career.
  const optionsQuery = useQuery({
    queryKey: ['npc-options', draft.race, draft.vampire?.type, draft.careerSlug, draft.statBlockSlug],
    queryFn: () => apiGet(optionsUrl(draft), npcStepOptionsSchema),
    staleTime: Infinity,
    // Keep the last options while a new race/career's load -- unmounting every picker would drop focus.
    placeholderData: keepPreviousData,
  });
  const options = optionsQuery.data;
  const noTalents = !!draft.race && options?.randomTalentCount === 0;
  // Page-level wait for the first options answer only; later race/career changes keep the page up.
  const [optionsSettled, setOptionsSettled] = useState(false);
  if (!optionsQuery.isPending && !optionsSettled) setOptionsSettled(true);

  const generate = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiPost('/api/npcs/generate', { draft, ...body }, npcDraftSchema),
    onSuccess: setDraft,
  });
  /** A roll or pick the user made (the reopen's own rebuild calls `generate` directly). */
  const edit = (body: Record<string, unknown>) => {
    setDirty(true);
    generate.mutate(body);
  };

  const save = useMutation({
    mutationFn: async () => {
      const books = (booksQuery.data ?? []).filter((b) => b.enabled).map((b) => b.code);
      // Locked (Call 4): the steps are read-only, so Save renames the stored document and nothing else.
      const stored = loadQuery.data;
      const built = toCharacterDocument(draft, name || 'Unnamed NPC', books);
      const document = !isExistingId || !stored
        ? built
        : isCreationLocked(stored.document)
          ? { ...stored.document, name: name || 'Unnamed NPC' }
          // The saved copy's notes, play state and equipment survive a re-save (spec goal 7).
          : mergeForSave(stored.document, built, baseDraft.current ? toCharacterDocument(baseDraft.current, '', books) : built);
      // Reopening a saved NPC (`/npcs/:id`) and clicking Save must update that same row, not fork
      // a second character -- the matrix's own "Old v1 document reopened ... rewritten as v2 on
      // next save" row only holds if the next save is a PUT to the row it was read from.
      if (isExistingId) {
        // The PUT returns the row at its new version: the next save's If-Match, no refetch needed.
        const updated = await apiPut(`/api/characters/${id}`, document, { ifMatch: baseVersion }, characterResponseSchema);
        queryClient.setQueryData(['character', id], updated);
        return updated;
      }
      return apiPost('/api/characters', document, characterResponseSchema);
    },
    onSuccess: (saved) => {
      toast?.push({ kind: 'success', text: `Saved ${saved.name || 'NPC'}` });
      baseDraft.current = draft;
      setBaseVersion(saved.version);
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: advancementKey(saved.id) });
      skipGuard();
      navigate(`/npcs/${saved.id}`, { state: { draft, name, version: saved.version, tab: 'creation' } satisfies SavedNpcState });
    },
  });

  // Leaving loses edits since load/save, or a never-saved draft with content.
  const { dialog, skipGuard } = useUnsavedGuard(dirty || (!isExistingId && !draftIsBlank(draft)));

  const holdLoader = usePageHold((isExistingId && loadQuery.isPending) || !optionsSettled);

  if (isExistingId && loadQuery.isError) {
    const notFound = isNotFound(loadQuery.error);
    return (
      <ErrorPanel
        kind={notFound ? 'not-found' : 'general'}
        text={notFound ? undefined : "We couldn't load this NPC."}
        code={errorCode(loadQuery.error)}
        onRetry={notFound ? undefined : () => void loadQuery.refetch()}
      />
    );
  }

  if (holdLoader || wrongKind) return <>{dialog}<PageLoader /></>;

  const saved = isExistingId ? loadQuery.data : undefined;
  // Save rebuilds the document from its creation steps, which the server refuses once advancement has started.
  const locked = saved !== undefined && isCreationLocked(saved.document);
  const previewData = toStatBlockData(draft, name || 'Unnamed NPC');
  // Nothing worth saving yet -- guards the Save button, not a validation rule the API enforces.
  const draftIsEmpty = draftIsBlank(draft);
  const careerName = (slug: string) =>
    [...(options?.startingCareers ?? []), ...(options?.otherCareers ?? []), ...(options?.creatureCareers ?? [])].find((c) => c.slug === slug)?.name ?? slug;
  const careerOverridden = draft.rolledCareerSlug !== null && draft.rolledCareerSlug !== draft.careerSlug;
  // The server's name (AD-13), else the race's option list, else the title-cased slug.
  const talentName = (slug: string) =>
    draft.ruleTexts[`talent:${slug}`]?.name ?? options?.randomTalents.find((t) => t.slug === slug)?.name ?? titleCase(slug);

  const advancement = advancementQuery.data;
  // Default: Advancement for a saved character, Creation for a new one; the user's pick wins after.
  const tab = chosenTab ?? (saved ? 'advancement' : 'creation');
  const randomiseOff = tab === 'advancement' ? RANDOMISE_OFF : undefined;
  const reload = () => {
    rehydrateNext.current = true;
    void loadQuery.refetch();
    void advancementQuery.refetch();
  };

  const creation = (
    <>
            {locked && advancement?.lockNote ? (
              <p className="mb-3 text-[length:var(--fs-small)] text-ink-muted">{advancement.lockNote}</p>
            ) : null}
            {draft.pendingShallyaMercyOffer ? (
              <InlineFrame title="Shallya's Mercy">
                <p>
                  Replace {characteristicLabel(draft.pendingShallyaMercyOffer.characteristic)}{' '}
                  {draft.pendingShallyaMercyOffer.originalValue} with the racial average{' '}
                  {draft.pendingShallyaMercyOffer.replacementValue}?
                </p>
                <Tooltip text="Replace the rolled value with the racial average" className="relative mt-2 inline-block">
                  <button
                    type="button"
                    onClick={() => edit({ acceptShallyaMercyCharacteristic: draft.pendingShallyaMercyOffer!.characteristic })}
                    className="btn btn-sm"
                  >
                    Accept
                  </button>
                </Tooltip>
              </InlineFrame>
            ) : null}

            {/* Locked (Call 5): the steps stay readable, every control in them disabled. */}
            <fieldset disabled={locked || writing} className="min-w-0 border-t border-parchment-shade">
              <StepRow
                number={1}
                label="Sex"
                value={draft.sex ? capitalise(draft.sex) : ''}
                isResolved={draft.sex !== null}
                onRoll={() => edit({ steps: ['sex'] })}
                picker={
                  options ? (
                    <PickPills
                      label="Sex"
                      value={draft.sex}
                      options={options.sexes.map((s) => ({ value: s, label: capitalise(s) }))}
                      onPick={(sex) => edit({ sex })}
                    />
                  ) : undefined
                }
              />
              <StepRow
                number={2}
                label="Race"
                value={draft.race ? raceLabel(draft.race) : ''}
                isResolved={draft.race !== null}
                onRoll={() => edit({ steps: ['race'] })}
                picker={
                  options ? (
                    <PickPills
                      label="Race"
                      value={draft.race}
                      options={options.races.map((r) => ({ value: r, label: raceLabel(r) }))}
                      onPick={(race) => edit({ race })}
                    />
                  ) : undefined
                }
              />
              <StepRow
                number={3}
                label="Characteristics"
                value={<CharacteristicsSummary c={draft.characteristics} />}
                isResolved={Boolean(draft.characteristics.ws)}
                onRoll={() => edit({ steps: ['characteristics'] })}
                rollDisabled={!draft.race}
                stale={draft.staleSteps.includes('characteristics') ? { reason: draft.staleReasons.characteristics ?? 'Choice Invalid due to Changes Re-roll or Reselect' } : undefined}
                picker={
                  options?.characteristics ? (
                    <CharacteristicsPicker
                      ranges={options.characteristics}
                      current={draft.characteristics}
                      onApply={(characteristics) => edit({ characteristics })}
                    />
                  ) : undefined
                }
              />
              <StepRow
                number={4}
                label="Wounds & Fate"
                value={draft.characteristics.w !== null ? `${draft.characteristics.w} · ${draft.characteristics.fp}` : ''}
                isResolved={draft.characteristics.w !== null}
                onRoll={() => edit({ steps: ['woundsFate'] })}
                rollDisabled={!draft.race}
                stale={draft.staleSteps.includes('woundsFate') ? { reason: draft.staleReasons.woundsFate ?? 'Choice Invalid due to Changes Re-roll or Reselect' } : undefined}
                picker={
                  options?.wounds && options.fate ? (
                    <div className="flex flex-wrap gap-4">
                      <PickSelect label="Wounds" value={draft.characteristics.w} onPick={(w) => edit({ wounds: Number(w) })}>
                        {options.wounds.map((w) => (
                          <option key={w} value={w}>
                            {w}
                          </option>
                        ))}
                      </PickSelect>
                      <PickSelect label="Fate" value={draft.characteristics.fp} onPick={(fp) => edit({ fate: Number(fp) })}>
                        {options.fate.map((fp) => (
                          <option key={fp} value={fp}>
                            {fp}
                          </option>
                        ))}
                      </PickSelect>
                    </div>
                  ) : undefined
                }
              />
              <StepRow
                number={5}
                label="Random talents"
                value={noTalents ? noRandomTalentsText(draft.race!) : <RuleTextNames kind="talent" slugs={draft.randomTalents} ruleTexts={draft.ruleTexts} name={talentName} />}
                isResolved={noTalents || draft.randomTalents.length > 0}
                onRoll={() => edit({ steps: ['randomTalents'] })}
                rollDisabled={!draft.race}
                rollDisabledReason={noTalents ? noRandomTalentsText(draft.race!) : undefined}
                note={draft.randomTalents.length > 0 ? 'Resolved' : undefined}
                stale={draft.staleSteps.includes('randomTalents') ? { reason: draft.staleReasons.randomTalents ?? 'Choice Invalid due to Changes Re-roll or Reselect' } : undefined}
                picker={
                  options && options.randomTalentCount > 0 ? (
                    <RandomTalentsPicker
                      key={`${draft.race}:${draft.randomTalents.join(',')}`}
                      count={options.randomTalentCount}
                      talents={options.randomTalents}
                      current={draft.randomTalents}
                      onPick={(randomTalents) => edit({ randomTalents })}
                    />
                  ) : undefined
                }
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
                onRoll={() => edit({ steps: ['career'] })}
                rollDisabled={!draft.race}
                stale={
                  draft.staleSteps.includes('career')
                    ? { reason: draft.staleReasons.career ?? 'Choice Invalid due to Changes Re-roll or Reselect' }
                    : careerOverridden
                      ? {
                          reason: `Overridden — rolled ${careerName(draft.rolledCareerSlug!)} on Table 2-5: Starting Career.`,
                          onRestore: () => edit({ careerSlug: draft.rolledCareerSlug }),
                          restoreLabel: 'Restore roll',
                        }
                      : undefined
                }
                picker={
                  options ? (
                    <PickSelect label="Starting career" value={draft.careerSlug} onPick={(careerSlug) => edit({ careerSlug })}>
                      {options.startingCareers.length > 0 ? (
                        <optgroup label="Starting careers">
                          {options.startingCareers.map((c) => (
                            <option key={c.slug} value={c.slug}>
                              {c.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      <optgroup label="Other careers">
                        {options.otherCareers.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                      {options.creatureCareers.length > 0 ? (
                        <optgroup label="Creature careers">
                          {options.creatureCareers.map((c) => (
                            <option key={c.slug} value={c.slug}>
                              {c.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </PickSelect>
                  ) : undefined
                }
              />
              <StepRow
                number={8}
                label="Career choices"
                value={draft.unresolvedGroupCount > 0 ? `${draft.unresolvedGroupCount} Unresolved` : draft.careerChoiceGroups.length > 0 ? 'Resolved' : ''}
                isResolved={draft.unresolvedGroupCount === 0 && draft.careerChoiceGroups.length > 0}
                onRoll={() => edit({ steps: ['careerChoices'] })}
                rollDisabled={!draft.careerSlug}
              >
                <ChoiceGroupPicker
                  groups={draft.careerChoiceGroups}
                  ruleTexts={draft.ruleTexts}
                  onPick={(kind, groupIndex, slug) =>
                    edit({ careerChoiceSelections: { [`${kind}:${groupIndex}`]: slug } })
                  }
                />
              </StepRow>
              <StepRow
                number={9}
                label="Free Advance"
                value={draft.freeAdvanceKey ? characteristicLabel(draft.freeAdvanceKey) : ''}
                isResolved={draft.freeAdvanceKey !== null}
                onRoll={() => edit({ steps: ['freeAdvance'] })}
                rollDisabled={!draft.careerSlug}
                picker={
                  options && draft.careerSlug ? (
                    options.freeAdvanceKeys.length > 0 ? (
                      <PickSelect label="Free Advance" value={draft.freeAdvanceKey} onPick={(freeAdvanceKey) => edit({ freeAdvanceKey })}>
                        {options.freeAdvanceKeys.map((k) => (
                          <option key={k} value={k}>
                            {characteristicLabel(k)}
                          </option>
                        ))}
                      </PickSelect>
                    ) : (
                      <p>No characteristic in this career&apos;s scheme can take a Free Advance.</p>
                    )
                  ) : undefined
                }
              />
            </fieldset>

            {draft.unresolvedGroupCount > 0 ? (
              <p className="mt-3 text-[length:var(--fs-small)] text-ink-muted">
                You can save with choices still open.
              </p>
            ) : null}
    </>
  );

  return (
    <FadeIn>
      <section aria-label="NPC Maker" className="lg:-mx-[4%]">
        {dialog}
        <h1 ref={headingRef} tabIndex={-1} className="sr-only">
          {name || 'NPC Maker'}
        </h1>

        {/* The one top bar, the same on the character page. */}
        <BuilderBar
          back={<BackButton label="Back to NPCs" onBack={() => navigate('/npcs')} />}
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
                  name={saved.name || 'Unnamed NPC'}
                  formats={NPC_EXPORT_FORMATS}
                  urlFor={characterExportUrl(saved.id)}
                  hasSpells={(previewData.spells?.length ?? 0) > 0}
                />
              ) : null}
              {(
                <Tooltip text={locked ? 'Save the new name' : 'Save this NPC to your account'}>
                  <button
                    type="button"
                    onClick={() => save.mutate()}
                    disabled={save.isPending || draftIsEmpty || booksQuery.isPending || writing}
                    className="btn btn-primary"
                  >
                    Save
                  </button>
                </Tooltip>
              )}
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
            rehydrateNext.current = true;
            void loadQuery.refetch();
          }}
        />
        {save.error instanceof ConflictError ? null : <InlineError error={save.error} action="save" />}
        <InlineError error={generate.error} action="roll" />

        <div className={shown ? 'grid grid-cols-1 gap-6 lg:grid-cols-2' : ''}>
          <div>
            <BuilderTabs
              label="NPC"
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
                      allowNaturalWeapons
                    />
                  ),
                },
              ]}
            />
          </div>

          <PreviewPane id={previewId} shown={shown} onClose={() => setShown(false)}>
            <div>
              <h2 id={previewHeadingId} className="mb-2 text-[length:var(--fs-h2)] [font-variant-caps:all-small-caps] text-blood">
                Live preview
              </h2>
              <LocalLoader busy={generate.isPending}>
                <StatBlock data={previewData} />
              </LocalLoader>
            </div>
          </PreviewPane>
        </div>
      </section>
    </FadeIn>
  );
}

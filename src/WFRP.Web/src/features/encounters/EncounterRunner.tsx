import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiError, ConflictError } from '../../lib/api-client';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton } from '../shared/BuilderBar';
import { ConflictBanner } from '../shared/ConflictBanner';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { AddCombatantsDialog } from './AddCombatantsDialog';
import { CombatantPanel } from './CombatantPanel';
import { CriticalOffer } from './CriticalOffer';
import { EndCombatDialog } from './EndCombatDialog';
import { EncounterLog } from './EncounterLog';
import { InitiativeDialog } from './InitiativeDialog';
import { InitiativeList } from './InitiativeList';
import { appendLog, dropCombatant, nextTurn, patchCombatant } from './encounterOps';
import { AttackDialog } from './AttackDialog';
import { FortuneControl } from './FortuneControl';
import { RollDiceDialog } from './RollDiceDialog';
import type { ApplyDamageRequest } from './RawDamageForm';
import { RawDamageDialog } from './RawDamageDialog';
import { SkillTestDialog } from './SkillTestDialog';
import { canRetarget, describeRoll, failed, sendRoll, type FortuneOffer, type RollChoice, type RolledOutcome, type SkillPick, type WeaponPick } from './rolls';
import type { Combatant, DamageResult, EncounterResponse, HitLocationRow } from './schemas';
import { useEncounter, useEncounterWriter } from './useEncounter';
import { InlineError } from '../shared/InlineError';
import { RandomNameButton } from '../shared/RandomNameButton';
import { Tooltip } from '../shared/Tooltip';

const TABLET = '(min-width: 48rem)';

/** Below tablet the initiative list becomes a Combatant select above the panel. Falls back to wide where matchMedia is absent. */
export function useIsTablet() {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(TABLET) : null;
  const [wide, setWide] = useState(query ? query.matches : true);
  useEffect(() => {
    if (!query) return;
    const onChange = () => setWide(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [query]);
  return wide;
}

const isTypingTarget = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

export function EncounterRunner() {
  const { id } = useParams<{ id: string }>();
  const query = useEncounter(id);
  const headingRef = usePageHeading<HTMLHeadingElement>(query.data?.name ?? 'Encounter');

  return (
    <RulesQueryBoundary query={query} title="Encounter">
      {(data) => <Runner encounter={data} headingRef={headingRef} />}
    </RulesQueryBoundary>
  );
}

/** One option per distinct location, in table order; armour as served (AD-13). */
function distinctLocations(rows: HitLocationRow[]) {
  return rows.filter((r, i) => rows.findIndex((x) => x.location === r.location) === i);
}

const headingInRow = 'm-0 border-b-0 pb-0 text-left';

/** Edit mode's title: the h1 holds the name input, styled as the heading. Enter or blur saves, Esc restores. */
function EncounterNameHeading({
  name,
  headingRef,
  onRename,
}: {
  name: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onRename: (name: string) => void;
}) {
  const [length, setLength] = useState(name.length);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <RandomNameButton
        tableCode="WFRPCore:encounter-locations"
        label="Roll a random encounter name"
        onName={(n) => {
          // Same path as typing: fill the input, then save like a blur would.
          input.current!.value = n;
          setLength(n.length);
          if (n !== name) onRename(n);
        }}
      />
      <h1 ref={headingRef} tabIndex={-1} className={headingInRow}>
        <input
          ref={input}
          aria-label="Encounter name"
          defaultValue={name}
          style={{ '--name-ch': Math.max(length, 8) } as React.CSSProperties}
          className="heading-input"
          onChange={(e) => setLength(e.currentTarget.value.length)}
          onBlur={(e) => {
            const next = e.currentTarget.value.trim();
            if (next && next !== name) onRename(next);
            else if (!next) {
              e.currentTarget.value = name;
              setLength(name.length);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            else if (e.key === 'Escape') {
              e.currentTarget.value = name;
              setLength(name.length);
              e.currentTarget.blur();
            }
          }}
        />
      </h1>
    </>
  );
}

function Runner({ encounter, headingRef: pageHeadingRef }: { encounter: EncounterResponse; headingRef: (heading: HTMLHeadingElement | null) => void }) {
  const navigate = useNavigate();
  const headingEl = useRef<HTMLHeadingElement | null>(null);
  const headingRef = (el: HTMLHeadingElement | null) => {
    headingEl.current = el;
    pageHeadingRef(el);
  };
  const writer = useEncounterWriter(encounter.id);
  const doc = encounter.document;
  const wide = useIsTablet();
  const [announcement, setAnnouncement] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [offer, setOffer] = useState<DamageResult | null>(null);
  // Each combatant's last roll choice, keyed by the roller's id: only seeds the next attack's target.
  const [lastChoices, setLastChoices] = useState<Record<string, RollChoice>>({});
  const [rollDialog, setRollDialog] = useState<
    { kind: 'skill'; attackerId: string; pick: SkillPick } | { kind: 'attack'; attackerId: string; pick: WeaponPick } | null
  >(null);
  // In-flight mark for a Fortune initiative request; lives here, as the panel pieces remount per viewed combatant.
  const [fortuneBusy, setFortuneBusy] = useState(false);

  const active = doc.combatants[doc.activeIndex];
  // Derived by id each render: a dropped selection falls back to the active combatant, a re-sort keeps it.
  const selected: Combatant | null = doc.combatants.find((c) => c.id === selectedId) ?? active ?? null;
  const resolutionOf = (c: Combatant) => encounter.resolutions[c.id];

  const announce = (text: string) => setAnnouncement(text);

  const editing = doc.mode === 'edit';
  const setup = doc.mode === 'run' && doc.phase === 'setup';
  const running = doc.mode === 'run' && doc.phase === 'combat';
  // Combatant ids the server named when entering Run was refused for want of a typed initiative.
  const [needInitiative, setNeedInitiative] = useState<string[] | null>(null);
  const startHelpId = useId();
  const named = doc.combatants.filter((c) => c.ref.type !== 'manual');
  const unset = named.filter((c) => c.initiative === null);
  const startBlocker = named.length === 0 ? 'Nobody has joined yet.' : null;
  const [askingStart, setAskingStart] = useState<Combatant[] | null>(null);
  const startedFromDialog = useRef(false);

  /** A writer call whose refusal is announced; resolves whether it landed. */
  const attempt = (p: Promise<unknown>) =>
    p.then(
      () => true,
      (e: unknown) => {
        announce(e instanceof Error ? e.message : 'That change could not be saved');
        return false;
      },
    );

  const switchMode = (mode: 'edit' | 'run') => {
    if (mode === doc.mode) return;
    void writer.setMode(mode).catch((e: unknown) => {
      if (e instanceof ApiError && e.code === 'initiative_required') setNeedInitiative(e.field?.split(',') ?? []);
      else announce(e instanceof Error ? e.message : 'That change could not be saved');
    });
  };

  /** Both damage paths (a roll dialog's Apply, the raw damage form). Never rejects: resolves null when applied, else the refusal. */
  const applyDamage = async (req: ApplyDamageRequest): Promise<string | null> => {
    try {
      const result = await writer.applyDamage(req);
      announce(result.working);
      setOffer(result.criticalOffered ? result : null);
      return null;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Damage could not be applied';
      announce(message);
      return message;
    }
  };

  /** A roll's text goes to the live region and the log. */
  const report = (text: string) => {
    announce(text);
    void writer.edit((d) => appendLog(d, text, 'rolled'));
  };

  const targetLabelOf = (choice: RollChoice) =>
    choice.kind === 'attack' ? doc.combatants.find((c) => c.id === choice.targetId)?.label : undefined;

  /** Sends the choice against the encounter as it is now; rethrows a refusal (the dialog shows it). */
  const roll = async (choice: RollChoice, logPrefix = ''): Promise<RolledOutcome> => {
    const outcome = await sendRoll(choice, encounter);
    setLastChoices((r) => ({ ...r, [choice.attackerId]: choice }));
    const label = doc.combatants.find((c) => c.id === choice.attackerId)?.label ?? '';
    const text = describeRoll(label, choice, outcome, targetLabelOf(choice));
    report(logPrefix ? `${label} ${logPrefix}${text}` : text);
    return { choice, outcome, text };
  };

  /** Fortune's re-roll: the same choice, sent fresh. A refusal rejects (the dialog shows it) and spends nothing. */
  const fortuneReroll = async (rolled: RolledOutcome): Promise<RolledOutcome> => {
    const again = await roll(rolled.choice, 're-rolls with Fortune: ');
    const attacker = doc.combatants.find((c) => c.id === rolled.choice.attackerId);
    if (attacker) spendFortune(attacker, 'Re-roll a failed test', false);
    return { ...again, rerolled: true };
  };

  const fortuneFor = (rolled: RolledOutcome): FortuneOffer | null => {
    const left = encounter.resolutions[rolled.choice.attackerId]?.characterState?.fortune;
    if (left === undefined || rolled.rerolled || !failed(rolled.outcome) || !canRetarget(rolled.choice, encounter)) return null;
    return { left: Number(left), onReroll: () => fortuneReroll(rolled) };
  };

  /** Applies a shown hit to the target it was rolled at. */
  const applyRolled = async (rolled: RolledOutcome): Promise<string | null> => {
    const hit = rolled.outcome.kind === 'attack' ? rolled.outcome.result.hitResult : null;
    if (!hit || rolled.choice.kind !== 'attack' || !rolled.choice.targetId) return 'There is no hit to apply.';
    return applyDamage({
      combatantId: rolled.choice.targetId,
      amount: hit.damageBeforeReduction,
      location: hit.location,
      unarmed: hit.unarmed,
      ignoreArmour: false,
    });
  };

  /** Other non-manual, resolved combatants, in turn order. */
  const targetsFor = (attackerId: string) =>
    doc.combatants
      .filter((c) => c.id !== attackerId && resolutionOf(c)?.status === 'resolved')
      .map((c) => ({ id: c.id, label: c.label, locations: resolutionOf(c)?.hitLocations ?? [] }));

  /** The attacker's previous target while still listed (a previous No target counts), else the first, else null. */
  const initialTargetFor = (attackerId: string) => {
    const previous = lastChoices[attackerId];
    const targets = targetsFor(attackerId);
    if (previous?.kind === 'attack' && (previous.targetId === null || targets.some((t) => t.id === previous.targetId))) return previous.targetId;
    return targets[0]?.id ?? null;
  };

  const characterIdOf = (c: Combatant) => (c.ref.type === 'character' ? c.ref.id : null);

  const spendFortune = (c: Combatant, reason: string, serverLogged: boolean) => {
    const cid = characterIdOf(c);
    if (!cid) return;
    void writer
      .writeCharacterState(cid, (s) => {
        s.fortune = Math.max(0, Number(s.fortune) - 1);
      })
      .then(() => (serverLogged ? undefined : writer.edit((d) => appendLog(d, `${c.label} spends a Fortune Point: ${reason}`, 'rolled'))))
      .catch(() => undefined); // surfaced through writer.error
    announce(`${c.label} spends a Fortune Point: ${reason}.`);
  };

  const restoreFortune = (c: Combatant) => {
    const cid = characterIdOf(c);
    if (!cid) return;
    void writer
      .writeCharacterState(cid, (s) => {
        s.fortune = s.fate;
      })
      .then(() => writer.edit((d) => appendLog(d, `${c.label} restores Fortune to their Fate Points`, 'rolled')))
      .catch(() => undefined); // surfaced through writer.error
    announce(`${c.label} restores Fortune.`);
  };

  const burnFate = (c: Combatant) => {
    const cid = characterIdOf(c);
    if (!cid) return;
    void writer
      .writeCharacterState(cid, (s) => {
        s.fate = Math.max(0, Number(s.fate) - 1);
        s.fortune = Math.min(Number(s.fortune), Number(s.fate));
      })
      .then(() => writer.edit((d) => appendLog(d, `${c.label} burns a Fate Point to cheat death`, 'rolled')))
      .catch(() => undefined); // surfaced through writer.error
    announce(`${c.label} burns a Fate Point to cheat death.`);
  };

  const acceptInsanity = (c: Combatant) => {
    const cid = characterIdOf(c);
    if (!cid) return;
    void writer
      .writeCharacterState(cid, (s) => {
        s.insanity = Number(s.insanity) + 1;
      })
      .then(() => writer.edit((d) => appendLog(d, `${c.label} gains 1 Insanity Point`, 'rolled')))
      .catch(() => undefined); // surfaced through writer.error
    announce(`${c.label} gains 1 Insanity Point.`);
  };

  /** The view follows the turn: drop the selection so it falls back to the new active combatant. */
  const advance = () => {
    setSelectedId(null);
    void writer.edit(nextTurn);
  };

  const lastKey = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const handlers = useRef({ next: () => {} });
  handlers.current = { next: running ? advance : () => {} };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const previous = lastKey.current;
      lastKey.current = { key: e.key, at: Date.now() };
      const focus = (selector: string) => document.querySelector<HTMLElement>(selector)?.focus();
      switch (e.key) {
        case 'n':
          // `g n` is the navigation shortcut; do not also advance the turn.
          if (previous.key === 'g' && Date.now() - previous.at < 1000) return;
          handlers.current.next();
          break;
        case 'r':
          (
            document.querySelector<HTMLElement>('[data-roll-area] [aria-label^="Attack with "]') ??
            document.querySelector<HTMLElement>('[data-roll-area] [aria-label^="Test "]')
          )?.focus();
          break;
        case 'd':
          document.querySelector<HTMLElement>('[data-damage-trigger]')?.click(); // opens the Roll damage dialog
          break;
        case 'w':
          // The pencil swaps in the input, which focuses itself; only the viewed combatant's is rendered.
          if (document.querySelector('input[data-wounds-input]')) focus('input[data-wounds-input]');
          else document.querySelector<HTMLElement>('[data-wounds-edit]')?.click();
          break;
        case '/':
          e.preventDefault();
          // The entry box mounts only while Add to log is pressed, and focuses itself.
          if (document.querySelector('[data-log-input]')) focus('[data-log-input]');
          else document.querySelector<HTMLElement>('[data-log-toggle]')?.click();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const offerTarget = offer ? doc.combatants.find((c) => c.id === offer.combatantId) : undefined;

  const selectedResolution = selected ? resolutionOf(selected) : undefined;
  const dialogAttacker = rollDialog ? doc.combatants.find((c) => c.id === rollDialog.attackerId) : undefined;

  // One stable position (under the turn-order bar) whether or not anyone has joined, so it never remounts and keeps focus after an add.
  const addPanel = (
    <AddCombatantsDialog
      heldCharacterIds={doc.combatants.flatMap((c) => (c.ref.type === 'character' ? [c.ref.id] : []))}
      onAdd={(items) =>
        writer.addCombatants(items).then(() => {
          const n = items.reduce((sum, i) => sum + i.count, 0);
          announce(n === 1 ? 'Added 1 combatant.' : `Added ${n} combatants.`);
        })
      }
    />
  );

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-3 pb-[var(--log-h)]">
      <div className="flex flex-wrap items-center gap-3">
        <BackButton label="Back to Encounters" onBack={() => navigate('/encounters')} />
        {editing ? (
          <EncounterNameHeading
            key={doc.name}
            name={doc.name}
            headingRef={headingRef}
            onRename={(name) => void writer.edit((d) => ({ ...d, name }))}
          />
        ) : (
          <h1 ref={headingRef} tabIndex={-1} className={headingInRow}>
            {doc.name}
          </h1>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Tooltip text="Set the encounter up: rename it, add and remove combatants">
            <button type="button" className="btn" aria-pressed={editing} onClick={() => switchMode('edit')}>
              Edit
            </button>
          </Tooltip>
          <Tooltip text="Run the fight: initiative, turns, rolls and damage">
            <button type="button" className="btn" aria-pressed={!editing} onClick={() => switchMode('run')}>
              Run
            </button>
          </Tooltip>
          <EndCombatDialog
            onConfirm={() =>
              writer.end().then(() => {
                // The rematch starts clean: no stale roll to apply, no critical to accept.
                setLastChoices({});
                setOffer(null);
                setSelectedId(null);
              })
            }
            fallbackFocus={() => document.querySelector<HTMLElement>('h1')}
            trigger={(open) => (
              <Tooltip text="End the combat and reset everyone">
                <button type="button" className="btn btn-danger" disabled={!running} onClick={open}>
                  End combat
                </button>
              </Tooltip>
            )}
          />
        </div>
      </div>
      {doc.mode === 'run' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0">
            {setup
              ? 'Setting initiative before round 1.'
              : `Round ${doc.round}${active ? ` · Active turn: ${active.label}` : ' · Nobody has joined yet'}`}
          </p>
          <Tooltip text="Next turn (n)">
            <button type="button" className="btn" disabled={!running || doc.combatants.length === 0} onClick={advance}>
              Next turn
            </button>
          </Tooltip>
          {setup ? (
            <>
              <Tooltip text="Lock in the order and begin round 1">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={startBlocker !== null}
                  aria-describedby={startBlocker ? startHelpId : undefined}
                  onClick={() => {
                    if (unset.length > 0) setAskingStart(unset);
                    else {
                      setSelectedId(null);
                      void attempt(writer.start());
                    }
                  }}
                >
                  Start round 1
                </button>
              </Tooltip>
              {startBlocker ? (
                <p id={startHelpId} className="m-0">
                  {startBlocker}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      <div role="status" aria-live="polite" aria-atomic="true" data-testid="live-region" className="sr-only">
        {announcement}
      </div>
      {announcement ? (
        <p className="border border-ink bg-parchment-light p-2" data-testid="working">
          <strong>Latest: </strong>
          {announcement}
        </p>
      ) : null}
      <ConflictBanner error={writer.error} onReload={() => void writer.reload()} />
      {/* initiative_required is answered by the dialog, not shown as a failure. */}
      {writer.error &&
      !(writer.error instanceof ConflictError) &&
      !(writer.error instanceof ApiError && writer.error.code === 'initiative_required') ? (
        <InlineError error={writer.error} action="save that change" />
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(12rem,16rem)_1fr]">
        <div className="flex flex-col items-start gap-2.5 md:sticky md:top-[var(--site-header-h)] md:self-start">
          <div className="w-full">
            <InitiativeList
              combatants={doc.combatants}
              mode={doc.mode}
              activeId={doc.phase === 'combat' ? (active?.id ?? null) : null}
              selectedId={selected?.id ?? null}
              narrow={!wide}
              onSelect={setSelectedId}
              onInitiative={(id, v) => attempt(writer.setInitiative(id, v))}
              onAddManual={(l, i) => attempt(writer.addManual(l, i))}
              onRemove={(id) => void writer.edit((d) => dropCombatant(d, id))}
            />
          </div>
          {editing ? addPanel : null}
        </div>
        {selected ? (
          <CombatantPanel
            combatant={selected}
            resolution={resolutionOf(selected)}
            mode={doc.mode}
            isActive={doc.phase === 'combat' && active?.id === selected.id}
            showInitiative={!wide}
            onChange={(patch) => void writer.edit((d) => patchCombatant(d, selected.id, patch))}
            onInitiative={(value) => attempt(writer.setInitiative(selected.id, value))}
            onSkillClick={running ? (pick) => setRollDialog({ kind: 'skill', attackerId: selected.id, pick }) : undefined}
            onWeaponClick={running ? (pick) => setRollDialog({ kind: 'attack', attackerId: selected.id, pick }) : undefined}
            onUnarmedClick={
              running
                ? () => setRollDialog({ kind: 'attack', attackerId: selected.id, pick: { weaponSlug: null, name: 'Unarmed', melee: true } })
                : undefined
            }
            headerTools={
              running && selected.ref.type !== 'manual' ? (
                <RollDiceDialog
                  key={`other-${selected.id}`}
                  rollRef={selectedResolution?.rollRef ?? null}
                  label={selected.label}
                  onResult={report}
                />
              ) : undefined
            }
            damageTool={
              running && selected.ref.type !== 'manual' && selectedResolution?.status === 'resolved' ? (
                <RawDamageDialog
                  key={`raw-${selected.id}`}
                  combatant={selected}
                  locations={distinctLocations(selectedResolution.hitLocationTable ?? [])}
                  toughnessBonus={selectedResolution.toughnessBonus ?? null}
                  onApply={applyDamage}
                />
              ) : undefined
            }
          >
            {running && selected.ref.type !== 'manual' ? (
              <>
                {selectedResolution?.characterState ? (
                  <FortuneControl
                    key={`fortune-${selected.id}`}
                    label={selected.label}
                    state={selectedResolution.characterState}
                    busy={fortuneBusy}
                    onSpend={(reason, extraRoll) => {
                      // A refused initiative roll must not cost the point.
                      if (extraRoll) {
                        setFortuneBusy(true);
                        void attempt(writer.fortuneInitiative(selected.id))
                          .then((ok) => ok && spendFortune(selected, reason, true))
                          .finally(() => setFortuneBusy(false));
                      } else spendFortune(selected, reason, false);
                    }}
                    onRestore={() => restoreFortune(selected)}
                    onBurnFate={() => burnFate(selected)}
                  />
                ) : null}
              </>
            ) : null}
            {offer && offerTarget ? (
              <CriticalOffer
                result={offer}
                label={offerTarget.label}
                isCharacter={offerTarget.ref.type === 'character'}
                announce={announce}
                onAcceptInsanity={() => acceptInsanity(offerTarget)}
                onClearCritical={() => {
                  void writer.edit((d) => patchCombatant(d, offerTarget.id, { criticalValue: 0 }));
                  setOffer(null);
                }}
              />
            ) : null}
          </CombatantPanel>
        ) : doc.combatants.length === 0 ? (
          <p className="m-0 flex items-center justify-center text-center">Select Add Combatants to add to the encounter</p>
        ) : null}
      </div>

      {rollDialog && dialogAttacker ? (
        rollDialog.kind === 'skill' ? (
          <SkillTestDialog
            label={dialogAttacker.label}
            skill={rollDialog.pick}
            onRoll={(difficulty) =>
              roll({
                kind: 'skill',
                attackerId: dialogAttacker.id,
                skillSlug: rollDialog.pick.skillSlug,
                specialisation: rollDialog.pick.specialisation,
                difficulty,
              })
            }
            fortuneFor={fortuneFor}
            onClose={() => setRollDialog(null)}
          />
        ) : (
          <AttackDialog
            label={dialogAttacker.label}
            weapon={rollDialog.pick}
            targets={targetsFor(dialogAttacker.id)}
            initialTargetId={initialTargetFor(dialogAttacker.id)}
            onRoll={(options) => roll({ kind: 'attack', attackerId: dialogAttacker.id, weaponSlug: rollDialog.pick.weaponSlug, ...options })}
            onApply={applyRolled}
            fortuneFor={fortuneFor}
            onClose={() => setRollDialog(null)}
          />
        )
      ) : null}
      {needInitiative ? (
        <InitiativeDialog
          combatants={doc.combatants.filter((c) => needInitiative.includes(c.id))}
          onSubmit={(values) => writer.setMode('run', values)}
          onClose={() => setNeedInitiative(null)}
        />
      ) : null}
      {askingStart ? (
        <InitiativeDialog
          combatants={askingStart}
          submitLabel="Set and start"
          submitTooltip="Save these initiatives and begin round 1"
          cancelTooltip="Close this dialog without starting"
          onSubmit={async (values) => {
            for (const [id, v] of Object.entries(values)) await writer.setInitiative(id, v);
            await writer.start();
            setSelectedId(null);
            startedFromDialog.current = true;
          }}
          onClose={() => {
            setAskingStart(null);
            // The dialog's opener (Start round 1) is gone; the dialog's own focus restore has run, so land on the page heading.
            if (startedFromDialog.current) headingEl.current?.focus();
            startedFromDialog.current = false;
          }}
        />
      ) : null}
      <EncounterLog log={doc.log} onAdd={(text) => void writer.edit((d) => appendLog(d, text, 'manual'))} />
    </section>
  );
}

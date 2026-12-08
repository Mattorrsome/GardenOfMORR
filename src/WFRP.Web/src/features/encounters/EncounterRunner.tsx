import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiError, ConflictError } from '../../lib/api-client';
import { usePageHeading } from '../../lib/usePageHeading';
import { BackButton } from '../shared/BuilderBar';
import { ConflictBanner } from '../shared/ConflictBanner';
import { RulesQueryBoundary } from '../shared/RulesQueryBoundary';
import { AddCombatantPanel } from './AddCombatantPanel';
import { CombatantPanel } from './CombatantPanel';
import { CriticalOffer } from './CriticalOffer';
import { EncounterLog } from './EncounterLog';
import { InitiativeDialog } from './InitiativeDialog';
import { InitiativeList } from './InitiativeList';
import { appendLog, dropCombatant, nextTurn, patchCombatant } from './encounterOps';
import { RollPanel, type ApplyDamageRequest } from './RollPanel';
import type { Combatant, DamageResult, EncounterResponse } from './schemas';
import { useEncounter, useEncounterWriter } from './useEncounter';
import { InlineError } from '../shared/InlineError';
import { Tooltip } from '../shared/Tooltip';
import { NoMatchStatus } from '../shared/RulesListPage';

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

function Runner({ encounter, headingRef }: { encounter: EncounterResponse; headingRef: React.Ref<HTMLHeadingElement> }) {
  const navigate = useNavigate();
  const writer = useEncounterWriter(encounter.id);
  const doc = encounter.document;
  const wide = useIsTablet();
  const [announcement, setAnnouncement] = useState('');
  // Decided once per visit so adding the first combatant doesn't move (and remount) the panel.
  const [addFirst] = useState(encounter.document.combatants.length === 0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [offer, setOffer] = useState<DamageResult | null>(null);
  const [amount, setAmount] = useState('');
  const [location, setLocation] = useState('');
  const [ignoreArmour, setIgnoreArmour] = useState(false);
  const [formWarning, setFormWarning] = useState<string | null>(null);
  const locationRef = useRef<HTMLSelectElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const active = doc.combatants[doc.activeIndex];
  // Derived by id each render: a dropped selection falls back to the active combatant, a re-sort keeps it.
  const selected: Combatant | null = doc.combatants.find((c) => c.id === selectedId) ?? active ?? null;
  const resolutionOf = (c: Combatant) => encounter.resolutions[c.id];

  // Locations belong to the selected combatant, so a new selection starts from "Pick a location…".
  const [locationFor, setLocationFor] = useState(selected?.id);
  if (locationFor !== selected?.id) {
    setLocationFor(selected?.id);
    setLocation('');
    setFormWarning(null);
  }

  const announce = (text: string) => setAnnouncement(text);

  const editing = doc.mode === 'edit';
  const setup = doc.mode === 'run' && doc.phase === 'setup';
  const running = doc.mode === 'run' && doc.phase === 'combat';
  // Combatant ids the server named when entering Run was refused for want of a typed initiative.
  const [needInitiative, setNeedInitiative] = useState<string[] | null>(null);
  const startHelpId = useId();
  const named = doc.combatants.filter((c) => c.ref.type !== 'manual');
  const unset = named.filter((c) => c.initiative === null);
  const startBlocker =
    named.length === 0
      ? 'Nobody has joined yet.'
      : unset.length > 0
        ? `Initiative still needed for ${unset.map((c) => c.label).join(', ')}.`
        : null;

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

  const applyDamage = async (req: ApplyDamageRequest & { ignoreArmour?: boolean }) => {
    try {
      const result = await writer.applyDamage({
        combatantId: req.combatantId,
        amount: req.amount,
        location: req.location,
        ignoreArmour: req.ignoreArmour ?? false,
        unarmed: req.unarmed,
      });
      announce(result.working);
      setFormWarning(null);
      setOffer(result.criticalOffered ? result : null);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Damage could not be applied';
      announce(message);
      setFormWarning(message);
    }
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
          focus('[data-roll-primary]');
          break;
        case 'd':
          focus('[data-damage-amount]');
          break;
        case 'w':
          focus('input[data-wounds-input]'); // only the viewed combatant's is rendered
          break;
        case '/':
          e.preventDefault();
          focus('[data-log-input]');
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const offerTarget = offer ? doc.combatants.find((c) => c.id === offer.combatantId) : undefined;

  // An encounter that starts empty needs combatants before anything else, so the panel leads; otherwise it trails the play areas.
  const addPanel = (
    <AddCombatantPanel
      onAdd={(body) => void writer.addCombatant(body).catch((e: unknown) => announce(e instanceof Error ? e.message : 'Could not add'))}
    />
  );

  return (
    <section className="mx-auto max-w-5xl">
      <BackButton label="Back to Encounters" onBack={() => navigate('/encounters')} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 ref={headingRef} tabIndex={-1}>
          {doc.name}
        </h1>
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
        <p className="m-0">
          {setup
            ? 'Setting initiative before round 1.'
            : `Round ${doc.round}.${active ? ` Active turn: ${active.label}.` : ' Nobody has joined yet.'}`}
        </p>
      </div>
      {doc.mode === 'run' ? (
        <div className="flex flex-wrap items-center gap-2">
          <Tooltip text="Move to the next combatant in the turn order">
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
                    setSelectedId(null);
                    void attempt(writer.start());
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
      ) : (
        <label className="inline-flex items-center gap-1">
          <span>Encounter name</span>
          <input
            defaultValue={doc.name}
            key={doc.name}
            className="control-h w-64 border border-ink bg-parchment-light px-1"
            onBlur={(e) => {
              const name = e.currentTarget.value.trim();
              if (name && name !== doc.name) void writer.edit((d) => ({ ...d, name }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
      )}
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
      <p className="text-[length:var(--fs-small)]">
        {running ? 'Keys: n next turn, r roll, d damage, w edit wounds, / log entry.' : 'Keys: w edit wounds, / log entry.'}
      </p>
      {editing && addFirst ? addPanel : null}

      <div className="grid gap-3 md:grid-cols-[minmax(12rem,16rem)_1fr]">
        <InitiativeList
          combatants={doc.combatants}
          mode={doc.mode}
          activeId={doc.phase === 'combat' ? (active?.id ?? null) : null}
          selectedId={selected?.id ?? null}
          narrow={!wide}
          onSelect={setSelectedId}
          onInitiative={(id, v) => attempt(writer.setInitiative(id, v))}
          onAddManual={(l, i) => attempt(writer.addManual(l, i))}
        />
        {selected ? (
          <CombatantPanel
            combatant={selected}
            resolution={resolutionOf(selected)}
            mode={doc.mode}
            isActive={doc.phase === 'combat' && active?.id === selected.id}
            showInitiative={!wide}
            onChange={(patch) => void writer.edit((d) => patchCombatant(d, selected.id, patch))}
            onInitiative={(value) => attempt(writer.setInitiative(selected.id, value))}
            onDrop={() => void writer.edit((d) => dropCombatant(d, selected.id))}
          >
            {running && selected.ref.type !== 'manual' ? (
              <>
                <RollPanel
                  subject={selected}
                  resolution={resolutionOf(selected)}
                  others={doc.combatants
                    .filter((c) => c.id !== selected.id && c.ref.type !== 'manual')
                    .map((c) => ({ combatant: c, resolution: resolutionOf(c) }))}
                  announce={announce}
                  onApplyDamage={(r) => void applyDamage(r)}
                  onSpendFortune={(reason, serverLogged) => spendFortune(selected, reason, serverLogged)}
                  onRestoreFortune={() => restoreFortune(selected)}
                  onFortuneInitiative={() => attempt(writer.fortuneInitiative(selected.id))}
                />
                <form
                  aria-label={`Apply damage to ${selected.label}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!/^\d+$/.test(amount.trim())) {
                      setFormWarning('Enter raw damage as a whole number, 0 or more.');
                      amountRef.current?.focus();
                      return;
                    }
                    const raw = Number(amount);
                    if (!ignoreArmour && !location) {
                      setFormWarning('Pick a hit location, or tick Ignore armour.');
                      locationRef.current?.focus();
                      return;
                    }
                    void applyDamage({
                      combatantId: selected.id,
                      amount: raw,
                      location: ignoreArmour ? null : location,
                      unarmed: false,
                      ignoreArmour,
                    });
                    setAmount('');
                  }}
                >
                  <h2>Apply damage to {selected.label}</h2>
                  <label className="mr-3">
                    <span className="mr-1">Raw damage</span>
                    <input
                      data-damage-amount
                      ref={amountRef}
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setFormWarning(null);
                      }}
                      inputMode="numeric" className="control-h w-16 border border-ink bg-parchment-light px-1" />
                  </label>
                  <label className="mr-3">
                    <span className="mr-1">Hit location</span>
                    <select
                      ref={locationRef}
                      value={location}
                      disabled={ignoreArmour}
                      onChange={(e) => {
                        setLocation(e.target.value);
                        setFormWarning(null);
                      }}
                      className="control-h border border-ink bg-parchment-light"
                    >
                      <option value="">Pick a location…</option>
                      {(resolutionOf(selected)?.hitLocations ?? []).map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mr-3 inline-flex control-h items-center gap-1">
                    <input
                      type="checkbox"
                      checked={ignoreArmour}
                      onChange={(e) => {
                        setIgnoreArmour(e.target.checked);
                        setFormWarning(null);
                      }}
                    />{' '}
                    Ignore armour
                  </label>
                  <Tooltip text="Subtract this damage from the selected combatant's wounds">
                    <button type="submit" className="btn">
                      Apply damage
                    </button>
                  </Tooltip>
                  <div className="ml-auto min-h-[1lh]">
                    <NoMatchStatus text={formWarning} />
                  </div>
                </form>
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
        ) : null}
      </div>

      {editing && !addFirst ? addPanel : null}
      {needInitiative ? (
        <InitiativeDialog
          combatants={doc.combatants.filter((c) => needInitiative.includes(c.id))}
          onSubmit={(values) => writer.setMode('run', values)}
          onClose={() => setNeedInitiative(null)}
        />
      ) : null}
      <EncounterLog log={doc.log} onAdd={(text) => void writer.edit((d) => appendLog(d, text, 'manual'))} />
    </section>
  );
}

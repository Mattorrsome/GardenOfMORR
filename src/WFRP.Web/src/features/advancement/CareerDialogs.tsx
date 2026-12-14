import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { apiGet } from '../../lib/api-client';
import { InlineError } from '../shared/InlineError';
import { LocalLoader } from '../shared/LocalLoader';
import { Tooltip } from '../shared/Tooltip';
import { ActionButton, type BuyProps } from './ActionButton';
import { CREATION_CHOICES_OPEN, enteredMessage, finishedMessage, resetMessage } from './messages';
import { PickGroups, type PickGroup, type Picks } from './PickGroups';
import { careerOptionSchema, entryGroupSchema, type Advancement, type AdvancementActionResponse, type CareerOption } from './schemas';
import { useAdvancementAction, useAdvancementWriting } from './useAdvancement';

/** The career actions' props: the tab's buy props plus who to post for and who hears the result. */
export type CareerBuy = BuyProps & { characterId: string; onDone: (r: AdvancementActionResponse, message: string) => void };

type DialogProps = { advancement: Advancement; buy: CareerBuy };

/** A trigger plus a native modal dialog (as `BackButton`'s). The body mounts only while open, so each
 * opening starts clean; closing returns focus to the trigger. Each dialog owns its request, so a
 * refusal shows inside it and it stays open; success closes it and hands the result to `onDone`. */
function CareerDialog({ trigger, triggerTooltip, title, buy, blocked, children }: {
  trigger: string; triggerTooltip: string; title: string; buy: CareerBuy; blocked: string | null;
  children: (close: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const triggerId = useId();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  // The dialog's own post counts too: closed with Escape mid-request, it cannot be opened and sent again.
  const writing = useAdvancementWriting(buy.characterId);
  const close = () => dialog.current?.close();
  return (
    <>
      <ActionButton id={triggerId} variant="" label={trigger} tooltip={triggerTooltip} buy={{ blocked, pending: buy.pending || writing }}
        onRun={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}>
        {trigger}
      </ActionButton>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        // open:flex-col lets each body's list shrink to fit, so it scrolls instead of the dialog.
        className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-auto open:flex open:flex-col border-4 border-double border-woodcut bg-parchment p-5 text-left text-ink backdrop:bg-ink/50"
        onClose={() => {
          setOpen(false);
          document.getElementById(triggerId)?.focus();
        }}
      >
        <h3 id={titleId} className="mb-3">
          {title}
        </h3>
        {open ? children(close) : null}
      </dialog>
    </>
  );
}

/** The footer every career dialog shares: Cancel, then the confirm button (unusable while posting). */
function Footer({ close, confirm, confirmTooltip, pending, onConfirm, unusable = null, back }: {
  back?: ReactNode; close: () => void; confirm: string; confirmTooltip: string; pending: boolean; onConfirm: () => void; unusable?: string | null;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
      {back ? <div className="mr-auto">{back}</div> : null}
      <Tooltip text="Close without changing anything">
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
      </Tooltip>
      <ActionButton variant="btn-primary" label={confirm} tooltip={confirmTooltip} unusable={unusable} buy={{ blocked: null, pending }} onRun={onConfirm}>
        {confirm}
      </ActionButton>
    </div>
  );
}

const useDialogAction = (buy: CareerBuy, close: () => void) =>
  useAdvancementAction(buy.characterId, (r, message) => {
    close();
    buy.onDone(r, message);
  });

function FinishBody({ advancement, buy, close }: DialogProps & { close: () => void }) {
  const action = useDialogAction(buy, close);
  const [picks, setPicks] = useState<Picks>({});
  const { finish } = advancement;
  // Unsatisfied groups with a real choice: more than one open option, or an "any" text to type.
  const groups: PickGroup[] = [...advancement.skills, ...advancement.talents]
    .filter((g) => !g.satisfied)
    .map((g) => ({ key: g.key, needed: g.needed, options: g.options.filter((o) => o.status === 'open') }))
    .filter((g) => g.options.length > 1 || g.options.some((o) => o.needsSpec));
  return (
    <>
      <p className="mb-3">
        {finish.advances} advances, {finish.skills} skills, {finish.talents} talents{advancement.xp ? `: ${finish.xp} XP` : ''}
      </p>
      {groups.length > 0 ? <div className="min-h-0 overflow-y-auto"><PickGroups groups={groups} value={picks} onChange={setPicks} /></div> : null}
      <InlineError error={action.error} action="finish the career" />
      <Footer close={close} confirm="Finish career" confirmTooltip={`Buy everything ${advancement.careerName} still offers`} pending={action.pending}
        onConfirm={() => action.run('/career/finish', { picks }, finishedMessage(advancement.careerName))} />
    </>
  );
}

export function FinishDialog({ advancement, buy }: DialogProps) {
  return (
    <CareerDialog trigger="Finish career…" triggerTooltip={`Buy everything ${advancement.careerName} still offers`} title={`Finish ${advancement.careerName}`} buy={buy} blocked={buy.blocked ?? (advancement.completed ? 'Career already finished' : null)}>
      {(close) => <FinishBody advancement={advancement} buy={buy} close={close} />}
    </CareerDialog>
  );
}

const GROUP_HEADINGS: Record<CareerOption['group'], string> = {
  exit: 'Exits (100 XP)',
  basic: 'Other Basic careers (200 XP, needs GM approval)',
  creature: 'Creature careers',
};

function ChangeBody({ advancement, buy, close }: DialogProps & { close: () => void }) {
  const action = useDialogAction(buy, close);
  const searchId = useId();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<CareerOption | null>(null);
  const [picks, setPicks] = useState<Picks>({});
  const options = useQuery({
    queryKey: ['career-options', buy.characterId],
    queryFn: () => apiGet(`/api/characters/${buy.characterId}/career-options`, z.array(careerOptionSchema)),
    staleTime: 0,
  });
  const groups = useQuery({
    queryKey: ['career-entry-groups', buy.characterId, chosen?.slug],
    queryFn: () => apiGet(`/api/characters/${buy.characterId}/career-options/${chosen!.slug}/groups`, z.array(entryGroupSchema)),
    enabled: chosen !== null,
    staleTime: 0,
  });

  if (chosen) {
    return (
      <>
        <div className="min-h-0 overflow-y-auto">
        <p className="mb-2">
          {advancement.xp ? `Entering ${chosen.name} costs ${chosen.cost} XP.` : `Entering ${chosen.name}.`}
          {chosen.requiresGmApproval ? ' Needs GM approval.' : ''}
        </p>
        <p className="mb-2">Your {advancement.careerName} purchases become permanent.</p>
        {chosen.trappingsGained.length > 0 ? (
          <>
            <p className="[font-variant-caps:all-small-caps]">Trappings gained</p>
            <ul className="mb-3 list-disc pl-5">
              {chosen.trappingsGained.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </>
        ) : null}
        <InlineError error={groups.error} action="load the career's choices" />
        {groups.isPending ? <LocalLoader busy label="Loading…">{null}</LocalLoader> : null}
        {groups.data && groups.data.length > 0 ? <PickGroups groups={groups.data} value={picks} onChange={setPicks} /> : null}
        </div>
        <InlineError error={action.error} action="change career" />
        <Footer
          back={
            <Tooltip text="Back to the list of careers">
              <button type="button" className="btn" onClick={() => { setChosen(null); setPicks({}); action.reset(); }}>
                Back
              </button>
            </Tooltip>
          }
          close={close} confirm={`Enter ${chosen.name}`} confirmTooltip={`Leave ${advancement.careerName} and enter ${chosen.name}`}
            pending={action.pending} unusable={groups.isPending ? 'Loading the career’s choices' : null}
            onConfirm={() => action.run('/advance', { kind: 'careerEntry', targetCareerSlug: chosen.slug, picks }, enteredMessage(chosen.name))} />
      </>
    );
  }

  const q = search.trim().toLowerCase();
  const shown = (options.data ?? []).filter((o) => o.name.toLowerCase().includes(q));
  return (
    <>
      <div className="mb-3">
        <label htmlFor={searchId} className="mr-2 [font-variant-caps:all-small-caps]">
          Search careers
        </label>
        <input id={searchId} type="search" className="control-h" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <InlineError error={options.error} action="load the careers" />
      {options.isPending ? <LocalLoader busy label="Loading…">{null}</LocalLoader> : null}
      <div className="min-h-0 overflow-y-auto">
      {(['exit', 'basic', 'creature'] as const).map((group) => {
        const inGroup = shown.filter((o) => o.group === group);
        if (inGroup.length === 0) return null;
        return (
          <section key={group} className="mb-3">
            <h4 className="[font-variant-caps:all-small-caps]">{GROUP_HEADINGS[group]}</h4>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {inGroup.map((o) => (
                <li key={o.slug}>
                  <ActionButton look="choice" label={o.name} buy={{ blocked: null, pending: false }} unusable={o.refusal}
                    tooltip={`Choose ${o.name}${o.cost !== null && advancement.xp ? ` (${o.cost} XP)` : ''}`}
                    onRun={() => setChosen(o)}>
                    {o.name}
                  </ActionButton>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      </div>
      <div className="mt-4 flex justify-end">
        <Tooltip text="Close without changing anything">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
        </Tooltip>
      </div>
    </>
  );
}

export function ChangeDialog({ advancement, buy }: DialogProps) {
  return (
    <CareerDialog trigger="Change career…" triggerTooltip={`Leave ${advancement.careerName} for another career`} title="Change career" buy={buy} blocked={buy.blocked}>
      {(close) => <ChangeBody advancement={advancement} buy={buy} close={close} />}
    </CareerDialog>
  );
}

function ResetBody({ advancement, buy, close }: DialogProps & { close: () => void }) {
  const action = useDialogAction(buy, close);
  return (
    <>
      <p>Undo every {advancement.careerName} purchase and refund its XP?</p>
      <InlineError error={action.error} action="reset the career" />
      <Footer close={close} confirm="Reset career" confirmTooltip={`Undo every ${advancement.careerName} purchase`} pending={action.pending}
        onConfirm={() => action.run('/career/reset', {}, resetMessage(advancement.careerName))} />
    </>
  );
}

/** Reset is the way back, so open Creation choices never block it (Plan 2 decided 17). */
export function ResetDialog({ advancement, buy }: DialogProps) {
  const blocked = buy.blocked === CREATION_CHOICES_OPEN ? null : buy.blocked;
  return (
    <CareerDialog trigger="Reset career…" triggerTooltip={`Undo every ${advancement.careerName} purchase and refund its XP`} title={`Reset ${advancement.careerName}`} buy={buy} blocked={blocked}>
      {(close) => <ResetBody advancement={advancement} buy={buy} close={close} />}
    </CareerDialog>
  );
}

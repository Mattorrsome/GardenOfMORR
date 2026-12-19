import { Fragment, useId, useState, type ReactNode } from 'react';
import type { NpcChoiceGroup } from '../../lib/schemas';
import { raceLabel } from './npcDraftAdapter';
import { DiceIcon, PickIcon } from '../shared/icons';
import { Tooltip } from '../shared/Tooltip';
import { entryId } from '../stat-block/StatBlock';

export interface StepRowProps {
  number: number;
  label: string;
  /** The current resolved value, formatted for display (text, or markup such as
   * `CharacteristicsSummary`); "not rolled yet" reads as an empty value, never a fabricated placeholder. */
  value: ReactNode;
  /** `true` once the step carries a real value (`--ink-muted`, DESIGN.md step-row); `false` for
   * "not rolled yet" or "N unresolved" (`--blood`). */
  isResolved: boolean;
  /** Step 6 (racial skills & talents) has no dice control -- automatic, shown not rolled. */
  onRoll?: () => void;
  rollDisabled?: boolean;
  /** The dice stays focusable (`aria-disabled`, no-op) and its tooltip says why, e.g. a race that rolls nothing here. */
  rollDisabledReason?: string;
  stale?: { reason: string; onRestore?: () => void; restoreLabel?: string };
  /** Hand-pick controls (EXPERIENCE.md "Override") -- shown in a disclosure, closed by default. */
  picker?: ReactNode;
  /** Shown in the picker slot (left of the dice) when there is no `picker`. */
  note?: string;
  children?: ReactNode;
}

type MainCharacteristics = Record<'ws' | 'bs' | 's' | 't' | 'ag' | 'int' | 'wp' | 'fel', number | null>;

const MAIN_LABELS = [['ws', 'WS'], ['bs', 'BS'], ['s', 'S'], ['t', 'T'], ['ag', 'Ag'], ['int', 'Int'], ['wp', 'WP'], ['fel', 'Fel']] as const;

/** The Characteristics step's value: **WS** 33, **BS** 31, ... -- empty until rolled. */
export function CharacteristicsSummary({ c }: { c: MainCharacteristics }) {
  if (MAIN_LABELS.every(([k]) => c[k] === null)) return null;
  return MAIN_LABELS.map(([k, label], i) => (
    <Fragment key={k}>
      {i > 0 ? ', ' : ''}
      <span className="whitespace-nowrap">
        <b>{label}</b> {c[k] ?? '–'}
      </span>
    </Fragment>
  ));
}

/** Talent (or skill) names for a step value, comma-separated; each with server rule text shows it
 * as a tooltip on hover/focus (focusable so keyboard users get it too). */
export function RuleTextNames({
  kind,
  slugs,
  ruleTexts,
  name,
}: {
  kind: 'skill' | 'talent';
  slugs: string[];
  ruleTexts: Record<string, { name: string; description: string }>;
  name: (slug: string) => string;
}) {
  return slugs.map((slug, i) => {
    const description = ruleTexts[`${kind}:${slug}`]?.description;
    return (
      <Fragment key={`${slug}-${i}`}>
        {i > 0 ? ', ' : ''}
        {description ? (
          <Tooltip text={description}>
            <span tabIndex={0} className="underline decoration-dotted underline-offset-[0.15em]">
              {name(slug)}
            </span>
          </Tooltip>
        ) : (
          name(slug)
        )}
      </Fragment>
    );
  });
}

/** Racial row body: "Skills: …" / "Talents: …" lines; an empty list omits its line. */
export function RacialLists({
  skills,
  talents,
  ruleTexts,
  titleCase,
}: {
  skills: string[];
  talents: string[];
  ruleTexts: Record<string, { name: string; description: string }>;
  titleCase: (slug: string) => string;
}) {
  const lines = [
    ["Skills", "skill", skills],
    ["Talents", "talent", talents],
  ] as const;
  return lines.map(([label, kind, slugs]) =>
    slugs.length ? (
      <p key={kind} className="text-[length:var(--fs-small)]">
        {label}: <RuleTextNames kind={kind} slugs={slugs} ruleTexts={ruleTexts} name={(slug) => ruleTexts[`${kind}:${slug}`]?.name ?? titleCase(slug)} />
      </p>
    ) : null,
  );
}

/** Value and dice tooltip for the random-talents row of a race that rolls none (server's `randomTalentCount` is 0). */
export function noRandomTalentsText(race: string): string {
  const name = raceLabel(race);
  return `None — ${name.endsWith('Elf') ? `${name.slice(0, -1)}ves` : `${name}s`} roll no random talents`;
}

/** One row of the NPC Maker's step stack (DESIGN.md § step-row): number/label/value/dice-glyph,
 * the stale banner, and a slot for a nested choice-group picker. Shared by all nine steps. */
export function StepRow({ number, label, value, isResolved, onRoll, rollDisabled, rollDisabledReason, stale, picker, note, children }: StepRowProps) {
  const [picking, setPicking] = useState(false);
  const panelId = useId();

  return (
    <div className="border-b border-parchment-shade px-2 py-2 odd:bg-parchment even:bg-parchment-mid">
      <div className="grid grid-cols-[20px_1fr_auto_auto] items-center sm:grid-cols-[20px_1fr_auto_auto_56px] gap-2 text-[length:var(--fs-ui)]">
        <span className="text-[length:var(--fs-micro)] text-ink-faint" aria-hidden="true">
          {number}
        </span>
        <span className="[font-variant-caps:all-small-caps]">{label}</span>
        <span className={`order-last col-[2/-1] sm:order-none sm:col-auto ${isResolved ? "text-ink" : "text-blood"}`}>{value}</span>
        {picker ? (
          <Tooltip text={`Pick ${label}`} announce={false}>
            <button
              type="button"
              onClick={() => setPicking((open) => !open)}
              aria-expanded={picking}
              aria-controls={panelId}
              aria-label={`Pick ${label}`}
              className="icon-button"
            >
              <PickIcon />
            </button>
          </Tooltip>
        ) : (
          <span className="text-ink-muted">{note}</span>
        )}
        {onRoll ? (
          <Tooltip text={rollDisabledReason ?? `Randomise ${label}`} announce={!!rollDisabledReason}>
            <button
              type="button"
              onClick={rollDisabledReason ? undefined : onRoll}
              disabled={rollDisabled}
              aria-disabled={rollDisabledReason ? true : undefined}
              aria-label={`Randomise ${label}`}
              className="icon-button"
            >
              <DiceIcon />
            </button>
          </Tooltip>
        ) : (
          <span className="text-center text-ink-faint" aria-hidden="true">
            —
          </span>
        )}
      </div>

      {stale ? (
        <p className="mt-1 text-[length:var(--fs-small)] text-blood">
          {stale.reason}{' '}
          {stale.onRestore ? (
            <Tooltip text="Bring back the roll this step had before">
              <button type="button" onClick={stale.onRestore} className="btn btn-sm">
                {stale.restoreLabel ?? 'Restore roll'}
              </button>
            </Tooltip>
          ) : null}
        </p>
      ) : null}

      {/* Panel always present so aria-controls never points at a missing id (Disclosure.tsx idiom). */}
      {picker ? (
        <div id={panelId} hidden={!picking} className="mt-2 border-l-2 border-terracotta bg-parchment-light px-2 py-2 text-[length:var(--fs-small)]">
          {picking ? picker : null}
        </div>
      ) : null}

      {children}
    </div>
  );
}

const KIND_HEADINGS: [NpcChoiceGroup['kind'], string][] = [
  ['skill', 'Skills'],
  ['talent', 'Talents'],
  ['trapping', 'Trappings'],
];

/** A fixed grant: exactly one option. The server resolves single-option groups (ChoiceGroup.cs), "(any one)" included. */
const isFixed = (g: NpcChoiceGroup) => g.options.length === 1;

const GRANT_CARET_TOUCH =
  'relative pointer-coarse:after:absolute pointer-coarse:after:left-1/2 pointer-coarse:after:top-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2';

/** One option: the radio that picks it, then -- when the server sent its rule text -- a caret
 * toggling that text (the bestiary's disclosure idiom; the name itself must stay the radio). */
function ChoiceOption({
  option,
  checked = false,
  description,
  onPick,
  fixed = false,
  before,
  after,
}: {
  /** Leading "or" / trailing comma live inside the one unit, so lines wrap between units (the pill's own text may wrap inside it). */
  before?: ReactNode;
  after?: ReactNode;
  option: NpcChoiceGroup['options'][number];
  checked?: boolean;
  description: string | undefined;
  onPick?: () => void;
  /** A fixed grant: plain text, no radio -- only its rule-text disclosure remains. */
  fixed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const radio = fixed ? (
    <span>{option.label}</span>
  ) : (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onPick}
      className="pill"
    >
      {option.label}
    </button>
  );
  return (
    <>
      <span data-unit className="inline-flex max-w-full items-center">
        {before}
        {description ? (
          <Tooltip text={`About ${option.label}`} announce={false}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={`About ${option.label}`}
              data-state={open ? 'open' : 'closed'}
              onClick={() => setOpen((o) => !o)}
              // Grant names are plain text: the box is just the caret wide so the comma hugs it (WCAG 2.5.8
              // spacing exception); on touch an invisible 44px pseudo-element widens the tap without moving
              // anything. A pill's caret keeps its 24px box, pulled back so "or" still hugs.
              className={`inline-flex min-h-6 items-center justify-start ${fixed ? `pl-0.5 pr-0 ${GRANT_CARET_TOUCH}` : 'ml-0.5 -mr-1 min-w-6 pr-0.5'}`}
            >
              <span aria-hidden="true" className="caret" />
            </button>
          </Tooltip>
        ) : null}
        {fixed ? radio : <Tooltip text={description ?? `Choose ${option.label}`} announce={description !== undefined}>{radio}</Tooltip>}
        {after}
      </span>
      {description ? (
        <>
          <span
            id={panelId}
            hidden={!open}
            className="mb-1 block border-l-2 border-parchment-shade bg-parchment-mid px-2 py-1 text-[0.75rem] leading-[var(--lh-body)] text-ink"
          >
            {description}
          </span>
        </>
      ) : null}
    </>
  );
}

/** The career-choices step's nested picker (mockup `.groups`/`.pick`/`.chosen`), headed by kind.
 * Each group is a radio group over its alternatives -- one real `<button role="radio">` per
 * option, never a bare clickable `<span>`, so it is reachable and operable without a mouse. */
export function ChoiceGroupPicker({
  groups,
  ruleTexts,
  onPick,
}: {
  groups: NpcChoiceGroup[];
  /** The server's rule text keyed `skill:{slug}`/`talent:{slug}` (AD-13); trappings have none. */
  ruleTexts: Record<string, { name: string; description: string }>;
  onPick: (kind: NpcChoiceGroup['kind'], groupIndex: number, slug: string) => void;
}) {
  if (groups.length === 0) {
    return null;
  }

  return (
    <div className="mt-2 border-l-2 border-blood bg-parchment-light px-2 py-2 text-[length:var(--fs-small)]">
      {KIND_HEADINGS.map(([kind, heading]) => {
        const ofKind = groups.filter((g) => g.kind === kind);
        if (ofKind.length === 0) return null;
        const fixed = ofKind.filter(isFixed);
        return (
          <div key={kind} className="mb-2 last:mb-0">
            <h3 className="text-[length:var(--fs-ui)] [font-variant-caps:all-small-caps] text-blood">{heading}</h3>
            {fixed.length ? (
              <p className="my-1">
                {fixed.map((group, i) => (
                  <Fragment key={`${group.kind}:${group.groupIndex}`}>
                    {i > 0 ? ' ' : ''}
                    <ChoiceOption
                      after={i < fixed.length - 1 ? ',' : undefined}
                      option={group.options[0]}
                      fixed
                      description={ruleTexts[`${group.kind}:${group.options[0].slug}`]?.description || undefined}
                    />
                  </Fragment>
                ))}
              </p>
            ) : null}
            {ofKind.filter((g) => !isFixed(g)).map((group) => (
              <div
                key={`${group.kind}:${group.groupIndex}`}
                role="radiogroup"
                aria-label={`${group.kind} choice group ${group.groupIndex + 1}`}
                className="my-1"
              >
                <span className="mr-1 text-ink-muted">Pick one:</span>
                {group.options.map((option, i) => (
                  <ChoiceOption
                    key={entryId(option)}
                    before={i > 0 ? <span className="mx-2 italic text-ink-muted">or</span> : undefined}
                    option={option}
                    checked={group.chosenSlug === entryId(option)}
                    description={ruleTexts[`${group.kind}:${option.slug}`]?.description || undefined}
                    onPick={() => onPick(group.kind, group.groupIndex, entryId(option))}
                  />
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

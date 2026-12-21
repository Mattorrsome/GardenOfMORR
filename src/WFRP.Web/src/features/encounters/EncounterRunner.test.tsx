import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { EncounterRunner } from './EncounterRunner';
import type { Combatant, EncounterDocument, EncounterResponse } from './schemas';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
});

const characteristics = {
  ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30, a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0,
};

const banditBlock = {
  slug: 'bandit', name: 'Bandit', kind: 'NPC', description: null, faction: null, race: null, career: null,
  slaughterMarginPrinted: null, hitLocationTableCode: 'OWB:AP-1', book: 'WFRPCore', characteristics,
  skills: [{
    groupIndex: 0, slug: 'perception', name: 'Perception', specialisation: null, characteristic: 'Int',
    mastery: 0, effectiveValue: 30, description: 'Notice things.', bonus: 0,
  }],
  talents: [],
  weapons: [{
    groupIndex: 0, slug: 'hand-weapon', name: 'Hand Weapon', class: 'Melee', damageFormula: 'SB', damage: null,
    specialRule: null, range: null, reload: null, twoHanded: false, quantity: null, note: null, qualities: [],
    displayName: 'Hand Weapon',
  }],
  armour: [], trappings: [], specialRules: [], lores: [], spells: [],
};

function combatant(id: string, label: string, current: number, max = 12, ref: Combatant['ref'] = { type: 'statblock', slug: 'bandit' }, initiative: number | null = 10): Combatant {
  return { id, label, baseName: ref.type === 'manual' ? null : label, ref, wounds: { current, max }, conditions: [], criticalValue: 0, notes: '', initiative };
}

const manualEntry = { ...combatant('m1', 'Reinforcements', 0, 0, { type: 'manual' }, 5), notes: 'From the north' };
const manualResolution = {
  status: 'manual', kind: null, name: null, rollRef: null, character: null, statBlock: null,
  disabledBookCode: null, characterState: null, woundState: 'Unhurt', missingId: null, hitLocations: null,
  hitLocationTableCode: null, hitLocationTable: null,
};

function resolved(woundState: string, extra: object = {}) {
  return {
    status: 'resolved', kind: 'statBlock', name: 'Bandit', rollRef: { kind: 'statBlock', id: null, slug: 'bandit' },
    character: null, statBlock: banditBlock, disabledBookCode: null, characterState: null, woundState, missingId: null,
    hitLocations: ['Head', 'Right Arm', 'Left Arm', 'Body', 'Right Leg', 'Left Leg'],
    hitLocationTableCode: 'OWB:AP-1',
    hitLocationTable: [
      { rollMin: 1, rollMax: 15, location: 'Head', armourPoints: 0, soak: 3 },
      { rollMin: 16, rollMax: 35, location: 'Right Arm', armourPoints: 0, soak: 3 },
      { rollMin: 36, rollMax: 55, location: 'Left Arm', armourPoints: 0, soak: 3 },
      { rollMin: 56, rollMax: 80, location: 'Body', armourPoints: 1, soak: 4 },
      { rollMin: 81, rollMax: 90, location: 'Right Leg', armourPoints: 0, soak: 3 },
      { rollMin: 91, rollMax: 100, location: 'Left Leg', armourPoints: 0, soak: 3 },
    ],
    ...extra,
  };
}

const unresolved = {
  status: 'unresolved', kind: null, name: null, rollRef: null, character: null, statBlock: null,
  disabledBookCode: null, characterState: null, woundState: 'HeavilyWounded', missingId: 'gone-id', hitLocations: null,
  hitLocationTableCode: null, hitLocationTable: null,
};

function encounter(doc: Partial<EncounterDocument> = {}, resolutions: object = {}): EncounterResponse {
  const e = {
    id: 'e1', schemaVersion: 3, name: 'Ambush', createdUtc: 'x', updatedUtc: 'x', version: 7,
    document: {
      schemaVersion: 3, name: 'Ambush', nameCounters: { 'Bandit A': 1, 'Bandit B': 1 }, mode: 'run', phase: 'combat', round: 1, activeIndex: 0, log: [{ ts: '2026-10-02T21:14:00Z', text: 'GM note', source: 'manual' }],
      combatants: [
        combatant('c1', 'Bandit A', 12),
        combatant('c2', 'Bandit B', 5),
        combatant('c3', 'Bandit C', 0),
        combatant('c4', 'Ghost', 2, 12, { type: 'character', id: 'gone-id' }),
      ],
    },
    resolutions: {
      c1: resolved('Unhurt'), c2: resolved('LightlyWounded'), c3: resolved('AtZero'), c4: unresolved, ...resolutions,
    },
  } as EncounterResponse;
  e.document = { ...e.document, ...doc };
  return e;
}

function damageResult(criticalOffered: boolean) {
  return {
    combatantId: 'c1', raw: 11, toughnessBonus: 3, armourPoints: 0, location: 'Left Leg', ignoreArmour: false,
    reduced: 8, woundsBefore: 12, woundsAfter: 4, criticalOffered, criticalValue: criticalOffered ? 4 : null,
    criticalLocation: 'Leg', insanityPointOffered: criticalOffered ? 1 : 0, breakingPointOffered: criticalOffered ? false : null,
    working: 'Bandit A takes 11 damage at Left Leg: 8 after TB 3 + AP 0; wounds 12 to 4',
    encounter: encounter(),
  };
}

const BANDIT_ITEM = {
  slug: 'bandit', name: 'Bandit', kind: 'NPC', description: null, faction: null, race: null, career: null,
  slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
};

const attackHit = {
  attacker: { name: 'Bandit' }, defender: { name: 'Bandit' }, weapon: { name: 'Hand Weapon' }, characteristic: 'WS', attackRoll: 10, target: 40,
  success: true, degrees: 3, autoHit: false, hit: true, modifier: 0,
  hitResult: {
    locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
    furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
    effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null, calledShot: false,
  },
};
const attackMiss = { ...attackHit, attackRoll: 88, success: false, degrees: 4, hit: false, hitResult: null };
const skillTest = (success: boolean) => ({
  subject: { name: 'Bandit A' }, skill: 'Perception', characteristic: 'Int', trained: true, difficulty: 'average', modifier: 0,
  roll: success ? 12 : 55, target: 30, success, degrees: 2,
});
const PERCEPTION_FAIL = 'Bandit A, Perception test (Average +0): rolled 55 against 30, failed by 2 degrees.';
/** A character with Fortune to spend; the server resolves it to the bandit block for its skills and weapons. */
const hansDoc = {
  doc: { combatants: [combatant('c1', 'Hans', 12, 12, { type: 'character', id: 'ch1' }), combatant('c2', 'Bandit B', 5)] },
  resolutions: {
    c1: resolved('Unhurt', { kind: 'character', rollRef: { kind: 'character', id: 'ch1', slug: null }, characterState: { fortune: 2, fate: 2, insanity: 0 } }),
  },
};

function stubApi(options: {
  /** Served in order, one per POST; an entry with a `code` is refused. Default: a hit / a failed test. */
  attacks?: object[]; skillTests?: object[]; damageGate?: Promise<void>; rollGate?: Promise<void>;
  damage?: object; damageError?: object; damageErrorOnce?: boolean; empty?: boolean; statblocks?: boolean;
  doc?: Partial<EncounterDocument>; initiativeDoc?: Partial<EncounterDocument>; persist?: boolean; resolutions?: object; modeErrors?: object[]; initiativeError?: object; fortuneError?: object; fortuneGate?: Promise<void>; modeGate?: Promise<void>;
} = {}) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url, body });
    const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
    if (url.endsWith('/api/auth/antiforgery-token')) return ok({ token: 't' });
    if (url.endsWith('/api/encounters/e1/damage') && options.damageGate) await options.damageGate;
    if (url.endsWith('/api/encounters/e1/damage') && options.damageError) {
      const error = options.damageError;
      if (options.damageErrorOnce) delete options.damageError;
      return { ok: false, status: 400, statusText: 'Bad Request', json: async () => error };
    }
    if (url.endsWith('/api/encounters/e1/damage')) return ok(options.damage ?? damageResult(false));
    if (url.endsWith('/api/characters/ch1')) {
      return ok({
        id: 'ch1', schemaVersion: 2, name: 'Hans', document: { state: { fortune: 2, fate: 2 } },
        createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      });
    }
    if (url.endsWith('/api/encounters/e1') && method === 'PUT') {
      // persist: later GETs serve the PUT document, as the server would.
      if (options.persist) options.doc = body;
      return { ok: true, status: 200, json: async () => body };
    }
    const refuse = (error: object) => ({ ok: false, status: 400, statusText: 'Bad Request', json: async () => error });
    if (url.endsWith('/initiative/fortune') && options.fortuneGate) await options.fortuneGate;
    if (url.endsWith('/api/encounters/e1/mode') && options.modeGate && !options.modeErrors?.length) await options.modeGate;
    if (url.endsWith('/api/encounters/e1/mode') && options.modeErrors?.length) return refuse(options.modeErrors.shift()!);
    if (url.endsWith('/initiative/fortune') && options.fortuneError) return refuse(options.fortuneError);
    if (url.endsWith('/initiative') && options.initiativeError) return refuse(options.initiativeError);
    if (/\/combatants\/[^/]+\/initiative$/.test(url) && options.initiativeDoc) return ok(encounter(options.initiativeDoc, options.resolutions));
    if (/\/api\/encounters\/e1\/(mode|start|end|combatants\/[^/]+\/initiative(\/fortune)?)$/.test(url)) return ok(encounter(options.doc, options.resolutions));
    if (url.endsWith('/api/encounters/e1')) {
      const e = encounter(options.doc, options.resolutions);
      if (options.empty) {
        e.document.combatants = [];
        e.resolutions = {};
      }
      return ok(e);
    }
    if (url.endsWith('/api/characters') || url.includes('/api/characters?kind=')) return ok([]);
    if (url.endsWith('/api/encounters/e1/combatants') || url.endsWith('/combatants/batch')) return ok(encounter(options.doc, options.resolutions));
    if (url.includes('/api/statblocks')) return ok({ items: options.statblocks ? [BANDIT_ITEM] : [], total: 0, booksExplicitlyEmpty: false });
    const served = (next: object) => ('code' in next ? refuse(next) : ok(next));
    if (url.includes('/api/roll/') && options.rollGate) await options.rollGate;
    if (url.endsWith('/api/roll')) return ok({ requestedCode: 'WFRPCore:encounter-locations', rolledCode: 'WFRPCore:encounter-locations', column: null, dieExpression: '1d100', dice: [1], roll: 1, result: 'Smelly Swamp', resultRef: null });
    if (url.endsWith('/api/roll/attack')) return served(options.attacks?.shift() ?? attackHit);
    if (url.endsWith('/api/roll/skill-test')) return served(options.skillTests?.shift() ?? skillTest(false));
    if (url.endsWith('/api/roll/critical'))
      return ok({ roll: 85, criticalValue: 4, effectNumber: 7, location: 'Left Leg', criticalLocation: 'Leg', effectText: 'Knocked down.', isPermanent: false, insanityPointOffered: 1 });
    throw new Error(`unexpected fetch: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

function stubMatchMedia(wide: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: wide, media: q, addEventListener: () => {}, removeEventListener: () => {},
  }));
}

const renderRunner = () => renderWithProviders(<EncounterRunner />, { route: '/encounters/e1', path: '/encounters/:id' });

const named = (label: string) => new RegExp(`^(Active turn: ?)?${label}`);
/** Clicks a combatant's row in the initiative list. */
const viewRow = (user: ReturnType<typeof userEvent.setup>, label: string) =>
  user.click(within(screen.getByRole('list', { name: 'Turn order' })).getByRole('button', { name: named(label) }));
/** The combatant panel, found by its heading. */
/** Click-to-edit initiative: opens the number's input for a combatant. */
const editInitiative = async (user: ReturnType<typeof userEvent.setup>, label: string) => {
  await user.click(screen.getByRole('button', { name: `Change ${label}'s initiative` }));
  return screen.getByLabelText(`Initiative for ${label}`);
};
const panel = (label: string) => screen.getByRole('group', { name: named(label) });
/** Opens the Edit wounds pencil in a scope, types an absolute value and presses Enter. */
const setWounds = async (user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, label: string, value: string) => {
  await user.click(within(scope).getByRole('button', { name: /^Edit wounds/ }));
  const input = within(scope).getByLabelText(`Wounds for ${label}`);
  await user.clear(input);
  await user.type(input, `${value}{Enter}`);
};
const putCount = (calls: { method: string }[]) => calls.filter((c) => c.method === 'PUT').length;

describe('EncounterRunner', () => {
  it('shows current / max, a text label and an icon for every wound state', async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    const user = userEvent.setup();
    expect(panel('Bandit A')).toHaveTextContent('12 / 12');
    expect(panel('Bandit A')).toHaveTextContent('Unhurt');
    await viewRow(user, 'Bandit B');
    expect(panel('Bandit B')).toHaveTextContent('5 / 12');
    expect(panel('Bandit B')).toHaveTextContent('Lightly Wounded');
    expect(panel('Bandit B')).toHaveTextContent('◐');
    await viewRow(user, 'Bandit C');
    expect(panel('Bandit C')).toHaveTextContent('0 / 12');
    expect(panel('Bandit C')).toHaveTextContent('At 0 wounds');
    expect(panel('Bandit C')).toHaveTextContent('✕');
  });

  it('offers a critical only when the server says criticalOffered, and announces the full working', async () => {
    const user = userEvent.setup();
    stubApi({ damage: damageResult(true) });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    expect(screen.queryByText(/Critical hit on/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    await user.type(screen.getByLabelText('Raw damage'), '11');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Left Leg');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));

    expect(await screen.findByText(/Critical hit on Bandit A/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll critical effect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear Critical Value' })).toBeInTheDocument();
    expect(screen.getByTestId('live-region')).toHaveTextContent('8 after TB 3 + AP 0; wounds 12 to 4');
  });

  it('a rolled critical effect survives viewing a manual entry and back', async () => {
    const user = userEvent.setup();
    const doc = { combatants: [...encounter().document.combatants, manualEntry] };
    stubApi({ doc, resolutions: { m1: manualResolution }, damage: { ...damageResult(true), encounter: encounter(doc, { m1: manualResolution }) } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    await user.type(screen.getByLabelText('Raw damage'), '11');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Left Leg');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));
    await user.click(await screen.findByRole('button', { name: 'Roll critical effect' }));
    expect(await screen.findByText('Effect 7: Knocked down.')).toBeInTheDocument();

    await viewRow(user, 'Reinforcements');
    expect(panel('Reinforcements')).toBeInTheDocument();
    await viewRow(user, 'Bandit A');
    expect(screen.getByText('Effect 7: Knocked down.')).toBeInTheDocument();
  });

  it('shows no critical offer for a plain hit but still announces the working', async () => {
    const user = userEvent.setup();
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    await user.type(screen.getByLabelText('Raw damage'), '11');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Left Leg');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));

    await waitFor(() => expect(screen.getByTestId('live-region')).toHaveTextContent('wounds 12 to 4'));
    expect(screen.queryByText(/Critical hit on/)).not.toBeInTheDocument();
  });

  it('the raw damage form starts over when another combatant is viewed', async () => {
    const user = userEvent.setup();
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: 'Roll damage' }));
    await user.type(screen.getByLabelText('Raw damage'), '7');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
    await viewRow(user, 'Bandit B');
    await user.click(within(panel('Bandit B')).getByRole('button', { name: 'Roll damage' }));
    const form = within(panel('Bandit B')).getByRole('form', { name: 'Apply raw damage to Bandit B' });
    expect(within(form).getByLabelText('Raw damage')).toHaveValue('');
    expect(within(form).getByLabelText('Hit location')).toHaveValue('');
  });

  it('disables rolls for an unresolved combatant, says why, and keeps wounds editable', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Ghost');
    const ghost = panel('Ghost');

    expect(within(ghost).getByText(/rolls and\s+damage are unavailable for it/)).toBeInTheDocument();
    expect(within(ghost).getByText(/gone-id/)).toBeInTheDocument();
    await user.click(within(ghost).getByRole('button', { name: 'Roll dice' }));
    expect(within(ghost).getByRole('button', { name: 'Fear test' })).toBeDisabled();
    expect(within(ghost).getByRole('button', { name: 'Terror test' })).toBeDisabled();
    expect(within(ghost).queryByRole('button', { name: /^(Test |Attack with )/ })).not.toBeInTheDocument();
    expect(within(ghost).queryByRole('button', { name: 'Roll damage' })).not.toBeInTheDocument();

    await setWounds(user, ghost, 'Ghost', '1');
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1'))).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!.body as { combatants: { id: string; wounds: { current: number } }[] };
    expect(put.combatants.find((c) => c.id === 'c4')!.wounds.current).toBe(1);
  });

  describe('header, round line and shortcuts', () => {
    const endButton = () => screen.getByRole('button', { name: 'End combat' });
    const END_TITLE = 'End combat?';

    it('End combat is on the header line, enabled only in run+combat', async () => {
      stubApi();
      stubMatchMedia(true);
      const view = renderRunner();
      const heading = await screen.findByRole('heading', { name: 'Ambush' });
      expect(heading.parentElement).toContainElement(endButton());
      expect(heading.parentElement).toContainElement(screen.getByRole('button', { name: 'Edit' }));
      expect(endButton()).toBeEnabled();
      expect(endButton()).toHaveClass('btn-danger'); // contrast: jsdom cannot compute it
      view.unmount();
      stubApi({ doc: { phase: 'setup' } });
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      expect(endButton()).toBeDisabled();
    });

    it('End combat is disabled in edit mode', async () => {
      stubApi({ doc: { mode: 'edit' } });
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      expect(endButton()).toBeDisabled();
    });

    it('End combat confirms with the exact text; confirm calls end(); Cancel does nothing', async () => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.click(endButton());
      await user.click(within(screen.getByRole('dialog', { name: END_TITLE })).getByRole('button', { name: 'Cancel' }));
      expect(calls.some((c) => c.url.endsWith('/end'))).toBe(false);
      await user.click(endButton());
      await user.click(within(screen.getByRole('dialog', { name: END_TITLE })).getByRole('button', { name: 'End combat' }));
      await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/api/encounters/e1/end'))).toHaveLength(1));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(document.activeElement).not.toBe(document.body);
    });

    it('round line reads "Round 2 · Active turn: Bandit A" with Next turn', async () => {
      stubApi({ doc: { round: 2 } });
      stubMatchMedia(true);
      renderRunner();
      const line = await screen.findByText('Round 2 · Active turn: Bandit A');
      expect(line.parentElement).toContainElement(screen.getByRole('button', { name: 'Next turn' }));
    });

    it('no Keys line', async () => {
      stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      expect(screen.queryByText(/^Keys:/)).not.toBeInTheDocument();
    });

    it('n advances, d opens Roll damage, w opens the wounds edit, / opens the log box focused', async () => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.keyboard('d');
      expect(screen.getByRole('dialog', { name: 'Add Damage' })).toBeInTheDocument();
      await user.click(within(screen.getByRole('dialog', { name: 'Add Damage' })).getByRole('button', { name: 'Cancel' }));
      (document.activeElement as HTMLElement).blur();
      await user.keyboard('w');
      expect(screen.getByLabelText('Wounds for Bandit A')).toHaveFocus();
      (document.activeElement as HTMLElement).blur();
      await user.keyboard('/');
      expect(screen.getByLabelText('Log entry')).toHaveFocus();
      (document.activeElement as HTMLElement).blur();
      await user.keyboard('n');
      await waitFor(() => expect(putCount(calls)).toBe(1));
    });

    it('shortcuts are ignored inside a dialog and while typing', async () => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.click(endButton());
      await user.keyboard('n');
      await user.keyboard('d');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(putCount(calls)).toBe(0);
      await user.click(within(screen.getByRole('dialog', { name: END_TITLE })).getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Add to log' }));
      await user.keyboard('nd');
      expect(screen.getByLabelText('Log entry')).toHaveValue('nd');
      expect(putCount(calls)).toBe(0);
    });

    it('button tooltips name their shortcut', async () => {
      const user = userEvent.setup();
      stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.hover(screen.getByRole('button', { name: 'Next turn' }));
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Next turn (n)');
      await user.unhover(screen.getByRole('button', { name: 'Next turn' }));
      await user.hover(screen.getAllByRole('button', { name: 'Roll damage' })[0]);
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Roll damage (d)');
      await user.unhover(screen.getAllByRole('button', { name: 'Roll damage' })[0]);
      await user.hover(screen.getByRole('button', { name: /^Edit wounds/ }));
      expect(await screen.findByText('Edit wounds (w)')).toBeInTheDocument();
    });
  });

  it('n advances the turn; r, d, w and / move focus; typing in a field ignores them', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await user.keyboard('d');
    expect(screen.getByRole('dialog', { name: 'Add Damage' })).toBeInTheDocument();
    screen.getByLabelText('Raw damage').focus();
    await user.keyboard('1'); // typing target: shortcuts must not fire
    await user.keyboard('n');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    await user.click(within(screen.getByRole('dialog', { name: 'Add Damage' })).getByRole('button', { name: 'Cancel' }));
    (document.activeElement as HTMLElement).blur();

    await user.keyboard('r');
    expect(screen.getByRole('button', { name: 'Attack with Hand Weapon' })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('w');
    expect(screen.getByLabelText('Wounds for Bandit A')).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('/');
    expect(screen.getByLabelText('Log entry')).toHaveFocus();
    (document.activeElement as HTMLElement).blur();

    await viewRow(user, 'Bandit C');
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('w');
    expect(screen.getByLabelText('Wounds for Bandit C')).toHaveFocus();
    (document.activeElement as HTMLElement).blur();

    await user.keyboard('n');
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    const put = calls.find((c) => c.method === 'PUT')!.body as { activeIndex: number };
    expect(put.activeIndex).toBe(1);
  });

  it('r focuses the first Test button when the combatant has no weapon', async () => {
    const user = userEvent.setup();
    stubApi({ resolutions: { c1: resolved('Unhurt', { statBlock: { ...banditBlock, weapons: [] } }) } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.keyboard('r');
    expect(screen.getByRole('button', { name: 'Test Perception' })).toHaveFocus();
  });

  describe('click-to-roll', () => {
    const load = async (options: Parameters<typeof stubApi>[0] = {}) => {
      const user = userEvent.setup();
      const calls = stubApi(options);
      stubMatchMedia(true);
      const view = renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      return { user, calls, view };
    };
    const of = (calls: { method: string; url: string; body?: unknown }[], suffix: string) =>
      calls.filter((c) => c.method !== 'GET' && c.url.endsWith(suffix));
    type User = ReturnType<typeof userEvent.setup>;
    /** The roll dialog keeps its result; for tests about what follows the roll, dismiss it. */
    const dismissRoll = async (user: ReturnType<typeof userEvent.setup>) => {
      const dialog = screen.getByRole('dialog');
      await within(dialog).findByRole('button', { name: 'Roll again' });
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };

    /** Opens the Attack dialog from the viewed panel, optionally picks a target, rolls, and waits for the result. */
    const attackInDialog = async (user: User, target?: string) => {
      await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
      const dialog = screen.getByRole('dialog');
      if (target !== undefined) await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Target' }), target);
      await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
      await within(dialog).findByRole('button', { name: 'Roll again' });
      return dialog;
    };
    /** As attackInDialog, then dismisses the dialog. */
    const attack = async (user: User, target?: string) => {
      await attackInDialog(user, target);
      await dismissRoll(user);
    };

    it('no RollPanel: the Roll damage button is in the panel', async () => {
      await load();
      expect(screen.queryByRole('button', { name: 'Roll attack' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      expect(within(panel('Bandit A')).getByRole('button', { name: 'Roll damage' })).toBeInTheDocument();
    });

    it('clicking a skill opens the Skill test dialog; Roll posts, stays open, announces and logs', async () => {
      const { user, calls } = await load();
      await user.click(within(panel('Bandit A')).getByRole('button', { name: 'Test Perception' }));
      const dialog = screen.getByRole('dialog', { name: /^Perception test, Bandit A/ });
      await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
      expect(await within(dialog).findByText(PERCEPTION_FAIL)).toBeInTheDocument();
      await dismissRoll(user);
      expect(of(calls, '/api/roll/skill-test').map((c) => c.body)).toEqual([
        { subjectRef: { kind: 'statBlock', id: null, slug: 'bandit' }, skillSlug: 'perception', specialisation: null, difficulty: 'average' },
      ]);
      expect(screen.getByTestId('live-region')).toHaveTextContent(PERCEPTION_FAIL);
      await waitFor(() => expect(putCount(calls)).toBe(1));
      const log = (calls.find((c) => c.method === 'PUT')!.body as EncounterDocument).log;
      expect(log.at(-1)).toMatchObject({ text: PERCEPTION_FAIL, source: 'rolled' });
    });

    it('a refused skill test shows the rule text in the dialog', async () => {
      const message = 'Bandit A does not have Perception.';
      const { user, calls } = await load({ skillTests: [{ code: 'skill_not_held', message, field: 'skillSlug' }] });
      await user.click(screen.getByRole('button', { name: 'Test Perception' }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
      expect(await within(dialog).findByText(message)).toBeInTheDocument();
      expect(dialog).toHaveAttribute('open');
      expect(putCount(calls)).toBe(0);
    });

    it('clicking a weapon opens the Attack dialog listing No target, Bandit B and Bandit C only', async () => {
      const e = encounter();
      const { user } = await load({ doc: { combatants: [...e.document.combatants, manualEntry] }, resolutions: { m1: manualResolution } });
      await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
      const dialog = screen.getByRole('dialog', { name: 'Bandit A attacks with Hand Weapon' });
      const target = within(dialog).getByRole('combobox', { name: 'Target' });
      expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['No target', 'Bandit B', 'Bandit C']);
      expect(target).toHaveValue('c2');
    });

    it('Unarmed opens the Attack dialog and the attack posts weaponSlug null; absent with a natural weapon', async () => {
      const unarmedRes = (extra: object) => ({ c1: resolved('Unhurt', { unarmedDamage: -1, hasNaturalWeapon: false, ...extra }) });
      const { user, calls, view } = await load({ resolutions: unarmedRes({}) });
      await user.click(within(panel('Bandit A')).getByRole('button', { name: 'Attack Unarmed' }));
      const dialog = screen.getByRole('dialog', { name: 'Bandit A attacks with Unarmed' });
      await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
      await waitFor(() => expect(of(calls, '/api/roll/attack')).toHaveLength(1));
      expect(of(calls, '/api/roll/attack')[0]!.body).toMatchObject({ weaponSlug: null });
      view.unmount();
      await load({ resolutions: unarmedRes({ hasNaturalWeapon: true }) });
      expect(screen.queryByRole('button', { name: 'Attack Unarmed' })).not.toBeInTheDocument();
    });

    it('no Last roll section is rendered', async () => {
      const { user } = await load();
      await attack(user);
      expect(screen.queryByRole('region', { name: 'Last roll' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Last roll' })).not.toBeInTheDocument();
    });

    it('a hit shows Apply in the dialog; nothing is applied until it is pressed', async () => {
      const { user, calls } = await load();
      const dialog = await attackInDialog(user);
      expect(of(calls, '/api/roll/attack')).toHaveLength(1);
      const apply = within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit B' });
      expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').endsWith('Total 7-3 = 4 dmg.'))).toBeInTheDocument();
      await waitFor(() => expect(putCount(calls)).toBe(1));
      const log = (calls.find((c) => c.method === 'PUT')!.body as EncounterDocument).log;
      expect(log.at(-1)!.text).toMatch(/^Bandit A attacks Bandit B with Hand Weapon \(/);
      expect(of(calls, '/damage')).toHaveLength(0);
      await user.click(apply);
      await waitFor(() => expect(of(calls, '/damage')).toHaveLength(1));
      expect(of(calls, '/damage')[0]!.body).toEqual({ combatantId: 'c2', amount: 7, location: 'Head', unarmed: false, ignoreArmour: false });
      expect(await within(dialog).findByText('Damage applied.')).toBeInTheDocument();
      expect(dialog).toHaveAttribute('open');
    });

    it('Apply damage applies once', async () => {
      let release!: () => void;
      const damageGate = new Promise<void>((r) => (release = r));
      const { user, calls } = await load({ damageGate });
      const dialog = await attackInDialog(user);
      const apply = within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit B' });
      await user.click(apply);
      await user.click(apply);
      release();
      expect(await within(dialog).findByText('Damage applied.')).toBeInTheDocument();
      expect(of(calls, '/damage')).toHaveLength(1);
    });

    it('a refused Apply damage keeps the button and says why', async () => {
      const message = 'Bandit B is no longer in this encounter.';
      const { user, calls } = await load({ damageError: { code: 'unknown_combatant', message, field: 'combatantId' } });
      const dialog = await attackInDialog(user);
      await user.click(within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit B' }));
      expect(await within(dialog).findByText(new RegExp(message))).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit B' })).toBeEnabled();
      expect(within(dialog).queryByText('Damage applied.')).not.toBeInTheDocument();
      expect(of(calls, '/damage')).toHaveLength(1);
    });

    it('Roll again with a miss removes Apply, so a stale hit cannot be applied', async () => {
      const { user, calls } = await load({ attacks: [attackHit, attackMiss] });
      const dialog = await attackInDialog(user);
      await user.click(within(dialog).getByRole('button', { name: 'Roll again' }));
      expect(await within(dialog).findByText(/miss/)).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
      expect(of(calls, '/damage')).toHaveLength(0);
    });

    it('a hit from the Attack dialog applies through the same damage route and offers a critical', async () => {
      const { user } = await load({ damage: damageResult(true) });
      const dialog = await attackInDialog(user);
      await user.click(within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit B' }));
      await within(dialog).findByText('Damage applied.');
      await dismissRoll(user);
      expect(await screen.findByText(/Critical hit on Bandit A/)).toBeInTheDocument();
    });

    it('End combat clears the critical offer and the remembered target', async () => {
      const { user } = await load({ damage: damageResult(true) });
      const dialog = await attackInDialog(user, 'c3');
      await user.click(within(dialog).getByRole('button', { name: 'Apply 4 damage to Bandit C' }));
      await within(dialog).findByText('Damage applied.');
      await dismissRoll(user);
      expect(await screen.findByText(/Critical hit on Bandit A/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'End combat' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End combat' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByText(/Critical hit on/)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
      expect(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Target' })).toHaveValue('c2');
    });

    it('an attack with No target shows the working but no Apply damage and no critical offer', async () => {
      const { user, calls } = await load({ damage: damageResult(true) });
      const dialog = await attackInDialog(user, '');
      expect(of(calls, '/api/roll/attack')[0]!.body).toMatchObject({ targetRef: null, targetWoundsRemaining: null });
      expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('Hand Weapon (WS 40) Attack:'))).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
      expect(of(calls, '/damage')).toHaveLength(0);
      expect(screen.queryByText(/Critical hit on/)).not.toBeInTheDocument();
    });

    it('the next attack defaults to the previous target', async () => {
      const { user } = await load();
      await attack(user, 'c3');
      await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
      expect(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Target' })).toHaveValue('c3');
    });

    it.each([
      ['edit', { mode: 'edit' as const }],
      ['setup', { phase: 'setup' as const, round: 0 }],
    ])('%s: skills and weapons do not open dialogs', async (_, doc) => {
      await load({ doc });
      expect(screen.getAllByText(/Perception/).length).toBeGreaterThan(0); // the skill is listed, just not clickable
      expect(screen.queryByRole('button', { name: /^Test / })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Attack with / })).not.toBeInTheDocument();
    });

    it('is axe clean with each dialog open and with a result showing', async () => {
      const { user, view } = await load();
      await user.click(screen.getByRole('button', { name: 'Test Perception' }));
      expect((await axe(view.container)).violations).toEqual([]);
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
      expect((await axe(view.container)).violations).toEqual([]);
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Roll' }));
      await within(screen.getByRole('dialog')).findByRole('button', { name: 'Apply 4 damage to Bandit B' });
      expect((await axe(view.container)).violations).toEqual([]);
      expectEveryButtonHasTooltip(document.body);
    });

    it('Fortune reads "Fortune N · Fate F"', async () => {
      await load(hansDoc);
      expect(await screen.findByRole('group', { name: /Fortune 2 · Fate 2/ })).toBeInTheDocument();
    });

    describe('Fortune re-roll', () => {
      const reroll = () => screen.getByRole('button', { name: /^Spend Fortune: re-roll/ });
      const characterPuts = (calls: { method: string; url: string }[]) => calls.filter((c) => c.method === 'PUT' && c.url.endsWith('/api/characters/ch1'));
      const encounterPuts = (calls: { method: string; url: string; body?: unknown }[]) =>
        calls.filter((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1')).map((c) => JSON.stringify(c.body)).join('\n');
      const rollSkill = async (user: User) => {
        await user.click(screen.getByRole('button', { name: 'Test Perception' }));
        const dialog = screen.getByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
        await within(dialog).findByRole('button', { name: 'Roll again' });
        return dialog;
      };

      it("the column's Fortune block has no re-roll spend", async () => {
        await load(hansDoc);
        const spends = screen.getAllByRole('button', { name: /^Spend Fortune:/ }).map((b) => b.textContent);
        expect(spends).toEqual(['Spend Fortune: Extra parry or dodge', 'Spend Fortune: Extra 1d10 on Initiative', 'Spend Fortune: Extra half action']);
      });

      it('re-sends the shown attack with the same choices, then spends the point', async () => {
        const { user, calls } = await load({ ...hansDoc, persist: true, attacks: [attackMiss, attackMiss] });
        await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
        const dialog = screen.getByRole('dialog');
        await user.click(within(dialog).getByRole('checkbox', { name: 'Charge +10' }));
        await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
        await within(dialog).findByRole('button', { name: 'Spend Fortune: re-roll (2 left)' });
        await user.click(reroll());
        await waitFor(() => expect(characterPuts(calls)).toHaveLength(1));
        const [first, second] = of(calls, '/api/roll/attack');
        expect(first!.body).toMatchObject({ charge: true });
        expect(second!.body).toEqual(first!.body);
        expect(calls.indexOf(characterPuts(calls)[0]!)).toBeGreaterThan(calls.indexOf(second!));
      });

      it('Fortune re-roll from the dialog spends one point and logs it', async () => {
        const { user, calls } = await load({ ...hansDoc, persist: true, skillTests: [skillTest(false), skillTest(true)] });
        const dialog = await rollSkill(user);
        await user.click(reroll());
        await waitFor(() => expect(characterPuts(calls)).toHaveLength(1));
        expect(of(calls, '/api/roll/skill-test')).toHaveLength(2);
        await within(dialog).findByText(/rolled 12 against 30, passed/);
        expect(screen.queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
        await waitFor(() => expect(encounterPuts(calls)).toContain('Hans re-rolls with Fortune: '));
        await waitFor(() => expect(encounterPuts(calls)).toContain('Hans spends a Fortune Point: Re-roll a failed test'));
      });

      it('offers no re-roll after a success', async () => {
        const { user } = await load({ ...hansDoc, skillTests: [skillTest(true)] });
        const dialog = await rollSkill(user);
        expect(within(dialog).queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
      });

      it('offers no re-roll with 0 Fortune left', async () => {
        const noFortune = { ...hansDoc, resolutions: { c1: resolved('Unhurt', { kind: 'character', rollRef: { kind: 'character', id: 'ch1', slug: null }, characterState: { fortune: 0, fate: 2, insanity: 0 } }) } };
        const { user } = await load(noFortune);
        const dialog = await rollSkill(user);
        expect(within(dialog).queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
      });

      it('offers no re-roll for a combatant without a character state', async () => {
        const { user } = await load();
        const dialog = await rollSkill(user);
        expect(within(dialog).queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
      });

      it("offers no re-roll when the attack's target has left", async () => {
        const options: Parameters<typeof stubApi>[0] = { ...hansDoc, attacks: [attackMiss] };
        const { user } = await load(options);
        await user.click(screen.getByRole('button', { name: 'Attack with Hand Weapon' }));
        // The server drops Bandit B meanwhile: the roll's log write brings that document back.
        options!.doc = { combatants: [hansDoc.doc.combatants[0]!] };
        const dialog = screen.getByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: 'Roll' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: named('Bandit B') })).not.toBeInTheDocument());
        expect(await within(dialog).findByText(/miss/)).toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
      });

      it('a double click on the re-roll sends one re-roll and spends one point', async () => {
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        const options: Parameters<typeof stubApi>[0] = { ...hansDoc };
        const { user, calls } = await load(options);
        await rollSkill(user);
        options!.rollGate = gate; // hold the re-roll's POST
        await user.dblClick(reroll());
        release();
        await waitFor(() => expect(characterPuts(calls)).toHaveLength(1));
        expect(of(calls, '/api/roll/skill-test')).toHaveLength(2);
      });

      it('a test is re-rolled once: no further re-roll is offered after a failed one; Roll again is fresh', async () => {
        const { user, calls } = await load({ ...hansDoc, persist: true, skillTests: [skillTest(false), skillTest(false), skillTest(false)] });
        const dialog = await rollSkill(user);
        await user.click(reroll());
        await waitFor(() => expect(characterPuts(calls)).toHaveLength(1));
        await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Roll again' })).toBeEnabled());
        expect(within(dialog).queryByRole('button', { name: /^Spend Fortune: re-roll/ })).not.toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Roll again' }));
        await waitFor(() => expect(of(calls, '/api/roll/skill-test')).toHaveLength(3));
        expect(await within(dialog).findByRole('button', { name: /^Spend Fortune: re-roll/ })).toBeEnabled();
      });

      it('a refused re-roll spends no Fortune Point, shows the refusal and keeps the result', async () => {
        const message = 'Hans no longer has Perception.';
        const { user, calls } = await load({ ...hansDoc, skillTests: [skillTest(false), { code: 'skill_not_held', message, field: 'skillSlug' }] });
        const dialog = await rollSkill(user);
        await user.click(reroll());
        expect(await within(dialog).findByText(message)).toBeInTheDocument();
        expect(within(dialog).getByText(/rolled 55 against 30, failed/)).toBeInTheDocument();
        expect(reroll()).toBeEnabled();
        expect(of(calls, '/api/roll/skill-test')).toHaveLength(2);
        expect(calls.some((c) => c.url.endsWith('/api/characters/ch1'))).toBe(false);
      });
    });
  });

  it('narrow: a Combatant select above the stat block, no list', async () => {
    const user = userEvent.setup();
    stubApi();
    stubMatchMedia(false);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(screen.queryByRole('list', { name: 'Turn order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Previous combatant|Next combatant/ })).not.toBeInTheDocument();
    const select = screen.getByRole('combobox', { name: 'Combatant' });
    expect(select).toHaveValue('c1');
    expect(select.compareDocumentPosition(panel('Bandit A')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Narrow: the initiative is edited in the panel, since the list is gone.
    expect(within(panel('Bandit A')).getByRole('button', { name: "Change Bandit A's initiative" })).toHaveTextContent('10');
    await user.selectOptions(select, 'c2');
    expect(panel('Bandit B')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: named('Bandit A') })).not.toBeInTheDocument();
  });

  it("shows the active combatant's stat block by default", async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(within(panel('Bandit A')).getByRole('region', { name: 'Bandit A' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Stat block for/ })).not.toBeInTheDocument();
    expectEveryButtonHasTooltip(document.body);
  });

  it('clicking a row shows that combatant without changing the turn', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Bandit C');
    expect(panel('Bandit C')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll damage' })).toBeInTheDocument();
    expect(screen.getByText(/Round 1 · Active turn: Bandit A/)).toBeInTheDocument();
    expect(putCount(calls)).toBe(0);
  });

  it.each([
    ['button', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Next turn' }))],
    ['n key', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('n')],
  ])('Next turn moves the view to the new active combatant (%s)', async (_, advance) => {
    const user = userEvent.setup();
    stubApi({ persist: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Bandit C');
    (document.activeElement as HTMLElement).blur();
    await advance(user);
    expect(await screen.findByRole('group', { name: /^Active turn: ?Bandit B/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: named('Bandit C') })).not.toBeInTheDocument();
  });

  it('dropping the viewed combatant shows the active one', async () => {
    const user = userEvent.setup();
    stubApi({ doc: { mode: 'edit' }, persist: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Bandit B');
    await user.click(screen.getByRole('button', { name: 'Remove Bandit B' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Bandit B?' })).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('group', { name: named('Bandit A') })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: named('Bandit B') })).not.toBeInTheDocument();
  });

  it('a re-sort keeps the viewed combatant', async () => {
    const user = userEvent.setup();
    const base = encounter().document.combatants;
    // The server re-sorts Bandit B to the top; the active turn stays Bandit A (now index 1).
    const resorted = [{ ...base[1]!, initiative: 30 }, base[0]!, base[2]!, base[3]!];
    const calls = stubApi({ initiativeDoc: { combatants: resorted, activeIndex: 1 } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    const input = await editInitiative(user, 'Bandit B');
    await user.clear(input);
    await user.type(input, '30{Enter}');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/combatants/c2/initiative'))).toBe(true));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Turn order' })).getAllByRole('listitem')[0]).toHaveTextContent('Bandit B'));
    expect(panel('Bandit B')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: named('Bandit A') })).not.toBeInTheDocument();
  });

  it('empty encounter: list empty, no panel, log bar present', async () => {
    stubApi({ empty: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(within(screen.getByRole('list', { name: 'Turn order' })).queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByLabelText(/^Wounds for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Encounter log' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next turn' })).toBeDisabled();
  });

  describe('409 edit_conflict (story 29b)', () => {
    /** GETs 1-2 (load, and the writer's own refetch on error) serve version 7; the PUT is refused; from
     * GET 3 (Reload) on, the other writer's copy is served -- so the round only changes on Reload. */
    function stubConflict() {
      const calls: { method: string; url: string; headers?: Record<string, string> }[] = [];
      let gets = 0;
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        calls.push({ method, url, headers: init?.headers as Record<string, string> });
        const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
        if (url.endsWith('/api/auth/antiforgery-token')) return ok({ token: 't' });
        if (url.endsWith('/api/encounters/e1') && method === 'PUT')
          return { ok: false, status: 409, statusText: 'Conflict', json: async () => ({ code: 'edit_conflict', message: 'Changed elsewhere.', field: null }) };
        if (url.endsWith('/api/encounters/e1')) {
          gets += 1;
          if (gets < 3) return ok(encounter());
          const theirs = encounter();
          return ok({ ...theirs, version: 8, document: { ...theirs.document, round: 5 } });
        }
        if (url.endsWith('/api/characters') || url.includes('/api/characters?kind=')) return ok([]);
        if (url.includes('/api/statblocks')) return ok({ items: [], booksExplicitlyEmpty: false });
        throw new Error(`unexpected fetch: ${method} ${url}`);
      }));
      return calls;
    }

    it('sends the held version as If-Match, and a 409 shows an alert with a Reload button', async () => {
      const user = userEvent.setup();
      const calls = stubConflict();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });

      await user.click(screen.getByRole('button', { name: 'Next turn' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/changed somewhere else/);
      expect(within(alert).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
      expect(calls.find((c) => c.method === 'PUT')!.headers!['If-Match']).toBe('"7"');
    });

    it('Reload replaces local state with the server copy and clears the alert', async () => {
      const user = userEvent.setup();
      stubConflict();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.click(screen.getByRole('button', { name: 'Next turn' }));
      const alert = await screen.findByRole('alert');

      await user.click(within(alert).getByRole('button', { name: 'Reload' }));

      expect(await screen.findByText(/Round 5 · Active turn/)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('has no axe violations with the conflict banner showing', async () => {
      const user = userEvent.setup();
      stubConflict();
      stubMatchMedia(true);
      const { container } = renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.click(screen.getByRole('button', { name: 'Next turn' }));
      await screen.findByRole('alert');

      const results = await axe(container);
      expect(results.violations).toEqual([]);
    });
  });

  it('the turn-order column does not scroll on its own', async () => {
    stubApi({ empty: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const column = screen.getByRole('heading', { name: 'Combatants' }).parentElement!.parentElement!.parentElement!;
    expect(column.className).not.toMatch(/overflow-y-auto|max-h/);
  });

  it('an empty encounter centres a prompt to add combatants in the main area', async () => {
    stubApi({ empty: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    expect(screen.getByText('Select Add Combatants to add to the encounter')).toHaveClass('text-center');
  });

  it('an empty encounter offers Add combatants under the empty turn order', async () => {
    stubApi({ empty: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('button', { name: '+ Add combatants' });
    const log = screen.getByRole('region', { name: 'Encounter log' });
    expect(add.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Turn order' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Add combatants commits through the batch route and announces it', async () => {
    const user = userEvent.setup();
    const calls = stubApi({ statblocks: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: '+ Add combatants' }));
    await screen.findByRole('option', { name: /Bandit/ });
    await user.keyboard('{ArrowDown}{Enter}');
    await user.click(screen.getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/combatants/batch'))).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('live-region')).toHaveTextContent('Added 1 combatant.'));
  });

  it('keyboard removal of a manual event can be cancelled, then confirmed for just that event', async () => {
    const user = userEvent.setup();
    stubApi({
      doc: { mode: 'edit', combatants: [...encounter().document.combatants, manualEntry] },
      resolutions: { m1: manualResolution },
      persist: true,
    });
    stubMatchMedia(true);
    renderRunner();
    const remove = await screen.findByRole('button', { name: 'Remove Reinforcements' });
    expect(within(screen.getByRole('list', { name: 'Turn order' })).queryByText(/^manual$/i)).not.toBeInTheDocument();
    act(() => remove.focus());
    await user.keyboard('{Enter}');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(remove).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Remove Bandit A' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Bandit B' })).toBeInTheDocument();
  });

  it('shortcuts do nothing while a dialog is open', async () => {
    const user = userEvent.setup();
    const e = encounter();
    const calls = stubApi({ doc: { mode: 'edit', combatants: [...e.document.combatants, manualEntry] }, resolutions: { m1: manualResolution } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: 'Remove Reinforcements' }));
    screen.getByRole('dialog', { name: 'Remove Reinforcements?' });
    await user.keyboard('n');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('Add combatants… sits after the turn-order bar in Edit, and keeps focus after the first add', async () => {
    const user = userEvent.setup();
    stubApi({ statblocks: true, empty: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const bar = screen.getByRole('heading', { name: 'Combatants' }).parentElement!;
    const trigger = screen.getByRole('button', { name: '+ Add combatants' });
    expect(bar.compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.contains(trigger)).toBe(false);
    await user.click(trigger);
    await screen.findByRole('option', { name: /Bandit/ });
    await user.keyboard('{ArrowDown}{Enter}');
    await user.click(screen.getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(screen.getByTestId('live-region')).toHaveTextContent('Added 1 combatant.'));
    expect(screen.getByRole('button', { name: '+ Add combatants' })).toBe(trigger);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('with combatants Add Combatant stays below the turn order', async () => {
    stubApi({ doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('button', { name: '+ Add combatants' });
    expect(screen.getByRole('list', { name: 'Turn order' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('back goes through the shared Back button', async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    expect(screen.getByRole('button', { name: 'Back to Encounters' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'All encounters' })).not.toBeInTheDocument();
  });

  it('removing a combatant asks first and drops nothing on Cancel', async () => {
    const user = userEvent.setup();
    const calls = stubApi({ doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: 'Remove Bandit A' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Bandit A?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Remove Bandit A' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Remove Bandit A' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
  });

  it.each(['light', 'dark'])('has no axe violations in the %s theme', async (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    stubApi();
    stubMatchMedia(true);
    const { container } = renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  describe('Edit / Run modes, setup and manual entries', () => {
    const setupDoc = (initiativeA: number | null = 14) => ({
      mode: 'run' as const, phase: 'setup' as const, round: 0,
      combatants: [combatant('c1', 'Bandit A', 12, 12, undefined, initiativeA), combatant('c2', 'Bandit B', 5), manualEntry],
    });
    const load = async ({ wide = true, ...options }: Parameters<typeof stubApi>[0] & { wide?: boolean } = {}) => {
      const user = userEvent.setup();
      const calls = stubApi({ resolutions: { m1: manualResolution }, ...options });
      stubMatchMedia(wide);
      const view = renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      return { user, calls, view };
    };
    const required = { code: 'initiative_required', message: 'Every combatant needs an initiative before combat runs; unset: c1.', field: 'c1' };
    const posts = (calls: { method: string; url: string; body?: unknown }[], suffix: string) => calls.filter((c) => c.method !== 'GET' && c.url.endsWith(suffix));

    it('Edit shows rename, Add combatants and drops, and hides the turn and roll controls', async () => {
      const { user, calls } = await load({ doc: { mode: 'edit' } });
      expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByLabelText('Encounter name')).toHaveValue('Ambush');
      expect(screen.getByRole('button', { name: '+ Add combatants' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remove Bandit A' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Next turn' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Roll damage' })).not.toBeInTheDocument();

      await user.keyboard('n');
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);

      const name = screen.getByLabelText('Encounter name');
      await user.clear(name);
      await user.type(name, 'Bridge fight{Enter}');
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1'))).toBe(true));
      expect((calls.find((c) => c.method === 'PUT')!.body as { name: string }).name).toBe('Bridge fight');

      await user.click(screen.getByRole('button', { name: 'Run' }));
      await waitFor(() => expect(posts(calls, '/mode')).toHaveLength(1));
      expect(posts(calls, '/mode')[0]!.body).toEqual({ mode: 'run' });
    });

    it('Edit mode: the heading is the name input (no separate Encounter name box)', async () => {
      await load({ doc: { mode: 'edit' } });
      const input = screen.getByLabelText('Encounter name');
      expect(input.closest('h1')).not.toBeNull();
      expect(screen.getAllByLabelText('Encounter name')).toHaveLength(1);
      expect(screen.queryByText('Encounter name')).not.toBeInTheDocument();
    });

    it('renaming via the heading saves on Enter', async () => {
      const { user, calls } = await load({ doc: { mode: 'edit' } });
      const input = screen.getByLabelText('Encounter name');
      await user.clear(input);
      await user.type(input, 'Bridge fight{Enter}');
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
      expect((calls.find((c) => c.method === 'PUT')!.body as { name: string }).name).toBe('Bridge fight');
    });

    it('edit mode header order is back, dice, name', async () => {
      await load({ doc: { mode: 'edit' } });
      const back = screen.getByRole('button', { name: 'Back to Encounters' });
      const dice = screen.getByRole('button', { name: 'Roll a random encounter name' });
      const name = screen.getByLabelText('Encounter name');
      expect(back.compareDocumentPosition(dice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(dice.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('the dice button rolls an encounter name into the heading input and saves it', async () => {
      const { user, calls } = await load({ doc: { mode: 'edit' } });
      await user.click(screen.getByRole('button', { name: 'Roll a random encounter name' }));
      await waitFor(() => expect(screen.getByLabelText('Encounter name')).toHaveValue('Smelly Swamp'));
      expect(calls.find((c) => c.url.endsWith('/api/roll'))!.body).toEqual({ tableCode: 'WFRPCore:encounter-locations' });
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
      expect((calls.find((c) => c.method === 'PUT')!.body as { name: string }).name).toBe('Smelly Swamp');
    });

    it('Esc restores the name', async () => {
      const { user, calls } = await load({ doc: { mode: 'edit' } });
      const input = screen.getByLabelText('Encounter name');
      await user.clear(input);
      await user.type(input, 'Nope{Escape}');
      expect(input).toHaveValue('Ambush');
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    });

    it('blanking the name and leaving restores the stored name without saving', async () => {
      const { user, calls } = await load({ doc: { mode: 'edit' } });
      const input = screen.getByLabelText('Encounter name');
      await user.clear(input);
      await user.tab();
      expect(input).toHaveValue('Ambush');
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    });

    it('Edit, Run and End combat share one header row with the back button and title', async () => {
      await load();
      const row = screen.getByRole('heading', { level: 1 }).parentElement!;
      for (const el of [
        screen.getByRole('heading', { level: 1 }),
        screen.getByRole('button', { name: 'Edit' }),
        screen.getByRole('button', { name: 'Run' }),
        screen.getByRole('button', { name: 'End combat' }),
      ])
        expect(row).toContainElement(el);
    });

    it('Set and start keeps the dialog heading while submitting', async () => {
      const { user, calls } = await load({ doc: setupDoc(null) });
      await user.click(screen.getByRole('button', { name: 'Start round 1' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '31');
      await user.click(within(dialog).getByRole('button', { name: 'Set and start' }));
      await waitFor(() => expect(posts(calls, '/start')).toHaveLength(1));
      expect(screen.queryByRole('dialog', { name: 'Initiative for ?' })).not.toBeInTheDocument();
    });

    it('Set and start sends focus to the page heading', async () => {
      const { user, calls } = await load({ doc: setupDoc(null) });
      await user.click(screen.getByRole('button', { name: 'Start round 1' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '31');
      await user.click(within(dialog).getByRole('button', { name: 'Set and start' }));
      await waitFor(() => expect(posts(calls, '/start')).toHaveLength(1));
      await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
    });

    it('Run in combat hides rename and Add combatants, keeps the turn and roll controls, and Edit switches back', async () => {
      const { user, calls } = await load();
      expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByLabelText('Encounter name')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '+ Add combatants' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Remove Bandit A' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next turn' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: "Change Bandit A's initiative" })).toHaveTextContent('10');
      expect(screen.queryByRole('button', { name: '+ Add entry' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Edit' }));
      await waitFor(() => expect(posts(calls, '/mode')).toHaveLength(1));
      expect(posts(calls, '/mode')[0]!.body).toEqual({ mode: 'edit' });
    });

    it('setup: a row initiative commits through the initiative route', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      expect(screen.queryByRole('button', { name: 'Roll damage' })).not.toBeInTheDocument();
      const input = await editInitiative(user, 'Bandit B');
      await user.clear(input);
      await user.type(input, '23{Enter}');
      await waitFor(() => expect(posts(calls, '/combatants/c2/initiative')).toHaveLength(1));
      // Let the response land and focus move on: a second send would show up here.
      await screen.findByRole('button', { name: "Change Bandit B's initiative" });
      await user.tab();
      await user.tab();
      expect(posts(calls, '/combatants/c2/initiative')).toEqual([
        expect.objectContaining({ method: 'PUT', body: { initiative: 23 } }),
      ]);
    });

    it('a refused row initiative shows the server value again', async () => {
      const { user, calls } = await load({
        doc: setupDoc(),
        initiativeError: { code: 'invalid_initiative', message: 'initiative is a whole number from 0 to 999; got 1000.', field: 'initiative' },
      });
      const input = await editInitiative(user, 'Bandit B');
      await user.clear(input);
      await user.type(input, '999{Enter}');
      await waitFor(() => expect(posts(calls, '/combatants/c2/initiative')).toHaveLength(1));
      expect(screen.getByRole('button', { name: "Change Bandit B's initiative" })).toHaveTextContent('10');
    });

    it('Next turn is disabled in setup; Start round 1 sits beside it', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      const next = screen.getByRole('button', { name: 'Next turn' });
      const start = screen.getByRole('button', { name: 'Start round 1' });
      expect(next).toBeDisabled();
      expect(next.parentElement!.parentElement).toBe(start.parentElement!.parentElement);
      await user.keyboard('n');
      expect(putCount(calls)).toBe(0);
    });

    it('setup: Start round 1 is disabled when only manual entries have joined', async () => {
      await load({ doc: { ...setupDoc(), combatants: [manualEntry] } });
      const start = screen.getByRole('button', { name: 'Start round 1' });
      expect(start).toBeDisabled();
      expect(start).toHaveAccessibleDescription(/Nobody has joined yet/);
    });

    it('Start round 1 with an unset PC opens the dialog for that PC only', async () => {
      const { user, calls } = await load({ doc: setupDoc(null) });
      const start = screen.getByRole('button', { name: 'Start round 1' });
      expect(start).toBeEnabled();
      await user.click(start);
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      expect(within(dialog).queryByLabelText(/Reinforcements/)).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Set and start' })).toBeInTheDocument();
      expect(posts(calls, '/start')).toHaveLength(0);
    });

    it('Set and start sets each value then starts', async () => {
      const { user, calls } = await load({ doc: setupDoc(null) });
      await user.click(screen.getByRole('button', { name: 'Start round 1' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '31');
      await user.click(within(dialog).getByRole('button', { name: 'Set and start' }));
      await waitFor(() => expect(posts(calls, '/start')).toHaveLength(1));
      expect(posts(calls, '/combatants/c1/initiative')[0]!.body).toEqual({ initiative: 31 });
    });

    it('a manual entry without initiative does not block Start', async () => {
      const doc = setupDoc();
      const { user, calls } = await load({ doc: { ...doc, combatants: [doc.combatants[0]!, { ...manualEntry, initiative: null }] } });
      await user.click(screen.getByRole('button', { name: 'Start round 1' }));
      await waitFor(() => expect(posts(calls, '/start')).toHaveLength(1));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('setup: Start round 1 starts combat once every initiative is set', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      const start = screen.getByRole('button', { name: 'Start round 1' });
      expect(start).toBeEnabled();
      await user.click(start);
      await waitFor(() => expect(posts(calls, '/start')).toHaveLength(1));
    });

    it('Start round 1 shows the active combatant, not the one selected in setup', async () => {
      const { user } = await load({ doc: setupDoc() });
      await user.click(screen.getByRole('button', { name: /^Bandit B/ }));
      expect(screen.getByRole('heading', { level: 2, name: /Bandit B/ })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Start round 1' }));
      await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: /Bandit A/ })).toBeInTheDocument());
    });

    it('a condition added through the dialog is saved on the selected combatant', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      await user.click(screen.getByRole('button', { name: '+ Add condition' }));
      await user.type(screen.getByRole('textbox', { name: 'Condition' }), 'Stunned{Enter}');
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && JSON.stringify(c.body).includes('Stunned'))).toBe(true));
    });

    it('initiative_required on entering Run opens the dialog and retries with the values', async () => {
      const { user, calls } = await load({
        doc: { mode: 'edit', combatants: [combatant('c1', 'Bandit A', 12, 12, undefined, null), combatant('c2', 'Bandit B', 5)] },
        modeErrors: [required],
      });
      await user.click(screen.getByRole('button', { name: 'Run' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '31');
      await user.click(within(dialog).getByRole('button', { name: 'Set and run' }));
      await waitFor(() => expect(posts(calls, '/mode')).toHaveLength(2));
      expect(posts(calls, '/mode')[1]!.body).toEqual({ mode: 'run', initiatives: { c1: 31 } });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    const editDocNeedingA = { mode: 'edit' as const, combatants: [combatant('c1', 'Bandit A', 12, 12, undefined, null), combatant('c2', 'Bandit B', 5)] };

    it('a refused retry keeps the dialog open with the typed value and says why', async () => {
      const message = 'initiative is a whole number from 0 to 999; got 1000.';
      const { user, calls } = await load({
        doc: editDocNeedingA,
        modeErrors: [required, { code: 'invalid_initiative', message, field: 'initiatives.c1' }],
      });
      await user.click(screen.getByRole('button', { name: 'Run' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '999');
      await user.click(within(dialog).getByRole('button', { name: 'Set and run' }));
      await waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent(message));
      expect(posts(calls, '/mode')).toHaveLength(2);
      expect(dialog).toHaveAttribute('open');
      expect(within(dialog).getByLabelText('Initiative for Bandit A')).toHaveValue(999);
    });

    it('a blank dialog value is missing, never sent as 0', async () => {
      const { user, calls } = await load({ doc: editDocNeedingA, modeErrors: [required] });
      await user.click(screen.getByRole('button', { name: 'Run' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '   ');
      await user.click(within(dialog).getByRole('button', { name: 'Set and run' }));
      expect(posts(calls, '/mode')).toHaveLength(1);
      expect(dialog).toHaveAttribute('open');
    });

    it('a blank manual initiative is sent without one, never as 0', async () => {
      const { user, calls } = await load({ doc: { ...setupDoc(), mode: 'edit', round: 1 } });
      await user.click(screen.getByRole('button', { name: '+ Add entry' }));
      await user.type(screen.getByLabelText('Entry name'), 'Trap springs');
      await user.click(screen.getByRole('button', { name: 'Add entry' }));
      await waitFor(() => expect(posts(calls, '/combatants')).toHaveLength(1));
      expect(posts(calls, '/combatants')[0]!.body).toEqual({ ref: { type: 'manual' }, label: 'Trap springs' });
    });

    it('a manual entry posts the manual ref, label and initiative', async () => {
      const { user, calls } = await load({ doc: { ...setupDoc(), mode: 'edit', round: 1 } });
      await user.click(screen.getByRole('button', { name: '+ Add entry' }));
      await user.type(screen.getByLabelText('Entry name'), 'Trap springs');
      await user.type(screen.getByLabelText('Entry initiative'), '12');
      await user.click(screen.getByRole('button', { name: 'Add entry' }));
      await waitFor(() => expect(posts(calls, '/combatants')).toHaveLength(1));
      expect(posts(calls, '/combatants')[0]!.body).toEqual({ ref: { type: 'manual' }, label: 'Trap springs', initiative: 12 });
    });

    it('a manual event has no badge and its panel has no wounds, roll or stat block', async () => {
      const { user } = await load({ doc: { ...setupDoc(), phase: 'combat', round: 1 } });
      const row = within(screen.getByRole('list', { name: 'Turn order' })).getByRole('button', { name: named('Reinforcements') }).closest('li')!;
      expect(within(row).queryByText('manual')).not.toBeInTheDocument();
      expect(within(row).getByText('Reinforcements')).toHaveClass('italic');
      expect(within(row).getByRole('button', { name: "Change Reinforcements's initiative" })).toHaveTextContent('5');
      await viewRow(user, 'Reinforcements');
      const view = panel('Reinforcements');
      expect(within(view).getByLabelText('Notes for Reinforcements')).toHaveValue('From the north');
      expect(within(view).queryByRole('button', { name: /^(Drop|Remove) Reinforcements/ })).not.toBeInTheDocument();
      expect(within(view).queryByLabelText(/Wounds for/)).not.toBeInTheDocument();
      expect(within(view).queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Roll damage' })).not.toBeInTheDocument();
    });

    const characterReads = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((c) => c.method === 'GET' && c.url.endsWith('/api/characters/ch1'));
    const encounterLogPuts = (calls: { method: string; url: string; body?: unknown }[]) =>
      calls.filter(
        (c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1') && JSON.stringify(c.body).includes('spends a Fortune Point'),
      );

    it('Fortune "Extra 1d10 on Initiative" posts the fortune route first, then spends the point', async () => {
      const { user, calls } = await load(hansDoc);
      await user.click(screen.getByRole('button', { name: 'Spend Fortune: Extra 1d10 on Initiative' }));
      await waitFor(() => expect(characterReads(calls)).toHaveLength(1));
      const fortune = calls.findIndex((c) => c.url.endsWith('/combatants/c1/initiative/fortune'));
      expect(fortune).toBeGreaterThanOrEqual(0);
      expect(fortune).toBeLessThan(calls.indexOf(characterReads(calls)[0]!));
      expect(calls.some((c) => c.url.endsWith('/api/roll'))).toBe(false);
    });

    it('a refused Fortune initiative spends no point', async () => {
      const { user, calls } = await load({
        ...hansDoc,
        fortuneError: { code: 'fortune_not_applicable', message: 'Only a character with an initiative can spend Fortune on it.', field: 'combatantId' },
      });
      await user.click(screen.getByRole('button', { name: 'Spend Fortune: Extra 1d10 on Initiative' }));
      await waitFor(() => expect(screen.getByTestId('live-region')).toHaveTextContent('Only a character with an initiative'));
      expect(characterReads(calls)).toHaveLength(0);
      expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1'))).toBe(false);
    });

    it('setup shows no row as the active turn', async () => {
      const { view } = await load({ doc: setupDoc() });
      expect(screen.queryByText(/Active turn/)).not.toBeInTheDocument();
      expect(view.container.querySelector('[aria-current]')).toBeNull();
    });

    it('a double click on Fortune initiative posts once and spends one point', async () => {
      let release!: () => void;
      const fortuneGate = new Promise<void>((r) => (release = r));
      const { user, calls } = await load({ ...hansDoc, fortuneGate });
      const spend = screen.getByRole('button', { name: 'Spend Fortune: Extra 1d10 on Initiative' });
      await user.click(spend);
      expect(spend).toBeDisabled();
      await user.click(spend);
      release();
      await waitFor(() => expect(characterReads(calls)).toHaveLength(1));
      expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/initiative/fortune'))).toHaveLength(1);
    });

    it('Fortune initiative adds no client log line (the server logs it)', async () => {
      const { user, calls } = await load(hansDoc);
      await user.click(screen.getByRole('button', { name: 'Spend Fortune: Extra 1d10 on Initiative' }));
      // The point is spent (character PUT lands) and the writer queue is past it, yet no client log line.
      await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/characters/ch1'))).toBe(true));
      expect(encounterLogPuts(calls)).toHaveLength(0);
    });

    it('a non-initiative Fortune spend still logs it (control for the test above)', async () => {
      const { user, calls } = await load(hansDoc);
      await user.click(screen.getByRole('button', { name: 'Spend Fortune: Extra half action' }));
      await waitFor(() => expect(encounterLogPuts(calls)).toHaveLength(1));
    });

    describe('Burn Fate', () => {
      const charPuts = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((c) => c.method === 'PUT' && c.url.endsWith('/api/characters/ch1'));
      it('asks first, then writes fate - 1 and clamps fortune, and logs it', async () => {
        const { user, calls } = await load(hansDoc);
        await user.click(screen.getByRole('button', { name: 'Burn Fate' }));
        const dialog = screen.getByRole('dialog', { name: 'Burn a Fate Point?' });
        expect(charPuts(calls)).toHaveLength(0);
        await user.click(within(dialog).getByRole('button', { name: 'Burn Fate Point' }));
        await waitFor(() => expect(charPuts(calls)).toHaveLength(1));
        const doc = charPuts(calls)[0]!.body as { state: object };
        expect(doc.state).toMatchObject({ fate: 1, fortune: 1 });
        await waitFor(() =>
          expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1') && JSON.stringify(c.body).includes('Hans burns a Fate Point to cheat death'))).toBe(true),
        );
      });
      it('Cancel writes nothing', async () => {
        const { user, calls } = await load(hansDoc);
        await user.click(screen.getByRole('button', { name: 'Burn Fate' }));
        await user.click(within(screen.getByRole('dialog', { name: 'Burn a Fate Point?' })).getByRole('button', { name: 'Cancel' }));
        expect(charPuts(calls)).toHaveLength(0);
      });
      it('stays rendered but aria-disabled at fate 0, and opens nothing', async () => {
        const { user } = await load({ ...hansDoc, resolutions: { c1: resolved('Unhurt', { kind: 'character', rollRef: { kind: 'character', id: 'ch1', slug: null }, characterState: { fortune: 0, fate: 0, insanity: 0 } }) } });
        const button = screen.getByRole('button', { name: 'Burn Fate' });
        expect(button).toHaveAttribute('aria-disabled', 'true');
        await user.click(button);
        expect(screen.queryByRole('dialog', { name: 'Burn a Fate Point?' })).not.toBeInTheDocument();
      });
      it('bestiary combatants have no button', async () => {
        await load();
        expect(screen.queryByRole('button', { name: 'Burn Fate' })).not.toBeInTheDocument();
      });
    });

    it('Set and run is disabled while its submit is pending', async () => {
      let release!: () => void;
      const modeGate = new Promise<void>((r) => (release = r));
      const { user, calls } = await load({ doc: editDocNeedingA, modeErrors: [required], modeGate });
      await user.click(screen.getByRole('button', { name: 'Run' }));
      const dialog = await screen.findByRole('dialog', { name: 'Initiative for Bandit A?' });
      await user.type(within(dialog).getByLabelText('Initiative for Bandit A'), '31');
      const submit = within(dialog).getByRole('button', { name: 'Set and run' });
      await user.click(submit);
      await waitFor(() => expect(submit).toBeDisabled());
      await user.click(submit);
      release();
      await waitFor(() => expect(posts(calls, '/mode')).toHaveLength(2));
    });

    it('initiative inputs cap at 999', async () => {
      const { user } = await load({ doc: setupDoc() });
      expect(await editInitiative(user, 'Bandit A')).toHaveAttribute('max', '999');
    });

    it.each([
      ['edit', { mode: 'edit' as const }, true],
      ['setup', setupDoc(null), true],
      ['combat (wide)', { combatants: [...encounter().document.combatants, manualEntry] }, true],
      ['combat (narrow)', { combatants: [...encounter().document.combatants, manualEntry] }, false],
    ])('is axe clean and every button has a tooltip in %s', async (_, doc, wide) => {
      const { view } = await load({ doc, wide });
      expect((await axe(view.container)).violations).toEqual([]);
      expectEveryButtonHasTooltip(document.body);
    });
  });
});

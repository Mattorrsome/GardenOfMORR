import { screen, waitFor, within } from '@testing-library/react';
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
  skills: [], talents: [], weapons: [], armour: [], trappings: [], specialRules: [], lores: [], spells: [],
};

function combatant(id: string, label: string, current: number, max = 12, ref: Combatant['ref'] = { type: 'statblock', slug: 'bandit' }, initiative: number | null = 10): Combatant {
  return { id, label, ref, wounds: { current, max }, conditions: [], criticalValue: 0, notes: '', initiative };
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
      { rollMin: 1, rollMax: 15, location: 'Head', armourPoints: 0 },
      { rollMin: 16, rollMax: 35, location: 'Right Arm', armourPoints: 0 },
      { rollMin: 36, rollMax: 55, location: 'Left Arm', armourPoints: 0 },
      { rollMin: 56, rollMax: 80, location: 'Body', armourPoints: 1 },
      { rollMin: 81, rollMax: 90, location: 'Right Leg', armourPoints: 0 },
      { rollMin: 91, rollMax: 100, location: 'Left Leg', armourPoints: 0 },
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
    id: 'e1', schemaVersion: 2, name: 'Ambush', createdUtc: 'x', updatedUtc: 'x', version: 7,
    document: {
      schemaVersion: 2, name: 'Ambush', mode: 'run', phase: 'combat', round: 1, activeIndex: 0, log: [{ ts: '2026-10-02T21:14:00Z', text: 'GM note', source: 'manual' }],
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

function stubApi(options: {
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
    if (/\/api\/encounters\/e1\/(mode|start|combatants\/[^/]+\/initiative(\/fortune)?)$/.test(url)) return ok(encounter(options.doc, options.resolutions));
    if (url.endsWith('/api/encounters/e1')) {
      const e = encounter(options.doc, options.resolutions);
      if (options.empty) {
        e.document.combatants = [];
        e.resolutions = {};
      }
      return ok(e);
    }
    if (url.endsWith('/api/characters')) return ok([]);
    if (url.endsWith('/api/encounters/e1/combatants')) return ok(encounter(options.doc, options.resolutions));
    if (url.includes('/api/statblocks')) return ok({ items: options.statblocks ? [BANDIT_ITEM] : [], total: 0, booksExplicitlyEmpty: false });
    if (url.endsWith('/api/roll/attack'))
      return ok({
        attacker: { name: 'Bandit A' }, defender: { name: 'Bandit B' }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 10, target: 40,
        success: true, degrees: 3, autoHit: false, hit: true, modifier: 0,
        hitResult: {
          locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
          furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
          effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null, calledShot: false,
        },
      });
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
const panel = (label: string) => screen.getByRole('region', { name: named(label) });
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

    await user.type(screen.getByLabelText('Raw damage'), '11');
    await user.selectOptions(screen.getByLabelText('Hit location'), 'Left Leg');
    await user.click(screen.getByRole('button', { name: 'Apply damage' }));

    await waitFor(() => expect(screen.getByTestId('live-region')).toHaveTextContent('wounds 12 to 4'));
    expect(screen.queryByText(/Critical hit on/)).not.toBeInTheDocument();
  });

  describe('damage form says why nothing was applied', () => {
    const damageCalls = (calls: { url: string }[]) => calls.filter((c) => c.url.endsWith('/damage'));

    it.each(['', '-1', '2.5', 'abc'])('amount %j warns, focuses the amount and sends nothing', async (amount) => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      if (amount) await user.type(screen.getByLabelText('Raw damage'), amount);
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      expect(damageCalls(calls)).toHaveLength(0);
      expect(screen.getByText('Enter raw damage as a whole number, 0 or more.')).toBeInTheDocument();
      expect(screen.getByLabelText('Raw damage')).toHaveFocus();
    });

    it('amount 0 is valid and is sent', async () => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.type(screen.getByLabelText('Raw damage'), '0');
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      await waitFor(() => expect(damageCalls(calls)).toHaveLength(1));
    });

    it('a refused damage request shows the server message on the form', async () => {
      const user = userEvent.setup();
      const message = "'Body' is not a hit location for Bandit A: Head, Wings.";
      stubApi({ damageError: { code: 'unknown_location', message, field: 'location' } });
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      await user.type(screen.getByLabelText('Raw damage'), '7');
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      const form = screen.getByRole('form', { name: /Apply damage to/ });
      await waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent(message));
      expect(screen.getByTestId('live-region')).toHaveTextContent(message);
    });

    it('damage form controls use the shared control height', async () => {
      stubApi({});
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      expect(screen.getByLabelText('Raw damage')).toHaveClass('control-h');
      expect(screen.getByLabelText('Hit location')).toHaveClass('control-h');
      expect(screen.getByRole('checkbox', { name: 'Ignore armour' }).closest('label')).toHaveClass('control-h');
    });

    it('a later successful apply clears the old refusal from the warning line', async () => {
      const user = userEvent.setup();
      const message = "'Body' is not a hit location for Bandit A: Head, Wings.";
      stubApi({ damageError: { code: 'unknown_location', message, field: 'location' }, damageErrorOnce: true });
      stubMatchMedia(true);
      renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      const form = screen.getByRole('form', { name: /Apply damage to/ });
      await user.type(screen.getByLabelText('Raw damage'), '7');
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      await waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent(message));
      // A successful apply that does not go through the form's own inputs: the roll panel's button.
      await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c2');
      await user.click(screen.getByRole('button', { name: 'Roll attack' }));
      await user.click(await screen.findByRole('button', { name: 'Apply damage to Bandit B' }));
      await waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent(/^$/));
    });
  });

  describe('hit location select', () => {
    const setup = async () => {
      const user = userEvent.setup();
      const calls = stubApi();
      stubMatchMedia(true);
      const view = renderRunner();
      await screen.findByRole('heading', { name: 'Ambush' });
      return { user, calls, view };
    };
    const damageCalls = (calls: { url: string; body?: unknown }[]) => calls.filter((c) => c.url.endsWith('/damage'));

    it("lists a placeholder then the combatant's own locations", async () => {
      await setup();
      const select = screen.getByLabelText('Hit location');
      expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
        'Pick a location…', 'Head', 'Right Arm', 'Left Arm', 'Body', 'Right Leg', 'Left Leg',
      ]);
    });

    it('warns and focuses the select instead of submitting with no location', async () => {
      const { user, calls } = await setup();
      await user.type(screen.getByLabelText('Raw damage'), '7');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      expect(damageCalls(calls)).toHaveLength(0);
      expect(screen.getByText('Pick a hit location, or tick Ignore armour.')).toBeInTheDocument();
      expect(screen.getByLabelText('Hit location')).toHaveFocus();
    });

    it('posts the chosen location', async () => {
      const { user, calls } = await setup();
      await user.type(screen.getByLabelText('Raw damage'), '7');
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      await waitFor(() => expect(damageCalls(calls)).toHaveLength(1));
      expect(damageCalls(calls)[0]!.body).toMatchObject({ amount: 7, location: 'Body' });
    });

    it('Ignore armour disables the select and sends no location', async () => {
      const { user, calls } = await setup();
      await user.type(screen.getByLabelText('Raw damage'), '7');
      await user.click(screen.getByLabelText('Ignore armour'));
      expect(screen.getByLabelText('Hit location')).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Apply damage' }));
      await waitFor(() => expect(damageCalls(calls)).toHaveLength(1));
      expect(damageCalls(calls)[0]!.body).toMatchObject({ location: null, ignoreArmour: true });
    });

    it('resets to the placeholder and relists when another combatant is selected', async () => {
      const { user } = await setup();
      await user.selectOptions(screen.getByLabelText('Hit location'), 'Body');
      await viewRow(user, 'Ghost');
      const select = screen.getByLabelText('Hit location') as HTMLSelectElement;
      expect(select.value).toBe('');
      expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Pick a location…']);
    });

    it('is axe clean', async () => {
      const { view } = await setup();
      expect((await axe(view.container)).violations).toEqual([]);
    });
  });

  it('disables rolls for an unresolved combatant, says why, and keeps wounds editable', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Ghost');
    const ghost = panel('Ghost');

    expect(screen.getByText(/no longer resolves, so it cannot roll/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roll attack' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fear test' })).toBeDisabled();
    expect(within(ghost).getByText(/gone-id/)).toBeInTheDocument();

    const wounds = within(ghost).getByLabelText('Wounds for Ghost');
    await user.clear(wounds);
    await user.type(wounds, '1');
    await user.tab();
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/api/encounters/e1'))).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!.body as { combatants: { id: string; wounds: { current: number } }[] };
    expect(put.combatants.find((c) => c.id === 'c4')!.wounds.current).toBe(1);
  });

  it('n advances the turn; r, d, w and / move focus; typing in a field ignores them', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await user.keyboard('d');
    expect(screen.getByLabelText('Raw damage')).toHaveFocus();
    await user.keyboard('1'); // typing target: shortcuts must not fire
    await user.keyboard('n');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    (document.activeElement as HTMLElement).blur();

    await user.keyboard('r');
    expect(screen.getByRole('button', { name: 'Roll attack' })).toHaveFocus();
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
    expect(within(panel('Bandit A')).getByLabelText('Initiative for Bandit A')).toHaveValue(10);
    await user.selectOptions(select, 'c2');
    expect(panel('Bandit B')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: named('Bandit A') })).not.toBeInTheDocument();
  });

  it("shows the active combatant's stat block by default", async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(within(panel('Bandit A')).getByRole('region', { name: 'Bandit' })).toBeInTheDocument();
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
    expect(screen.getByRole('heading', { name: 'Roll for Bandit C' })).toBeInTheDocument();
    expect(screen.getByText(/Active turn: Bandit A\./)).toBeInTheDocument();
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
    expect(await screen.findByRole('region', { name: /^Active turn: ?Bandit B/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: named('Bandit C') })).not.toBeInTheDocument();
  });

  it('dropping the viewed combatant shows the active one', async () => {
    const user = userEvent.setup();
    stubApi({ doc: { mode: 'edit' }, persist: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    await viewRow(user, 'Bandit B');
    await user.click(within(panel('Bandit B')).getByRole('button', { name: 'Drop Bandit B' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Remove Bandit B?' })).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('region', { name: named('Bandit A') })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: named('Bandit B') })).not.toBeInTheDocument();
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

    await viewRow(user, 'Bandit B');
    const input = screen.getByLabelText('Initiative for Bandit B');
    await user.clear(input);
    await user.type(input, '30{Enter}');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/combatants/c2/initiative'))).toBe(true));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Turn order' })).getAllByRole('listitem')[0]).toHaveTextContent('Bandit B'));
    expect(panel('Bandit B')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: named('Bandit A') })).not.toBeInTheDocument();
  });

  it('empty encounter: list empty, no panel, log bar present', async () => {
    stubApi({ empty: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(within(screen.getByRole('list', { name: 'Turn order' })).queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByLabelText(/^Wounds for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Log' })).toBeInTheDocument();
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
        if (url.endsWith('/api/characters')) return ok([]);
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

      expect(await screen.findByText(/Round 5\./)).toBeInTheDocument();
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

  it('an empty encounter puts Add Combatant first', async () => {
    stubApi({ empty: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('heading', { name: 'Add combatants' });
    const log = screen.getByRole('heading', { name: 'Log' });
    expect(add.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Turn order' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('adding the first combatant keeps the add panel and its typed text in place', async () => {
    const user = userEvent.setup();
    stubApi({ empty: true, statblocks: true, doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const search = screen.getByLabelText('Search stat blocks');
    await user.type(search, 'ban');
    await user.click(await screen.findByRole('button', { name: 'Add Bandit' }));
    await screen.findByRole('button', { name: 'Drop Bandit A' });
    expect(screen.getByLabelText('Search stat blocks')).toBe(search);
    expect(search).toHaveValue('ban');
    const add = screen.getByRole('heading', { name: 'Add combatants' });
    expect(screen.getByRole('list', { name: 'Turn order' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('shortcuts do nothing while a dialog is open', async () => {
    const user = userEvent.setup();
    const e = encounter();
    const calls = stubApi({ doc: { combatants: [...e.document.combatants, manualEntry] }, resolutions: { m1: manualResolution } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await viewRow(user, 'Reinforcements');
    await user.click(screen.getByRole('button', { name: 'Drop Reinforcements' }));
    screen.getByRole('dialog', { name: 'Remove Reinforcements?' });
    await user.keyboard('n');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('with combatants Add Combatant stays below the turn order', async () => {
    stubApi({ doc: { mode: 'edit' } });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('heading', { name: 'Add combatants' });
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
    await user.click(screen.getByRole('button', { name: 'Drop Bandit A' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove Bandit A?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Drop Bandit A' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Drop Bandit A' }));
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
      expect(screen.getByRole('heading', { name: 'Add combatants' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Drop Bandit A' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Next turn' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: /Apply damage to/ })).not.toBeInTheDocument();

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

    it('Run in combat hides rename and Add combatants, keeps the turn and roll controls, and Edit switches back', async () => {
      const { user, calls } = await load();
      expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByLabelText('Encounter name')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Add combatants' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Drop Bandit A' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next turn' })).toBeInTheDocument();
      expect(screen.getByLabelText('Initiative for Bandit A')).toHaveValue(10);
      await user.click(screen.getByRole('button', { name: 'Add entry…' }));
      expect(screen.getByRole('form', { name: 'Add a manual entry' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Edit' }));
      await waitFor(() => expect(posts(calls, '/mode')).toHaveLength(1));
      expect(posts(calls, '/mode')[0]!.body).toEqual({ mode: 'edit' });
    });

    it('setup: a row initiative commits through the initiative route', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      const input = screen.getByLabelText('Initiative for Bandit B');
      await user.clear(input);
      await user.type(input, '23{Enter}');
      await waitFor(() => expect(posts(calls, '/combatants/c2/initiative')).toHaveLength(1));
      // Let the response land and focus move on: a second send would show up here.
      await screen.findByLabelText('Initiative for Bandit B');
      await user.tab();
      await user.tab();
      expect(posts(calls, '/combatants/c2/initiative')).toEqual([
        expect.objectContaining({ method: 'PUT', body: { initiative: 23 } }),
      ]);
    });

    it('a refused row initiative resets the input to the server value', async () => {
      const { user, calls } = await load({
        doc: setupDoc(),
        initiativeError: { code: 'invalid_initiative', message: 'initiative is a whole number from 0 to 999; got 1000.', field: 'initiative' },
      });
      const input = screen.getByLabelText('Initiative for Bandit B');
      await user.clear(input);
      await user.type(input, '1000{Enter}');
      await waitFor(() => expect(posts(calls, '/combatants/c2/initiative')).toHaveLength(1));
      await waitFor(() => expect(screen.getByLabelText('Initiative for Bandit B')).toHaveValue(10));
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

    it('setup: Start round 1 is disabled while a named initiative is unset, and says who', async () => {
      await load({ doc: setupDoc(null) });
      const start = screen.getByRole('button', { name: 'Start round 1' });
      expect(start).toBeDisabled();
      expect(start).toHaveAccessibleDescription(/Bandit A/);
      expect(start).not.toHaveAccessibleDescription(/Reinforcements/);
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

    it('a half-typed condition does not follow the selection to the next combatant', async () => {
      const { user } = await load({ doc: setupDoc() });
      await user.type(screen.getByLabelText('Add condition to Bandit A'), 'Stun');
      await user.click(screen.getByRole('button', { name: /^Bandit B/ }));
      expect(screen.getByLabelText('Add condition to Bandit B')).toHaveValue('');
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

    it('a blank manual initiative is missing, never sent as 0', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      await user.click(screen.getByRole('button', { name: 'Add entry…' }));
      const form = screen.getByRole('form', { name: 'Add a manual entry' });
      await user.type(within(form).getByLabelText('Entry name'), 'Trap springs');
      await user.click(within(form).getByRole('button', { name: 'Add entry' }));
      expect(posts(calls, '/combatants')).toHaveLength(0);
    });

    it('a manual entry posts the manual ref, label and initiative', async () => {
      const { user, calls } = await load({ doc: setupDoc() });
      await user.click(screen.getByRole('button', { name: 'Add entry…' }));
      const form = screen.getByRole('form', { name: 'Add a manual entry' });
      await user.type(within(form).getByLabelText('Entry name'), 'Trap springs');
      await user.type(within(form).getByLabelText('Entry initiative'), '12');
      await user.click(within(form).getByRole('button', { name: 'Add entry' }));
      await waitFor(() => expect(posts(calls, '/combatants')).toHaveLength(1));
      expect(posts(calls, '/combatants')[0]!.body).toEqual({ ref: { type: 'manual' }, label: 'Trap springs', initiative: 12 });
    });

    it('a manual row is italic, tagged "manual", and its panel has no wounds, roll or stat block', async () => {
      const { user } = await load({ doc: { ...setupDoc(), phase: 'combat', round: 1 } });
      const row = within(screen.getByRole('list', { name: 'Turn order' })).getByRole('button', { name: named('Reinforcements') }).closest('li')!;
      expect(within(row).getByText('manual')).toBeInTheDocument();
      expect(row).toHaveClass('italic');
      expect(within(row).getByLabelText('Initiative for Reinforcements')).toHaveValue(5);
      await viewRow(user, 'Reinforcements');
      const view = panel('Reinforcements');
      expect(within(view).getByLabelText('Notes for Reinforcements')).toHaveValue('From the north');
      expect(within(view).getByRole('button', { name: 'Drop Reinforcements' })).toBeInTheDocument();
      expect(within(view).queryByLabelText(/Wounds for/)).not.toBeInTheDocument();
      expect(within(view).queryByRole('region', { name: 'Bandit' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Roll for/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: /Apply damage to/ })).not.toBeInTheDocument();
    });

    const hansDoc = {
      doc: { combatants: [combatant('c1', 'Hans', 12, 12, { type: 'character', id: 'ch1' }), combatant('c2', 'Bandit B', 5)] },
      resolutions: {
        c1: resolved('Unhurt', { kind: 'character', rollRef: { kind: 'character', id: 'ch1', slug: null }, characterState: { fortune: 2, fate: 2, insanity: 0 } }),
      },
    };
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
      await user.click(screen.getByRole('button', { name: 'Add entry…' }));
      expect(screen.getByLabelText('Entry initiative')).toHaveAttribute('max', '999');
      expect(screen.getByLabelText('Initiative for Bandit A')).toHaveAttribute('max', '999');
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

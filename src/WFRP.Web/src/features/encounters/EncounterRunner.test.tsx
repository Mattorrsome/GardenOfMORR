import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { EncounterRunner } from './EncounterRunner';
import type { EncounterResponse } from './schemas';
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

function combatant(id: string, label: string, current: number, max = 12, ref: object = { type: 'statblock', slug: 'bandit' }) {
  return { id, label, ref, wounds: { current, max }, conditions: [], criticalValue: 0, notes: '', initiative: 10 };
}

function resolved(woundState: string, extra: object = {}) {
  return {
    status: 'resolved', kind: 'statBlock', name: 'Bandit', rollRef: { kind: 'statBlock', id: null, slug: 'bandit' },
    character: null, statBlock: banditBlock, disabledBookCode: null, characterState: null, woundState, missingId: null,
    hitLocations: ['Head', 'Right Arm', 'Left Arm', 'Body', 'Right Leg', 'Left Leg'], ...extra,
  };
}

const unresolved = {
  status: 'unresolved', kind: null, name: null, rollRef: null, character: null, statBlock: null,
  disabledBookCode: null, characterState: null, woundState: 'HeavilyWounded', missingId: 'gone-id', hitLocations: null,
};

function encounter(): EncounterResponse {
  return {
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
      c1: resolved('Unhurt'), c2: resolved('LightlyWounded'), c3: resolved('AtZero'), c4: unresolved,
    },
  } as EncounterResponse;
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

function stubApi(options: { damage?: object; damageError?: object; damageErrorOnce?: boolean; empty?: boolean; statblocks?: boolean } = {}) {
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
    if (url.endsWith('/api/encounters/e1') && method === 'PUT') return { ok: true, status: 200, json: async () => body };
    if (url.endsWith('/api/encounters/e1')) {
      const e = encounter();
      if (options.empty) {
        e.document.combatants = [];
        e.resolutions = {};
      }
      return ok(e);
    }
    if (url.endsWith('/api/characters')) return ok([]);
    if (url.endsWith('/api/encounters/e1/combatants')) return ok(encounter());
    if (url.includes('/api/statblocks')) return ok({ items: options.statblocks ? [BANDIT_ITEM] : [], total: 0, booksExplicitlyEmpty: false });
    if (url.endsWith('/api/roll/attack'))
      return ok({
        attacker: { name: 'Bandit A' }, defender: { name: 'Bandit B' }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 10, target: 40,
        success: true, degrees: 3, autoHit: false, hit: true,
        hitResult: {
          locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
          furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
          effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null,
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

describe('EncounterRunner', () => {
  it('shows current / max, a text label and an icon for every wound state', async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    const rows = screen.getAllByRole('listitem').filter((li) => li.querySelector('h3'));
    const text = (i: number) => rows[i]!.textContent ?? '';
    expect(text(0)).toContain('12 / 12');
    expect(text(0)).toContain('Unhurt');
    expect(text(1)).toContain('5 / 12');
    expect(text(1)).toContain('Lightly Wounded');
    expect(text(1)).toContain('◐');
    expect(text(2)).toContain('0 / 12');
    expect(text(2)).toContain('At 0 wounds');
    expect(text(2)).toContain('✕');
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
      const ghost = screen.getByRole('heading', { name: 'Ghost' }).closest('li')!;
      await user.click(within(ghost).getByRole('button', { name: 'Roll for this one' }));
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

    const ghost = screen.getByRole('heading', { name: 'Ghost' }).closest('li')!;
    await user.click(within(ghost).getByRole('button', { name: 'Roll for this one' }));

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

    await user.keyboard('n');
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    const put = calls.find((c) => c.method === 'PUT')!.body as { activeIndex: number };
    expect(put.activeIndex).toBe(1);
  });

  it('shows a single-combatant focus view below tablet', async () => {
    const user = userEvent.setup();
    stubApi();
    stubMatchMedia(false);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    expect(screen.getAllByRole('heading', { level: 3 }).filter((h) => /Bandit|Ghost/.test(h.textContent ?? ''))).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Next combatant' }));
    expect(screen.getByRole('heading', { name: 'Bandit B' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bandit A' })).not.toBeInTheDocument();
  });

  it('keeps stat blocks closed until the disclosure button is pressed', async () => {
    const user = userEvent.setup();
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });

    const toggle = screen.getByRole('button', { name: 'Stat block for Bandit A' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // data-state turns the button's caret (open/close = arrow, 2026-11-15 button scheme).
    expect(toggle).toHaveAttribute('data-state', 'closed');
    expect(toggle.querySelector('.caret')).not.toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('data-state', 'open');
    expect(screen.getAllByText('Bandit').length).toBeGreaterThan(0);
    expectEveryButtonHasTooltip(document.body);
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
    stubApi({ empty: true });
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('heading', { name: 'Add combatants' });
    const log = screen.getByRole('heading', { name: 'Log' });
    expect(add.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next turn' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('adding the first combatant keeps the add panel and its typed text in place', async () => {
    const user = userEvent.setup();
    stubApi({ empty: true, statblocks: true });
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
    expect(screen.getByRole('button', { name: 'Next turn' }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('shortcuts do nothing while a dialog is open', async () => {
    const user = userEvent.setup();
    const calls = stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: 'Drop Bandit A' }));
    screen.getByRole('dialog', { name: 'Remove Bandit A?' });
    await user.keyboard('n');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('with combatants Add Combatant stays below the roll area', async () => {
    stubApi();
    stubMatchMedia(true);
    renderRunner();
    await screen.findByRole('heading', { name: 'Ambush' });
    const add = screen.getByRole('heading', { name: 'Add combatants' });
    expect(screen.getByRole('heading', { name: /^Roll for/ }).compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    const calls = stubApi();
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
});

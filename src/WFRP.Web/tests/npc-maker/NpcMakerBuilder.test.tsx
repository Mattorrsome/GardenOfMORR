import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ToastProvider } from '../../src/features/shared/Toast';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { NpcMakerBuilder } from '../../src/features/npc-maker/NpcMakerBuilder';
import { EMPTY_NPC_DRAFT } from '../../src/features/npc-maker/npcDraftAdapter';
import type { NpcDraft } from '../../src/lib/schemas';
import { expectEveryButtonHasTooltip } from '../../src/test/expectButtonTooltips';
import { outlawAdvancement } from '../../src/features/advancement/__fixtures__/advancement';
import { casterStatBlock } from '../../src/features/stat-block/__fixtures__/characterStatBlock';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

type FetchCall = { method: string; url: string; body?: unknown };

/** Routes each fetch by matching the request URL + method against the given handlers, and logs
 * every call so a test can assert which endpoints were (or weren't) hit. */
function stubFetch(
  handlers: Record<string, unknown>,
  calls: FetchCall[] = [],
): FetchCall[] {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(init.body as string) : undefined });
      const match = Object.entries(handlers).find(([pattern]) => url.includes(pattern));
      if (!match) throw new Error(`Unhandled fetch in test: ${method} ${url}`);
      const [, body] = match;
      return { ok: true, status: 200, json: async () => (typeof body === 'function' ? body() : body) };
    }),
  );
  return calls;
}

describe('NpcMakerBuilder -- dice roll round trip', () => {
  it('clicking a step dice button POSTs to /api/npcs/generate and the response replaces the draft', async () => {
    stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/npcs/generate': { ...EMPTY_NPC_DRAFT, sex: 'female' },
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    // Step 1 (Sex) starts unrolled -- the dice button is present and step row 1 is empty.
    expect(await screen.findByRole('button', { name: 'Randomise Sex' })).toBeInTheDocument();
    expectEveryButtonHasTooltip(document.body);

    await user.click(screen.getByRole('button', { name: 'Randomise Sex' }));

    // The mocked /api/npcs/generate response ("sex": "female") is what the draft/preview now
    // reflects -- proof the click actually round-tripped through the API, not just a UI toggle.
    expect(await screen.findByText('Female')).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- a failed roll is never silent', () => {
  it('a signed-out 401 from /api/npcs/generate renders an alert telling the user to sign in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/npcs/generate')) {
          return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => { throw new Error('empty body'); } };
        }
        const body = url.includes('/api/auth/antiforgery-token') ? { token: 'test-token' } : [];
        return { ok: true, status: 200, json: async () => body };
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Randomise all' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/sign in/i);
  });
});

describe('NpcMakerBuilder -- save routing (reopening an existing NPC)', () => {
  it('the preview pane is not its own scroll box', async () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(
      <NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} initialName="Grethe" />,
      { route: '/npcs/new', path: '/npcs/new' },
    );

    const pane = await screen.findByRole('region', { name: 'Preview' });
    expect(pane.querySelector('.lg\\:overflow-y-auto')).toBeNull();
  });

  it('saving a freshly-generated (not-yet-saved) draft POSTs to /api/characters', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/characters': {
        id: 'new-id', schemaVersion: 2, name: 'Grethe', document: {}, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} initialName="Grethe" />,
      { route: '/npcs/new', path: '/npcs/new' },
    );

    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/characters')).toBe(true));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('saving an NPC reopened at /npcs/:id updates that same row via PUT, not a new POST', async () => {
    const existingId = 'existing-npc-id';
    const document = {
      schemaVersion: 2, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female',
      books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
      notes: '', shallyaMercyUsed: false,
    };
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      [`/api/characters/${existingId}`]: {
        id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });

    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT' && c.url === `/api/characters/${existingId}`)).toBe(true),
    );
    // Never a second, brand-new character forked off the one being edited.
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/characters')).toBe(false);
  });

  it("a re-save keeps the saved copy's notes, play state and added trappings (spec goal 7)", async () => {
    const existingId = 'existing-npc-id';
    const document = {
      schemaVersion: 4, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female',
      books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [{ weaponSlug: 'sword', craftsmanship: 'Good', equipped: true }], armour: [], trappings: [], money: { gc: 5, s: 0, p: 0 } },
      textTrappings: [{ text: 'Lucky Charm', quantity: 1 }],
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 6, insanity: 1, fate: 2, fortune: 0 }, xp: { total: 0, spent: 0 },
      notes: 'Hates Hans.', shallyaMercyUsed: false,
    };
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      [`/api/characters/${existingId}`]: {
        id: existingId, schemaVersion: 4, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });

    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({
      notes: 'Hates Hans.',
      state: { wounds: 6, insanity: 1, fate: 2, fortune: 0 },
      equipment: { weapons: [{ weaponSlug: 'sword', craftsmanship: 'Good', equipped: true }], money: { gc: 5, s: 0, p: 0 } },
      textTrappings: [{ text: 'Lucky Charm', quantity: 1 }],
    });
  });

  it('a saved NPC offers an Export dialog with three formats; an unsaved draft offers none', async () => {
    // jsdom has no <dialog>.showModal.
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    const existingId = 'export-npc-id';
    const document = {
      schemaVersion: 2, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female',
      books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
      notes: '', shallyaMercyUsed: false,
    };
    stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}`]: {
        id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });
    const user = userEvent.setup();
    const saved = renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });
    await user.click(await screen.findByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export Grethe Vogel' });
    expect(within(dialog).getAllByRole('radio')).toHaveLength(3);
    saved.unmount();

    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} />, { route: '/npcs/new', path: '/npcs/new' });
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });

  describe('a locked NPC (logged purchases)', () => {
    const lockedId = 'locked-npc-id';
    const lockedDocument = {
      schemaVersion: 4, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female',
      books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, freeAdvance: null, skills: [], talents: [{ talentSlug: 'hardy', times: 1, source: 'specialTraining' }],
      careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: {}, purchases: [{ kind: 'specialTrainingTalent', target: 'hardy', spec: null, xp: 0 }] }],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
      notes: '', shallyaMercyUsed: false,
    };
    const row = { id: lockedId, schemaVersion: 4, name: 'Grethe Vogel', document: lockedDocument, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1 };
    // An NPC has no XP (null), so no XP strip.
    const advancement = { ...outlawAdvancement, xp: null };
    type Call = { method: string; url: string; body?: Record<string, unknown>; headers?: Record<string, string> };

    function stubLocked(): Call[] {
      const calls: Call[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        const body = init?.body ? JSON.parse(init.body as string) : undefined;
        calls.push({ method, url, body, headers: init?.headers as Record<string, string> | undefined });
        const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
        if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
        if (url.includes('/api/settings/books')) return ok([]);
        if (url.includes('/api/npcs/options')) return ok({ races: [], startingCareers: [], otherCareers: [], creatureCareers: [], randomTalents: [] });
        if (url.includes('/api/npcs/generate')) return ok({ ...EMPTY_NPC_DRAFT, sex: 'female', race: 'human' });
        if (url.endsWith('/advancement')) return ok(advancement);
        if (url.endsWith('/statblock')) return ok(casterStatBlock());
        if (url.endsWith(`/api/characters/${lockedId}`)) return ok(method === 'PUT' ? { ...row, name: body.name, document: body, version: 2 } : row);
        throw new Error(`Unhandled fetch in test: ${method} ${url}`);
      }));
      return calls;
    }
    const renderLocked = () => renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${lockedId}`, path: '/npcs/:id' });

    it("opens on Advancement and shows the server's lock note; axe clean on both tabs", async () => {
      stubLocked();
      const user = userEvent.setup();
      const { container } = renderLocked();

      const advancementTab = await screen.findByRole('tab', { name: 'Advancement' });
      await waitFor(() => expect(advancementTab).toHaveAttribute('aria-selected', 'true'));
      expect(await screen.findAllByRole('button', { name: 'Buy BS +5%' })).not.toHaveLength(0);
      expect(screen.queryByLabelText('Award XP')).not.toBeInTheDocument();
      expectEveryButtonHasTooltip(document.body);
      expect((await axe(container)).violations).toEqual([]);

      await user.click(screen.getByRole('tab', { name: 'Creation' }));
      expect(screen.getByText(outlawAdvancement.lockNote!)).toBeVisible();
      expect(screen.queryByText('Creation steps are locked once advancement has started.')).not.toBeInTheDocument();
      expectEveryButtonHasTooltip(document.body);
      expect((await axe(container)).violations).toEqual([]);
    });

    it('has no Advances box; locked steps are disabled', async () => {
      stubLocked();
      const user = userEvent.setup();
      renderLocked();

      await user.click(await screen.findByRole('tab', { name: 'Creation' }));
      expect(screen.queryByRole('textbox', { name: 'Advances' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
    });

    it('can be renamed: Save PUTs the stored document with the new name only', async () => {
      const calls = stubLocked();
      const user = userEvent.setup();
      renderLocked();

      await user.type(await screen.findByDisplayValue('Grethe Vogel'), ' the Bold');
      const save = screen.getByRole('button', { name: 'Save' });
      await waitFor(() => expect(save).toBeEnabled());
      await user.click(save);

      await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
      const put = calls.find((c) => c.method === 'PUT')!;
      expect(put.headers?.['If-Match']).toBe('"1"');
      expect(put.body).toEqual({ ...lockedDocument, name: 'Grethe Vogel the Bold' });
    });

    it('the preview toggle is in the bar', async () => {
      stubLocked();
      const user = userEvent.setup();
      renderLocked();

      const bar = await screen.findByRole('group', { name: 'Page actions' });
      const toggle = within(bar).getByRole('button', { name: 'Preview' });
      expect(screen.getByRole('region', { name: 'Preview' })).toBeInTheDocument();
      await user.click(toggle);
      expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument();
    });
  });

  it('reopening a bestiary NPC asks the server for its entry content, so the preview and the next save keep it', async () => {
    const existingId = 'gor-npc-id';
    const document = {
      schemaVersion: 4, name: 'Gor', kind: 'npc', race: null, sex: null, books: ['OWB'],
      baseCharacteristics: { WS: 35, BS: 25, S: 35, T: 45, Ag: 30, Int: 25, WP: 30, Fel: 25, A: 1, W: 11, M: 5, Mag: 0, IP: 0, FP: 0 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 11, insanity: 0, fate: 0, fortune: 0 }, xp: { total: 0, spent: 0 },
      notes: '', shallyaMercyUsed: false, statBlockSlug: 'gor',
    };
    const horns = {
      groupIndex: 0, slug: 'horns', name: 'Horns', class: 'Natural', damageFormula: 'SB', damage: 3,
      specialRule: null, range: null, reload: null, twoHanded: false, quantity: null, note: null,
      qualities: [], displayName: 'Horns',
    };
    const generateBodies: { draft: { statBlockSlug: string | null } }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
        if (url.includes('/api/settings/books')) return ok([]);
        if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
        if (url.includes('/api/npcs/options')) return ok(OPTIONS);
        if (url.includes('/api/npcs/generate')) {
          const body = JSON.parse(init!.body as string) as { draft: NpcDraft };
          generateBodies.push(body);
          return ok({
            ...body.draft,
            entry: { skills: [], talents: [], weapons: [horns], armour: [], trappings: [], specialRules: [], lores: [], spells: [] },
          });
        }
        if (url.includes(`/api/characters/${existingId}`)) {
          return ok({ id: existingId, schemaVersion: 4, name: 'Gor', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1 });
        }
        throw new Error(`Unhandled fetch in test: ${url}`);
      }),
    );
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });

    await waitFor(() => expect(generateBodies.at(0)?.draft.statBlockSlug).toBe('gor'));
    expect(await screen.findByText('Horns')).toBeInTheDocument();
  });
});

const OPTIONS = {
  sexes: ['female', 'male'],
  races: ['human', 'halfling', 'dwarf', 'wood-elf'],
  characteristics: null,
  wounds: null,
  fate: null,
  randomTalentCount: 0,
  randomTalents: [],
  startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }],
  otherCareers: [{ slug: 'outlaw-chief', name: 'Outlaw Chief' }],
  freeAdvanceKeys: [],
  creatureCareers: [],
};

/** Like `stubFetch`, but records each POST body to `/api/npcs/generate` so a test can assert what
 * the picker actually sent. */
function stubPickerFetch(draftResponse: unknown = EMPTY_NPC_DRAFT, options: unknown = OPTIONS): Record<string, unknown>[] {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.includes('/api/settings/books')) return ok([]);
      if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
      if (url.includes('/api/npcs/options')) return ok(options);
      if (url.includes('/api/npcs/generate')) {
        bodies.push(JSON.parse(init!.body as string) as Record<string, unknown>);
        return ok(draftResponse);
      }
      throw new Error(`Unhandled fetch in test: ${url}`);
    }),
  );
  return bodies;
}

/** True when `a` comes before `b` in the document. */
const precedes = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('NpcMakerBuilder -- an unlocked saved NPC mid-write', () => {
  // jsdom has no <dialog> modal API (the Add item dialog opens and closes).
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });
  const npcId = 'open-npc-id';
  const document = {
    schemaVersion: 4, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female',
    books: ['WFRPCore'],
    baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
    advances: {}, freeAdvance: null, skills: [], talents: [],
    careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: {}, purchases: [] }],
    equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
    spells: [], vampire: null, insanities: [], injuries: [],
    state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
    notes: '', shallyaMercyUsed: false,
  };
  const row = { id: npcId, schemaVersion: 4, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1 };

  /** The saved NPC with its PUT held until `release`; every other route answers at once. */
  const stubHeldPut = () => {
    let release: () => void = () => {};
    const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
      if (url.includes('/api/settings/books')) return ok([]);
      if (url.includes('/api/npcs/options')) return ok({ races: [], startingCareers: [], otherCareers: [], creatureCareers: [], randomTalents: [] });
      if (url.includes('/api/npcs/generate')) return ok({ ...EMPTY_NPC_DRAFT, sex: 'female', race: 'human' });
      if (url.endsWith('/advancement')) return ok({ ...outlawAdvancement, xp: null, locked: false, lockNote: null });
      if (url.endsWith('/statblock')) return ok(casterStatBlock());
      if (/\/api\/(weapons|armour|trappings)$/.test(url)) return ok([]);
      if (url.endsWith(`/api/characters/${npcId}`)) {
        if (method !== 'PUT') return ok(row);
        const body = JSON.parse(init!.body as string);
        return new Promise((resolve) => {
          release = () => resolve(ok({ ...row, document: body, version: 2 }));
        });
      }
      throw new Error(`Unhandled fetch in test: ${method} ${url}`);
    }));
    return { release: () => release() };
  };

  it('a saved NPC opens on Advancement; there Randomise all and Random name are aria-disabled, on Creation they are enabled', async () => {
    stubHeldPut();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${npcId}`, path: '/npcs/:id' });

    const adv = await screen.findByRole('tab', { name: 'Advancement' });
    await waitFor(() => expect(adv).toHaveAttribute('aria-selected', 'true'));
    const all = screen.getByRole('button', { name: 'Randomise all' });
    const name = screen.getByRole('button', { name: 'Random name' });
    expect(all).toHaveAttribute('aria-disabled', 'true');
    expect(name).toHaveAttribute('aria-disabled', 'true');
    await user.hover(all);
    expect(all).toHaveAccessibleDescription('Switch to Creation to randomise');
    await user.hover(name);
    expect(name).toHaveAccessibleDescription('Switch to Creation to randomise');

    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    expect(screen.getByRole('button', { name: 'Randomise all' })).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Random name' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('the first save of a new NPC stays on Creation instead of jumping to Advancement', async () => {
    stubHeldPut();
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      url === '/api/characters' && init?.method === 'POST'
        ? { ok: true, status: 200, json: async () => row }
        : stubbed(url, init));
    const user = userEvent.setup();
    renderWithProviders(<div><NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} initialName="Grethe Vogel" /></div>, {
      route: '/npcs/new', path: '/npcs/new',
      extraRoutes: [{ path: '/npcs/:id', element: <NpcMakerBuilder /> }],
    });
    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    const adv = await screen.findByRole('tab', { name: 'Advancement' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument());
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveAttribute('aria-selected', 'true');
    expect(adv).toHaveAttribute('aria-selected', 'false');
  });

  it('the steps are disabled while a trapping save is in flight', async () => {
    const { release } = stubHeldPut();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${npcId}`, path: '/npcs/:id' });

    await user.click(await screen.findByRole('tab', { name: 'Creation' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeEnabled());
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    await user.click(screen.getByRole('button', { name: /^Add item/ }));
    await user.type(screen.getByLabelText('Text trapping'), 'Lucky Charm');
    await user.click(screen.getByRole('button', { name: 'Add text trapping' }));
    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).toBeNull();

    await act(async () => release());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
  });

  it('Save is disabled while a trapping save is in flight', async () => {
    const { release } = stubHeldPut();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${npcId}`, path: '/npcs/:id' });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    await user.click(screen.getByRole('button', { name: /^Add item/ }));
    await user.type(screen.getByLabelText('Text trapping'), 'Lucky Charm');
    await user.click(screen.getByRole('button', { name: 'Add text trapping' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await act(async () => release());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  });
});

describe('NpcMakerBuilder -- top bar and Back (2026-11-15 feedback)', () => {
  beforeAll(() => {
    // jsdom may lack the modal API (the Export and Discard dialogs).
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  const existingId = 'bar-npc-id';
  const document = {
    schemaVersion: 2, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female', books: ['WFRPCore'],
    baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
    advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
    equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
    spells: [], vampire: null, insanities: [], injuries: [],
    state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 }, notes: '', shallyaMercyUsed: false,
  };
  const row = (version = 1, name = 'Grethe Vogel') => ({
    id: existingId, schemaVersion: 2, name, document: { ...document, name }, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version,
  });
  /** A saved NPC: GET serves the row; PUT answers `putStatus` (200 = the row at version 2). A 409
   * means someone else saved, so every GET after it serves their copy. */
  const stubSaved = (putStatus = 200) => {
    let conflicted = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.includes('/api/settings/books')) return ok([]);
      if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
      if (url.includes('/api/npcs/options')) return ok(OPTIONS);
      if (url.includes('/api/npcs/generate')) return ok({ ...EMPTY_NPC_DRAFT, race: 'human', sex: 'male' });
      if (url.endsWith(`/api/characters/${existingId}`) && method === 'PUT') {
        if (putStatus === 200) return ok(row(2));
        conflicted = true;
        return { ok: false, status: 409, statusText: 'Conflict', json: async () => ({ code: 'edit_conflict', message: 'Changed elsewhere.', field: null }) };
      }
      if (url.endsWith(`/api/characters/${existingId}`)) return ok(conflicted ? row(2, 'Grethe Elsewhere') : row());
      throw new Error(`Unhandled fetch in test: ${method} ${url}`);
    }));
  };
  const withList = { extraRoutes: [{ path: '/npcs', element: <p>The NPC list</p> }] };
  const renderNew = () =>
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} initialName="" />, { route: '/npcs/new', path: '/npcs/new', ...withList });
  const renderSaved = () => renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id', ...withList });

  it('a blank unsaved draft hints how to begin; a picked race or a saved NPC does not', async () => {
    stubPickerFetch();
    const blank = renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} initialName="" />, { route: '/npcs/new', path: '/npcs/new', ...withList });
    expect(await screen.findByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).toBeInTheDocument();
    blank.unmount();

    stubPickerFetch();
    const picked = renderNew();
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).not.toBeInTheDocument();
    picked.unmount();

    stubSaved();
    renderSaved();
    await screen.findByRole('button', { name: 'Export' });
    expect(screen.queryByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).not.toBeInTheDocument();
  });

  it('a draft seeded from a stat block with no race, sex or career is not blank: no hint, Save enabled', async () => {
    stubPickerFetch();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, statBlockSlug: 'giant-rat' }} initialName="" />, {
      route: '/npcs/new',
      path: '/npcs/new',
      ...withList,
    });
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.queryByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).not.toBeInTheDocument();
  });

  it('a truly blank draft keeps Save disabled', async () => {
    stubPickerFetch();
    renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} initialName="" />, { route: '/npcs/new', path: '/npcs/new', ...withList });
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('a saved NPC export has no print view or PDF; the bar has no Print View link; unsaved offers none', async () => {
    stubPickerFetch();
    const fresh = renderNew();
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByRole('link', { name: /print view/i })).not.toBeInTheDocument();
    fresh.unmount();

    stubSaved();
    renderSaved();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Export' }));
    expect(screen.queryByRole('link', { name: 'Print View' })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'Export Grethe Vogel' });
    expect(within(dialog).queryByRole('link', { name: /print view/i })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio', { name: /PDF/ })).not.toBeInTheDocument();
  });

  it('the top bar holds Back, Name, Randomise All and Save; Export joins once saved', async () => {
    stubPickerFetch();
    const fresh = renderNew();
    let bar = await screen.findByRole('group', { name: 'Page actions' });
    const back = within(bar).getByRole('button', { name: 'Back to NPCs' });
    const nameBox = within(bar).getByRole('textbox', { name: 'Name' });
    const save = within(bar).getByRole('button', { name: 'Save' });
    expect(within(bar).getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(save).toHaveClass('btn', 'btn-primary');
    expect(precedes(back, nameBox) && precedes(nameBox, save)).toBe(true);
    expect(within(bar).queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    // Above both panes; nothing left under the preview.
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(precedes(bar, preview)).toBe(true);
    expect(within(preview).queryByRole('button')).toBeNull();
    fresh.unmount();

    stubSaved();
    renderSaved();
    bar = await screen.findByRole('group', { name: 'Page actions' });
    const exportButton = await within(bar).findByRole('button', { name: 'Export' });
    expect(precedes(exportButton, within(bar).getByRole('button', { name: 'Save' }))).toBe(true);
  });

  it('an untouched new NPC: Back goes to /npcs without asking', async () => {
    stubPickerFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} initialName="" />, { route: '/npcs/new', path: '/npcs/new', ...withList });
    await user.click(await screen.findByRole('button', { name: 'Back to NPCs' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('The NPC list')).toBeInTheDocument();
  });

  it.each([
    ['a roll', async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Randomise Sex' }))],
    ['a name change', async (user: ReturnType<typeof userEvent.setup>) => user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Grethe')],
  ])('after %s, Back asks first; Discard goes to /npcs', async (_what, change) => {
    stubPickerFetch({ ...EMPTY_NPC_DRAFT, race: 'human', sex: 'male' });
    const user = userEvent.setup();
    renderNew();
    await change(user);
    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(screen.queryByText('The NPC list')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('The NPC list')).toBeInTheDocument();
  });

  it('after Save, Back leaves without asking', async () => {
    stubSaved();
    const user = userEvent.setup();
    renderSaved();
    const nameBox = await screen.findByDisplayValue('Grethe Vogel');
    await user.type(nameBox, ' the Bold');
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('The NPC list')).toBeInTheDocument();
  });

  it('a conflict Reload clears the unsaved mark; the error shows under the bar', async () => {
    stubSaved(409);
    const user = userEvent.setup();
    renderSaved();
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));
    await user.type(await screen.findByDisplayValue('Grethe Vogel'), ' the Bold');
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    const alert = await screen.findByRole('alert');
    const bar = screen.getByRole('group', { name: 'Page actions' });
    expect(precedes(bar, alert) && precedes(alert, screen.getByRole('button', { name: 'Randomise Sex' }))).toBe(true);
    expect(precedes(alert, screen.getByRole('region', { name: 'Preview' }))).toBe(true);

    await user.click(within(alert).getByRole('button', { name: 'Reload' }));
    await screen.findByDisplayValue('Grethe Elsewhere');
    await user.click(screen.getByRole('button', { name: 'Back to NPCs' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('The NPC list')).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- picking a step by hand', () => {
  it('Pick Race shows pill buttons, not a dropdown; Dwarf posts race: "dwarf"', async () => {
    const bodies = stubPickerFetch();
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Pick Race' }));
    const pills = await screen.findByRole('radiogroup', { name: 'Race' });
    expect(screen.queryByRole('combobox', { name: 'Race' })).not.toBeInTheDocument();
    await user.click(within(pills).getByRole('radio', { name: 'Dwarf' }));

    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ race: 'dwarf' }));
  });

  it('hovering a random talent name in the step list shows its rule text', async () => {
    const draft = {
      ...EMPTY_NPC_DRAFT, race: 'human', randomTalents: ['savvy'],
      ruleTexts: { 'talent:savvy': { name: 'Savvy', description: 'Gain +5% Intelligence.' } },
    };
    stubPickerFetch(draft, { ...OPTIONS, randomTalentCount: 2 });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });

    const steps = (await screen.findByRole('button', { name: 'Randomise Random talents' })).closest('div.border-b')!;
    await user.hover(within(steps as HTMLElement).getByText('Savvy'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gain +5% Intelligence.');
  });

  it('Pick Sex pills mark the current sex checked and post the clicked one', async () => {
    const bodies = stubPickerFetch({ ...EMPTY_NPC_DRAFT, sex: 'male' });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, sex: 'male' }} />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Pick Sex' }));
    const pills = await screen.findByRole('radiogroup', { name: 'Sex' });
    expect(within(pills).getByRole('radio', { name: 'Male' })).toHaveAttribute('aria-checked', 'true');
    expect(within(pills).getByRole('radio', { name: 'Female' })).toHaveAttribute('aria-checked', 'false');
    // The selected look (blood fill, bold) is `.pill[aria-checked='true']` in tailwind.css, pinned by
    // tests/design-system/base-inputs.test.ts.
    expect(within(pills).getByRole('radio', { name: 'Male' })).toHaveClass('pill');
    // Already selected: no wasted POST.
    const before = bodies.length;
    await user.click(within(pills).getByRole('radio', { name: 'Male' }));
    expect(bodies.length).toBe(before);
    await user.click(within(pills).getByRole('radio', { name: 'Female' }));

    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ sex: 'female' }));
  });

  it('keeps the open Race picker mounted and focused while the new race options load', async () => {
    stubPickerFetch({ ...EMPTY_NPC_DRAFT, race: 'dwarf' });
    const stubbed = globalThis.fetch as (url: string, init?: RequestInit) => Promise<unknown>;
    // The new race's options never arrive -- the window in which pickers used to unmount.
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) =>
      url.includes('/api/npcs/options') && url.includes('race=dwarf') ? new Promise(() => {}) : stubbed(url, init)));
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Pick Race' }));
    const dwarf = within(await screen.findByRole('radiogroup', { name: 'Race' })).getByRole('radio', { name: 'Dwarf' });
    await user.click(dwarf);

    await waitFor(() => expect(screen.getByText('Dwarf', { selector: 'span' })).toBeInTheDocument());
    expect(dwarf).toBeInTheDocument();
    expect(dwarf).toHaveFocus();
  });

  it('Pick Starting career groups starting and other careers and posts careerSlug', async () => {
    const bodies = stubPickerFetch();
    const user = userEvent.setup();
    const { container } = renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} />, {
      route: '/npcs/new',
      path: '/npcs/new',
    });

    await user.click(await screen.findByRole('button', { name: 'Pick Starting career' }));
    const select = await screen.findByRole('combobox', { name: 'Starting career' });
    expect(within(select).getByRole('group', { name: 'Starting careers' })).toBeInTheDocument();
    expect(within(select).getByRole('group', { name: 'Other careers' })).toBeInTheDocument();

    const results = await axe(container);
    expect(results.violations).toEqual([]);

    await user.selectOptions(select, 'Outlaw Chief');
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ careerSlug: 'outlaw-chief' }));
  });

  it('a bestiary NPC is offered its creature careers in their own group', async () => {
    const bodies = stubPickerFetch(EMPTY_NPC_DRAFT, { ...OPTIONS, creatureCareers: [{ slug: 'brute', name: 'Brute' }] });
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human', statBlockSlug: 'gor' }} />,
      { route: '/npcs/new', path: '/npcs/new' },
    );

    await user.click(await screen.findByRole('button', { name: 'Pick Starting career' }));
    const select = await screen.findByRole('combobox', { name: 'Starting career' });
    const group = within(select).getByRole('group', { name: 'Creature careers' });
    expect(within(group).getByRole('option', { name: 'Brute' })).toBeInTheDocument();
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: [string][] } };
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/api/npcs/options') && url.includes('statBlockSlug=gor'))).toBe(true);

    const results = await axe(container);
    expect(results.violations).toEqual([]);

    await user.selectOptions(select, 'Brute');
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ careerSlug: 'brute' }));
  });

  it('an overridden career offers Restore roll, which posts the rolled slug', async () => {
    const bodies = stubPickerFetch();
    const user = userEvent.setup();
    renderWithProviders(
      <NpcMakerBuilder
        initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human', careerSlug: 'outlaw-chief', careerName: 'Outlaw Chief', rolledCareerSlug: 'outlaw' }}
      />,
      { route: '/npcs/new', path: '/npcs/new' },
    );

    expect(await screen.findByText(/Overridden — rolled Outlaw on Table 2-5: Starting Career\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore roll' }));

    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ careerSlug: 'outlaw' }));
  });

  it('Free Advance with no headroom says so instead of an empty select', async () => {
    stubPickerFetch();
    const user = userEvent.setup();
    renderWithProviders(
      <NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human', careerSlug: 'outlaw', careerName: 'Outlaw' }} />,
      { route: '/npcs/new', path: '/npcs/new' },
    );

    await user.click(await screen.findByRole('button', { name: 'Pick Free Advance' }));

    expect(await screen.findByText("No characteristic in this career's scheme can take a Free Advance.")).toBeInTheDocument();
  });
});

const HUMAN_OPTIONS = {
  ...OPTIONS,
  characteristics: Object.fromEntries(['WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel'].map((k) => [k, { min: 22, max: 40 }])),
  wounds: [10, 11, 12, 13],
  fate: [1, 2, 3],
  randomTalentCount: 2,
  randomTalents: [
    { slug: 'acute-hearing', name: 'Acute Hearing' },
    { slug: 'ambidextrous', name: 'Ambidextrous' },
    { slug: 'coolheaded', name: 'Coolheaded' },
  ],
};

describe('NpcMakerBuilder -- characteristics and random-talent pickers', () => {
  const human = { ...EMPTY_NPC_DRAFT, race: 'human' };

  it('typing WS 35 and pressing Apply posts only that characteristic', async () => {
    const bodies = stubPickerFetch(human, HUMAN_OPTIONS);
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={human} />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Pick Characteristics' }));
    const ws = await screen.findByRole('spinbutton', { name: 'WS' });
    expect(ws).toHaveAttribute('min', '22');
    expect(ws).toHaveAttribute('max', '40');

    await user.type(ws, '35');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(bodies.at(-1)?.characteristics).toEqual({ WS: 35 }));
  });

  it('Human picks two talents; the first pick is absent from the second select', async () => {
    const bodies = stubPickerFetch(human, HUMAN_OPTIONS);
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={human} />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Pick Random talents' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Talent 1' }), 'Ambidextrous');
    const second = screen.getByRole('combobox', { name: 'Talent 2' });
    expect(within(second).queryByRole('option', { name: 'Ambidextrous' })).not.toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.selectOptions(second, 'Coolheaded');

    await waitFor(() => expect(bodies.at(-1)?.randomTalents).toEqual(['ambidextrous', 'coolheaded']));
  });

  it('a race with no random talents shows no Pick button on that row', async () => {
    const dwarf = { ...EMPTY_NPC_DRAFT, race: 'dwarf' };
    stubPickerFetch(dwarf, { ...HUMAN_OPTIONS, randomTalentCount: 0, randomTalents: [] });
    renderWithProviders(<NpcMakerBuilder initialDraft={dwarf} />, { route: '/npcs/new', path: '/npcs/new' });

    await screen.findByRole('button', { name: 'Pick Characteristics' });
    expect(screen.queryByRole('button', { name: 'Pick Random talents' })).not.toBeInTheDocument();
  });

  it.each([['dwarf', 'Dwarfs'], ['wood-elf', 'Wood Elves']])('%s rolls no random talents: row says None and the dice is aria-disabled with that tooltip', async (race, plural) => {
    const draft = { ...EMPTY_NPC_DRAFT, race };
    stubPickerFetch(draft, { ...HUMAN_OPTIONS, randomTalentCount: 0, randomTalents: [] });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });

    const text = `None — ${plural} roll no random talents`;
    expect(await screen.findByText(text)).toBeInTheDocument();
    const dice = screen.getByRole('button', { name: 'Randomise Random talents' });
    expect(dice).toHaveAttribute('aria-disabled', 'true');
    await user.hover(dice);
    expect(dice).toHaveAccessibleDescription(text);
  });

  it('a race that rolls talents keeps its dice enabled and no None text', async () => {
    const draft = { ...EMPTY_NPC_DRAFT, race: 'human' };
    stubPickerFetch(draft, HUMAN_OPTIONS);
    renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });

    await screen.findByRole('button', { name: 'Pick Random talents' });
    expect(screen.getByRole('button', { name: 'Randomise Random talents' })).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(/roll no random talents/)).not.toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- 409 edit_conflict (story 29b)', () => {
  it('a stale save shows an alert; Reload replaces the local draft with the server copy', async () => {
    const existingId = 'conflict-npc-id';
    const document = (name: string) => ({
      schemaVersion: 2, name, kind: 'npc', race: 'human', sex: 'female', books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 }, notes: '', shallyaMercyUsed: false,
    });
    const row = (name: string, version: number) => ({
      id: existingId, schemaVersion: 2, name, document: document(name),
      createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version,
    });
    const puts: Record<string, string>[] = [];
    let gets = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.includes('/api/settings/books')) return ok([]);
      if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
      if (url.endsWith(`/api/characters/${existingId}`) && method === 'PUT') {
        puts.push(init!.headers as Record<string, string>);
        return { ok: false, status: 409, statusText: 'Conflict', json: async () => ({ code: 'edit_conflict', message: 'Changed elsewhere.', field: null }) };
      }
      if (url.endsWith(`/api/characters/${existingId}`)) {
        gets += 1;
        return ok(gets === 1 ? row('Grethe Vogel', 3) : row('Grethe Elsewhere', 4));
      }
      throw new Error(`Unhandled fetch in test: ${method} ${url}`);
    }));
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    const nameInput = await screen.findByDisplayValue('Grethe Vogel');
    await user.clear(nameInput);
    await user.type(nameInput, 'My local edit');
    const saveButton = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/changed somewhere else/);
    expect(puts[0]!['If-Match']).toBe('"3"');

    await user.click(within(alert).getByRole('button', { name: 'Reload' }));

    expect(await screen.findByDisplayValue('Grethe Elsewhere')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('My local edit')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a background refetch never moves the If-Match past the version the draft was loaded from', async () => {
    const existingId = 'refetch-npc-id';
    const row = (version: number) => ({
      id: existingId, schemaVersion: 2, name: 'Grethe Vogel', version,
      createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
      document: {
        schemaVersion: 2, name: 'Grethe Vogel', kind: 'npc', race: 'human', sex: 'female', books: ['WFRPCore'],
        baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
        advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
        equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
        spells: [], vampire: null, insanities: [], injuries: [],
        state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 }, notes: '', shallyaMercyUsed: false,
      },
    });
    let version = 3;
    const puts: Record<string, string>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.includes('/api/settings/books')) return ok([]);
      if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
      if (url.endsWith(`/api/characters/${existingId}`) && method === 'PUT') {
        puts.push(init!.headers as Record<string, string>);
        return ok(row(version + 1));
      }
      if (url.endsWith(`/api/characters/${existingId}`)) return ok(row(version));
      throw new Error(`Unhandled fetch in test: ${method} ${url}`);
    }));
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<NpcMakerBuilder />, { route: `/npcs/${existingId}`, path: '/npcs/:id' });

    await screen.findByDisplayValue('Grethe Vogel');
    const saveButton = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    version = 7; // another tab saved
    await queryClient.refetchQueries({ queryKey: ['character', existingId] });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]!['If-Match']).toBe('"3"');
  });
});

describe('NpcMakerBuilder -- loading and load failures', () => {
  /** Characters endpoint answers with `status`; every other endpoint is an empty 200. */
  function stubLoad(status: number, calls: FetchCall[] = []) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url });
        if (url.includes('/api/characters/npc-1')) {
          return { ok: false, status, statusText: 'x', json: async () => ({ code: 'boom', message: 'nope' }) };
        }
        return { ok: true, status: 200, json: async () => (url.includes('/api/settings/books') ? [] : {}) };
      }),
    );
    return calls;
  }

  it('a 404 on /npcs/:id renders the Not found panel as the page heading', async () => {
    stubLoad(404);
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/npc-1', path: '/npcs/:id' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('a 500 on /npcs/:id says it could not load the NPC, and Try again refetches', async () => {
    const calls = stubLoad(500);
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/npc-1', path: '/npcs/:id' });

    expect(await screen.findByText("We couldn't load this NPC.")).toBeInTheDocument();
    const loads = () => calls.filter((c) => c.url === '/api/characters/npc-1').length;
    const before = loads();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(loads()).toBeGreaterThan(before));
  });

  it('the preview dims and says Updating… while a roll is pending, keeping its content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/npcs/generate')) return new Promise(() => {});
        const body = url.includes('/api/auth/antiforgery-token') ? { token: 't' } : [];
        return { ok: true, status: 200, json: async () => body };
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Randomise all' }));

    expect(await screen.findByText('Updating…')).toBeInTheDocument();
    const region = screen.getByText('Updating…').closest('[aria-busy]')!;
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(within(region as HTMLElement).getByText('Unnamed NPC')).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- options loading is page-level only the first time', () => {
  it('shows the page loader while the first options load is pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('/api/npcs/options')
          ? new Promise(() => {})
          : Promise.resolve({ ok: true, status: 200, json: async () => [] }),
      ),
    );
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
  });

  it('a later options change (new race) keeps the builder up instead of the page loader', async () => {
    let optionCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/npcs/options')) {
          optionCalls += 1;
          if (optionCalls > 1) return new Promise(() => {});
        }
        const body = url.includes('/api/auth/antiforgery-token') ? { token: 't' } : url.includes('/api/npcs/options') ? {} : url.includes('/api/npcs/generate') ? { ...EMPTY_NPC_DRAFT, race: 'dwarf' } : [];
        return Promise.resolve({ ok: true, status: 200, json: async () => body });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/new', path: '/npcs/new' });

    await user.click(await screen.findByRole('button', { name: 'Randomise all' }));
    await waitFor(() => expect(optionCalls).toBeGreaterThan(1));
    await new Promise((r) => setTimeout(r, 400)); // past the loader's 200ms delay

    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('a failed NPC load shows the error panel even while options never resolve', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/api/npcs/options')) return new Promise(() => {});
        if (url.includes('/api/characters/npc-1'))
          return Promise.resolve({ ok: false, status: 500, statusText: 'x', json: async () => ({ code: 'boom', message: 'nope' }) });
        return Promise.resolve({ ok: true, status: 200, json: async () => [] });
      }),
    );
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/npc-1', path: '/npcs/:id' });

    expect(await screen.findByText("We couldn't load this NPC.")).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- signed-out save keeps the work', () => {
  it('a 401 on save shows the signed-out notice with new-tab sign-in links and keeps the typed name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/characters' && init?.method === 'POST') {
          return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => { throw new Error('empty body'); } };
        }
        const body = url.includes('/api/auth/antiforgery-token') ? { token: 'test-token' } : [];
        return { ok: true, status: 200, json: async () => body };
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} initialName="Grethe" />,
      { route: '/npcs/new', path: '/npcs/new' },
    );
    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/signed out/i);
    for (const link of within(alert).getAllByRole('link')) expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByLabelText('Name')).toHaveValue('Grethe');
  });
});

describe('NpcMakerBuilder -- Save keeps the NPC; reopening restores picks', () => {
  const option = (slug: string) => ({ slug, label: slug, characteristic: null, specialisation: null });
  const talentGroup = (chosenSlug: string | null) => ({
    kind: 'talent' as const, groupIndex: 0, options: [option('swimmer'), option('luck')], chosenSlug, chosenEffectiveValue: null, chosenBonus: 0,
  });
  const thinDocument = {
    schemaVersion: 4, name: 'Grethe', kind: 'npc', race: 'human', sex: 'female', books: [],
    baseCharacteristics: { WS: 30, BS: 30, S: 30, T: 30, Ag: 30, Int: 30, WP: 30, Fel: 30, A: 1, W: 12, M: 4, Mag: 0, IP: 0, FP: 2 },
    advances: {}, careerHistory: [{ careerSlug: 'boatman', completed: false, advancesTaken: {}, purchases: [] }], freeAdvance: null,
    skills: [],
    talents: [
      { talentSlug: 'savvy', times: 1, source: 'race:human' },
      { talentSlug: 'swimmer', times: 1, source: 'career:boatman' },
    ],
    equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
    spells: [], vampire: null, insanities: [], injuries: [],
    state: { wounds: 12, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
    notes: '', shallyaMercyUsed: false, statBlockSlug: null,
  };
  const characterRow = (document: unknown) => ({
    id: 'abc', schemaVersion: 4, name: 'Grethe', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
  });

  it('after Save the builder keeps the full draft instead of rebuilding it', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/npcs/options': OPTIONS,
      // The thin saved document drops the racial talent's step state -- a rebuild from it would lose it.
      '/api/characters/abc': characterRow({ ...thinDocument, talents: [] }),
      '/api/characters': characterRow(thinDocument),
    });
    const user = userEvent.setup();
    const draft: NpcDraft = {
      ...EMPTY_NPC_DRAFT,
      race: 'human',
      sex: 'female',
      careerSlug: 'boatman',
      racialTalents: [{ talentSlug: 'savvy', times: 1, source: 'race:human' }],
      careerChoiceGroups: [talentGroup('swimmer')],
    };
    // In the app `/npcs/new` is `NpcMakerStart`, so `/npcs/:id` mounts a fresh builder; the div mirrors that.
    renderWithProviders(<div><NpcMakerBuilder initialDraft={draft} initialName="Grethe" /></div>, {
      route: '/npcs/new',
      path: '/npcs/new',
      extraRoutes: [{ path: '/npcs/:id', element: <NpcMakerBuilder /> }],
    });

    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.url === '/api/characters/abc')).toBe(true));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));

    expect(screen.getAllByText(/Savvy/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Swimmer/).length).toBeGreaterThan(0);
  });

  it('reopening a saved NPC re-resolves its career picks', async () => {
    const generateBodies: { draft: NpcDraft; careerChoiceSelections?: Record<string, string> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
        if (url.includes('/api/settings/books')) return ok([]);
        if (url.includes('/api/auth/antiforgery-token')) return ok({ token: 't' });
        if (url.includes('/api/npcs/options')) return ok(OPTIONS);
        if (url.includes('/api/npcs/generate')) {
          const body = JSON.parse(init!.body as string) as (typeof generateBodies)[number];
          generateBodies.push(body);
          // The server rebuilds the career's groups; the second call resolves the pick.
          return ok({ ...body.draft, careerChoiceGroups: [talentGroup(body.careerChoiceSelections?.['talent:0'] ?? null)] });
        }
        if (url.includes('/api/characters/abc')) return ok(characterRow(thinDocument));
        throw new Error(`Unhandled fetch in test: ${url}`);
      }),
    );
    renderWithProviders(<NpcMakerBuilder />, { route: '/npcs/abc', path: '/npcs/:id' });

    await waitFor(() => expect(generateBodies).toHaveLength(2));
    expect(generateBodies[0].draft.racialTalents).toEqual([{ talentSlug: 'savvy', times: 1, source: 'race:human' }]);
    expect(generateBodies[1].careerChoiceSelections).toEqual({ 'talent:0': 'swimmer' });
  });
});

describe('NpcMakerBuilder -- 2026-11-09 polish', () => {
  const route = { route: '/npcs/new', path: '/npcs/new' };

  it('has no Start over button of its own', async () => {
    stubPickerFetch();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} />, route);

    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByRole('button', { name: 'Start over' })).not.toBeInTheDocument();
  });

  it('the bar has Random name after the Name box and Randomise all right before Preview', async () => {
    stubPickerFetch();
    renderWithProviders(<NpcMakerBuilder />, route);

    const bar = await screen.findByRole('group', { name: 'Page actions' });
    const nameBox = within(bar).getByRole('textbox', { name: 'Name' });
    const rn = within(bar).getByRole('button', { name: 'Random name' });
    expect(precedes(nameBox, rn)).toBe(true);
    const all = within(bar).getByRole('button', { name: 'Randomise all' });
    expect(all).toHaveClass('btn');
    expect(all).toHaveTextContent('Randomise all');
    const preview = within(bar).getByRole('button', { name: 'Preview' });
    expect(all.closest('[data-tooltip]')?.nextElementSibling).toBe(preview.closest('[data-tooltip]'));
  });


  it('sex and race show capitalised, Male first', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, { ...OPTIONS, sexes: ['male', 'female'] });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, sex: 'male', race: 'human' }} />, route);

    expect(await screen.findByText('Male')).toBeInTheDocument();
    expect(screen.getByText('Human')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pick Sex' }));
    const pills = within(screen.getByRole('radiogroup', { name: 'Sex' })).getAllByRole('radio');
    expect(pills.map((o) => o.textContent)).toEqual(['Male', 'Female']);
  });

  it('Free Advance options read "Toughness (T)"', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, { ...OPTIONS, freeAdvanceKeys: ['T', 'WP'] });
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human', careerSlug: 'outlaw' }} />, route);

    await user.click(await screen.findByRole('button', { name: 'Pick Free Advance' }));
    const option = screen.getByRole('option', { name: 'Toughness (T)' });
    expect(option).toHaveAttribute('value', 'T');
    expect(screen.getByRole('option', { name: 'Will Power (WP)' })).toBeInTheDocument();
  });

  it('Characteristics Apply is a red button at the end of its row, level with the inputs', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    const user = userEvent.setup();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, race: 'human' }} />, route);

    await user.click(await screen.findByRole('button', { name: 'Pick Characteristics' }));
    // Each field is label / input / range text, so centring the button lines it up with the inputs
    // (bottom-aligning put it level with the range text).
    const apply = screen.getByRole('button', { name: 'Apply' });
    expect(apply.closest('[data-tooltip]')).toHaveClass('ml-auto', 'self-center'); // the tooltip wrapper is the flex item
    expect(apply).toHaveClass('btn', 'btn-primary');
  });

  it("Shallya's Mercy offer is a headed notice with a real Accept button", async () => {
    stubPickerFetch();
    const draft: NpcDraft = {
      ...EMPTY_NPC_DRAFT,
      race: 'human',
      pendingShallyaMercyOffer: { characteristic: 'WS', originalValue: 22, replacementValue: 31 },
    };
    renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, route);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: "Shallya's Mercy" })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: /Accept/ })).toHaveClass('btn');
  });
});

describe('NpcMakerBuilder -- step values read as names', () => {
  it('Random talents and Free Advance show names, not slugs or keys', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    const draft: NpcDraft = {
      ...EMPTY_NPC_DRAFT,
      race: 'human',
      careerSlug: 'outlaw',
      randomTalents: ['acute-hearing', 'night-vision'],
      ruleTexts: { 'talent:night-vision': { name: 'Night Vision', description: 'Sees in the dark.' } },
      freeAdvanceKey: 'T',
    };
    renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });

    expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Acute Hearing, Night Vision')).toBeInTheDocument();
    expect(screen.getByText('Toughness (T)')).toBeInTheDocument();
  });

  it('racial and career-choice rows are capitalised', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    const draft: NpcDraft = { ...EMPTY_NPC_DRAFT, race: 'human', racialSkills: [{ skillSlug: 'gossip', specialisation: null, mastery: 0, source: 'race:human', characteristic: 'Fel', effectiveValue: 38, bonus: 10 }], unresolvedGroupCount: 2 };
    const { unmount } = renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });
    expect(await screen.findByText('Applied — Human')).toBeInTheDocument();
    expect(screen.getByText('2 Unresolved')).toBeInTheDocument();
    unmount();
    const group = { kind: 'skill', groupIndex: 0, chosenSlug: 'gossip', chosenEffectiveValue: 38, options: [] };
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...draft, careerChoiceGroups: [group], unresolvedGroupCount: 0 }} />, { route: '/npcs/new', path: '/npcs/new' });
    expect(await screen.findByText('Resolved')).toBeInTheDocument();
  });

  it('B2: a blank draft shows an empty Career choices value, not Resolved', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} />, { route: '/npcs/new', path: '/npcs/new' });
    await screen.findByText('Career choices');
    expect(screen.queryByText('Resolved')).not.toBeInTheDocument();
  });

  it('B8: the save note shows only while a choice is open', async () => {
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    const { unmount } = renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} />, { route: '/npcs/new', path: '/npcs/new' });
    await screen.findByText('Career choices');
    expect(screen.queryByText(/You can save with choices still open\./)).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<NpcMakerBuilder initialDraft={{ ...EMPTY_NPC_DRAFT, unresolvedGroupCount: 1 }} />, { route: '/npcs/new', path: '/npcs/new' });
    expect(await screen.findByText('You can save with choices still open.')).toBeInTheDocument();
    expect(screen.queryByText(/Unresolved choices never block/)).not.toBeInTheDocument();
  });

  it('racial row lists skill and talent names; talent hover shows its description; empty draft shows neither', async () => {
    const user = userEvent.setup();
    stubPickerFetch(EMPTY_NPC_DRAFT, HUMAN_OPTIONS);
    const draft: NpcDraft = {
      ...EMPTY_NPC_DRAFT, race: 'human',
      racialSkills: [{ skillSlug: 'gossip', specialisation: null, mastery: 0, source: 'race:human', characteristic: 'Fel', effectiveValue: 38, bonus: 10 }],
      racialTalents: [{ talentSlug: 'savvy', times: 1, source: 'race:human' }],
      ruleTexts: { 'talent:savvy': { name: 'Savvy', description: 'Gain +5% Intelligence.' } },
    };
    const { unmount } = renderWithProviders(<NpcMakerBuilder initialDraft={draft} />, { route: '/npcs/new', path: '/npcs/new' });
    const step = (await screen.findByText('Applied — Human')).closest('div.border-b') as HTMLElement;
    expect(within(step).getByText(/^Skills:/)).toHaveTextContent('Skills: Gossip');
    expect(within(step).getByText(/^Talents:/)).toHaveTextContent('Talents: Savvy');
    await user.hover(within(step).getByText('Savvy'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gain +5% Intelligence.');
    unmount();

    renderWithProviders(<NpcMakerBuilder initialDraft={EMPTY_NPC_DRAFT} />, { route: '/npcs/new', path: '/npcs/new' });
    await screen.findByText('Racial skills & talents');
    expect(screen.queryByText(/Skills:/)).toBeNull();
    expect(screen.queryByText(/Applied/)).toBeNull();
  });
});

describe('NpcMakerBuilder -- a carried draft never hides a newer save', () => {
  const doc = (name: string) => ({
    schemaVersion: 4, name, kind: 'npc', race: 'human', sex: 'female', books: [],
    baseCharacteristics: { WS: 30, BS: 30, S: 30, T: 30, Ag: 30, Int: 30, WP: 30, Fel: 30, A: 1, W: 12, M: 4, Mag: 0, IP: 0, FP: 2 },
    advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
    equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
    spells: [], vampire: null, insanities: [], injuries: [],
    state: { wounds: 12, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 }, notes: '', shallyaMercyUsed: false, statBlockSlug: null,
  });
  const row = (name: string, version: number) => ({
    id: 'abc', schemaVersion: 4, name, document: doc(name), createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version,
  });
  const carried = (version: number) => ({
    pathname: '/npcs/abc',
    state: { draft: { ...EMPTY_NPC_DRAFT, race: 'human', sex: 'female' }, name: 'Carried', version },
  });

  it('uses the carried draft while the row is still the version it saved', async () => {
    stubFetch({ '/api/settings/books': [], '/api/npcs/options': OPTIONS, '/api/characters/abc': row('Server', 1) });
    renderWithProviders(<NpcMakerBuilder />, { route: carried(1), path: '/npcs/:id' });
    expect(await screen.findByDisplayValue('Carried')).toBeInTheDocument();
  });

  it('rebuilds from the server when the row was saved again elsewhere since', async () => {
    stubFetch({ '/api/settings/books': [], '/api/npcs/options': OPTIONS, '/api/characters/abc': row('Edited elsewhere', 2) });
    renderWithProviders(<NpcMakerBuilder />, { route: carried(1), path: '/npcs/:id' });
    expect(await screen.findByDisplayValue('Edited elsewhere')).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- a saved PC opened on the NPC page', () => {
  it('redirects to /characters/:id and makes no write or generate request', async () => {
    const id = 'pc-row-id';
    const document = {
      schemaVersion: 2, name: 'Grethe Vogel', kind: 'pc', race: 'human', sex: 'female',
      books: ['WFRPCore'],
      baseCharacteristics: { WS: 43, BS: 33, S: 31, T: 32, Ag: 38, Int: 30, WP: 29, Fel: 28, A: 1, W: 14, M: 4, Mag: 0, IP: 0, FP: 2 },
      advances: {}, careerHistory: [], freeAdvance: null, skills: [], talents: [],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
      spells: [], vampire: null, insanities: [], injuries: [],
      state: { wounds: 14, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 0, spent: 0 },
      notes: '', shallyaMercyUsed: false,
    };
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/npcs/options': OPTIONS,
      [`/api/characters/${id}`]: {
        id, schemaVersion: 2, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });

    renderWithProviders(<NpcMakerBuilder />, {
      route: `/npcs/${id}`, path: '/npcs/:id',
      extraRoutes: [{ path: '/characters/:id', element: <p>PC page</p> }],
    });

    expect(await screen.findByText('PC page')).toBeInTheDocument();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

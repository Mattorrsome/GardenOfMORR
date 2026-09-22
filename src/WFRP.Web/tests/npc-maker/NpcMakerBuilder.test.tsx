import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { NpcMakerBuilder } from '../../src/features/npc-maker/NpcMakerBuilder';
import { EMPTY_NPC_DRAFT } from '../../src/features/npc-maker/npcDraftAdapter';

afterEach(() => {
  vi.unstubAllGlobals();
});

type FetchCall = { method: string; url: string };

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
      calls.push({ method, url });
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

    await user.click(screen.getByRole('button', { name: 'Randomise Sex' }));

    // The mocked /api/npcs/generate response ("sex": "female") is what the draft/preview now
    // reflects -- proof the click actually round-tripped through the API, not just a UI toggle.
    expect(await screen.findByText('female')).toBeInTheDocument();
  });
});

describe('NpcMakerBuilder -- save routing (reopening an existing NPC)', () => {
  it('saving a freshly-generated (not-yet-saved) draft POSTs to /api/characters', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      '/api/characters': {
        id: 'new-id', schemaVersion: 2, name: 'Grethe', document: {}, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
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
        id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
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
});

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { CharacterBuilder } from '../../src/features/character-builder/CharacterBuilder';
import { EMPTY_CHARACTER_DRAFT } from '../../src/features/character-builder/characterDraftAdapter';

afterEach(() => {
  vi.unstubAllGlobals();
});

type FetchCall = { method: string; url: string; body?: unknown };

function stubFetch(handlers: Record<string, unknown>, calls: FetchCall[] = []): FetchCall[] {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, url, body });
      const match = Object.entries(handlers).find(([pattern]) => url.includes(pattern));
      if (!match) throw new Error(`Unhandled fetch in test: ${method} ${url}`);
      const [, response] = match;
      return { ok: true, status: 200, json: async () => (typeof response === 'function' ? response({ method, url, body }) : response) };
    }),
  );
  return calls;
}

function validCharacterDocument(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 2, name: 'Grethe Vogel', kind: 'pc', race: 'human', sex: 'female',
    books: ['WFRPCore'],
    baseCharacteristics: { WS: 31, BS: 28, S: 30, T: 34, Ag: 33, Int: 29, WP: 31, Fel: 27, A: 1, W: 12, M: 4, Mag: 0, IP: 0, FP: 2 },
    advances: { WS: 10 },
    careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 10 } }],
    freeAdvance: null, skills: [], talents: [],
    equipment: { weapons: [], armour: [], trappings: [], money: { gc: 0, s: 0, p: 0 } },
    spells: [], vampire: null, insanities: [], injuries: [],
    state: { wounds: 12, insanity: 0, fate: 2, fortune: 2 }, xp: { total: 400, spent: 300 },
    notes: '', shallyaMercyUsed: false,
    ...overrides,
  };
}

describe('CharacterBuilder -- dual-mode routing', () => {
  it('a not-yet-saved draft renders the generation wizard (StepRow stack)', async () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(
      <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );

    expect(await screen.findByRole('button', { name: 'Randomise Sex' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Advancement' })).not.toBeInTheDocument();
  });

  it('an existing id with no initialDraft loads the saved document and renders the advancement panel', async () => {
    const existingId = 'existing-pc-id';
    stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}`]: {
        id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document: validCharacterDocument(),
        createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
      },
    });

    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    expect(await screen.findByRole('heading', { name: 'Advancement' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise Sex' })).not.toBeInTheDocument();
    expect(screen.getByText(/Current career: outlaw/)).toBeInTheDocument();
    expect(screen.getByText(/xp available: 100/)).toBeInTheDocument();
  });
});

describe('CharacterBuilder -- advancement panel', () => {
  it('a successful CareerEntry purchase replaces the document, showing the new current career', async () => {
    const existingId = 'existing-pc-id';
    const startingDocument = validCharacterDocument();
    const advancedDocument = validCharacterDocument({
      careerHistory: [
        { careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 10 } },
        { careerSlug: 'bounty-hunter', completed: false, advancesTaken: {} },
      ],
      xp: { total: 400, spent: 400 },
    });

    const calls = stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}/advance`]: {
        character: {
          id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document: advancedDocument,
          createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-02T00:00:00Z',
        },
        xpCost: 100, requiresGmApproval: false, isSpecialTraining: false, trappingsIncomplete: false,
      },
      '/api/auth/antiforgery-token': { token: 'test-token' },
      [`/api/characters/${existingId}`]: {
        id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document: startingDocument,
        createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
      },
    });

    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    expect(await screen.findByText(/Current career: outlaw/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Purchase'), 'careerEntry');
    await user.type(screen.getByLabelText('Target career slug'), 'bounty-hunter');
    await user.click(screen.getByRole('button', { name: 'Buy' }));

    await waitFor(() => expect(screen.getByText(/Current career: bounty-hunter/)).toBeInTheDocument());

    const advanceCall = calls.find((c) => c.url === `/api/characters/${existingId}/advance`);
    expect(advanceCall?.body).toEqual({ kind: 'careerEntry', targetCareerSlug: 'bounty-hunter' });
    expect(screen.getByText(/Bought for 100 xp/)).toBeInTheDocument();
  });

  it('a refused purchase shows the AD-3 rule text and leaves the document unchanged', async () => {
    const existingId = 'existing-pc-id';

    // The advance endpoint returns a non-ok AD-3 envelope; everything else is an ordinary 200.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('/advance')) {
          return {
            ok: false, status: 400,
            json: async () => ({ code: 'advance-exceeds-scheme', message: "Outlaw's advance scheme allows WS +10%, and you have already taken +10%.", field: 'advances.WS' }),
          };
        }
        if (url.includes('/antiforgery-token')) {
          return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
        }
        if (url.includes('/api/settings/books')) {
          return { ok: true, status: 200, json: async () => [] };
        }
        return {
          ok: true, status: 200,
          json: async () => ({
            id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document: validCharacterDocument(),
            createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z',
          }),
        };
      }),
    );

    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    await screen.findByText(/Current career: outlaw/);
    await user.click(screen.getByRole('button', { name: 'Buy' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/advance scheme allows WS/);
  });
});

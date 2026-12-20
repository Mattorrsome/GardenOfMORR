import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ToastProvider } from '../../src/features/shared/Toast';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { CharacterBuilder } from '../../src/features/character-builder/CharacterBuilder';
import { EMPTY_CHARACTER_DRAFT, isCreationLocked } from '../../src/features/character-builder/characterDraftAdapter';
import { casterStatBlock } from '../../src/features/stat-block/__fixtures__/characterStatBlock';
import { outlawAdvancement } from '../../src/features/advancement/__fixtures__/advancement';
import { expectEveryButtonHasTooltip } from '../../src/test/expectButtonTooltips';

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

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** True when `a` comes before `b` in the document. */
const precedes = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

type FetchCall = { method: string; url: string; body?: unknown; headers?: Record<string, string> };

function stubFetch(handlers: Record<string, unknown>, calls: FetchCall[] = []): FetchCall[] {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, url, body, headers: init?.headers as Record<string, string> | undefined });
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
    careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 10 }, purchases: [] }],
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
    expectEveryButtonHasTooltip(document.body);
  });

  it('a new character shows Creation by default; the Advancement tab shows the draft table and "Save to start advancing"', async () => {
    stubFetch({ '/api/settings/books': [] });
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human', profile: outlawAdvancement.profile }} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );

    expect(await screen.findByRole('tab', { name: 'Creation' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    const panel = screen.getByRole('tabpanel', { name: 'Advancement' });
    expect(within(panel).getByText('Save to start advancing.')).toBeInTheDocument();
    expect(within(panel).getAllByRole('table').length).toBeGreaterThan(0);
    expect(within(panel).queryByRole('button', { name: /^Buy / })).toBeNull();
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('the top bar holds Back, Name, Randomise All and Save on a new character', async () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(
      <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );

    const bar = await screen.findByRole('group', { name: 'Page actions' });
    const back = within(bar).getByRole('button', { name: 'Back to Characters' });
    const nameBox = within(bar).getByRole('textbox', { name: 'Name' });
    const save = within(bar).getByRole('button', { name: 'Save' });
    expect(within(bar).getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(save).toHaveClass('btn', 'btn-primary');
    expect(precedes(back, nameBox) && precedes(nameBox, save)).toBe(true);
    // Not saved yet: nothing to export or print.
    expect(within(bar).queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(within(bar).queryByRole('link', { name: 'Print View' })).not.toBeInTheDocument();
    // The bar sits above both panes.
    expect(precedes(bar, screen.getByRole('button', { name: 'Randomise Sex' }))).toBe(true);
    expect(precedes(bar, screen.getByRole('heading', { name: 'Live preview' }))).toBe(true);
  });

  it('the builder has no inner scroll box (the page scrolls once)', async () => {
    stubFetch({ '/api/settings/books': [] });
    const { container } = renderWithProviders(
      <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );
    await screen.findByRole('heading', { name: 'Live preview' });
    expect(container.querySelector('.lg\\:overflow-y-auto, .overflow-y-auto')).toBeNull();
  });

  it('the bar has Random name after the Name box and Randomise all right before Preview', async () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(
      <CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );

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

  it('hovering a random talent name in the step list shows its rule text from the server', async () => {
    stubFetch({ '/api/settings/books': [] });
    const user = userEvent.setup();
    const draft = {
      ...EMPTY_CHARACTER_DRAFT, race: 'human', randomTalents: ['savvy'],
      ruleTexts: { 'talent:savvy': { name: 'Savvy', description: 'Gain +5% Intelligence.' } },
    };
    renderWithProviders(<CharacterBuilder initialDraft={draft} initialName="" />, { route: '/characters/new', path: '/characters/new' });

    const step = (await screen.findByRole('button', { name: 'Randomise Random talents' })).closest('div.border-b') as HTMLElement;
    await user.hover(within(step).getByText('Savvy'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gain +5% Intelligence.');
  });

  it('step values are capitalised display text, never slugs', async () => {
    stubFetch({ '/api/settings/books': [] });
    const draft = { ...EMPTY_CHARACTER_DRAFT, sex: 'male', race: 'wood-elf', racialSkills: [{ skillSlug: 'gossip', specialisation: null, mastery: 0, source: 'race:human', characteristic: 'Fel', effectiveValue: 38, bonus: 10 }] };
    renderWithProviders(<CharacterBuilder initialDraft={draft} initialName="" />, { route: '/characters/new', path: '/characters/new' });

    expect(await screen.findByText('Male')).toBeInTheDocument();
    expect(screen.getByText('Wood Elf')).toBeInTheDocument();
    expect(screen.getByText('Applied — Wood Elf')).toBeInTheDocument();
    expect(screen.queryByText(/wood-elf/)).toBeNull();
  });

  it('racial row lists skill and talent names; talent hover shows its description; empty draft shows neither', async () => {
    const user = userEvent.setup();
    stubFetch({ '/api/settings/books': [] });
    const draft = {
      ...EMPTY_CHARACTER_DRAFT, race: 'human',
      racialSkills: [{ skillSlug: 'gossip', specialisation: null, mastery: 0, source: 'race:human', characteristic: 'Fel', effectiveValue: 38, bonus: 10 }],
      racialTalents: [{ talentSlug: 'savvy', times: 1, source: 'race:human' }],
      ruleTexts: { 'talent:savvy': { name: 'Savvy', description: 'Gain +5% Intelligence.' } },
    };
    const { unmount } = renderWithProviders(<CharacterBuilder initialDraft={draft} initialName="" />, { route: '/characters/new', path: '/characters/new' });
    const step = (await screen.findByText('Applied — Human')).closest('div.border-b') as HTMLElement;
    expect(within(step).getByText(/^Skills:/)).toHaveTextContent('Skills: Gossip');
    expect(within(step).getByText(/^Talents:/)).toHaveTextContent('Talents: Savvy');
    await user.hover(within(step).getByText('Savvy'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gain +5% Intelligence.');
    unmount();

    renderWithProviders(<CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />, { route: '/characters/new', path: '/characters/new' });
    await screen.findByText('Racial skills & talents');
    expect(screen.queryByText(/Skills:/)).toBeNull();
    expect(screen.queryByText(/Applied/)).toBeNull();
  });

  it('the Characteristics step reads "WS 31, BS 28, ..." with each abbreviation bold', async () => {
    stubFetch({ '/api/settings/books': [] });
    const characteristics = { ...EMPTY_CHARACTER_DRAFT.characteristics, ws: 31, bs: 28, s: 30, t: 34, ag: 33, int: 29, wp: 31, fel: 27 };
    renderWithProviders(
      <CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human', characteristics }} initialName="" />,
      { route: '/characters/new', path: '/characters/new' },
    );

    const value = await screen.findByText((_, el) => el?.textContent === 'WS 31, BS 28, S 30, T 34, Ag 33, Int 29, WP 31, Fel 27' && el.tagName === 'SPAN');
    expect(within(value).getByText('WS').tagName).toBe('B');
    // "WS 31" never splits across lines; the row may still wrap between items.
    expect(within(value).getByText('WS').parentElement).toHaveClass('whitespace-nowrap');
    expect(within(value).getByText('WS').parentElement).toHaveTextContent(/^WS 31$/);
  });

});

describe('CharacterBuilder -- post-save preview reads the /statblock projection', () => {
  const existingId = 'existing-pc-id';
  const savedCharacter = (document = validCharacterDocument()) => ({
    id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document,
    createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
  });

  it('renders the enriched projection (descriptions, spells, money), not a title-cased slug', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}/statblock`]: casterStatBlock(),
      [`/api/characters/${existingId}`]: savedCharacter(),
    });

    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    expect(await screen.findByRole('button', { name: 'Magic Dart' })).toBeInTheDocument();
    expect(screen.getByText('Hide yourself or an object.')).toBeInTheDocument();
    expect(screen.getByText('Money:').parentElement).toHaveTextContent('Money: 3 gc, 5 s, 0 p');
    expect(calls.some((c) => c.url === `/api/characters/${existingId}/statblock`)).toBe(true);
  });

  it('offers an Export dialog with four formats and no print view for the saved character', async () => {
    stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}/statblock`]: casterStatBlock(),
      [`/api/characters/${existingId}`]: savedCharacter(),
    });

    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export Grethe Vogel' });
    expect(within(dialog).getAllByRole('radio').map((r) => r.parentElement?.textContent?.trim())).toEqual(['Image (PNG)', 'Markdown', 'Plain text', 'PDF (character sheet)']);
    expect(screen.queryByRole('link', { name: 'Export Markdown' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Export PDF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Print View' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: /print view/i })).not.toBeInTheDocument();
  });

  it('a blank unsaved draft hints how to begin; saved characters never do', async () => {
    stubFetch({ '/api/settings/books': [] });
    const blank = renderWithProviders(<CharacterBuilder initialDraft={EMPTY_CHARACTER_DRAFT} initialName="" />, { route: '/characters/new', path: '/characters/new' });
    expect(await screen.findByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).toBeInTheDocument();
    blank.unmount();

    stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${existingId}/statblock`]: casterStatBlock(),
      [`/api/characters/${existingId}`]: savedCharacter(),
    });
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });
    await screen.findByRole('button', { name: 'Export' });
    expect(screen.queryByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).not.toBeInTheDocument();
  });

  it('the hint goes once a race is picked', () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(<CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human' }} initialName="" />, { route: '/characters/new', path: '/characters/new' });
    expect(screen.queryByText('Roll or pick Sex and Race to begin — or roll everything with the d10.')).not.toBeInTheDocument();
  });

  it('offers no Export button on an unsaved draft', async () => {
    stubFetch({ '/api/settings/books': [] });
    renderWithProviders(<CharacterBuilder />, { route: '/characters/new', path: '/characters/:id' });
    await screen.findByRole('button', { name: 'Save' });
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });

  it('refetches the projection after a purchase so the preview follows the document', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 'test-token' },
      [`/api/characters/${existingId}/advancement`]: outlawAdvancement,
      [`/api/characters/${existingId}/advance`]: {
        character: savedCharacter(validCharacterDocument({ xp: { total: 400, spent: 350 } })),
        advancement: outlawAdvancement, xpCost: 50, requiresGmApproval: false, isSpecialTraining: false,
      },
      [`/api/characters/${existingId}/statblock`]: casterStatBlock(),
      [`/api/characters/${existingId}`]: savedCharacter(),
    });

    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });
    await screen.findByRole('button', { name: 'Magic Dart' });
    const before = calls.filter((c) => c.url.endsWith('/statblock')).length;

    await user.click((await screen.findAllByRole('button', { name: 'Buy BS +5%' }))[0]);

    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/statblock')).length).toBeGreaterThan(before));
  });
});

describe('CharacterBuilder -- loading and failures', () => {
  const existingId = 'existing-pc-id';

  it('a 500 loading the saved character says so, with Try again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes(`/api/characters/${existingId}`)
          ? { ok: false, status: 500, statusText: 'x', json: async () => ({ code: 'boom', message: 'nope' }) }
          : { ok: true, status: 200, json: async () => [] },
      ),
    );
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    expect(await screen.findByText("We couldn't load this character.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('a pending preview shows Updating…, not "Loading preview…"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/statblock')) return new Promise(() => {});
        if (url.includes(`/api/characters/${existingId}`)) {
          return {
            ok: true, status: 200,
            json: async () => ({
              id: existingId, schemaVersion: 2, name: 'Grethe Vogel', document: validCharacterDocument(),
              createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
            }),
          };
        }
        return { ok: true, status: 200, json: async () => [] };
      }),
    );
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${existingId}`, path: '/characters/:id' });

    expect(await screen.findByText('Updating…')).toBeInTheDocument();
    expect(screen.queryByText('Loading preview…')).not.toBeInTheDocument();
  });
});

describe('CharacterBuilder -- unsaved-work guard on create', () => {
  it('Save on a new character lands on /characters/:id without asking', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
        if (url === '/api/characters' && init?.method === 'POST') {
          return ok({ id: 'new1', schemaVersion: 2, name: 'Grethe', document: validCharacterDocument(), createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1 });
        }
        return ok(url.includes('/api/auth/antiforgery-token') ? { token: 't' } : []);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human', characteristics: { ...EMPTY_CHARACTER_DRAFT.characteristics, ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30 } }} initialName="Grethe" />, {
      route: '/characters/new',
      path: '/characters/new',
      extraRoutes: [{ path: '/characters/:id', element: <p>The saved page</p> }],
    });
    const saveButton = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    await user.click(saveButton);
    expect(await screen.findByText('The saved page')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a seeded draft asks before Back', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })));
    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human' }} initialName="" />, {
      route: '/characters/new',
      path: '/characters/new',
      extraRoutes: [{ path: '/characters', element: <p>The saved list</p> }],
    });
    await user.click(await screen.findByRole('button', { name: 'Back to Characters' }));
    expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
  });
});

describe('CharacterBuilder -- Save unavailable while choices are invalid', () => {
  const rolled = { ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30 };
  const stubFetch = () => {
    const fetchMock = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url.includes('/api/auth/antiforgery-token') ? { token: 't' } : []) }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const renderDraft = (draft: typeof EMPTY_CHARACTER_DRAFT) =>
    renderWithProviders(<CharacterBuilder initialDraft={draft} initialName="Grethe" />, { route: '/characters/new', path: '/characters/new' });

  it('save is unavailable while a step is stale', async () => {
    const fetchMock = stubFetch();
    const user = userEvent.setup();
    renderDraft({ ...EMPTY_CHARACTER_DRAFT, race: 'human', characteristics: { ...EMPTY_CHARACTER_DRAFT.characteristics, ...rolled }, staleSteps: ['characteristics'] });
    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'));
    await user.hover(save);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Re-roll or reselect the invalid steps first');
    const before = fetchMock.mock.calls.length;
    await user.click(save);
    expect(fetchMock.mock.calls.length).toBe(before);
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/characters')).toBe(false);
  });

  it('save is unavailable until characteristics are rolled', async () => {
    stubFetch();
    const user = userEvent.setup();
    renderDraft({ ...EMPTY_CHARACTER_DRAFT, race: 'human', sex: 'male' });
    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'));
    await user.hover(save);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Roll the characteristics first');
  });
});

describe('CharacterBuilder -- signed-out save keeps the work', () => {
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
      <CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human', characteristics: { ...EMPTY_CHARACTER_DRAFT.characteristics, ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30 } }} initialName="Grethe" />,
      { route: '/characters/new', path: '/characters/new' },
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

describe('CharacterBuilder -- picking a step by hand', () => {
  const OPTIONS = {
    sexes: ['male', 'female'],
    races: ['human', 'dwarf'],
    startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }, { slug: 'rat-catcher', name: 'Rat Catcher' }],
  };
  const stubPicker = (draftResponse: unknown = EMPTY_CHARACTER_DRAFT) =>
    stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': OPTIONS,
      '/api/characters/generate': draftResponse,
    });
  const posted = (calls: FetchCall[]) => calls.filter((c) => c.url.includes('/generate')).map((c) => (c.body as { sex?: string; race?: string; careerSlug?: string }));
  const render = (draft: typeof EMPTY_CHARACTER_DRAFT) =>
    renderWithProviders(<CharacterBuilder initialDraft={draft} initialName="" />, { route: '/characters/new', path: '/characters/new' });

  it('B2/B8: blank draft has no Career choices value and no save note; open groups show both', async () => {
    stubPicker();
    const { unmount } = render(EMPTY_CHARACTER_DRAFT);
    await screen.findByText('Career choices');
    expect(screen.queryByText('Resolved')).not.toBeInTheDocument();
    expect(screen.queryByText(/You can save with choices still open\./)).not.toBeInTheDocument();
    unmount();
    const group = { kind: 'skill', groupIndex: 0, chosenSlug: null, chosenEffectiveValue: null, options: [] };
    render({ ...EMPTY_CHARACTER_DRAFT, careerChoiceGroups: [group, group], unresolvedGroupCount: 2 });
    expect(await screen.findByText('2 Unresolved')).toBeInTheDocument();
    expect(screen.getByText(/You can save with choices still open\./)).toBeInTheDocument();
    expect(screen.queryByText(/Unresolved choices never block/)).not.toBeInTheDocument();
  });

  it('Pick Sex shows pills; Female posts sex: "female"', async () => {
    const calls = stubPicker();
    const user = userEvent.setup();
    render(EMPTY_CHARACTER_DRAFT);
    await user.click(await screen.findByRole('button', { name: 'Pick Sex' }));
    const pills = await screen.findByRole('radiogroup', { name: 'Sex' });
    await user.click(within(pills).getByRole('radio', { name: 'Female' }));
    await waitFor(() => expect(posted(calls).at(-1)).toMatchObject({ sex: 'female' }));
  });

  it('Pick Race posts race: "dwarf"', async () => {
    const calls = stubPicker();
    const user = userEvent.setup();
    render(EMPTY_CHARACTER_DRAFT);
    await user.click(await screen.findByRole('button', { name: 'Pick Race' }));
    await user.click(within(await screen.findByRole('radiogroup', { name: 'Race' })).getByRole('radio', { name: 'Dwarf' }));
    await waitFor(() => expect(posted(calls).at(-1)).toMatchObject({ race: 'dwarf' }));
  });

  it('Free Advance: career picked but not rolled shows red Not rolled; no career shows nothing; rolled shows the characteristic', async () => {
    stubPicker();
    const notRolled = 'Not rolled — roll before advancing';
    const first = render({ ...EMPTY_CHARACTER_DRAFT, race: 'human', careerSlug: 'outlaw', careerName: 'Outlaw' });
    expect(await screen.findByText(notRolled)).toHaveClass('text-blood-dark');
    first.unmount();
    const second = render({ ...EMPTY_CHARACTER_DRAFT, race: 'human' });
    await screen.findByRole('button', { name: 'Randomise Sex' });
    expect(screen.queryByText(notRolled)).not.toBeInTheDocument();
    second.unmount();
    render({ ...EMPTY_CHARACTER_DRAFT, race: 'human', careerSlug: 'outlaw', careerName: 'Outlaw', freeAdvanceKey: 'WS' });
    await screen.findByRole('button', { name: 'Randomise Sex' });
    expect(screen.queryByText(notRolled)).not.toBeInTheDocument();
  });

  it.each([['dwarf', 'Dwarfs', 0], ['wood-elf', 'Wood Elves', 0]])('%s rolls no random talents: row says None, dice aria-disabled with that tooltip', async (race, plural, count) => {
    stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { ...OPTIONS, races: ['human', race], randomTalentCount: count },
    });
    const user = userEvent.setup();
    render({ ...EMPTY_CHARACTER_DRAFT, race });
    const text = `None — ${plural} roll no random talents`;
    expect(await screen.findByText(text)).toBeInTheDocument();
    const dice = screen.getByRole('button', { name: 'Randomise Random talents' });
    expect(dice).toHaveAttribute('aria-disabled', 'true');
    await user.hover(dice);
    expect(dice).toHaveAccessibleDescription(text);
  });

  it('human (2) keeps the dice enabled; no race keeps today\'s disabled state with no None text', async () => {
    stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { ...OPTIONS, randomTalentCount: 2 },
    });
    const { unmount } = render({ ...EMPTY_CHARACTER_DRAFT, race: 'human' });
    await screen.findByText('Random talents');
    expect(screen.getByRole('button', { name: 'Randomise Random talents' })).not.toHaveAttribute('aria-disabled');
    unmount();
    render(EMPTY_CHARACTER_DRAFT);
    await screen.findByText('Random talents');
    expect(screen.getByRole('button', { name: 'Randomise Random talents' })).toBeDisabled();
    expect(screen.queryByText(/roll no random talents/)).not.toBeInTheDocument();
  });

  it('Starting career picker is hidden until a race is set', async () => {
    stubPicker();
    render(EMPTY_CHARACTER_DRAFT);
    await screen.findByRole('button', { name: 'Pick Race' });
    expect(screen.queryByRole('button', { name: 'Pick Starting career' })).not.toBeInTheDocument();
  });

  it('starting career is picked from the career dialog', async () => {
    const calls = stubPicker();
    const user = userEvent.setup();
    const { container } = render({ ...EMPTY_CHARACTER_DRAFT, race: 'human' });
    await user.click(await screen.findByRole('button', { name: 'Pick Starting career' }));
    await user.click(await screen.findByRole('button', { name: /Starting career:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose a starting career' });
    expect(within(dialog).getAllByRole('option').map((o) => o.textContent)).toEqual(['Outlaw', 'Rat Catcher']);
    expect((await axe(container)).violations).toEqual([]);
    await user.click(within(dialog).getByRole('option', { name: 'Rat Catcher' }));
    await waitFor(() => expect(posted(calls).at(-1)).toMatchObject({ careerSlug: 'rat-catcher' }));
  });

  it('an overridden career shows the notice; Restore roll posts the rolled slug', async () => {
    const calls = stubPicker();
    const user = userEvent.setup();
    render({ ...EMPTY_CHARACTER_DRAFT, race: 'human', careerSlug: 'outlaw', careerName: 'Outlaw', rolledCareerSlug: 'rat-catcher' });
    expect(await screen.findByText(/Overridden — rolled Rat Catcher on Table 2-5: Starting Career\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore roll' }));
    await waitFor(() => expect(posted(calls).at(-1)).toMatchObject({ careerSlug: 'rat-catcher' }));
  });

  it('a stale career shows the stale message, never the override notice', async () => {
    stubPicker();
    render({ ...EMPTY_CHARACTER_DRAFT, race: 'dwarf', careerSlug: 'outlaw', careerName: 'Outlaw', rolledCareerSlug: 'rat-catcher', staleSteps: ['career'], staleReasons: { career: 'Choice Invalid due to Changes Re-roll or Reselect' } });
    expect(await screen.findByText('Choice Invalid due to Changes Re-roll or Reselect')).toBeInTheDocument();
    expect(screen.queryByText(/Overridden/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore roll' })).not.toBeInTheDocument();
  });
});

describe('CharacterBuilder -- a saved NPC opened on the PC page', () => {
  it('redirects to /npcs/:id and makes no write or generate request', async () => {
    const id = 'npc-row-id';
    const calls = stubFetch({
      '/api/settings/books': [],
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}`]: {
        id, schemaVersion: 2, name: 'Grethe Vogel', document: validCharacterDocument({ kind: 'npc' }),
        createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1,
      },
    });

    renderWithProviders(<CharacterBuilder />, {
      route: `/characters/${id}`, path: '/characters/:id',
      extraRoutes: [{ path: '/npcs/:id', element: <p>NPC page</p> }],
    });

    expect(await screen.findByText('NPC page')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Advancement' })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

describe('CharacterBuilder -- re-editing a saved PC\'s creation steps', () => {
  const id = 'saved-pc-id';
  const LOCK_NOTE = outlawAdvancement.lockNote;
  const unlockedAdvancement = { ...outlawAdvancement, locked: false, lockNote: null };
  // Exactly what creation writes: no xp spent, one career entry, only the Free Advance taken.
  const freshDocument = (overrides: Record<string, unknown> = {}) => validCharacterDocument({
    advances: { WS: 5 }, freeAdvance: 'WS',
    careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 }, purchases: [] }],
    xp: { total: 0, spent: 0 }, notes: 'Owes Hans 3 gc.',
    ...overrides,
  });
  const row = (document: Record<string, unknown>, version = 1) => ({
    id, schemaVersion: 4, name: 'Grethe Vogel', document,
    createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version,
  });
  const generated = (w: number) => ({
    ...EMPTY_CHARACTER_DRAFT, sex: 'female', race: 'human', careerSlug: 'outlaw', careerName: 'Outlaw', freeAdvanceKey: 'WS', advances: { WS: 5 },
    characteristics: { ...EMPTY_CHARACTER_DRAFT.characteristics, ws: 31, bs: 28, s: 30, t: 34, ag: 33, int: 29, wp: 31, fel: 27, a: 1, w, m: 4, mag: 0, ip: 0, fp: 2 },
  });
  const stubSaved = (
    document: Record<string, unknown>,
    put: unknown = row(document, 2),
    advancement: unknown = isCreationLocked(document) ? outlawAdvancement : unlockedAdvancement,
  ) =>
    stubFetch({
      '/api/settings/books': [{ code: 'WFRPCore', title: 'Core Rulebook', description: null, enabled: true }],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      '/api/characters/generate': ({ body }: { body: { steps?: string[] } }) => generated(body.steps?.includes('woundsFate') ? 9 : 12),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}/advancement`]: advancement,
      '/api/weapons': [], '/api/armour': [], '/api/trappings': [],
      [`/api/characters/${id}`]: ({ method, body }: { method: string; body?: unknown }) =>
        method === 'PUT' ? (typeof put === 'function' ? put(body) : put) : row(document),
    });
  const render = () => renderWithProviders(<CharacterBuilder />, { route: `/characters/${id}`, path: '/characters/:id' });

  it('an unlocked PC shows the step controls; Save PUTs the rebuilt document with If-Match', async () => {
    const calls = stubSaved(freshDocument());
    const user = userEvent.setup();
    const { container } = render();
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    expect(await screen.findByRole('button', { name: 'Pick Sex' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
    expect(screen.queryByText(LOCK_NOTE)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveAttribute('aria-selected', 'true');
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Randomise Wounds & Fate' }));
    await screen.findByText('9 · 2');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe(`/api/characters/${id}`);
    expect(put.headers?.['If-Match']).toBe('"1"');
    expect(put.body).toMatchObject({
      kind: 'pc', name: 'Grethe Vogel', notes: 'Owes Hans 3 gc.', books: ['WFRPCore'],
      xp: { total: 0, spent: 0 }, state: { wounds: 9, fate: 2 },
    });
  });

  it('a saved, unlocked PC opens on Advancement; there Randomise all and Random name are aria-disabled, on Creation they are enabled', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    render();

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

  it('the first save of a new PC stays on Creation instead of jumping to Advancement', async () => {
    stubSaved(freshDocument());
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      url === '/api/characters' && init?.method === 'POST'
        ? { ok: true, status: 200, json: async () => row(freshDocument()) }
        : stubbed(url, init));
    const user = userEvent.setup();
    renderWithProviders(<div><CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, race: 'human', characteristics: { ...EMPTY_CHARACTER_DRAFT.characteristics, ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30 } }} initialName="Grethe" /></div>, {
      route: '/characters/new', path: '/characters/new',
      extraRoutes: [{ path: '/characters/:id', element: <CharacterBuilder /> }],
    });
    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).not.toBeDisabled());
    await user.click(save);
    const adv = await screen.findByRole('tab', { name: 'Advancement' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument());
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveAttribute('aria-selected', 'true');
    expect(adv).toHaveAttribute('aria-selected', 'false');
  });

  it('save success shows "Saved Grethe Vogel" toast', async () => {
    stubSaved(freshDocument());
    renderWithProviders(<ToastProvider><CharacterBuilder /></ToastProvider>, { route: `/characters/${id}`, path: '/characters/:id' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Randomise Wounds & Fate' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved Grethe Vogel/)).toBeInTheDocument();
  });

  it('a saved character adds Export to the bar, before Save', async () => {
    stubSaved(freshDocument());
    render();

    const bar = await screen.findByRole('group', { name: 'Page actions' });
    const exportButton = await within(bar).findByRole('button', { name: 'Export' });
    const save = within(bar).getByRole('button', { name: 'Save' });
    expect(within(bar).queryByRole('link', { name: 'Print View' })).not.toBeInTheDocument();
    expect(precedes(exportButton, save)).toBe(true);
    // Nothing is left behind above the preview.
    expect(screen.queryByRole('navigation', { name: 'Export' })).not.toBeInTheDocument();
  });

  const renderWithList = () =>
    renderWithProviders(<CharacterBuilder />, {
      route: `/characters/${id}`,
      path: '/characters/:id',
      extraRoutes: [{ path: '/characters', element: <p>The saved list</p> }],
    });

  it('Back on an untouched character goes straight to /characters', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    renderWithList();

    await user.click(await screen.findByRole('button', { name: 'Back to Characters' }));
    expect(await screen.findByText('The saved list')).toBeInTheDocument();
  });

  it('Back after a step change asks first; Discard goes to /characters', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    renderWithList();
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    await user.click(await screen.findByRole('button', { name: 'Randomise Wounds & Fate' }));
    await screen.findByText('9 · 2');
    await user.click(screen.getByRole('button', { name: 'Back to Characters' }));
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(screen.queryByText('The saved list')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('The saved list')).toBeInTheDocument();
  });

  it('a second Save right after the first carries the version the PUT returned, without waiting on a refetch', async () => {
    const calls = stubSaved(freshDocument());
    const user = userEvent.setup();
    render();

    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'PUT')[1].headers?.['If-Match']).toBe('"2"');
  });

  it('a background refetch never moves the If-Match past the version the steps were rebuilt from', async () => {
    let version = 1;
    const document = freshDocument();
    const calls = stubFetch({
      '/api/settings/books': [{ code: 'WFRPCore', title: 'Core Rulebook', description: null, enabled: true }],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      '/api/characters/generate': generated(12),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}`]: ({ method }: { method: string }) => (method === 'PUT' ? row(document, version + 1) : row(document, version)),
    });
    const user = userEvent.setup();
    const { queryClient } = render();

    const save = await screen.findByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    version = 5; // another tab saved
    await queryClient.refetchQueries({ queryKey: ['character', id] });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.headers?.['If-Match']).toBe('"1"');
  });

  it('a locked PC reopens without asking the generator to rebuild its read-only steps', async () => {
    const calls = stubSaved(freshDocument({ xp: { total: 400, spent: 100 } }));
    render();

    expect(await screen.findByText(LOCK_NOTE!)).toBeInTheDocument();
    await screen.findAllByRole('button', { name: 'Buy BS +5%' });
    expect(calls.some((c) => c.url.includes('/generate'))).toBe(false);
  });

  it('dirty Creation steps block buying with the save-first note', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    render();

    await user.click(await screen.findByRole('tab', { name: 'Advancement' }));
    const buy = () => screen.getAllByRole('button', { name: 'Buy BS +5%' })[0];
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), ' the Bold');
    expect(buy()).toHaveAttribute('aria-disabled', 'true');
    await user.hover(buy());
    expect(buy()).toHaveAccessibleDescription('Save your Creation changes before buying advances.');
  });

  it("a locked character opens on Advancement and shows the server's lock note; axe clean on both tabs", async () => {
    stubSaved(freshDocument({ xp: { total: 400, spent: 100 } }));
    const user = userEvent.setup();
    const { container } = render();

    const advancementTab = await screen.findByRole('tab', { name: 'Advancement' });
    await waitFor(() => expect(advancementTab).toHaveAttribute('aria-selected', 'true'));
    expect(await screen.findAllByRole('button', { name: 'Buy BS +5%' })).not.toHaveLength(0);
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    expect(screen.getByText(LOCK_NOTE!)).toBeVisible();
    expect(screen.queryByText('Creation steps are locked once advancement has started.')).not.toBeInTheDocument();
    expect(screen.getByText('Female')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise Sex' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).not.toBeInTheDocument();
    const bar = screen.getByRole('group', { name: 'Page actions' });
    expect(within(bar).getByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(within(bar).getByRole('textbox', { name: 'Name' })).toBeEnabled();
    expect(within(bar).getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('a locked character can be renamed: Save PUTs the stored document with the new name only', async () => {
    const document = freshDocument({ xp: { total: 400, spent: 100 } });
    const calls = stubSaved(document);
    const user = userEvent.setup();
    render();

    const nameBox = await screen.findByDisplayValue('Grethe Vogel');
    await user.type(nameBox, ' the Bold');
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.headers?.['If-Match']).toBe('"1"');
    expect(put.body).toEqual({ ...document, name: 'Grethe Vogel the Bold' });
    expect(calls.some((c) => c.url.includes('/generate'))).toBe(false);
  });

  it('a purchase never overwrites unsaved Creation edits', async () => {
    const document = freshDocument();
    const calls = stubSaved(document, (body: Record<string, unknown>) => row(body, 2));
    const user = userEvent.setup();
    render();

    const nameBox = await screen.findByDisplayValue('Grethe Vogel');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.type(nameBox, ' the Bold');
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    await user.type(screen.getByLabelText('Award XP'), '100');
    await user.click(screen.getByRole('button', { name: 'Award' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));

    // The award landed (a new row version), and the typed name is still there.
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Grethe Vogel the Bold'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    const second = calls.filter((c) => c.method === 'PUT')[1];
    expect(second.headers?.['If-Match']).toBe('"2"');
    expect(second.body).toMatchObject({ name: 'Grethe Vogel the Bold', xp: { total: 100 } });
  });

  it('a trapping added on the Advancement tab survives a Creation save, without rebuilding the steps', async () => {
    const calls = stubSaved(freshDocument(), (body: Record<string, unknown>) => row(body, 2));
    const user = userEvent.setup();
    render();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    const generates = calls.filter((c) => c.url.includes('/generate')).length;
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    await user.click(screen.getByRole('button', { name: /^Add item/ }));
    await user.type(screen.getByLabelText('Text trapping'), 'Lucky Charm');
    await user.click(screen.getByRole('button', { name: 'Add text trapping' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    await screen.findByText('Lucky Charm');
    // A tab write changes no creation field: the steps stay, and no rate-limited generate call is made.
    expect(calls.filter((c) => c.url.includes('/generate'))).toHaveLength(generates);

    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    await user.click(screen.getByRole('button', { name: 'Randomise Wounds & Fate' }));
    await screen.findByText('9 · 2');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    const second = calls.filter((c) => c.method === 'PUT')[1];
    expect(second.headers?.['If-Match']).toBe('"2"');
    expect(second.body?.textTrappings).toContainEqual({ text: 'Lucky Charm', quantity: 1 });
  });

  /** A saved PC whose POST /advance is held until `release` or `refuse`; every other route as stubSaved. */
  const stubHeldAdvance = (document: Record<string, unknown>) => {
    stubFetch({
      '/api/settings/books': [{ code: 'WFRPCore', title: 'Core Rulebook', description: null, enabled: true }],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      '/api/characters/generate': ({ body }: { body: { steps?: string[] } }) => generated(body.steps?.includes('woundsFate') ? 9 : 12),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}/advancement`]: unlockedAdvancement,
      [`/api/characters/${id}`]: row(document),
    });
    const others = fetch;
    let settle: (response: unknown) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith(`/api/characters/${id}/advance`)) return others(url, init);
      return new Promise((resolve) => {
        settle = resolve;
      });
    }));
    return {
      release: (reply: unknown) => settle({ ok: true, status: 200, json: async () => reply }),
      refuse: (status: number, body: unknown) => settle({ ok: false, status, json: async () => body }),
    };
  };

  it('Creation steps are read-only while a purchase is in flight', async () => {
    const document = freshDocument();
    const { release } = stubHeldAdvance(document);
    const user = userEvent.setup();
    render();

    await user.click(await screen.findByRole('tab', { name: 'Advancement' }));
    const buy = () => screen.getAllByRole('button', { name: 'Buy BS +5%' })[0];
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
    await user.click(buy());
    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    // No step edit can race the purchase from a stale version.
    expect(screen.queryByRole('button', { name: 'Randomise Wounds & Fate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Randomise all' })).toBeNull();

    release({ character: row(document, 2), advancement: unlockedAdvancement, xpCost: 0, requiresGmApproval: false, isSpecialTraining: false });
    expect(await screen.findByRole('button', { name: 'Randomise Wounds & Fate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Randomise all' })).toBeInTheDocument();
  });

  it('Save is disabled while a purchase is in flight', async () => {
    const document = freshDocument();
    const { release } = stubHeldAdvance(document);
    const user = userEvent.setup();
    render();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(await screen.findByRole('tab', { name: 'Advancement' }));
    const buy = () => screen.getAllByRole('button', { name: 'Buy BS +5%' })[0];
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
    await user.click(buy());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    release({ character: row(document, 2), advancement: unlockedAdvancement, xpCost: 0, requiresGmApproval: false, isSpecialTraining: false });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  });

  it('a refused purchase re-enables Save', async () => {
    const { refuse } = stubHeldAdvance(freshDocument());
    const user = userEvent.setup();
    render();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(await screen.findByRole('tab', { name: 'Advancement' }));
    const buy = () => screen.getAllByRole('button', { name: 'Buy BS +5%' })[0];
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
    await user.click(buy());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    refuse(400, { code: 'insufficient-xp', message: 'Not enough XP.', field: 'xp' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    expect(await screen.findByText(/Not enough XP\./)).toBeInTheDocument();
  });

  it('a failed Special Training buy shows its error inside the dialog and raises no toast behind the modal', async () => {
    const { refuse } = stubHeldAdvance(freshDocument());
    const held = fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (/\/api\/(skills|talents)/.test(url)) {
        const items = url.includes('/api/skills')
          ? [{ slug: 'gamble', name: 'Gamble', characteristic: 'Int', type: 'Basic', description: '', isGrouped: false, book: 'WFRPCore' }]
          : [];
        return { ok: true, status: 200, json: async () => ({ items, booksExplicitlyEmpty: false }) };
      }
      return held(url, init);
    }));
    const user = userEvent.setup();
    renderWithProviders(<ToastProvider><CharacterBuilder /></ToastProvider>, { route: `/characters/${id}`, path: '/characters/:id' });

    await user.click(await screen.findByRole('button', { name: 'Special Training…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Special Training' });
    await user.click(await within(dialog).findByRole('button', { name: 'Buy Gamble as Special Training' }));
    refuse(400, { code: 'insufficient-xp', message: 'Not enough XP.', field: 'xp' });

    expect(await within(dialog).findByText(/Not enough XP\./)).toBeInTheDocument();
    expect(screen.getAllByText(/Not enough XP\./)).toHaveLength(1);
    expect(screen.queryByText(/Couldn't advance/)).toBeNull();
  });

  it('the preview toggle is in the bar and hides the preview', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    render();

    const bar = await screen.findByRole('group', { name: 'Page actions' });
    const toggle = within(bar).getByRole('button', { name: 'Preview' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Preview' })).toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument();
  });

  it('a 409 on Save shows the conflict banner', async () => {
    stubFetch({});
    const document = freshDocument();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.endsWith(`/api/characters/${id}`) && init?.method === 'PUT') {
        return { ok: false, status: 409, statusText: 'Conflict', json: async () => ({ code: 'edit_conflict', message: 'Changed elsewhere.', field: null }) };
      }
      if (url.includes('/generate')) return ok(generated(12));
      if (url.includes('/antiforgery-token')) return ok({ token: 't' });
      if (url.endsWith('/statblock')) return ok(casterStatBlock());
      if (url.endsWith(`/api/characters/${id}`)) return ok(row(document));
      if (url.includes('/options')) return ok({ sexes: [], races: [], startingCareers: [] });
      return ok([]);
    }));
    const user = userEvent.setup();
    render();
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    await user.click(await screen.findByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/changed somewhere else/);
    // Save errors show directly under the bar, above both panes -- next to the button that caused them.
    expect(precedes(screen.getByRole('group', { name: 'Page actions' }), alert)).toBe(true);
    expect(precedes(alert, screen.getByRole('button', { name: 'Pick Sex' }))).toBe(true);
    expect(precedes(alert, screen.getByRole('heading', { name: 'Live preview' }))).toBe(true);
  });

  it('advancement is blocked after a step change until it is saved', async () => {
    stubSaved(freshDocument());
    const user = userEvent.setup();
    render();

    const buy = () => screen.getAllByRole('button', { name: 'Buy BS +5%' })[0];
    await user.click(await screen.findByRole('tab', { name: 'Advancement' }));
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
    await user.click(screen.getByRole('tab', { name: 'Creation' }));
    await user.click(screen.getByRole('button', { name: 'Randomise Sex' }));
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));
    await waitFor(() => expect(buy()).toHaveAttribute('aria-disabled', 'true'));

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(buy()).not.toHaveAttribute('aria-disabled'));
  });

  it('Save stays disabled until the reopen has re-applied the saved career picks', async () => {
    const group = {
      kind: 'skill', groupIndex: 0, chosenEffectiveValue: null,
      options: [{ slug: 'animal-care', label: 'Animal Care', characteristic: 'Int', specialisation: null }, { slug: 'gossip', label: 'Gossip', characteristic: 'Fel', specialisation: null }],
    };
    let releasePicks!: () => void;
    const picksApplied = new Promise<void>((resolve) => { releasePicks = resolve; });
    stubFetch({
      '/api/settings/books': [{ code: 'WFRPCore', title: 'Core Rulebook', description: null, enabled: true }],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: [], races: [], startingCareers: [] },
      '/api/characters/generate': async ({ body }: { body: { careerChoiceSelections?: Record<string, string> } }) => {
        if (!body.careerChoiceSelections) return { ...generated(12), careerChoiceGroups: [{ ...group, chosenSlug: null }], unresolvedGroupCount: 1 };
        await picksApplied;
        return { ...generated(12), careerChoiceGroups: [{ ...group, chosenSlug: 'animal-care' }] };
      },
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}`]: row(freshDocument({ skills: [{ skillSlug: 'animal-care', spec: null, mastery: 0, source: 'career:outlaw' }] })),
    });
    render();

    await screen.findByText('1 Unresolved');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    releasePicks();
    await screen.findByText('Resolved');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  });

  it('Save stays disabled when the reopen fails', async () => {
    const document = freshDocument();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
      if (url.includes('/generate')) return { ok: false, status: 500, statusText: 'x', json: async () => ({ code: 'boom', message: 'nope' }) };
      if (url.endsWith('/statblock')) return ok(casterStatBlock());
      if (url.endsWith(`/api/characters/${id}`)) return ok(row(document));
      if (url.includes('/options')) return ok({ sexes: [], races: [], startingCareers: [] });
      return ok([]);
    }));
    render();
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('CharacterBuilder -- step 10, starting money and gear', () => {
  const ROLL = 'Randomise Starting money & gear';
  const kit = [
    { kind: 'weapon', slug: 'dagger', name: 'Dagger', quantity: 1 },
    { kind: 'text', slug: null, name: 'Common clothing (shirt, breeches, worn boots)', quantity: 1 },
  ];

  it('step 10 shows the rolled money with a re-roll and lists the kit', async () => {
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [] },
      '/api/characters/generate': { ...EMPTY_CHARACTER_DRAFT, startingGc: 12, startingKit: kit },
    });
    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder initialDraft={{ ...EMPTY_CHARACTER_DRAFT, startingGc: 12, startingKit: kit as never }} initialName="" />, { route: '/characters/new', path: '/characters/new' });

    expect(await screen.findByText('2d10 gc: 12')).toBeInTheDocument();
    expect(screen.getByText('Dagger')).toBeInTheDocument();
    expect(screen.getByText('Common clothing (shirt, breeches, worn boots)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: ROLL }));
    await waitFor(() => expect(calls.find((c) => c.url.includes('/generate'))?.body).toMatchObject({ steps: ['money'] }));
  });

  it('a reopened PC shows saved money read-only', async () => {
    const id = 'saved-pc-id';
    const document = validCharacterDocument({
      advances: { WS: 5 }, freeAdvance: 'WS', xp: { total: 0, spent: 0 },
      careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 }, purchases: [] }],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 30, s: 0, p: 0 } },
    });
    stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      // The server echoes the saved money and always rebuilds the kit; a saved PC must not show it.
      '/api/characters/generate': ({ body }: { body: { draft: object } }) => ({ ...EMPTY_CHARACTER_DRAFT, ...body.draft, startingKit: kit }),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}/advancement`]: { ...outlawAdvancement, locked: false, lockNote: null },
      '/api/weapons': [], '/api/armour': [], '/api/trappings': [],
      [`/api/characters/${id}`]: { id, schemaVersion: 4, name: 'G', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: 1 },
    });
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${id}`, path: '/characters/:id' });

    expect(await screen.findByText('Money: 30 gc')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ROLL })).toBeNull();
    expect(screen.queryByText('Dagger')).toBeNull();
  });

  it('Randomise all on a reopened unlocked PC keeps the saved money shown and saved', async () => {
    const id = 'saved-pc-id';
    const document = validCharacterDocument({
      advances: { WS: 5 }, freeAdvance: 'WS', xp: { total: 0, spent: 0 },
      careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 }, purchases: [] }],
      equipment: { weapons: [], armour: [], trappings: [], money: { gc: 30, s: 0, p: 0 } },
    });
    const calls = stubFetch({
      '/api/settings/books': [],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      '/api/characters/generate': ({ body }: { body: { draft: Record<string, unknown>; randomiseAll?: boolean } }) => ({ ...EMPTY_CHARACTER_DRAFT, ...body.draft, ...(body.randomiseAll ? { startingGc: 7 } : {}) }),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}/advancement`]: { ...outlawAdvancement, locked: false, lockNote: null },
      '/api/weapons': [], '/api/armour': [], '/api/trappings': [],
      [`/api/characters/${id}`]: ({ method }: { method: string }) => ({ id, schemaVersion: 4, name: 'G', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: method === 'PUT' ? 2 : 1 }),
    });
    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${id}`, path: '/characters/:id' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    await user.click(await screen.findByRole('button', { name: 'Randomise all' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/generate') && (c.body as { randomiseAll?: boolean }).randomiseAll === true)).toBe(true));
    await new Promise((r) => setTimeout(r, 100)); // let the regenerated draft land
    expect(screen.getByText('Money: 30 gc')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect((calls.find((c) => c.method === 'PUT')!.body as { equipment: { money: { gc: number } } }).equipment.money.gc).toBe(30);
  });

  it('Save on a saved PC after a step edit never adds the regenerated kit again', async () => {
    const id = 'saved-pc-id';
    const dagger = { weaponSlug: 'dagger', craftsmanship: 'Common', equipped: false };
    const document = validCharacterDocument({
      advances: { WS: 5 }, freeAdvance: 'WS', xp: { total: 0, spent: 0 },
      careerHistory: [{ careerSlug: 'outlaw', completed: false, advancesTaken: { WS: 5 }, purchases: [] }],
      equipment: { weapons: [dagger], armour: [], trappings: [{ trappingSlug: 'cloak', quantity: 1 }], money: { gc: 30, s: 0, p: 0 } },
    });
    const kit2 = [
      { kind: 'weapon', slug: 'dagger', name: 'Dagger', quantity: 1 },
      { kind: 'trapping', slug: 'rope', name: 'Rope', quantity: 1 },
      { kind: 'trapping', slug: 'cloak', name: 'Cloak', quantity: 1 },
    ];
    const calls = stubFetch({
      '/api/settings/books': [{ code: 'WFRPCore', title: 'Core Rulebook', description: null, enabled: true }],
      '/api/auth/antiforgery-token': { token: 't' },
      '/api/characters/options': { sexes: ['male', 'female'], races: ['human'], startingCareers: [{ slug: 'outlaw', name: 'Outlaw' }] },
      // A step edit's regenerate rebuilds the kit even for a saved PC's draft (the reopen rebuild does not carry it).
      '/api/characters/generate': ({ body }: { body: { draft: Record<string, unknown>; steps?: string[] } }) => ({ ...EMPTY_CHARACTER_DRAFT, ...body.draft, startingKit: body.steps ? kit2 : [] }),
      [`/api/characters/${id}/statblock`]: casterStatBlock(),
      [`/api/characters/${id}/advancement`]: { ...outlawAdvancement, locked: false, lockNote: null },
      '/api/weapons': [], '/api/armour': [], '/api/trappings': [],
      [`/api/characters/${id}`]: ({ method }: { method: string }) => {
        const r = { id, schemaVersion: 4, name: 'G', document, createdUtc: '2026-01-01T00:00:00Z', updatedUtc: '2026-01-01T00:00:00Z', version: method === 'PUT' ? 2 : 1 };
        return r;
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<CharacterBuilder />, { route: `/characters/${id}`, path: '/characters/:id' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Creation' }));

    await user.click(await screen.findByRole('button', { name: 'Randomise Wounds & Fate' }));
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/generate'))).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 100)); // let the regenerated draft land
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const eq = (calls.find((c) => c.method === 'PUT')!.body as { equipment: { weapons: { weaponSlug: string }[]; trappings: { trappingSlug: string; quantity: number }[] } }).equipment;
    // The player dropped the rope from the saved PC; a regenerated kit must not bring it back.
    expect(eq.trappings.some((t) => t.trappingSlug === 'rope')).toBe(false);
    expect(eq.weapons.filter((w) => w.weaponSlug === 'dagger')).toHaveLength(1);
    expect(eq.trappings.find((t) => t.trappingSlug === 'cloak')?.quantity).toBe(1);
  });
});

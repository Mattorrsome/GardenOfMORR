import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BestiaryList } from '../bestiary/BestiaryList';
import { BookSettings } from './BookSettings';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A small stateful fetch fake: GET reads current enabled flags, PUT writes them. */
function stubSettingsApi(initial: Record<string, boolean>, { delayPut = false, initiativeInitial = false } = {}) {
  const enabled = { ...initial };
  const initiative = { playersRollInitiative: initiativeInitial, puts: [] as unknown[] };
  let releasePut: (() => void) | undefined;
  const putGate = delayPut ? new Promise<void>((resolve) => (releasePut = resolve)) : Promise.resolve();

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/auth/antiforgery-token')) {
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }
    if (url.endsWith('/api/settings/initiative') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ playersRollInitiative: initiative.playersRollInitiative }) };
    }
    if (url.endsWith('/api/settings/initiative') && method === 'PUT') {
      const body = JSON.parse(init!.body as string) as { playersRollInitiative: boolean };
      initiative.puts.push(body);
      initiative.playersRollInitiative = body.playersRollInitiative;
      return { ok: true, status: 204, json: async () => undefined };
    }
    if (url.endsWith('/api/settings/books') && method === 'GET') {
      const books = Object.entries(enabled).map(([code, isEnabled]) => ({
        code, title: code, description: null, enabled: isEnabled,
      }));
      return { ok: true, status: 200, json: async () => books };
    }
    if (url.endsWith('/api/settings/books') && method === 'PUT') {
      await putGate;
      const body = JSON.parse(init!.body as string) as { books: { code: string; enabled: boolean }[] };
      for (const b of body.books) enabled[b.code] = b.enabled;
      return { ok: true, status: 204, json: async () => undefined };
    }
    throw new Error(`unexpected fetch: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { enabled, initiative, releasePut: () => releasePut?.() };
}

describe('BookSettings', () => {
  it('renders a checkbox per book, labelled with its title, reflecting its enabled flag', async () => {
    stubSettingsApi({ WFRPCore: true, OWB: false });
    renderWithProviders(<BookSettings />);

    expect(await screen.findByRole('checkbox', { name: 'WFRPCore' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'OWB' })).not.toBeChecked();
    expectEveryButtonHasTooltip(document.body);
  });

  it('unchecking a book PUTs the change and the list reflects it once the query refetches', async () => {
    stubSettingsApi({ WFRPCore: true, OWB: true });
    const user = userEvent.setup();
    renderWithProviders(<BookSettings />);

    const owbCheckbox = await screen.findByRole('checkbox', { name: 'OWB' });
    await user.click(owbCheckbox);

    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'OWB' })).not.toBeChecked());
    // The book untouched by the toggle keeps its own state.
    expect(screen.getByRole('checkbox', { name: 'WFRPCore' })).toBeChecked();
  });

  it('disables every checkbox while a save is in flight, and re-enables once it resolves', async () => {
    const { releasePut } = stubSettingsApi({ WFRPCore: true, OWB: true }, { delayPut: true });
    const user = userEvent.setup();
    renderWithProviders(<BookSettings />);

    const owbCheckbox = await screen.findByRole('checkbox', { name: 'OWB' });
    await user.click(owbCheckbox);

    await waitFor(() => expect(owbCheckbox).toBeDisabled());
    expect(screen.getByRole('checkbox', { name: 'WFRPCore' })).toBeDisabled();

    releasePut();
    await waitFor(() => expect(owbCheckbox).not.toBeDisabled());
  });

  it('S1: explains the page and announces Saved after a successful toggle', async () => {
    stubSettingsApi({ WFRPCore: true, OWB: true });
    const user = userEvent.setup();
    renderWithProviders(<BookSettings />);
    expect(await screen.findByText('Only switched-on books appear in the Bestiary, Careers and the builders. Changes save as you tick.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await user.click(screen.getByRole('checkbox', { name: 'OWB' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'));
  });

  it('shows the initiative checkbox reflecting GET, with its help text', async () => {
    stubSettingsApi({ WFRPCore: true }, { initiativeInitial: true });
    renderWithProviders(<BookSettings />);

    expect(await screen.findByRole('checkbox', { name: 'Players roll their own initiative' })).toBeChecked();
    expect(screen.getByText("When on, player characters' initiative is left blank for you to type in. NPCs and monsters are always rolled.")).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Players roll their own initiative' })).toHaveAccessibleDescription("When on, player characters' initiative is left blank for you to type in. NPCs and monsters are always rolled.");
  });

  it('ticking the initiative checkbox PUTs { playersRollInitiative: true }', async () => {
    const { initiative } = stubSettingsApi({ WFRPCore: true });
    const user = userEvent.setup();
    renderWithProviders(<BookSettings />);

    await user.click(await screen.findByRole('checkbox', { name: 'Players roll their own initiative' }));

    await waitFor(() => expect(initiative.puts).toEqual([{ playersRollInitiative: true }]));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Players roll their own initiative' })).toBeChecked());
  });

  it('has zero axe violations once loaded', async () => {
    stubSettingsApi({ WFRPCore: true, OWB: false });
    const { container } = renderWithProviders(<BookSettings />);
    await screen.findByRole('checkbox', { name: 'WFRPCore' });
    await screen.findByRole('checkbox', { name: 'Players roll their own initiative' });

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });
});

describe('BookSettings + BestiaryList (cross-screen invalidation, AC #3)', () => {
  function stubCrossScreenApi() {
    const enabled: Record<string, boolean> = { WFRPCore: true, OWB: true };
    const allItems = [
      {
        slug: 'bandit', name: 'Bandit', kind: 'Human', description: null, faction: null,
        race: null, career: null, slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'WFRPCore',
      },
      {
        slug: 'ogre', name: 'Ogre', kind: 'Monster', description: null, faction: null,
        race: null, career: null, slaughterMarginPrinted: null, hitLocationTableCode: 'standard', book: 'OWB',
      },
    ];

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/auth/antiforgery-token')) {
        return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
      }
      if (url.endsWith('/api/settings/initiative') && method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ playersRollInitiative: false }) };
      }
      if (url.endsWith('/api/settings/books') && method === 'GET') {
        const books = Object.entries(enabled).map(([code, isEnabled]) => ({
          code, title: code, description: null, enabled: isEnabled,
        }));
        return { ok: true, status: 200, json: async () => books };
      }
      if (url.endsWith('/api/settings/books') && method === 'PUT') {
        const body = JSON.parse(init!.body as string) as { books: { code: string; enabled: boolean }[] };
        for (const b of body.books) enabled[b.code] = b.enabled;
        return { ok: true, status: 204, json: async () => undefined };
      }
      if (url.startsWith('/api/statblocks')) {
        // Stands in for the server's own book filter (AD-10) — this test proves the client
        // reflects a change server-side filtering would make, not that it reimplements it.
        const items = allItems.filter((i) => enabled[i.book]);
        return { ok: true, status: 200, json: async () => ({ items, booksExplicitlyEmpty: false }) };
      }
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
  }

  it('toggling a book off in BookSettings is reflected by BestiaryList without a manual refresh', async () => {
    stubCrossScreenApi();
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <BookSettings />
          <BestiaryList />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('link', { name: 'Ogre' })).toBeInTheDocument();

    const owbCheckbox = await screen.findByRole('checkbox', { name: 'OWB' });
    await user.click(owbCheckbox);

    await waitFor(() => expect(screen.queryByRole('link', { name: 'Ogre' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Bandit' })).toBeInTheDocument();
  });
});

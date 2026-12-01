import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CareerGraphPanel } from './CareerGraphPanel';

afterEach(() => {
  vi.unstubAllGlobals();
});

const node = (slug: string, name: string, type = 'Basic') => ({ slug, name, type });
const nodes = [
  node('daemon-slayer', 'Daemon Slayer', 'Advanced'),
  node('outlaw', 'Outlaw'),
  node('peasant', 'Peasant'),
  node('soldier', 'Soldier'),
  node('thief', 'Thief'),
];
const graph = {
  nodes,
  edges: [
    { from: 'outlaw', to: 'soldier' },
    { from: 'outlaw', to: 'thief' },
    { from: 'peasant', to: 'outlaw' },
    { from: 'soldier', to: 'daemon-slayer' },
    { from: 'thief', to: 'soldier' },
  ],
  booksExplicitlyEmpty: false,
};

function mockApi({ graphBody = graph as unknown, pathBody }: { graphBody?: unknown; pathBody?: unknown } = {}) {
  const fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => (url.includes('/api/careers/path') ? pathBody : graphBody),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const renderAt = (route: string) => renderWithProviders(<CareerGraphPanel />, { route, path: '/careers' });

const names = (list: HTMLElement) => within(list).getAllByRole('link').map((a) => a.textContent);

describe('CareerGraphPanel', () => {
  it('lists the selected career between its entries and exits, marked current', async () => {
    mockApi();
    renderAt('/careers?career=outlaw');

    const entries = await screen.findByRole('list', { name: 'Entries' });
    expect(names(entries)).toEqual(['Peasant']);
    expect(names(screen.getByRole('list', { name: 'Exits' }))).toEqual(['Soldier', 'Thief']);
    expect(screen.getByRole('listitem', { current: true })).toHaveTextContent('Outlaw');
    expect(within(entries).getByRole('link', { name: 'Peasant' })).toHaveAttribute('href', '/careers?career=peasant');
  });

  it('states "None." for a career with no entries and for one with no exits', async () => {
    mockApi();
    renderAt('/careers?career=peasant');
    expect(within(await screen.findByRole('list', { name: 'Entries' })).getByText('None.')).toBeInTheDocument();
  });

  it('states "None." under Exits for a career with no exits', async () => {
    mockApi();
    renderAt('/careers?career=daemon-slayer');
    expect(within(await screen.findByRole('list', { name: 'Exits' })).getByText('None.')).toBeInTheDocument();
  });

  it('an unknown career param shows the pick-a-career state, not an error', async () => {
    mockApi();
    renderAt('/careers?career=zzz');

    expect(await screen.findByText('Pick a career to see its entries and exits.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders the served path as an ordered chain of links in the status region', async () => {
    const fetchMock = mockApi({
      pathBody: {
        from: { slug: 'peasant', name: 'Peasant' },
        to: { slug: 'soldier', name: 'Soldier' },
        path: [node('peasant', 'Peasant'), node('outlaw', 'Outlaw'), node('soldier', 'Soldier')],
        booksExplicitlyEmpty: false,
      },
    });
    renderAt('/careers?career=peasant&to=soldier');

    const chain = await screen.findByRole('list', { name: 'Path from Peasant to Soldier' });
    expect(names(chain)).toEqual(['Peasant', 'Outlaw', 'Soldier']);
    expect(within(chain).getByRole('link', { name: 'Outlaw' })).toHaveAttribute('href', '/careers/outlaw');
    expect(screen.getByRole('status')).toContainElement(chain);
    expect(fetchMock).toHaveBeenCalledWith('/api/careers/path?from=peasant&to=soldier', expect.anything());
  });

  it('reports "No path from X to Y." as an ordinary status, never an alert', async () => {
    mockApi({
      pathBody: {
        from: { slug: 'daemon-slayer', name: 'Daemon Slayer' },
        to: { slug: 'soldier', name: 'Soldier' },
        path: null,
        booksExplicitlyEmpty: false,
      },
    });
    renderAt('/careers?career=daemon-slayer&to=soldier');

    expect(await screen.findByText('No path from Daemon Slayer to Soldier.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No path from Daemon Slayer to Soldier.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the career is already the destination when from equals to', async () => {
    mockApi({
      pathBody: {
        from: { slug: 'outlaw', name: 'Outlaw' },
        to: { slug: 'outlaw', name: 'Outlaw' },
        path: [node('outlaw', 'Outlaw')],
        booksExplicitlyEmpty: false,
      },
    });
    renderAt('/careers?career=outlaw&to=outlaw');

    expect(await screen.findByText('Already at Outlaw: no exits needed.')).toBeInTheDocument();
    expect(screen.queryByText(/No path/)).not.toBeInTheDocument();
  });

  it('the Exit graph heading is screen-reader only (the tab already names it)', async () => {
    mockApi();
    renderAt('/careers');
    expect(await screen.findByRole('heading', { name: 'Exit graph' })).toHaveClass('sr-only');
  });

  it('shows "No books selected" when the graph says books are explicitly empty', async () => {
    mockApi({ graphBody: { nodes: [], edges: [], booksExplicitlyEmpty: true } });
    renderAt('/careers?career=outlaw&to=soldier');

    expect(await screen.findByText(/No books selected/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'settings' })).toHaveAttribute('href', '/settings');
    expect(screen.queryByText(/No path/)).not.toBeInTheDocument();
  });

  it('shows "No books selected" when the path says books are explicitly empty', async () => {
    mockApi({ pathBody: { from: null, to: null, path: null, booksExplicitlyEmpty: true } });
    renderAt('/careers?career=outlaw&to=soldier');

    expect(await screen.findByText(/No books selected/)).toBeInTheDocument();
    expect(screen.queryByText(/No path/)).not.toBeInTheDocument();
  });

  it('names a path response that fails Zod validation instead of going blank', async () => {
    mockApi({ pathBody: { nonsense: true } });
    renderAt('/careers?career=outlaw&to=soldier');

    expect(await screen.findByRole('alert')).toHaveTextContent('ResponseShapeError');
  });

  it('is keyboard operable: pick a career, then re-select through an entry link', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers');

    const careerSelect = await screen.findByRole('combobox', { name: 'Career' });
    await user.tab();
    expect(careerSelect).toHaveFocus();
    await user.selectOptions(careerSelect, 'outlaw');
    expect(screen.getByRole('listitem', { current: true })).toHaveTextContent('Outlaw');

    await user.tab(); // the "Path to" select
    await user.tab(); // first entry link
    expect(screen.getByRole('link', { name: 'Peasant' })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('listitem', { current: true })).toHaveTextContent('Peasant');
  });

  it('has zero axe violations with a path showing', async () => {
    mockApi({
      pathBody: {
        from: { slug: 'peasant', name: 'Peasant' },
        to: { slug: 'thief', name: 'Thief' },
        path: [node('peasant', 'Peasant'), node('outlaw', 'Outlaw'), node('thief', 'Thief')],
        booksExplicitlyEmpty: false,
      },
    });
    const { container } = renderAt('/careers?career=peasant&to=thief');
    await screen.findByRole('list', { name: 'Path from Peasant to Thief' });

    expect((await axe(container)).violations).toEqual([]);
  });

  it('picking a path destination shows the local loader, not a page loader or nested status', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      url.includes('/api/careers/path')
        ? new Promise(() => {})
        : Promise.resolve({ ok: true, status: 200, json: async () => graph })));
    renderAt('/careers?career=outlaw&to=soldier');

    expect(await screen.findByText('Updating…', undefined, { timeout: 1500 })).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).toBeNull();
    for (const s of screen.getAllByRole('status')) expect(s.parentElement?.closest('[role="status"]')).toBeNull();
  });
});

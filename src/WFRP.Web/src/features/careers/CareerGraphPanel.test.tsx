import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CareerGraphPanel } from './CareerGraphPanel';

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
});

const node = (slug: string, name: string, type = 'Basic') => ({ slug, name, type });

/** `/api/careers/{slug}`: the entry the picker's snapshot shows. */
const detailFor = (slug: string) => {
  const n = nodes.find((x) => x.slug === slug)!;
  return {
    ...n, description: `${n.name} description.`, note: null, raceRestriction: null, requiresInsanity: false, book: 'WFRPCore',
    advances: [{ stat: 'WS', value: 10 }, { stat: 'W', value: 2 }],
    skills: [{ groupIndex: 0, options: [
      { slug: 'drive', name: 'Drive', characteristic: 'S', type: 'Basic', isGrouped: false, specialisation: null, description: '' },
      { slug: 'ride', name: 'Ride', characteristic: 'Ag', type: 'Basic', isGrouped: false, specialisation: null, description: '' },
    ] }],
    talents: [{ groupIndex: 0, options: [{ talent: { slug: 'rover', name: 'Rover', description: '' }, wildcardFamily: null, wildcardCount: null, chooseN: null, from: [] }] }],
    trappings: [{ groupIndex: 0, options: [{ text: 'Bow with 10 Arrows', items: [], remainder: null, quantity: null }] }],
    entries: [],
    exits: [{ slug: 'soldier', name: 'Soldier' }],
  };
};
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
    json: async () => {
      if (url.includes('/api/careers/path')) return pathBody;
      if (url.includes('/api/careers/graph')) return graphBody;
      return detailFor(url.split('/').pop()!);
    },
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const renderAt = (route: string) => renderWithProviders(<CareerGraphPanel />, { route, path: '/careers' });

const names = (list: HTMLElement) => within(list).getAllByRole('button').map((a) => a.textContent);

describe('CareerGraphPanel', () => {
  it('lists the selected career as a centred pill between its entry and exit pills, marked current', async () => {
    mockApi();
    renderAt('/careers?career=outlaw');

    const entries = await screen.findByRole('list', { name: 'Entries' });
    expect(names(entries)).toEqual(['Peasant']);
    expect(names(screen.getByRole('list', { name: 'Exits' }))).toEqual(['Soldier', 'Thief']);
    const current = screen.getByRole('listitem', { current: true });
    expect(within(current).getByRole('button', { name: 'Outlaw' })).toHaveClass('pill');
    expect(current.closest('div')).toHaveClass('items-center', 'text-center');
  });

  it('entry, current and exit pills open a preview: Entry, Select career (others only), Close', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw&to=soldier');

    const entry = within(await screen.findByRole('list', { name: 'Entries' })).getByRole('button', { name: 'Peasant' });
    await user.click(entry);
    const dialog = screen.getByRole('dialog', { name: 'Peasant' });
    expect(await within(dialog).findByRole('heading', { level: 4, name: 'Peasant' })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Entry' })).toHaveAttribute('href', '/careers/peasant');
    // A new career drops "Path to".
    expect(within(dialog).getByRole('link', { name: 'Select career' })).toHaveAttribute('href', '/careers?career=peasant');
    expect(within(dialog).getByRole('link', { name: 'Select career' })).toHaveClass('btn-primary');
    expect(within(dialog).queryByRole('link', { name: /Open the full/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(entry).toHaveFocus();

    await user.click(within(screen.getByRole('listitem', { current: true })).getByRole('button', { name: 'Outlaw' }));
    expect(await within(screen.getByRole('dialog', { name: 'Outlaw' })).findByRole('heading', { level: 4, name: 'Outlaw' })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog', { name: 'Outlaw' })).queryByRole('link', { name: 'Select career' })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog', { name: 'Outlaw' })).getByRole('button', { name: 'Close' }));

    await user.click(within(screen.getByRole('list', { name: 'Exits' })).getByRole('button', { name: 'Soldier' }));
    expect(await within(screen.getByRole('dialog', { name: 'Soldier' })).findByRole('heading', { level: 4, name: 'Soldier' })).toBeInTheDocument();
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

  it('renders the served path as an ordered chain of unselected pills in the status region', async () => {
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
    const pills = within(chain).getAllByRole('button');
    expect(pills.map((b) => b.textContent)).toEqual(['Peasant', 'Outlaw', 'Soldier']);
    pills.forEach((b) => {
      expect(b).toHaveClass('pill');
      expect(b).not.toHaveAttribute('aria-checked');
    });
    expect(screen.getByRole('status')).toContainElement(chain);
    expect(fetchMock).toHaveBeenCalledWith('/api/careers/path?from=peasant&to=soldier', expect.anything());
  });

  it('a path pill opens a preview dialog of that career; closing returns focus to the pill', async () => {
    mockApi({
      pathBody: {
        from: { slug: 'peasant', name: 'Peasant' },
        to: { slug: 'soldier', name: 'Soldier' },
        path: [node('peasant', 'Peasant'), node('outlaw', 'Outlaw'), node('soldier', 'Soldier')],
        booksExplicitlyEmpty: false,
      },
    });
    const user = userEvent.setup();
    renderAt('/careers?career=peasant&to=soldier');

    const chain = await screen.findByRole('list', { name: 'Path from Peasant to Soldier' });
    const pill = within(chain).getByRole('button', { name: 'Outlaw' });
    await user.click(pill);

    const dialog = screen.getByRole('dialog', { name: 'Outlaw' });
    expect(await within(dialog).findByRole('heading', { level: 4, name: 'Outlaw' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('listbox')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(pill).toHaveFocus();

    // A click on the backdrop closes it too.
    await user.click(pill);
    dialog.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400 }) as DOMRect;
    fireEvent.mouseDown(dialog, { clientX: 20, clientY: 20 });
    fireEvent.click(dialog, { clientX: 20, clientY: 20 });
    expect(dialog).not.toHaveAttribute('open');
  });

  it('reserves the path result space before a destination is picked, so the page never jumps', async () => {
    mockApi();
    renderAt('/careers?career=outlaw');

    const slot = await screen.findByTestId('path-slot');
    expect(slot).toBeEmptyDOMElement();
    expect(slot).toHaveClass('min-h-10');
  });

  it('Path to opens a picker dialog: Basic then Advanced groups, direct exits tagged, entry snapshot beside', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw');

    await user.click(await screen.findByRole('button', { name: 'Path to: Choose a destination' }));
    const dialog = screen.getByRole('dialog', { name: 'Path from Outlaw to…' });
    const groups = within(dialog).getAllByRole('group');
    expect(groups.map((g) => g.textContent?.split(/(?<=careers)/)[0])).toEqual(['Basic careers', 'Advanced careers']);
    expect(within(groups[0]).getAllByRole('option').map((o) => o.firstChild?.textContent)).toEqual(['Outlaw', 'Peasant', 'Soldier', 'Thief']);
    expect(within(groups[1]).getAllByRole('option').map((o) => o.textContent)).toEqual(['Daemon Slayer']);
    expect(within(dialog).getByRole('option', { name: /Soldier/ })).toHaveTextContent('direct exit');

    // The filter keeps focus; the active option's entry shows in brief beside the list.
    const filter = within(dialog).getByRole('combobox', { name: 'Filter' });
    expect(filter).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('option', { name: /Peasant/ })).toHaveAttribute('aria-selected', 'true');
    expect(await within(dialog).findByRole('heading', { level: 4, name: 'Peasant' })).toBeInTheDocument();
    expect(within(dialog).getByText('Peasant description.')).toBeInTheDocument();

    await user.type(filter, 'thi');
    expect(within(dialog).getAllByRole('option').map((o) => o.firstChild?.textContent)).toEqual(['Thief']);
    await user.keyboard('{Enter}');

    expect(dialog).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: 'Path to: Thief' })).toHaveFocus();
  });

  it('the snapshot shows the scheme, bold section headings, choices joined by "or", and a link to the Entry', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw');

    await user.click(await screen.findByRole('button', { name: 'Career: Outlaw' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a career' });
    await within(dialog).findByRole('heading', { level: 4, name: 'Outlaw' });

    expect(within(dialog).getByText('Basic career · WFRPCore', { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByRole('table', { name: 'Main Profile' })).toHaveTextContent('+10%');
    for (const name of ['Skills', 'Talents', 'Trappings', 'Entries', 'Exits']) {
      expect(within(dialog).getByRole('heading', { level: 5, name })).toHaveClass('font-bold');
    }
    expect(within(dialog).getByText('Drive', { exact: false }).closest('p')).toHaveTextContent('Drive or Ride');
    expect(within(dialog).getByText('Bow with 10 Arrows')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open the full Outlaw entry' })).toHaveAttribute('href', '/careers/outlaw');
  });

  it('the corner Close button and a click outside the box both close the picker', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw');

    await user.click(await screen.findByRole('button', { name: 'Career: Outlaw' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a career' });
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(dialog).not.toHaveAttribute('open');

    await user.click(screen.getByRole('button', { name: 'Career: Outlaw' }));
    expect(dialog).toHaveAttribute('open');
    // jsdom lays nothing out: give the box a size so a point outside it is the backdrop.
    dialog.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400 }) as DOMRect;
    fireEvent.mouseDown(dialog, { clientX: 20, clientY: 20 });
    fireEvent.click(dialog, { clientX: 20, clientY: 20 });
    expect(dialog).not.toHaveAttribute('open');
  });

  it('a press inside the box released on the backdrop keeps the picker open', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw');

    await user.click(await screen.findByRole('button', { name: 'Career: Outlaw' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a career' });
    dialog.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400 }) as DOMRect;
    fireEvent.mouseDown(dialog, { clientX: 200, clientY: 200 });
    fireEvent.click(dialog, { clientX: 20, clientY: 20 });
    expect(dialog).toHaveAttribute('open');
  });

  it('Cancel closes the picker without changing the pick', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw');

    await user.click(await screen.findByRole('button', { name: 'Career: Outlaw' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a career' });
    expect(within(dialog).getByRole('option', { name: /Outlaw/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('option', { name: /Outlaw/ })).toHaveTextContent('current');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(dialog).not.toHaveAttribute('open');
    expect(screen.getByRole('button', { name: 'Career: Outlaw' })).toHaveFocus();
  });

  it('picking a new career clears Path to', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers?career=outlaw&to=soldier');

    await user.click(await screen.findByRole('button', { name: 'Career: Outlaw' }));
    await user.keyboard('peasant{Enter}');
    expect(await screen.findByRole('button', { name: 'Path to: Choose a destination' })).toBeInTheDocument();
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

  it('is keyboard operable: pick a career, then re-select through an entry pill\'s preview', async () => {
    mockApi();
    const user = userEvent.setup();
    renderAt('/careers');

    const careerButton = await screen.findByRole('button', { name: 'Career: Pick a career' });
    await user.tab();
    expect(careerButton).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard('outlaw{Enter}');
    expect(screen.getByRole('listitem', { current: true })).toHaveTextContent('Outlaw');

    await user.tab(); // the "Path to" button
    await user.tab(); // first entry pill
    expect(screen.getByRole('button', { name: 'Peasant' })).toHaveFocus();
    await user.keyboard('{Enter}');
    const select = within(screen.getByRole('dialog', { name: 'Peasant' })).getByRole('link', { name: 'Select career' });
    select.focus();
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

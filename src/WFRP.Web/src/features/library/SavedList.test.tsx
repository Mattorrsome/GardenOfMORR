import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { renderWithProviders } from '../../test/renderWithProviders';
import { SavedList } from './SavedList';

beforeAll(() => {
  // jsdom may lack the modal API.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => vi.unstubAllGlobals());

const row = (o: Record<string, unknown>) => ({
  id: 'c1', name: 'Hans', kind: 'npc', race: 'wood-elf', careerName: 'Rat Catcher', updatedUtc: '2026-11-13T10:00:00Z', version: 3, unreadable: null, ...o,
});

/** Stubs the list GET, the antiforgery token and the DELETE (status given). */
function stub(rows: unknown[], deleteStatus = 204) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.startsWith('/api/auth/antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
      if (init?.method === 'DELETE') {
        if (deleteStatus === 204) {
          rows = [];
          return new Response(null, { status: 204 });
        }
        const body =
          deleteStatus === 409 ? { code: 'edit_conflict', message: 'changed' } : deleteStatus === 404 ? { code: 'not_found', message: 'gone' } : { code: 'boom', message: 'Server fell over' };
        return new Response(JSON.stringify(body), { status: deleteStatus });
      }
      return new Response(JSON.stringify(rows), { status: 200 });
    }),
  );
  return calls;
}

describe('SavedList', () => {
  /** The table row whose row header starts with `name` (it also holds the career line a phone
   * shows under the name; jsdom applies no `sm:hidden`). */
  const rowOf = async (name: string) => (await screen.findByRole('rowheader', { name: new RegExp(`^${name}`) })).closest('tr')!;

  it('renders a table named after the page with the five columns', async () => {
    stub([row({})]);
    renderWithProviders(<SavedList kind="npc" />);
    const table = await screen.findByRole('table', { name: 'NPCs' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Name', 'Race', 'Career', 'Edited', 'Actions']);
  });

  it('renders a row per saved NPC with race, career and date', async () => {
    stub([row({}), row({ id: 'c2', name: 'Greta', race: null, careerName: 'Smuggler' })]);
    renderWithProviders(<SavedList kind="npc" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'NPCs' })).toBeInTheDocument();
    expect(within(await rowOf('Hans')).getAllByRole('cell').slice(0, 3).map((c) => c.textContent)).toEqual(['Wood Elf', 'Rat Catcher', '13 Nov 2026']);
    expect(within(await rowOf('Greta')).getAllByRole('cell')[1]).toHaveTextContent('Smuggler');
    expect(screen.getByRole('link', { name: 'New NPC' })).toHaveAttribute('href', '/npcs/new');
  });

  it('each row: name links to the edit page; Edit, Export and Delete are named after it', async () => {
    stub([row({ name: 'JoJo' })]);
    renderWithProviders(<SavedList kind="npc" />);
    const header = await screen.findByRole('rowheader', { name: /^JoJo/ });
    expect(within(header).getByRole('link', { name: 'JoJo' })).toHaveAttribute('href', '/npcs/c1');
    const edit = screen.getByRole('link', { name: 'Edit JoJo' });
    expect(edit).toHaveAttribute('href', '/npcs/c1');
    expect(edit).toHaveClass('icon-button');
    expect(screen.getByRole('button', { name: 'Export JoJo' })).toHaveClass('icon-button');
    expect(screen.getByRole('button', { name: 'Delete JoJo' })).toHaveClass('icon-button', 'btn-danger');
  });

  it('a row with no race or career shows dashes', async () => {
    stub([row({ race: null, careerName: null })]);
    renderWithProviders(<SavedList kind="npc" />);
    const tr = await rowOf('Hans');
    const [race, career] = within(tr).getAllByRole('cell');
    expect(race).toHaveTextContent(/^—$/);
    expect(career).toHaveTextContent(/^—$/);
    expect(tr.textContent).not.toMatch(/null|·/);
  });

  it('Race and Edited collapse on a phone', async () => {
    stub([row({})]);
    renderWithProviders(<SavedList kind="npc" />);
    const [race, , edited] = within(await rowOf('Hans')).getAllByRole('cell');
    for (const cell of [race, edited, screen.getByRole('columnheader', { name: 'Race' }), screen.getByRole('columnheader', { name: 'Edited' })]) {
      expect(cell).toHaveClass('hidden', 'sm:table-cell');
    }
  });

  // Live check 2026-11-16: at 375px Name + Career + three icon buttons overflow the scroll and the
  // Delete icon was clipped. On a phone the career moves under the name; one copy shows per width.
  it('on a phone the career shows under the name instead of in its own column', async () => {
    stub([row({})]);
    renderWithProviders(<SavedList kind="npc" />);
    const tr = await rowOf('Hans');
    const [, career] = within(tr).getAllByRole('cell');
    for (const cell of [career, screen.getByRole('columnheader', { name: 'Career' })]) {
      expect(cell).toHaveClass('hidden', 'sm:table-cell');
    }
    const under = within(within(tr).getByRole('rowheader')).getByText(career.textContent!);
    expect(under).toHaveClass('sm:hidden');
  });

  it('the New link names what it starts on hover', async () => {
    const user = userEvent.setup();
    stub([row({})]);
    const { unmount } = renderWithProviders(<SavedList kind="npc" />);
    await user.hover(await screen.findByRole('link', { name: 'New NPC' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Start a new NPC');
    unmount();
    stub([row({ kind: 'pc' })]);
    renderWithProviders(<SavedList kind="pc" />);
    await user.hover(await screen.findByRole('link', { name: 'New Character' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Start a new character');
  });

  it('characters link to /characters/:id and request kind=pc', async () => {
    const calls = stub([row({ kind: 'pc' })]);
    renderWithProviders(<SavedList kind="pc" />);
    expect(await screen.findByRole('link', { name: 'Hans' })).toHaveAttribute('href', '/characters/c1');
    expect(screen.getByRole('link', { name: 'Edit Hans' })).toHaveAttribute('href', '/characters/c1');
    expect(screen.getByRole('table', { name: 'Characters' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Characters' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New Character' })).toHaveAttribute('href', '/characters/new');
    expect(calls[0].url).toBe('/api/characters?kind=pc');
  });

  it('search filters by name, case-insensitively', async () => {
    stub([row({}), row({ id: 'c2', name: 'Greta' })]);
    const user = userEvent.setup();
    renderWithProviders(<SavedList kind="npc" />);
    await screen.findByRole('link', { name: 'Hans' });
    await user.type(screen.getByLabelText('Search by name'), 'gRe');
    expect(screen.queryByRole('link', { name: 'Hans' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Greta' })).toBeInTheDocument();
  });

  async function confirmDelete(status: number) {
    const calls = stub([row({})], status);
    const user = userEvent.setup();
    renderWithProviders(<SavedList kind="npc" />);
    await user.click(await screen.findByRole('button', { name: 'Delete Hans' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText("Delete Hans? This can't be undone.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    return calls;
  }

  it('Delete asks to confirm, then DELETEs with If-Match and drops the row', async () => {
    const calls = await confirmDelete(204);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Hans' })).not.toBeInTheDocument());
    const del = calls.find((c) => c.init?.method === 'DELETE')!;
    expect(del.url).toBe('/api/characters/c1');
    expect((del.init!.headers as Record<string, string>)['If-Match']).toBe('"3"');
  });

  it('Cancel closes the confirm without deleting', async () => {
    const calls = stub([row({})]);
    const user = userEvent.setup();
    renderWithProviders(<SavedList kind="npc" />);
    await user.click(await screen.findByRole('button', { name: 'Delete Hans' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(false);
  });

  it('a 409 shows the conflict banner and keeps the row', async () => {
    await confirmDelete(409);
    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hans' })).toBeInTheDocument();
  });

  it('a 404 means it is already gone: the row is removed', async () => {
    await confirmDelete(404);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Hans' })).not.toBeInTheDocument());
  });

  it('any other delete failure is shown, and the row is kept', async () => {
    await confirmDelete(500);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete");
    expect(screen.getByRole('link', { name: 'Hans' })).toBeInTheDocument();
  });

  it.each([
    ['newer_version', "Can't open — saved by a newer version"],
    ['migration_failed', "Can't open — this save couldn't be read"],
  ])('an unreadable (%s) row shows its reason, no Edit or Export, and can be deleted', async (unreadable, copy) => {
    stub([row({ unreadable })]);
    renderWithProviders(<SavedList kind="npc" />);
    const tr = await rowOf('Hans');
    // The reason takes the Career cell.
    expect(within(tr).getAllByRole('cell')[1]).toHaveTextContent(copy);
    expect(within(tr).queryByRole('link')).not.toBeInTheDocument();
    expect(within(tr).queryByRole('button', { name: /Export/ })).not.toBeInTheDocument();
    expect(within(tr).getByRole('button', { name: 'Delete Hans' })).toBeInTheDocument();
  });

  it.each([
    ['npc', 'No saved NPCs yet.', '/npcs/new'],
    ['pc', 'No saved characters yet.', '/characters/new'],
  ] as const)('%s empty state', async (kind, copy, href) => {
    stub([]);
    renderWithProviders(<SavedList kind={kind} />);
    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^New / }).every((a) => a.getAttribute('href') === href)).toBe(true);
  });

  it.each([
    ['npc', 'No NPCs match.'],
    ['pc', 'No characters match.'],
  ] as const)('%s: a search with no hits warns in the status line beside the Search label', async (kind, copy) => {
    stub([row({ kind })]);
    const user = userEvent.setup();
    renderWithProviders(<SavedList kind={kind} />);
    await screen.findByRole('link', { name: 'Hans' });
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    await user.type(screen.getByLabelText('Search by name'), 'zzz');
    expect(status).toHaveTextContent(`⚠ ${copy}`);
    expect(status.querySelector('[aria-hidden="true"]')).toHaveTextContent('⚠');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('with nothing saved the empty line shows and no warning does', async () => {
    stub([]);
    renderWithProviders(<SavedList kind="npc" />);
    expect(await screen.findByText('No saved NPCs yet.')).toBeInTheDocument();
    expect(screen.queryByRole('status')?.textContent ?? '').toBe('');
  });

  it('the New link comes before the search input', async () => {
    stub([row({})]);
    renderWithProviders(<SavedList kind="npc" />);
    const link = await screen.findByRole('link', { name: 'New NPC' });
    expect(link.compareDocumentPosition(screen.getByLabelText('Search by name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('every button has a tooltip and the page is axe-clean', async () => {
    stub([row({}), row({ id: 'c2', name: 'Old', unreadable: 'newer_version' })]);
    const { container } = renderWithProviders(<SavedList kind="npc" />);
    await screen.findByRole('link', { name: 'Hans' });
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);
  });

  describe('focus after a confirmed delete', () => {
    /** List GET returns the live rows; DELETE removes that id (or answers 409). */
    function stubRows(names: string[], deleteStatus = 204) {
      let rows = names.map((n, i) => row({ id: 'c' + i, name: n }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url.startsWith('/api/auth/antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
          if (init?.method === 'DELETE') {
            if (deleteStatus !== 204) return new Response(JSON.stringify({ code: 'edit_conflict', message: 'changed' }), { status: deleteStatus });
            rows = rows.filter((r) => !url.endsWith('/' + r.id));
            return new Response(null, { status: 204 });
          }
          return new Response(JSON.stringify(rows), { status: 200 });
        }),
      );
    }
    async function deleteRow(name: string) {
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Delete ' + name }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    }

    it('moves to the next row', async () => {
      stubRows(['Anna', 'Bert', 'Carl']);
      renderWithProviders(<SavedList kind="npc" />);
      await deleteRow('Bert');
      await waitFor(() => expect(screen.getByRole('link', { name: 'Carl' })).toHaveFocus());
    });

    it('moves to the previous row when the last row was deleted', async () => {
      stubRows(['Anna', 'Bert']);
      renderWithProviders(<SavedList kind="npc" />);
      await deleteRow('Bert');
      await waitFor(() => expect(screen.getByRole('link', { name: 'Anna' })).toHaveFocus());
    });

    it('moves to the heading when the list is now empty', async () => {
      stubRows(['Anna']);
      renderWithProviders(<SavedList kind="npc" />);
      await deleteRow('Anna');
      await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'NPCs' })).toHaveFocus());
    });

    it('a 404 (already gone) drops the row and moves focus like a delete', async () => {
      let rows = ['Anna', 'Bert', 'Carl'].map((n, i) => row({ id: 'c' + i, name: n }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url.startsWith('/api/auth/antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
          if (init?.method === 'DELETE') return new Response(JSON.stringify({ code: 'not_found', message: 'gone' }), { status: 404 });
          return new Response(JSON.stringify(rows), { status: 200 });
        }),
      );
      renderWithProviders(<SavedList kind="npc" />);
      rows = rows.filter((r) => r.name !== 'Bert');
      await deleteRow('Bert');
      await waitFor(() => expect(screen.getByRole('link', { name: 'Carl' })).toHaveFocus());
    });

    it('a failed delete does not move focus to a row or the heading', async () => {
      stubRows(['Anna', 'Bert'], 409);
      renderWithProviders(<SavedList kind="npc" />);
      await deleteRow('Anna');
      await screen.findByText(/changed somewhere else/);
      expect(screen.getByRole('link', { name: 'Bert' })).not.toHaveFocus();
      expect(screen.getByRole('heading', { level: 1, name: 'NPCs' })).not.toHaveFocus();
    });
  });
});

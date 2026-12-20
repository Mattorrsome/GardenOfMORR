import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { renderWithProviders } from '../../test/renderWithProviders';
import { EncounterList } from './EncounterList';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => vi.unstubAllGlobals());

function stub() {
  const calls: { method: string; url: string; headers?: HeadersInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, headers: init?.headers });
      if (url.includes('antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
      if (url.endsWith('/api/roll')) return new Response(JSON.stringify({ requestedCode: 'WFRPCore:encounter-locations', rolledCode: 'WFRPCore:encounter-locations', column: null, dieExpression: '1d100', dice: [1], roll: 1, result: 'Smelly Swamp', resultRef: null }), { status: 200 });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify([{ id: 'e1', name: 'Ambush', round: 1, combatantCount: 3, version: 2, updatedUtc: 'x' }]), { status: 200 });
    }),
  );
  return calls;
}

const TITLE = "Delete Ambush? This can't be undone.";

describe('EncounterList', () => {
  it('Delete asks first', async () => {
    const user = userEvent.setup();
    const calls = stub();
    renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
    await user.click(await screen.findByRole('button', { name: 'Delete Ambush' }));
    const dialog = screen.getByRole('dialog', { name: TITLE });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Delete Ambush' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1));
    expect(JSON.stringify(calls.find((c) => c.method === 'DELETE')?.headers)).toMatch(/if-match/i);
  });

  it('the dice button fills the name box with a rolled encounter name', async () => {
    const user = userEvent.setup();
    stub();
    renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
    await screen.findByRole('link', { name: 'Ambush' });
    await user.click(screen.getByRole('button', { name: 'Roll a random encounter name' }));
    await waitFor(() => expect(screen.getByLabelText('Encounter name')).toHaveValue('Smelly Swamp'));
  });

  it('blank name warns, does not POST, focuses the input; typing clears it', async () => {
    const user = userEvent.setup();
    const calls = stub();
    renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
    await screen.findByRole('link', { name: 'Ambush' });
    const input = screen.getByLabelText('Encounter name');
    await user.click(screen.getByRole('button', { name: 'New encounter' }));
    expect(screen.getByRole('status')).toHaveTextContent('Name the encounter first.');
    expect(input).toHaveFocus();
    await user.type(input, '   ');
    await user.click(screen.getByRole('button', { name: 'New encounter' }));
    expect(screen.getByRole('status')).toHaveTextContent('Name the encounter first.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.type(input, 'x');
    expect(screen.getByRole('status')).not.toHaveTextContent('Name the encounter first.');
  });

  it('renders a table with edit and delete per row; tooltips and axe', async () => {
    stub();
    const { container } = renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
    await screen.findByRole('link', { name: 'Ambush' });
    for (const n of ['Name', 'Round', 'Combatants']) expect(screen.getByRole('columnheader', { name: n })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Combatants' })).toHaveClass('hidden', 'sm:table-cell');
    expect(screen.getByRole('link', { name: 'Ambush' })).toHaveAttribute('href', '/encounters/e1');
    expect(screen.getByRole('link', { name: 'Edit Ambush' })).toHaveAttribute('href', '/encounters/e1');
    expectEveryButtonHasTooltip(document.body);
    expect((await axe(container)).violations).toEqual([]);
  });

  describe('focus after a confirmed delete', () => {
    function stubRows(names: string[]) {
      let rows = names.map((n, i) => ({ id: 'e' + i, name: n, round: 1, combatantCount: 2, version: 1, updatedUtc: 'x' }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url.includes('antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
          if (init?.method === 'DELETE') {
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
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    }

    it('moves to the next row', async () => {
      stubRows(['Ambush', 'Bridge', 'Cellar']);
      renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
      await deleteRow('Bridge');
      await waitFor(() => expect(screen.getByRole('link', { name: 'Cellar' })).toHaveFocus());
    });

    it('moves to the heading when the list is now empty', async () => {
      stubRows(['Ambush']);
      renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
      await deleteRow('Ambush');
      await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Encounters' })).toHaveFocus());
    });
  });
});

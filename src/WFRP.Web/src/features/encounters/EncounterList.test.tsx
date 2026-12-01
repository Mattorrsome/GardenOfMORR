import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url });
      if (url.includes('antiforgery-token')) return new Response(JSON.stringify({ token: 't' }), { status: 200 });
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify([{ id: 'e1', name: 'Ambush', round: 1, combatantCount: 3, version: 2, updatedUtc: 'x' }]), { status: 200 });
    }),
  );
  return calls;
}

describe('EncounterList', () => {
  it('Delete asks first', async () => {
    const user = userEvent.setup();
    const calls = stub();
    renderWithProviders(<EncounterList />, { route: '/encounters', path: '/encounters' });
    await user.click(await screen.findByRole('button', { name: 'Delete Ambush' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete Ambush?' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Delete Ambush' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1));
  });
});

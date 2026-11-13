import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { CompleteProfile } from './CompleteProfile';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubProfile(response: { ok: boolean; status: number; body: unknown }) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url.includes('/api/auth/antiforgery-token')
      ? { ok: true, status: 200, json: async () => ({ token: 't' }) }
      : { ok: response.ok, status: response.status, statusText: '', json: async () => response.body },
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('CompleteProfile', () => {
  it('POSTs the display name to /api/auth/complete-profile', async () => {
    const fetch = stubProfile({ ok: true, status: 201, body: { id: 'u1', displayName: 'Morr' } });
    const user = userEvent.setup();
    renderWithProviders(<CompleteProfile />, { route: '/auth/complete-profile', path: '/auth/complete-profile' });

    expectEveryButtonHasTooltip(document.body);
    await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'Morr');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    const post = fetch.mock.calls.find(([url]) => String(url).includes('/api/auth/complete-profile'));
    expect(post?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ displayName: 'Morr' }) });
  });

  it('shows the server refusal when the name is taken', async () => {
    stubProfile({
      ok: false,
      status: 409,
      body: { code: 'display_name_taken', message: 'That display name is already in use.', field: 'displayName' },
    });
    const user = userEvent.setup();
    renderWithProviders(<CompleteProfile />, { route: '/auth/complete-profile', path: '/auth/complete-profile' });

    await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'Morr');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That display name is already in use.');
  });
});

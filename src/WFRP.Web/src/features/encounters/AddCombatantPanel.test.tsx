import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { AddCombatantPanel } from './AddCombatantPanel';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AddCombatantPanel', () => {
  it('shows each list failing inline, and keeps the other list working', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/characters')
          ? { ok: false, status: 500, statusText: 'x', json: async () => ({ code: 'boom', message: 'nope' }) }
          : { ok: true, status: 200, json: async () => ({ items: [], total: 0, booksExplicitlyEmpty: false }) },
      ),
    );
    renderWithProviders(<AddCombatantPanel onAdd={() => {}} />);

    expect(await screen.findByText(/Couldn't load characters/)).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load stat blocks/)).not.toBeInTheDocument();
  });

  it('marks a pending list busy and says Updating…', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderWithProviders(<AddCombatantPanel onAdd={() => {}} />);

    expect(await screen.findAllByText('Updating…')).toHaveLength(2);
  });
});

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it("keeps the old stat blocks, dimmed and busy, while a new search loads", async () => {
    const bandit = {
      slug: "bandit", name: "Bandit", kind: "NPC", description: null, faction: null, race: null, career: null,
      slaughterMarginPrinted: null, hitLocationTableCode: "standard", book: "WFRPCore",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("q=")) return new Promise(() => {});
        const body = url.startsWith("/api/statblocks") ? { items: [bandit], total: 1, booksExplicitlyEmpty: false } : [];
        return Promise.resolve({ ok: true, status: 200, json: async () => body });
      }),
    );
    renderWithProviders(<AddCombatantPanel onAdd={() => {}} />);
    await screen.findByRole("button", { name: "Add Bandit" });

    await userEvent.type(screen.getByLabelText("Search stat blocks"), "g");

    expect(screen.getByRole("button", { name: "Add Bandit" }).closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
  });
});

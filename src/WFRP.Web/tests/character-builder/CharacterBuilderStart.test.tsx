import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../src/test/renderWithProviders';
import { CharacterBuilderStart } from '../../src/features/character-builder/CharacterBuilderStart';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch() {
  // CharacterBuilder's book-settings query fires on mount; nothing else is exercised by this test.
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
}

describe('CharacterBuilderStart', () => {
  it('enters the builder directly -- no entry-path picker and no vampire toggle (a PC has exactly one path)', async () => {
    stubFetch();
    renderWithProviders(<CharacterBuilderStart />, { route: '/characters/new', path: '/characters/new' });

    // The wizard's own step stack is showing immediately, not a 4-card entry picker.
    expect(await screen.findByRole('button', { name: 'Randomise Sex' })).toBeInTheDocument();
    expect(screen.queryByText(/Vampire/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /From scratch/i })).not.toBeInTheDocument();
  });

  it('shows no title of its own: the one h1 is the builder\'s screen-reader heading (2026-11-15 feedback)', async () => {
    stubFetch();
    renderWithProviders(<CharacterBuilderStart />, { route: '/characters/new', path: '/characters/new' });
    await screen.findByRole('button', { name: 'Randomise Sex' });

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveClass('sr-only');
    expect(headings[0]).toHaveTextContent('New Character');
  });
});

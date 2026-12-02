import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { BookCode } from './BookCode';

afterEach(() => vi.unstubAllGlobals());

const books = { items: [{ code: 'OWB', title: 'Old World Bestiary', description: null }], booksExplicitlyEmpty: false };

describe('BookCode', () => {
  it('shows the book name once /api/books answers, the code before', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => books })));
    renderWithProviders(<BookCode code="OWB" />);
    expect(screen.getByText('OWB')).toBeInTheDocument();
    expect(await screen.findByText('Old World Bestiary')).toBeInTheDocument();
  });

  it('keeps the code when the request fails', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<BookCode code="OWB" />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText('OWB')).toBeInTheDocument();
  });

  it('keeps the code for an unknown book', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => books }));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<BookCode code="XYZ" />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText('XYZ')).toBeInTheDocument();
  });
});

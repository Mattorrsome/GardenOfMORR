import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';

describe('error routes', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })))));
  afterEach(() => vi.unstubAllGlobals());

  const at = (path: string) => {
    window.history.pushState({}, '', path);
    render(<App />);
  };

  it('/auth/not-authorized', () => {
    at('/auth/not-authorized');
    expect(screen.getByRole('heading', { name: "You can't sign in" })).toBeInTheDocument();
  });

  it('/auth/sign-in-failed shows both sign-in links', () => {
    at('/auth/sign-in-failed');
    expect(screen.getByRole('heading', { name: "Sign-in didn't finish" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /google/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /discord/i })).toBeInTheDocument();
  });

  it('unknown path shows Not found', () => {
    at('/no/such/page');
    expect(screen.getByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});

describe('library routes', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('[]', { status: 200 })))));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['/npcs', 'NPCs'],
    ['/characters', 'Characters'],
  ])('%s shows its list page', async (path, heading) => {
    window.history.pushState({}, '', path);
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });
});

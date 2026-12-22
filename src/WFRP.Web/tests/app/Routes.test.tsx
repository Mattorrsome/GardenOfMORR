import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, router } from '../../src/App';

describe('error routes', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })))));
  afterEach(() => vi.unstubAllGlobals());

  const at = async (path: string) => {
    await router.navigate(path);
    render(<App />);
  };

  it('/auth/not-authorized', async () => {
    await at('/auth/not-authorized');
    expect(screen.getByRole('heading', { name: "You can't sign in" })).toBeInTheDocument();
    expect(screen.getByText('This account has been blocked from The Garden of MORR.')).toBeInTheDocument();
  });

  it('/auth/sign-in-failed shows both sign-in links', async () => {
    await at('/auth/sign-in-failed');
    expect(screen.getByRole('heading', { name: "Sign-in didn't finish" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /google/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /discord/i })).toBeInTheDocument();
  });

  it('unknown path shows Not found', async () => {
    await at('/no/such/page');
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
    await router.navigate(path);
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });
});

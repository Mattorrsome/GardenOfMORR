import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { NAV_LINKS, SiteHeader } from './SiteHeader';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubMe(me: { id: string; displayName: string } | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      me
        ? { ok: true, status: 200, json: async () => me }
        : { ok: false, status: 401, statusText: 'Unauthorized', json: async () => { throw new Error('empty'); } },
    ),
  );
}

describe('home tile blurbs', () => {
  it('H1: the Bestiary blurb says where the stat blocks come from', () => {
    expect(NAV_LINKS.find((l) => l.to === '/bestiary')?.blurb).toBe('Creature and NPC stat blocks from the books');
  });
});

describe('SiteHeader', () => {
  it('the hamburger is a closed disclosure that opens the site navigation', async () => {
    stubMe(null);
    const user = userEvent.setup();
    renderWithProviders(<SiteHeader />);

    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Site' })).not.toBeInTheDocument();

    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Bestiary' })).toHaveAttribute('href', '/bestiary');
    expectEveryButtonHasTooltip(document.body);
  });

  it('offers Google and Discord sign-in when signed out', async () => {
    stubMe(null);
    const user = userEvent.setup();
    renderWithProviders(<SiteHeader />);
    await user.click(screen.getByRole('button', { name: 'Menu' }));

    expect(await screen.findByRole('link', { name: 'Sign in with Google' })).toHaveAttribute('href', '/api/auth/login/google');
    expect(screen.getByRole('link', { name: 'Sign in with Discord' })).toHaveAttribute('href', '/api/auth/login/discord');
  });

  it('names the signed-in user and offers sign out', async () => {
    stubMe({ id: 'u1', displayName: 'Morr' });
    const user = userEvent.setup();
    renderWithProviders(<SiteHeader />);
    await user.click(screen.getByRole('button', { name: 'Menu' }));

    expect(await screen.findByText(/Signed in as Morr/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('the menu lists the saved NPC and character libraries', async () => {
    stubMe(null);
    const user = userEvent.setup();
    renderWithProviders(<SiteHeader />);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    expect(within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'NPCs' })).toHaveAttribute('href', '/npcs');
    expect(within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/characters');
  });

  it('closes the menu when a link is followed', async () => {
    stubMe(null);
    const user = userEvent.setup();
    // `*` keeps the header mounted after the link navigates, as it is in App.
    renderWithProviders(<SiteHeader />, { path: '*' });
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Careers' }));

    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('on / the breadcrumb is home alone', () => {
    stubMe(null);
    renderWithProviders(<SiteHeader />, { route: '/', path: '*' });

    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('link');
    expect(crumbs.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['The Garden of Morr', '/']]);
    expect(crumbs[0]).toHaveClass('truncate');
  });

  it.each([
    ['/bestiary/goblin', 'Bestiary', '/bestiary'],
    ['/npcs/abc123', 'NPCs', '/npcs'],
    ['/characters/new', 'Characters', '/characters'],
    ['/careers', 'Careers', '/careers'],
  ])('on %s the breadcrumb is home then %s, linking the section root', (route, label, to) => {
    stubMe(null);
    renderWithProviders(<SiteHeader />, { route, path: '*' });

    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('link');
    expect(crumbs.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['The Garden of Morr', '/'],
      [label, to],
    ]);
  });

  it('keeps the menu button, which still opens the links and sign-in', async () => {
    stubMe(null);
    const user = userEvent.setup();
    renderWithProviders(<SiteHeader />);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    expect(within(screen.getByRole('navigation', { name: 'Site' })).getAllByRole('link').slice(0, 6).map((l) => l.getAttribute('href'))).toEqual(NAV_LINKS.map((l) => l.to));
    expect(await screen.findByRole('link', { name: 'Sign in with Google' })).toBeInTheDocument();
  });

  it('has zero axe violations with the menu open', async () => {
    stubMe(null);
    const user = userEvent.setup();
    const { container } = renderWithProviders(<SiteHeader />);
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await screen.findByRole('link', { name: 'Sign in with Google' });

    expect((await axe(container)).violations).toEqual([]);
  });
});

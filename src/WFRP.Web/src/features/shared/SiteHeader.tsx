import { useState, type FocusEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { z } from 'zod';
import { apiGet, apiPost } from '../../lib/api-client';

/** `section` is the breadcrumb name for every route under the link's first path segment. */
export const NAV_LINKS = [
  { to: '/npcs/new', label: 'New NPC', section: 'NPC', blurb: 'Roll or build a non-player character.' },
  { to: '/characters/new', label: 'New Character', section: 'Character', blurb: 'Build a player character step by step.' },
  { to: '/bestiary', label: 'Bestiary', section: 'Bestiary', blurb: 'Creature and NPC stat blocks.' },
  { to: '/careers', label: 'Careers', section: 'Careers', blurb: 'Careers, their schemes and exits.' },
  { to: '/encounters', label: 'Encounters', section: 'Encounters', blurb: 'Run a fight round by round.' },
  { to: '/settings', label: 'Settings', section: 'Settings', blurb: 'Choose which books are in play.' },
];

const firstSegment = (path: string) => path.split('/')[1];

const meSchema = z.object({ id: z.string(), displayName: z.string().nullable() });
export const ME_QUERY_KEY = ['auth', 'me'];

const menuLink = 'flex min-h-11 items-center px-4 text-ink no-underline hover:bg-parchment-mid';

/** Site-wide header band: a hamburger (left, every width) opening a dropdown that overlays the
 * page — navigation plus sign-in state — then the wordmark home link. A 401 from `/api/auth/me`
 * simply means signed out. The menu closes on Escape, on a followed link, and when focus leaves it. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const section = NAV_LINKS.find((link) => firstSegment(link.to) === firstSegment(pathname));
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => apiGet('/api/auth/me', meSchema),
    retry: false,
    staleTime: 0,
  });
  const signOut = useMutation({
    mutationFn: () => apiPost('/api/auth/logout', {}, z.undefined()),
    onSettled: () => queryClient.resetQueries({ queryKey: ME_QUERY_KEY }),
  });
  const close = () => setOpen(false);
  const closeIfFocusLeaves = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) close();
  };

  return (
    <header className="relative z-20 border-b-2 border-blood bg-band text-band-ink print:hidden">
      <div className="mx-auto flex max-w-[1500px] items-center gap-3 px-4 py-2">
        <div className="relative" onBlur={closeIfFocusLeaves} onKeyDown={(e) => e.key === 'Escape' && close()}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen(!open)}
            className="flex min-h-11 min-w-11 items-center justify-center border border-band-ink text-[length:var(--fs-h3)]"
          >
            <span aria-hidden="true">☰</span>
            <span className="sr-only">Menu</span>
          </button>

          {open ? (
            <nav
              id="site-menu"
              aria-label="Site"
              className="absolute left-0 top-full mt-2 w-72 border border-woodcut bg-parchment-light py-2 text-ink shadow-lg"
            >
              <ul className="m-0 list-none p-0">
                {NAV_LINKS.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} onClick={close} className={menuLink}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-2 border-t border-parchment-shade pt-2 text-[length:var(--fs-small)]">
                {me.isSuccess ? (
                  <>
                    <p className="m-0 px-4 text-ink-muted">Signed in as {me.data.displayName ?? 'you'}</p>
                    <button type="button" onClick={() => signOut.mutate()} className={`${menuLink} w-full text-left`}>
                      Sign out
                    </button>
                  </>
                ) : me.isError ? (
                  <>
                    {/* Full-page navigations: the OAuth challenge is a server redirect, not an SPA route. */}
                    <a href="/api/auth/login/google" className={menuLink}>
                      Sign in with Google
                    </a>
                    <a href="/api/auth/login/discord" className={menuLink}>
                      Sign in with Discord
                    </a>
                  </>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>

        {/* Never deeper than the menu: a bestiary entry still reads "The Garden of Morr → Bestiary". */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-display text-[length:var(--fs-h3)] uppercase tracking-[0.08em]">
          <Link to="/" onClick={close} className="text-band-ink no-underline">
            The Garden of Morr
          </Link>
          {section ? (
            <>
              <span aria-hidden="true">→</span>
              <Link to={section.to} onClick={close} className="text-band-ink no-underline">
                {section.section}
              </Link>
            </>
          ) : null}
        </nav>
      </div>
    </header>
  );
}

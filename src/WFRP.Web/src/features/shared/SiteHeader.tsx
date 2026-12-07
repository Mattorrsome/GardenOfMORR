import { useState, type FocusEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { z } from 'zod';
import { apiGet, apiPost } from '../../lib/api-client';
import { SignInLinks } from './SignInLinks';
import { Tooltip } from './Tooltip';

export const NAV_LINKS = [
  { to: '/npcs', label: 'NPCs', blurb: 'Your saved NPCs, or roll a new one.' },
  { to: '/characters', label: 'Characters', blurb: 'Your saved characters, or build a new one.' },
  { to: '/bestiary', label: 'Bestiary', blurb: 'Creature and NPC stat blocks from the books' },
  { to: '/careers', label: 'Careers', blurb: 'Careers, their schemes and exits.' },
  { to: '/encounters', label: 'Encounters', blurb: 'Run a fight round by round.' },
  { to: '/settings', label: 'Settings', blurb: 'Choose which books are in play.' },
];

const meSchema = z.object({ id: z.string(), displayName: z.string().nullable() });
export const ME_QUERY_KEY = ['auth', 'me'];

const menuLink = 'flex control-h items-center px-4 text-ink no-underline hover:bg-parchment-mid';

/** Site-wide header band: a hamburger (left, every width) opening a dropdown that overlays the
 * page — navigation plus sign-in state — then the wordmark home link, the band's only link. A 401 from `/api/auth/me`
 * simply means signed out. The menu closes on Escape, on a followed link, and when focus leaves it. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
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
          <Tooltip text="Show or hide the site menu">
            <button
              type="button"
              aria-expanded={open}
              aria-controls="site-menu"
              onClick={() => setOpen(!open)}
              className="flex control-h min-w-11 pointer-fine:min-w-8 items-center justify-center border border-band-ink text-[length:var(--fs-label)]"
            >
              <span aria-hidden="true">☰</span>
              <span className="sr-only">Menu</span>
            </button>
          </Tooltip>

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
                    <Tooltip text="End your session on this device" className="relative block">
                      <button type="button" onClick={() => signOut.mutate()} className={`${menuLink} w-full text-left`}>
                        Sign out
                      </button>
                    </Tooltip>
                  </>
                ) : me.isError ? (
                  <SignInLinks className={menuLink} />
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>

        <Link to="/" onClick={close} className="min-w-0 truncate font-display text-[length:var(--fs-micro)] sm:text-[length:var(--fs-label)] uppercase tracking-[0.08em] text-band-ink no-underline">
          The Garden of Morr
        </Link>
      </div>
    </header>
  );
}

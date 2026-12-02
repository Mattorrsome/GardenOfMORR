import { useState, type FocusEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { z } from 'zod';
import { apiGet, apiPost } from '../../lib/api-client';
import { SignInLinks } from './SignInLinks';
import { Tooltip } from './Tooltip';

/** `section` is the breadcrumb name for every route under the link's first path segment. */
export const NAV_LINKS = [
  { to: '/npcs', label: 'NPCs', section: 'NPCs', blurb: 'Your saved NPCs, or roll a new one.' },
  { to: '/characters', label: 'Characters', section: 'Characters', blurb: 'Your saved characters, or build a new one.' },
  { to: '/bestiary', label: 'Bestiary', section: 'Bestiary', blurb: 'Creature and NPC stat blocks from the books' },
  { to: '/careers', label: 'Careers', section: 'Careers', blurb: 'Careers, their schemes and exits.' },
  { to: '/encounters', label: 'Encounters', section: 'Encounters', blurb: 'Run a fight round by round.' },
  { to: '/settings', label: 'Settings', section: 'Settings', blurb: 'Choose which books are in play.' },
];

const firstSegment = (path: string) => path.split('/')[1];

const meSchema = z.object({ id: z.string(), displayName: z.string().nullable() });
export const ME_QUERY_KEY = ['auth', 'me'];

const menuLink = 'flex control-h items-center px-4 text-ink no-underline hover:bg-parchment-mid';

/** Site-wide header band: a hamburger (left, every width) opening a dropdown that overlays the
 * page — navigation plus sign-in state — then the wordmark home link; from lg the sections also sit inline in the band. A 401 from `/api/auth/me`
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

        {/* Below lg: never deeper than the menu, so a bestiary entry reads "The Garden of Morr → Bestiary". From lg the inline section links replace the section crumb. */}
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-nowrap items-center gap-x-2 font-display text-[length:var(--fs-micro)] sm:text-[length:var(--fs-label)] uppercase tracking-[0.08em]">
          <Link to="/" onClick={close} className="min-w-0 truncate text-band-ink no-underline">
            The Garden of Morr
          </Link>
          {section ? (
            <>
              <span aria-hidden="true" className="shrink-0 lg:hidden">→</span>
              <Link to={section.to} onClick={close} className="shrink-0 whitespace-nowrap text-band-ink no-underline lg:hidden">
                {section.section}
              </Link>
            </>
          ) : null}
        </nav>

        {/* From lg the sections sit in the band; the menu button stays for phones and sign-in. */}
        <div className="hidden shrink-0 lg:ml-auto lg:flex">
          <nav aria-label="Sections">
            <ul className="m-0 flex list-none flex-nowrap items-center gap-x-0 xl:gap-x-1 p-0 font-display text-[length:var(--fs-small)] xl:text-[length:var(--fs-label)] uppercase tracking-[0.08em]">
              {NAV_LINKS.map((link) => {
                const current = firstSegment(link.to) === firstSegment(pathname);
                return (
                  <li key={link.to}>
                    <Link
                      to={link.to}
                      aria-current={current ? 'page' : undefined}
                      className={`flex control-h items-center whitespace-nowrap px-1 xl:px-2 text-band-ink no-underline hover:underline hover:underline-offset-4${current ? ' underline underline-offset-4' : ''}`}
                    >
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
    </header>
  );
}

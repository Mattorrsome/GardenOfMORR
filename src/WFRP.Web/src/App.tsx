import { useEffect, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from './features/shared/Toast';
import { createBrowserRouter, Link, Outlet, RouterProvider, useNavigate } from 'react-router';
import { BestiaryDetail } from './features/bestiary/BestiaryDetail';
import { BestiaryList } from './features/bestiary/BestiaryList';
import { BestiaryPrint } from './features/bestiary/BestiaryPrint';
import { CareerDetail } from './features/careers/CareerDetail';
import { CareerList } from './features/careers/CareerList';
import { EncounterList } from './features/encounters/EncounterList';
import { EncounterRunner } from './features/encounters/EncounterRunner';
import { CharacterBuilder } from './features/character-builder/CharacterBuilder';
import { CharacterBuilderStart } from './features/character-builder/CharacterBuilderStart';
import { CharacterPrint } from './features/character-builder/CharacterPrint';
import { SavedList } from './features/library/SavedList';
import { NpcMakerBuilder } from './features/npc-maker/NpcMakerBuilder';
import { NpcMakerStart } from './features/npc-maker/NpcMakerStart';
import { BookSettings } from './features/settings/BookSettings';
import { CompleteProfile } from './features/auth/CompleteProfile';
import { NAV_LINKS, SiteHeader } from './features/shared/SiteHeader';
import { ErrorPanel } from './features/shared/ErrorPanel';
import { retryTransient } from './lib/api-client';
import { usePageHeading } from './lib/usePageHeading';

// Rules content is an immutable build artifact within a deployment (AD-9) — a rules query never
// refetches on its own. BookSettings overrides this per-query for its own mutable data, and
// invalidates every rules query explicitly when the caller's book preference changes.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: retryTransient } },
});

/** Landing page: the title plus one card per destination (the header's menu holds the same links). */
function Home() {
  const headingRef = usePageHeading<HTMLHeadingElement>('The Garden of MORR');
  return (
    <section className="mx-auto max-w-4xl">
      <h1 ref={headingRef} tabIndex={-1}>
        The Garden of MORR
      </h1>
      <nav aria-label="Home">
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {NAV_LINKS.map((link) => (
            <li key={link.to}>
              <Link
                to={link.to}
                className="block h-full border border-l-4 border-woodcut border-l-blood bg-parchment-light p-4 text-ink no-underline hover:bg-parchment-mid"
              >
                <span className="block font-display text-[length:var(--fs-h3)] uppercase tracking-[0.04em]">{link.label}</span>
                <span className="block text-[length:var(--fs-small)] text-ink-muted">{link.blurb}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}

/** `g` then a letter (EXPERIENCE.md "Navigation shortcuts"): `g n` opens `/npcs/new`. Ignored
 * while focus is in a form control, so typing "g" into a name field never navigates away. */
export function GoShortcuts() {
  const navigate = useNavigate();
  const armed = useRef(false);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

    const disarm = () => {
      armed.current = false;
      if (armTimer.current !== null) {
        clearTimeout(armTimer.current);
        armTimer.current = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector('dialog[open]')) return;
      if (e.key === 'g' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        armed.current = true;
        // A "g" with no follow-up letter must not stay armed forever -- an unrelated "n" typed
        // a minute later (e.g. after clicking into then back out of a text field) would otherwise
        // still navigate away.
        if (armTimer.current !== null) clearTimeout(armTimer.current);
        armTimer.current = setTimeout(disarm, 1000);
        return;
      }
      if (armed.current) {
        disarm();
        if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) navigate('/npcs/new');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (armTimer.current !== null) clearTimeout(armTimer.current);
    };
  }, [navigate]);

  return null;
}

/** Never a blank screen (this story's own principle) for an unmatched route either. */
const NotFound = () => <ErrorPanel kind="not-found" />;

function Layout() {
  return (
    <>
      <GoShortcuts />
      <SiteHeader />
      <div className="px-2 py-6 sm:px-6 print:p-0">
        <main className="page-scroll mx-auto min-h-[80vh] max-w-[1500px] px-[7%] pb-[4%] pt-[4%] print:min-h-0 print:p-0">
          <Outlet />
        </main>
      </div>
      <footer className="bg-band px-4 py-3 text-center text-[length:var(--fs-micro)] text-band-ink print:hidden">
        Unofficial fan site. Parchment texture by Esther Sanz (CC BY 3.0); scroll style after Sibling
        Dex&apos;s Dragonbane Template.
      </footer>
    </>
  );
}

// A data router (not <BrowserRouter>) so useBlocker can guard unsaved work.
export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/npcs', element: <SavedList kind="npc" /> },
      { path: '/npcs/new', element: <NpcMakerStart /> },
      { path: '/npcs/:id', element: <NpcMakerBuilder /> },
      { path: '/characters', element: <SavedList kind="pc" /> },
      { path: '/characters/new', element: <CharacterBuilderStart /> },
      { path: '/characters/:id', element: <CharacterBuilder /> },
      { path: '/characters/:id/print', element: <CharacterPrint /> },
      { path: '/bestiary', element: <BestiaryList /> },
      { path: '/bestiary/:slug', element: <BestiaryDetail /> },
      { path: '/bestiary/:slug/print', element: <BestiaryPrint /> },
      { path: '/careers', element: <CareerList /> },
      { path: '/careers/:slug', element: <CareerDetail /> },
      { path: '/encounters', element: <EncounterList /> },
      { path: '/encounters/:id', element: <EncounterRunner /> },
      { path: '/settings', element: <BookSettings /> },
      { path: '/auth/complete-profile', element: <CompleteProfile /> },
      { path: '/auth/not-authorized', element: <ErrorPanel kind="not-authorized" /> },
      { path: '/auth/sign-in-failed', element: <ErrorPanel kind="sign-in-failed" /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  );
}

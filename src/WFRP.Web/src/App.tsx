import { useEffect, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router';
import { BestiaryDetail } from './features/bestiary/BestiaryDetail';
import { BestiaryList } from './features/bestiary/BestiaryList';
import { CareerDetail } from './features/careers/CareerDetail';
import { CareerList } from './features/careers/CareerList';
import { EncounterList } from './features/encounters/EncounterList';
import { EncounterRunner } from './features/encounters/EncounterRunner';
import { CharacterBuilder } from './features/character-builder/CharacterBuilder';
import { CharacterBuilderStart } from './features/character-builder/CharacterBuilderStart';
import { CharacterPrint } from './features/character-builder/CharacterPrint';
import { NpcMakerBuilder } from './features/npc-maker/NpcMakerBuilder';
import { NpcMakerStart } from './features/npc-maker/NpcMakerStart';
import { BookSettings } from './features/settings/BookSettings';
import { usePageHeading } from './lib/usePageHeading';

// Rules content is an immutable build artifact within a deployment (AD-9) — a rules query never
// refetches on its own. BookSettings overrides this per-query for its own mutable data, and
// invalidates every rules query explicitly when the caller's book preference changes.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity } },
});

/** Dashboard/NPC Maker/Character Builder/encounter runner arrive in later stories — this just links out. */
function Home() {
  const headingRef = usePageHeading<HTMLHeadingElement>('GardenOfMORR');
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        GardenOfMORR
      </h1>
      <nav className="flex gap-4 p-6 text-[length:var(--fs-body)]">
        <Link to="/npcs/new">New NPC</Link>
        <Link to="/characters/new">New Character</Link>
        <Link to="/bestiary">Bestiary</Link>
        <Link to="/careers">Careers</Link>
        <Link to="/encounters">Encounters</Link>
        <Link to="/settings">Settings</Link>
      </nav>
    </>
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
      if (isTypingTarget(e.target)) return;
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
function NotFound() {
  const headingRef = usePageHeading<HTMLHeadingElement>('Not found');
  return (
    <section className="mx-auto max-w-4xl p-6">
      <h1 ref={headingRef} tabIndex={-1}>
        Not found
      </h1>
      <p>
        There's nothing at this address. <Link to="/">Back to the start</Link>.
      </p>
    </section>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <GoShortcuts />
        <main className="min-h-screen bg-parchment p-6 print:min-h-0 print:bg-white print:p-0">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/npcs/new" element={<NpcMakerStart />} />
            <Route path="/npcs/:id" element={<NpcMakerBuilder />} />
            <Route path="/characters/new" element={<CharacterBuilderStart />} />
            <Route path="/characters/:id" element={<CharacterBuilder />} />
            <Route path="/characters/:id/print" element={<CharacterPrint />} />
            <Route path="/bestiary" element={<BestiaryList />} />
            <Route path="/bestiary/:slug" element={<BestiaryDetail />} />
            <Route path="/careers" element={<CareerList />} />
            <Route path="/careers/:slug" element={<CareerDetail />} />
            <Route path="/encounters" element={<EncounterList />} />
            <Route path="/encounters/:id" element={<EncounterRunner />} />
            <Route path="/settings" element={<BookSettings />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { BestiaryDetail } from './features/bestiary/BestiaryDetail';
import { BestiaryList } from './features/bestiary/BestiaryList';
import { CareerDetail } from './features/careers/CareerDetail';
import { CareerList } from './features/careers/CareerList';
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
        <Link to="/bestiary">Bestiary</Link>
        <Link to="/careers">Careers</Link>
        <Link to="/settings">Settings</Link>
      </nav>
    </>
  );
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
        <main className="min-h-screen bg-parchment p-6">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/bestiary" element={<BestiaryList />} />
            <Route path="/bestiary/:slug" element={<BestiaryDetail />} />
            <Route path="/careers" element={<CareerList />} />
            <Route path="/careers/:slug" element={<CareerDetail />} />
            <Route path="/settings" element={<BookSettings />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

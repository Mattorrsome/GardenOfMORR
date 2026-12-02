import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

/** Every routed screen needs a router + query client; this is the one place that wires both up.
 * `extraRoutes` registers further routes a test navigates into (each its own element, so a
 * navigation between them remounts like the app does). */
export function renderWithProviders(
  ui: ReactElement,
  {
    route = '/',
    path = '/',
    extraRoutes = [],
  }: {
    // An object entry carries router state, as a navigate(..., { state }) would.
    route?: string | { pathname: string; state: unknown };
    path?: string;
    extraRoutes?: { path: string; element: ReactElement }[];
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  const router = createMemoryRouter(
    [{ path, element: ui }, ...extraRoutes.map((r) => ({ path: r.path, element: r.element }))],
    { initialEntries: [route] },
  );
  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, queryClient, router };
}

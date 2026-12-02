import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { GoShortcuts } from '../../src/App';

function Marker({ text }: { text: string }) {
  return <p>{text}</p>;
}

function renderShortcuts(extra?: ReactNode) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <GoShortcuts />
            {extra}
            <Outlet />
          </>
        ),
        children: [
          { path: '/', element: <Marker text="home" /> },
          { path: '/npcs/new', element: <Marker text="npc-maker" /> },
        ],
      },
    ],
    { initialEntries: ['/'] },
  );
  return render(<RouterProvider router={router} />);
}

describe('GoShortcuts', () => {
  it('"g" then "n" navigates to /npcs/new', async () => {
    const user = userEvent.setup();
    renderShortcuts();
    expect(screen.getByText('home')).toBeInTheDocument();

    await user.keyboard('gn');

    expect(await screen.findByText('npc-maker')).toBeInTheDocument();
  });

  it('the same sequence while an <input> has focus does not navigate', async () => {
    const user = userEvent.setup();
    renderShortcuts(<input aria-label="name" />);
    await user.click(screen.getByRole('textbox', { name: 'name' }));

    await user.keyboard('gn');

    expect(screen.getByText('home')).toBeInTheDocument();
    expect(screen.queryByText('npc-maker')).not.toBeInTheDocument();
  });

  it('does nothing while a dialog is open', async () => {
    const user = userEvent.setup();
    renderShortcuts(<dialog open>pending</dialog>);

    await user.keyboard('gn');

    expect(screen.getByText('home')).toBeInTheDocument();
    expect(screen.queryByText('npc-maker')).not.toBeInTheDocument();
  });
});

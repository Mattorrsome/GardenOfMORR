import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, RouterProvider, useNavigate } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { useUnsavedGuard } from '../../src/features/shared/useUnsavedGuard';
import { expectEveryButtonHasTooltip } from '../../src/test/expectButtonTooltips';
import { renderWithProviders } from '../../src/test/renderWithProviders';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function Page({ guarded }: { guarded: boolean }) {
  const { dialog, skipGuard } = useUnsavedGuard(guarded);
  const navigate = useNavigate();
  return (
    <div>
      <p>Home page</p>
      <Link to="/other">Go other</Link>
      <button
        type="button"
        onClick={() => {
          skipGuard();
          navigate('/saved');
        }}
      >
        Save
      </button>
      {dialog}
    </div>
  );
}

function setup(guarded: boolean) {
  return renderWithProviders(<Page guarded={guarded} />, {
    extraRoutes: [
      { path: '/other', element: <p>Other page</p> },
      { path: '/saved', element: <p>Saved page</p> },
    ],
  });
}

describe('useUnsavedGuard', () => {
  it('lets navigation through when not guarded', async () => {
    setup(false);
    await userEvent.setup().click(screen.getByRole('link', { name: 'Go other' }));
    expect(await screen.findByText('Other page')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks first when guarded, and Keep Editing stays', async () => {
    setup(true);
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'Go other' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(screen.getByText('Home page')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Home page')).toBeInTheDocument();
  });

  it('closing the dialog (Escape) stays put, and the link asks again', async () => {
    setup(true);
    const user = userEvent.setup();
    const link = screen.getByRole('link', { name: 'Go other' });
    await user.click(link);
    act(() => (screen.getByRole('dialog') as HTMLDialogElement).close());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Home page')).toBeInTheDocument();
    await user.click(link);
    expect(await screen.findByRole('dialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
  });

  it('returns focus to the link that opened the dialog', async () => {
    setup(true);
    const user = userEvent.setup();
    const link = screen.getByRole('link', { name: 'Go other' });
    await user.click(link);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep Editing' }));
    expect(link).toHaveFocus();
  });

  it('every dialog button has a tooltip', async () => {
    setup(true);
    await userEvent.setup().click(screen.getByRole('link', { name: 'Go other' }));
    await screen.findByRole('dialog');
    expectEveryButtonHasTooltip(screen.getByRole('dialog'));
  });

  it('Discard leaves', async () => {
    setup(true);
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'Go other' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Other page')).toBeInTheDocument();
  });

  it('skipGuard lets the own Save navigation through', async () => {
    setup(true);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved page')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('beforeunload is prevented only while guarded', () => {
    const fire = () => {
      const e = new Event('beforeunload', { cancelable: true });
      act(() => void window.dispatchEvent(e));
      return e.defaultPrevented;
    };
    const first = setup(false);
    expect(fire()).toBe(false);
    first.unmount();
    const guarded = setup(true);
    expect(fire()).toBe(true);
    guarded.unmount();
    expect(fire()).toBe(false);
  });

  it('swipe-back (POP) asks first, stays, and Discard lands on the previous entry', async () => {
    const router = createMemoryRouter(
      [
        { path: '/prev', element: <p>Prev page</p> },
        { path: '/', element: <Page guarded /> },
      ],
      { initialEntries: ['/prev', '/'], initialIndex: 1 },
    );
    render(<RouterProvider router={router} />);
    act(() => void router.navigate(-1));
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('Home page')).toBeInTheDocument();

    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Prev page')).toBeInTheDocument();
  });

  it('dialog is axe-clean', async () => {
    const { container } = setup(true);
    await userEvent.setup().click(screen.getByRole('link', { name: 'Go other' }));
    await screen.findByRole('dialog');
    expect((await axe(container)).violations).toEqual([]);
    fireEvent(screen.getByRole('dialog'), new Event('cancel'));
  });
});

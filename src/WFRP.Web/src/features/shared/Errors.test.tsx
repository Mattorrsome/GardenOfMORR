import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ApiError } from '../../lib/api-client';
import { renderWithProviders } from '../../test/renderWithProviders';
import { ErrorPanel } from './ErrorPanel';
import { InlineError } from './InlineError';

describe('ErrorPanel', () => {
  it('not-found: heading, no retry, home link; axe clean', async () => {
    const { container } = renderWithProviders(<ErrorPanel kind="not-found" />);
    expect(screen.getByRole('heading', { name: 'Not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    expect(container.querySelector('.border-dashed')).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('general: retry calls back and the code shows; axe clean', async () => {
    const fn = vi.fn();
    const { container } = renderWithProviders(
      <ErrorPanel kind="general" text="We couldn't load this NPC." code="npc_gone" onRetry={fn} headingLevel={2} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(fn).toHaveBeenCalledOnce();
    expect(screen.getByText('Error code: npc_gone')).toBeInTheDocument();
    expect(screen.getByText("We couldn't load this NPC.")).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('sign-in-failed: provider links; axe clean', async () => {
    const { container } = renderWithProviders(<ErrorPanel kind="sign-in-failed" />);
    expect(screen.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute('href', '/api/auth/login/google');
    expect(screen.getByRole('link', { name: 'Sign in with Discord' })).toHaveAttribute('href', '/api/auth/login/discord');
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('InlineError', () => {
  it('401 shows signed-out text and new-tab links; axe clean', async () => {
    const { container } = render(<InlineError error={new ApiError(401, 'signed_out', 'x')} action="save" />);
    expect(screen.getByRole('alert')).toHaveTextContent("You're signed out");
    for (const name of ['Sign in with Google', 'Sign in with Discord']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener');
    }
    expect((await axe(container)).violations).toEqual([]);
  });

  it('string error', async () => {
    const { container } = render(<InlineError error="Out of fortune" action="roll" />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't roll: Out of fortune");
    expect((await axe(container)).violations).toEqual([]);
  });

  it('null renders nothing', () => {
    const { container } = render(<InlineError error={null} action="roll" />);
    expect(container).toBeEmptyDOMElement();
  });
});

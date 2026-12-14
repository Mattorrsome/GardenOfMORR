import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { PreviewPane, PreviewToggle, usePreviewShown } from './PreviewToggle';

beforeAll(() => {
  // jsdom may lack the modal API.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function stubMatchMedia(wide: boolean) {
  let current = wide;
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() { return current; }, media: q, addEventListener: () => {}, removeEventListener: () => {},
  }));
  return { set(next: boolean) { current = next; } };
}

function Harness() {
  const [shown, setShown] = usePreviewShown();
  return (
    <>
      <PreviewToggle shown={shown} onToggle={() => setShown(!shown)} controls="preview" />
      <PreviewPane id="preview" shown={shown} onClose={() => setShown(false)}>
        <button type="button" className="btn">Inside</button>
      </PreviewPane>
    </>
  );
}

const toggle = () => screen.getByRole('button', { name: /Preview/ });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PreviewToggle', () => {
  it('the caret precedes the name', () => {
    stubMatchMedia(true);
    render(<Harness />);
    expect(toggle().firstElementChild).toHaveClass('caret');
  });

  it('remembers the choice across mounts', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    const first = render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true'); // the lg default
    await user.click(toggle());
    first.unmount();

    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('below lg a remembered "shown" still starts closed', () => {
    stubMatchMedia(false);
    localStorage.setItem('gom.preview', 'shown');
    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('below lg a toggle leaves the remembered choice alone', async () => {
    stubMatchMedia(false);
    localStorage.setItem('gom.preview', 'shown');
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(localStorage.getItem('gom.preview')).toBe('shown');
  });

  it('falls back to the default when storage throws', async () => {
    stubMatchMedia(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const user = userEvent.setup();
    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('below lg, blocked storage never throws on a toggle', async () => {
    stubMatchMedia(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const thrown: unknown[] = []; // React reports a handler's throw to window, not to the test
    const onError = (e: ErrorEvent) => {
      e.preventDefault();
      thrown.push(e.error);
    };
    window.addEventListener('error', onError);
    try {
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(toggle());
      await user.click(screen.getByRole('button', { name: 'Close' }));
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
      expect(thrown).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('resizing to lg mid-session, then toggling, remembers the choice', async () => {
    const media = stubMatchMedia(false);
    const user = userEvent.setup();
    render(<Harness />);
    media.set(true);
    await user.click(toggle());
    expect(localStorage.getItem('gom.preview')).toBe('shown');
  });

  it('a hidden preview is removed, not just invisible', () => {
    stubMatchMedia(true);
    localStorage.setItem('gom.preview', 'hidden');
    render(<Harness />);

    expect(screen.queryByRole('region', { name: 'Preview' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Inside', hidden: true })).toBeNull();
  });

  it('below lg it opens a dialog and Escape returns focus to the toggle', async () => {
    stubMatchMedia(false);
    const user = userEvent.setup();
    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false'); // the phone default

    await user.click(toggle());
    expect(screen.getByRole('dialog', { name: 'Preview' })).toHaveAttribute('open');
    screen.getByRole('button', { name: 'Inside' }).focus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toggle()).toHaveFocus();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('is axe clean with every button tooltipped', async () => {
    stubMatchMedia(true);
    const { container } = render(<Harness />);
    expect(screen.getByRole('region', { name: 'Preview' })).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(screen.getByRole('button', { name: /Preview/ }).parentElement!);
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { placeTooltip, Tooltip } from './Tooltip';

describe('placeTooltip', () => {
  const vp = { width: 1000, height: 800 };

  it('opens flush below the trigger', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 50 }, { width: 200, height: 40 }, vp)).toEqual({ top: 144, left: 50, above: false }));

  it('flips above when there is no room below', () =>
    expect(placeTooltip({ top: 740, bottom: 784, left: 50 }, { width: 200, height: 40 }, vp)).toEqual({ top: 700, left: 50, above: true }));

  it('stays below when there is no room above either', () =>
    expect(placeTooltip({ top: 10, bottom: 790, left: 50 }, { width: 200, height: 40 }, vp).above).toBe(false));

  it('shifts left to stay 8px inside the right edge', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 900 }, { width: 200, height: 40 }, vp).left).toBe(792));

  it('a box wider than the viewport sits 8px from the left edge', () =>
    expect(placeTooltip({ top: 100, bottom: 144, left: 300 }, { width: 400, height: 40 }, { width: 375, height: 667 }).left).toBe(8));
});

/** jsdom has no layout: the trigger wrapper and the box report these rects, in a 1000x800 window. */
function mockLayout(trigger: { top: number; bottom: number; left: number }) {
  const rect = (r: Partial<DOMRect>) => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}), ...r });
  const layout = { trigger };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.hasAttribute('data-tooltip')) return rect(layout.trigger);
    if (this.classList.contains('fixed')) return rect({ width: 200, height: 40 });
    return rect({});
  });
  vi.stubGlobal('innerWidth', 1000);
  vi.stubGlobal('innerHeight', 800);
  return layout;
}

describe('Tooltip', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the text on hover and hides it when the pointer leaves', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: 'Ambidextrous' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Strike twice.');
    await user.unhover(screen.getByRole('button', { name: 'Ambidextrous' }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows on keyboard focus, describes its trigger, and Escape dismisses it', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);

    await user.tab();
    const trigger = screen.getByRole('button', { name: 'Ambidextrous' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleDescription('Strike twice.');
    expect(screen.getByRole('tooltip')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('the open box is fixed-position at the placed coordinates, flush under its trigger', async () => {
    const user = userEvent.setup();
    mockLayout({ top: 100, bottom: 144, left: 50 });
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    const tip = screen.getByRole('tooltip');
    const box = tip.parentElement as HTMLElement;
    // Fixed, so it takes no part in any ancestor's layout or scroll area (a dialog, the steps pane).
    expect(box).toHaveClass('fixed');
    expect(box.style.top).toBe('144px');
    expect(box.style.left).toBe('50px');
    // No margin: the gap is padding inside the hover area, so the pointer can cross onto the box.
    expect(box.className).not.toMatch(/\bmt-/);
    expect(box).toHaveClass('pt-1');
    expect(tip.className).toContain('max-w-[min(18rem,calc(100vw-2rem))]');
    expect(tip.className).not.toContain('w-72');
  });

  it('flips above its trigger when there is no room below, still flush', async () => {
    const user = userEvent.setup();
    mockLayout({ top: 740, bottom: 784, left: 50 });
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    const box = screen.getByRole('tooltip').parentElement as HTMLElement;
    expect(box.style.top).toBe('700px');
    expect(box).toHaveClass('pb-1');
    expect(box).not.toHaveClass('pt-1');
  });

  it('follows its trigger when the page scrolls', async () => {
    const user = userEvent.setup();
    const layout = mockLayout({ top: 100, bottom: 144, left: 50 });
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));
    const box = screen.getByRole('tooltip').parentElement as HTMLElement;
    expect(box.style.top).toBe('144px');

    // Tabbing to an off-screen button scrolls it into view while its tooltip is already open.
    layout.trigger = { top: 60, bottom: 104, left: 50 };
    fireEvent.scroll(window);
    expect(box.style.top).toBe('104px');
  });

  it('Escape dismisses a hover-opened tooltip while focus is elsewhere', async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="elsewhere" />
        <Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>
      </>,
    );
    await user.click(screen.getByLabelText('elsewhere'));
    await user.hover(screen.getByRole('button'));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('stays open for keyboard focus when the pointer leaves', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.tab();
    await user.hover(screen.getByRole('button'));
    await user.unhover(screen.getByRole('button'));

    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('keeps an existing aria-describedby on the trigger', async () => {
    const user = userEvent.setup();
    render(
      <>
        <p id="hint">Hint.</p>
        <Tooltip text="Strike twice."><button type="button" aria-describedby="hint">Ambidextrous</button></Tooltip>
      </>,
    );
    await user.hover(screen.getByRole('button'));

    expect(screen.getByRole('button')).toHaveAccessibleDescription('Hint. Strike twice.');
  });

  it('announce={false} shows the text on hover but never describes the trigger', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice." announce={false}><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    expect(screen.getByText('Strike twice.')).toBeVisible();
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByText('Strike twice.').closest('[aria-hidden]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a mouse click leaves no tooltip once the pointer leaves, though the button keeps focus', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    const button = screen.getByRole('button');
    await user.click(button);
    await user.unhover(button);

    expect(button).toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows on hover over a disabled trigger', async () => {
    const user = userEvent.setup();
    const { container } = render(<Tooltip text="Roll the race."><button type="button" disabled>Randomise</button></Tooltip>);
    await user.hover(container.querySelector('[data-tooltip]')!);

    expect(screen.getByText('Roll the race.')).toBeVisible();
  });

  // Final review 2026-11-17: inside a `whitespace-nowrap` table cell a long tooltip could not wrap
  // and ran past its clamped box. jsdom has no cascade, so the reset class stands in for layout.
  it('wraps its text whatever the trigger sits in', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button', { name: 'Ambidextrous' }));
    expect(screen.getByRole('tooltip')).toHaveClass('whitespace-normal');
  });

  it('marks its wrapper with data-tooltip', () => {
    const { container } = render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);

    expect(container.querySelector('[data-tooltip]')).toContainElement(screen.getByRole('button'));
  });

  it('still opens on keyboard focus after a click that produced no focus event', async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="elsewhere" />
        <Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Ambidextrous' });
    await user.click(button);
    await user.click(button); // already focused: mousedown without a focus event
    await user.unhover(button);
    await user.click(screen.getByLabelText('elsewhere'));
    await user.tab();

    expect(button).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Strike twice.');
  });

  it('a hover-opened box waits out the hover delay', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    expect(screen.getByRole('tooltip').parentElement).toHaveClass('tooltip-hover-delay');
  });

  it('keyboard focus shows the box at once, even while hovered', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));
    await user.tab();

    expect(screen.getByRole('button')).toHaveFocus();
    expect(screen.getByRole('tooltip').parentElement).not.toHaveClass('tooltip-hover-delay');
  });

  it('has zero axe violations while open', async () => {
    const user = userEvent.setup();
    const { container } = render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    expect((await axe(container)).violations).toEqual([]);
  });
});

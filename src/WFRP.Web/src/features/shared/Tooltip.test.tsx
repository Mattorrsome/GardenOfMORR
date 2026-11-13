import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Tooltip } from './Tooltip';

describe('Tooltip', () => {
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

  it('sits flush under its trigger (no gap to cross) and caps its width to the viewport', async () => {
    const user = userEvent.setup();
    render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    const tip = screen.getByRole('tooltip');
    // The positioned box has no margin; spacing is padding inside the hover area.
    expect(tip.closest('.absolute')!.className).not.toMatch(/\bmt-/);
    expect(tip.closest('.absolute')!.className).toContain('pt-1');
    expect(tip.className).toContain('max-w-[min(18rem,calc(100vw-2rem))]');
    expect(tip.className).not.toContain('w-72');
  });

  it('shifts left to stay inside its clipping pane when the trigger sits near the right edge', async () => {
    const user = userEvent.setup();
    render(
      <div data-testid="pane" style={{ overflowY: 'auto', overflowX: 'auto' }}>
        <Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>
      </div>,
    );
    const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 0, width: right - left, height: 0, x: left, y: 0, toJSON: () => ({}) });
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('data-testid') === 'pane') return rect(0, 400);
      if (this.classList.contains('absolute')) return rect(300, 588);
      return rect(0, 0);
    });
    await user.hover(screen.getByRole('button'));

    // Box right 588 must end at pane right 400 minus an 8px gutter: shift -196px.
    expect((screen.getByRole('tooltip').closest('.absolute') as HTMLElement).style.left).toBe('-196px');
    spy.mockRestore();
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

  it('has zero axe violations while open', async () => {
    const user = userEvent.setup();
    const { container } = render(<Tooltip text="Strike twice."><button type="button">Ambidextrous</button></Tooltip>);
    await user.hover(screen.getByRole('button'));

    expect((await axe(container)).violations).toEqual([]);
  });
});

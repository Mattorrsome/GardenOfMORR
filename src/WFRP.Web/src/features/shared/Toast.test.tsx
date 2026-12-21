import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { InlineError } from './InlineError';
import { ToastProvider, useToast } from './Toast';

function Pusher({ kind = 'success', text }: { kind?: 'success' | 'error'; text: string }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast?.push({ kind, text })}>
      push {text}
    </button>
  );
}

const click = (name: string) => act(() => void fireEvent.click(screen.getByRole('button', { name })));

describe('Toast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('push success shows text in role=status and auto-dismisses after 6000ms', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    expect(screen.getByRole('status')).toHaveTextContent('one');
    act(() => void vi.advanceTimersByTime(5999));
    expect(screen.getByRole('status')).toHaveTextContent('one');
    act(() => void vi.advanceTimersByTime(2));
    expect(screen.getByRole('status')).not.toHaveTextContent('one');
  });

  it('push error shows text in role=alert', () => {
    render(<ToastProvider><Pusher kind="error" text="bad" /></ToastProvider>);
    click('push bad');
    expect(screen.getByRole('alert')).toHaveTextContent('bad');
  });

  it('hover pauses dismissal', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    const card = screen.getByRole('status').firstElementChild!;
    fireEvent.mouseEnter(card);
    act(() => void vi.advanceTimersByTime(10000));
    expect(screen.getByRole('status')).toHaveTextContent('one');
    fireEvent.mouseLeave(card);
    act(() => void vi.advanceTimersByTime(6000));
    expect(screen.getByRole('status')).not.toHaveTextContent('one');
  });
  it('mouse leaving while focus is still inside keeps dismissal paused (WCAG 2.2.1)', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    const card = screen.getByRole('status').firstElementChild!;
    fireEvent.focus(card.querySelector('button')!);
    fireEvent.mouseEnter(card);
    fireEvent.mouseLeave(card);
    act(() => void vi.advanceTimersByTime(10000));
    expect(screen.getByRole('status')).toHaveTextContent('one');
    fireEvent.blur(card.querySelector('button')!);
    act(() => void vi.advanceTimersByTime(6000));
    expect(screen.getByRole('status')).not.toHaveTextContent('one');
  });

  it('the text keeps clear of the 44px corner close', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    expect(screen.getByRole('status').querySelector('p')).toHaveClass('pr-11');
  });
  it('success toast is a small dark box with a light green border and tick', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    expect(screen.getByRole('status').firstElementChild).toHaveClass('bg-band', 'text-band-ink', 'text-[length:var(--fs-small)]', 'border-success-on-band');
    expect(screen.getByRole('status').querySelector('span[aria-hidden]')).toHaveClass('text-success-on-band');
  });

  it('error toast uses the light red border, warning and label', () => {
    render(<ToastProvider><Pusher kind="error" text="bad" /></ToastProvider>);
    click('push bad');
    const alert = screen.getByRole('alert');
    expect(alert.firstElementChild).toHaveClass('border-blood-on-band');
    expect(alert.querySelector('span[aria-hidden]')).toHaveClass('text-blood-on-band');
    expect(screen.getByText('Error:', { exact: false })).toHaveClass('text-blood-on-band');
  });

  it('close button sits inside the toast corner', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    expect(screen.getByRole('status').firstElementChild).not.toHaveClass('pr-10');
    expect(screen.getByRole('status').querySelector('p')).toHaveClass('pr-11');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('corner-close-inset');
  });

  it('close button removes the toast', () => {
    render(<ToastProvider><Pusher text="one" /></ToastProvider>);
    click('push one');
    expectEveryButtonHasTooltip(screen.getByRole('status'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('status')).not.toHaveTextContent('one');
  });

  it('two pushes stack in order', () => {
    render(<ToastProvider><Pusher text="first" /><Pusher text="second" /></ToastProvider>);
    click('push first');
    click('push second');
    const text = screen.getByRole('status').textContent ?? '';
    expect(text.indexOf('first')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('first')).toBeLessThan(text.indexOf('second'));
  });

  it('InlineError inside ToastProvider with action "save" renders nothing inline and pushes one error toast; re-render with the same error does not push again', () => {
    const error = new Error('boom');
    const { container, rerender } = render(<ToastProvider><InlineError error={error} action="save" /></ToastProvider>);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save: boom");
    rerender(<ToastProvider><InlineError error={error} action="save" /></ToastProvider>);
    expect(screen.getAllByText(/Couldn't save: boom/)).toHaveLength(1);
  });

  it('InlineError inside ToastProvider with action "load the careers" renders inline', () => {
    render(<ToastProvider><InlineError error={new Error('nope')} action="load the careers" /></ToastProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the careers: nope");
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('InlineError error A -> null -> A again pushes two toasts', () => {
    const view = (error: unknown) => <ToastProvider><InlineError error={error} action="save" /></ToastProvider>;
    const { rerender } = render(view('A'));
    rerender(view(null));
    rerender(view('A'));
    expect(screen.getAllByText(/Couldn't save: A/)).toHaveLength(2);
  });

  it('InlineError inside an open dialog renders inline and pushes no toast', () => {
    render(<ToastProvider><dialog open><InlineError error={new Error('boom')} action="save" /></dialog></ToastProvider>);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save: boom");
    expect(screen.getByRole('alert').closest('dialog')).not.toBeNull();
  });

  it('InlineError without provider renders inline', () => {
    render(<InlineError error={new Error('boom')} action="save" />);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save: boom");
  });

  it('is axe clean with a success and an error toast', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const { container } = render(<ToastProvider><Pusher text="ok" /><Pusher kind="error" text="bad" /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: 'push ok' }));
    await user.click(screen.getByRole('button', { name: 'push bad' }));
    expect((await axe(container)).violations).toEqual([]);
  });
});

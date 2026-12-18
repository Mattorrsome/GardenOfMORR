import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as rtlRender, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CareerPicker } from './CareerPicker';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const render = (ui: React.ReactElement) => rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

describe('CareerPicker', () => {
  it('the caret precedes the name and points right', () => {
    render(<CareerPicker label="Career" heading="Choose a career" placeholder="Pick a career" groups={[]} value={null} onPick={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: /Career/ });
    expect(trigger.firstElementChild).toHaveClass('caret');
    expect(trigger).toHaveAttribute('data-state', 'closed');
    expect(trigger).not.toHaveTextContent('▾');
  });

  it('groups come from the caller, in order, with their headings', async () => {
    const user = userEvent.setup();
    const groups = [
      { heading: 'Exits (100 XP)', items: [{ slug: 'a', name: 'Alpha' }] },
      { heading: 'Creature careers', items: [{ slug: 'b', name: 'Beta' }] },
    ];
    render(<CareerPicker label="Career" heading="Choose a career" placeholder="Pick a career" groups={groups} value={null} onPick={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /Career/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose a career' });
    expect(within(within(dialog).getByRole('listbox')).getAllByRole('group').map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Exits (100 XP)', 'Creature careers']);
  });

  it('a refused option is aria-disabled and Enter on it picks nothing', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const groups = [{ heading: 'Basic careers', items: [{ slug: 'k', name: 'Kossar', refusal: 'Only a Kislevite can enter.' }] }];
    render(<CareerPicker label="Career" heading="Choose a career" placeholder="Pick a career" groups={groups} value={null} onPick={onPick} />);
    await user.click(screen.getByRole('button', { name: /Career/ }));
    const option = await screen.findByRole('option', { name: /Kossar/ });
    expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(option).toHaveTextContent('Only a Kislevite can enter.');
    await user.keyboard('{Enter}');
    await user.click(option);
    expect(onPick).not.toHaveBeenCalled();
  });
});

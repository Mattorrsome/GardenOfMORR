import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CareerPicker } from './CareerPicker';

describe('CareerPicker', () => {
  it('the caret precedes the name and points right', () => {
    render(<CareerPicker label="Career" heading="Choose a career" placeholder="Pick a career" careers={[]} value={null} onPick={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: /Career/ });
    expect(trigger.firstElementChild).toHaveClass('caret');
    expect(trigger).toHaveAttribute('data-state', 'closed');
    expect(trigger).not.toHaveTextContent('▾');
  });
});

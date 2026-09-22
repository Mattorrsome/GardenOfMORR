import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { GoShortcuts } from '../../src/App';

function Marker({ text }: { text: string }) {
  return <p>{text}</p>;
}

function renderShortcuts(extra?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <GoShortcuts />
      {extra}
      <Routes>
        <Route path="/" element={<Marker text="home" />} />
        <Route path="/npcs/new" element={<Marker text="npc-maker" />} />
      </Routes>
    </MemoryRouter>,
  );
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
});

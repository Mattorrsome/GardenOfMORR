import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { characterStatBlockToData } from '../character-builder/characterStatBlockAdapter';
import { casterStatBlock } from './__fixtures__/characterStatBlock';
import { StatBlock } from './StatBlock';
import { bandit } from './__fixtures__/bandit';

const caster = () => characterStatBlockToData(casterStatBlock());

describe('StatBlock -- saved-character sections (spells, insanities, trappings, money)', () => {
  it('renders spells and insanities as closed disclosures with their full text in the panel', () => {
    render(<StatBlock data={caster()} />);

    const dart = screen.getByRole('button', { name: 'Magic Dart' });
    expect(dart).toHaveAttribute('aria-expanded', 'false');
    const panel = screen.getByText('Throw a dart of magical force.').closest('[data-state]');
    expect(panel).toHaveAttribute('data-state', 'closed');
    expect(panel).toHaveTextContent('CN 6 · Casting time Half action · Ingredient A small dart (+1)');

    const beast = screen.getByRole('button', { name: 'The Beast Within' });
    expect(beast).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Incapable of guilt.').closest('[data-state]')).toHaveTextContent('Gained from: Saw the Ruinous Powers');
  });

  it('opens one spell without opening the other', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={caster()} />);

    await user.click(screen.getByRole('button', { name: 'Magic Dart' }));

    expect(screen.getByRole('button', { name: 'Magic Dart' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sleep' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders trappings as plain `Name ×qty` text (no disclosure) and money as one line', () => {
    render(<StatBlock data={caster()} />);

    expect(screen.getByText(/Rags ×2/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rags/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Rope ×1/)).toBeInTheDocument();
    expect(screen.getByText('Money:').parentElement).toHaveTextContent('Money: 3 gc, 5 s, 0 p');
  });

  it('renders empty sections as nothing, but still prints money when every denomination is zero', () => {
    render(
      <StatBlock data={{ ...caster(), spells: [], insanities: [], trappings: [], money: { gc: 0, s: 0, p: 0 } }} />,
    );

    expect(screen.queryByText('Spells:')).not.toBeInTheDocument();
    expect(screen.queryByText('Insanities:')).not.toBeInTheDocument();
    expect(screen.queryByText('Trappings:')).not.toBeInTheDocument();
    expect(screen.getByText('Money:').parentElement).toHaveTextContent('Money: 0 gc, 0 s, 0 p');
  });

  it('leaves a block without the new fields exactly as before (bestiary/combatant callers)', () => {
    render(<StatBlock data={bandit} />);

    for (const label of ['Spells:', 'Insanities:', 'Trappings:', 'Money:']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('expand all also opens spells and insanities', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={caster()} />);

    await user.click(screen.getByRole('button', { name: 'expand all' }));

    for (const name of ['Magic Dart', 'Sleep', 'The Beast Within']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'true');
    }
  });

  it('flags a disabled-book entry inline, and is AXE-clean closed and open', async () => {
    const user = userEvent.setup();
    const { container } = render(<StatBlock data={caster()} />);

    expect(screen.getByText(/from a disabled book \(NDM\)/)).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'expand all' }));
    expect((await axe(container)).violations).toEqual([]);
  });
});

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { GroupChips } from './GroupChips';
import type { GroupProgress, OptionProgress } from './schemas';

const option = (o: Partial<OptionProgress> & Pick<OptionProgress, 'slug' | 'label' | 'status'>): OptionProgress => ({
  spec: null, buyKind: null, cost: 100, affordable: true, undoIndex: null, needsSpec: false, ...o,
});

const groups: GroupProgress[] = [
  { key: 'skill:0', satisfied: true, needed: 1, options: [option({ slug: 'dodge-blow', label: 'Dodge Blow', status: 'takenEarlier' })] },
  { key: 'skill:1', satisfied: true, needed: 1, options: [
    option({ slug: 'gossip', label: 'Gossip', status: 'takenThisCareer', undoIndex: 2 }),
    option({ slug: 'haggle', label: 'Haggle', status: 'closed' }),
  ] },
  { key: 'skill:2', satisfied: false, needed: 1, options: [option({ slug: 'search', label: 'Search', status: 'open', buyKind: 'skill' })] },
  { key: 'skill:3', satisfied: true, needed: 1, options: [option({ slug: 'perception', label: 'Perception +10%', status: 'open', buyKind: 'mastery' })] },
  { key: 'skill:4', satisfied: false, needed: 1, options: [option({ slug: 'speak-language', spec: 'any one', label: 'Speak Language (any one)', status: 'open', buyKind: 'skill', needsSpec: true })] },
];

function renderChips() {
  const run = vi.fn();
  const utils = render(<GroupChips heading="Skills" groups={groups} buy={{ blocked: null, pending: false, run, xpAvailable: 900 }} />);
  return { run, ...utils };
}

describe('GroupChips', () => {
  it('each status renders its look', async () => {
    const user = userEvent.setup();
    renderChips();
    expect(screen.getByRole('heading', { name: 'Skills' })).toBeInTheDocument();
    expect(screen.getByText('Dodge Blow').closest('li')).toHaveTextContent('✓');
    expect(screen.queryByRole('button', { name: /Dodge Blow/ })).toBeNull();
    expect(screen.getByText('Gossip').closest('li')).toHaveTextContent('or');
    expect(screen.getByRole('button', { name: 'Undo Gossip' })).toBeInTheDocument();
    { const b = screen.getByRole('button', { name: 'Undo Gossip' }); expect(b).toHaveClass('remove-button'); expect(b).not.toHaveClass('btn'); expect(b).toHaveTextContent('✕'); }
    expect(screen.queryByRole('button', { name: /Haggle/ })).toBeNull();
    await user.hover(screen.getByText('Haggle'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Another option of this group is taken');
    expect(screen.getByRole('button', { name: 'Buy Search' })).toBeInTheDocument();
  });

  it('+ buys and × undoes with the right body', async () => {
    const user = userEvent.setup();
    const { run } = renderChips();
    await user.click(screen.getByRole('button', { name: 'Buy Search' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'skill', skillSlug: 'search', spec: null }, expect.any(Function), expect.any(Function));
    await user.click(screen.getByRole('button', { name: 'Undo Gossip' }));
    expect(run).toHaveBeenLastCalledWith('/purchases/2/undo', {}, expect.any(Function));
  });

  it('buy + is an .add-button', () => {
    renderChips();
    expect(screen.getByRole('button', { name: 'Buy Search' })).toHaveClass('add-button');
  });

  it('a mastery option sends skillMastery', async () => {
    const user = userEvent.setup();
    const { run } = renderChips();
    await user.click(screen.getByRole('button', { name: 'Buy Perception +10%' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'skillMastery', skillSlug: 'perception', spec: null }, expect.any(Function), expect.any(Function));
  });

  it('a talent option sends talentSlug', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(<GroupChips heading="Talents" buy={{ blocked: null, pending: false, run, xpAvailable: 900 }}
      groups={[{ key: 'talent:0', satisfied: false, needed: 1, options: [option({ slug: 'rover', label: 'Rover', status: 'open', buyKind: 'talent' })] }]} />);
    await user.click(screen.getByRole('button', { name: 'Buy Rover' }));
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'talent', talentSlug: 'rover' }, expect.any(Function), expect.any(Function));
  });

  it('a wildcard option asks for its specialisation before buying', async () => {
    const user = userEvent.setup();
    const { run } = renderChips();
    await user.click(screen.getByRole('button', { name: 'Buy Speak Language (any one)' }));
    const buy = screen.getByRole('button', { name: 'Buy' });
    expect(buy).toHaveAttribute('aria-disabled', 'true');
    await user.click(buy);
    await user.type(screen.getByRole('textbox', { name: 'Specialisation' }), '   ');
    await user.click(buy);
    expect(run).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: 'Specialisation' }), 'Reikspiel');
    expect(buy).not.toHaveAttribute('aria-disabled');
    await user.click(buy);
    expect(run).toHaveBeenLastCalledWith('/advance', { kind: 'skill', skillSlug: 'speak-language', spec: 'Reikspiel' }, expect.any(Function), expect.any(Function));
    // The prompt keeps its text until the buy succeeds (a refusal shows beside it).
    expect(screen.getByRole('textbox', { name: 'Specialisation' })).toHaveValue('   Reikspiel');
    act(() => run.mock.lastCall![3]());
    expect(screen.queryByRole('textbox', { name: 'Specialisation' })).toBeNull();
  });

  it('is axe clean and every button has a tooltip', async () => {
    const user = userEvent.setup();
    const { container } = renderChips();
    await user.click(screen.getByRole('button', { name: 'Buy Speak Language (any one)' }));
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

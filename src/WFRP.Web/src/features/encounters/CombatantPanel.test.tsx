import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { CombatantPanel, type CombatantPanelProps } from './CombatantPanel';
import type { Combatant, Resolution } from './schemas';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const characteristics = {
  ws: 30, bs: 30, s: 30, t: 30, ag: 30, int: 30, wp: 30, fel: 30, a: 1, w: 12, sb: 3, tb: 3, m: 4, mag: 0, ip: 0, fp: 0,
};
const banditBlock = {
  slug: 'bandit', name: 'Bandit', kind: 'NPC', description: null, faction: null, race: null, career: null,
  slaughterMarginPrinted: null, hitLocationTableCode: 'OWB:AP-1', book: 'WFRPCore', characteristics,
  skills: [{
    groupIndex: 0, slug: 'concealment', name: 'Concealment', specialisation: null,
    characteristic: 'Agility', mastery: 10, effectiveValue: 43, description: 'Hide from view.', bonus: 10,
  }],
  talents: [], weapons: [], armour: [], trappings: [], specialRules: [], lores: [], spells: [],
};

const resolved = (extra: Partial<Resolution> = {}): Resolution => ({
  status: 'resolved', kind: 'statBlock', name: 'Bandit', rollRef: { kind: 'statBlock', id: null, slug: 'bandit' },
  character: null, statBlock: banditBlock, disabledBookCode: null, characterState: null, woundState: 'LightlyWounded',
  missingId: null, hitLocations: ['Head'], hitLocationTableCode: 'OWB:AP-1',
  hitLocationTable: [{ rollMin: 1, rollMax: 100, location: 'Head', armourPoints: 0 }],
  ...extra,
}) as Resolution;
const unresolved = {
  status: 'unresolved', kind: null, name: null, rollRef: null, character: null, statBlock: null, disabledBookCode: null,
  characterState: null, woundState: 'Unhurt', missingId: 'gone', hitLocations: null, hitLocationTableCode: null,
  hitLocationTable: null,
} as Resolution;
const manualResolution = { ...unresolved, status: 'manual', missingId: null } as Resolution;

const mk = (over: Partial<Combatant> = {}): Combatant => ({
  id: 'c1', label: 'Bandit A', ref: { type: 'statblock', slug: 'bandit' }, initiative: 10,
  wounds: { current: 5, max: 12 }, conditions: [], criticalValue: 0, notes: '', ...over,
});

const base = (over: Partial<CombatantPanelProps> = {}): CombatantPanelProps => ({
  combatant: mk(), resolution: resolved(), mode: 'run', isActive: false, showInitiative: false,
  onChange: vi.fn(), onInitiative: vi.fn(async () => true), onDrop: vi.fn(), ...over,
});

describe('CombatantPanel', () => {
  it('shows the stat block open, with no stat-block disclosure', () => {
    render(<CombatantPanel {...base()} />);
    expect(screen.queryByRole('button', { name: /^Stat block for/ })).not.toBeInTheDocument();
    expect(screen.getByText('Main Profile')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Bandit A' })).toBeInTheDocument();
  });

  it('wounds are red text with state label and icon', () => {
    render(<CombatantPanel {...base()} />);
    const readout = screen.getByText('5 / 12').closest('span.inline-flex') as HTMLElement;
    expect(readout.className).toContain('text-blood-dark');
    expect(readout).toHaveTextContent('Lightly Wounded');
    expect(readout).toHaveTextContent('◐');
  });

  it('shows Critical Value only when above 0', () => {
    const { rerender } = render(<CombatantPanel {...base()} />);
    expect(screen.queryByText(/Critical Value/)).not.toBeInTheDocument();
    rerender(<CombatantPanel {...base({ combatant: mk({ criticalValue: 2 }) })} />);
    expect(screen.getByText(/Critical Value 2/)).toBeInTheDocument();
  });

  it('marks the active turn in text', () => {
    render(<CombatantPanel {...base({ isActive: true })} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Active turn:');
  });

  it('the hit-location button opens the dialog for this combatant', async () => {
    render(<CombatantPanel {...base()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Hit locations for Bandit A' }));
    expect(screen.getByRole('dialog', { name: 'Bandit A: hit locations' })).toBeInTheDocument();
  });

  it('no hit-location button without a table', () => {
    render(<CombatantPanel {...base({ resolution: resolved({ hitLocationTable: null }) })} />);
    expect(screen.queryByRole('button', { name: /Hit locations for/ })).not.toBeInTheDocument();
  });

  it('unresolved: explains, no hit-location button, wounds editable', () => {
    render(<CombatantPanel {...base({ resolution: unresolved })} />);
    expect(screen.getByText(/no longer exists/)).toHaveTextContent('referent (gone)');
    expect(screen.queryByRole('button', { name: /Hit locations for/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Main Profile')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Wounds for Bandit A')).toBeEnabled();
  });

  it('manual: name, notes and Remove only', () => {
    render(<CombatantPanel {...base({ combatant: mk({ label: 'Trap', ref: { type: 'manual' } }), resolution: manualResolution })} />);
    expect(screen.getByText('manual')).toBeInTheDocument();
    expect(screen.getByLabelText('Notes for Trap')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drop Trap' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Wounds for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hit locations for/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Main Profile')).not.toBeInTheDocument();
  });

  it('passes onSkillClick and onWeaponClick through to the stat block', async () => {
    const onSkillClick = vi.fn();
    render(<CombatantPanel {...base({ onSkillClick, onWeaponClick: vi.fn() })} />);
    await userEvent.click(screen.getByRole('button', { name: /^Test / }));
    expect(onSkillClick).toHaveBeenCalledTimes(1);
  });

  it('initiative input only when showInitiative', () => {
    const { rerender } = render(<CombatantPanel {...base()} />);
    expect(screen.queryByLabelText(/Initiative for/)).not.toBeInTheDocument();
    rerender(<CombatantPanel {...base({ showInitiative: true })} />);
    expect(screen.getByLabelText(/Initiative for Bandit A/)).toBeInTheDocument();
  });

  it('wounds edit commits on blur; conditions add and remove', async () => {
    const props = base({ combatant: mk({ conditions: ['Prone'] }) });
    render(<CombatantPanel {...props} />);
    const wounds = screen.getByLabelText('Wounds for Bandit A');
    await userEvent.clear(wounds);
    await userEvent.type(wounds, '3');
    await userEvent.tab();
    expect(props.onChange).toHaveBeenCalledWith({ wounds: { current: 3, max: 12 } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove condition Prone from Bandit A' }));
    expect(props.onChange).toHaveBeenCalledWith({ conditions: [] });
    await userEvent.type(screen.getByLabelText('Add condition to Bandit A'), 'Stunned');
    await userEvent.click(screen.getByRole('button', { name: 'Add condition' }));
    expect(props.onChange).toHaveBeenCalledWith({ conditions: ['Prone', 'Stunned'] });
  });

  it('Remove asks first, and shows in Edit or Run only for manual', async () => {
    const props = base({ mode: 'edit' });
    render(<CombatantPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Drop Bandit A' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: /Remove Bandit A/ })).getByRole('button', { name: 'Remove' }));
    expect(props.onDrop).toHaveBeenCalled();
  });

  it('Run mode has no Remove for a statblock combatant; children render', () => {
    render(<CombatantPanel {...base()}><p>tools</p></CombatantPanel>);
    expect(screen.queryByRole('button', { name: /^Drop/ })).not.toBeInTheDocument();
    expect(screen.getByText('tools')).toBeInTheDocument();
  });

  it.each([
    ['resolved', base()],
    ['unresolved', base({ resolution: unresolved })],
    ['manual', base({ combatant: mk({ label: 'Trap', ref: { type: 'manual' } }), resolution: manualResolution })],
  ])('is axe clean and every button has a tooltip: %s', async (_n, props) => {
    const { container } = render(<CombatantPanel {...props} showInitiative />);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

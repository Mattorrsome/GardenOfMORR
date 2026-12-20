import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { CombatantPanel, type CombatantPanelProps } from './CombatantPanel';
import { casterStatBlock } from '../stat-block/__fixtures__/characterStatBlock';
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
  hitLocationTable: [{ rollMin: 1, rollMax: 100, location: 'Head', armourPoints: 0, soak: 3 }],
  ...extra,
}) as Resolution;
const unresolved = {
  status: 'unresolved', kind: null, name: null, rollRef: null, character: null, statBlock: null, disabledBookCode: null,
  characterState: null, woundState: 'Unhurt', missingId: 'gone', hitLocations: null, hitLocationTableCode: null,
  hitLocationTable: null,
} as Resolution;
const manualResolution = { ...unresolved, status: 'manual', missingId: null } as Resolution;

const mk = (over: Partial<Combatant> = {}): Combatant => ({
  id: 'c1', label: 'Bandit A', baseName: 'Bandit A', ref: { type: 'statblock', slug: 'bandit' }, initiative: 10,
  wounds: { current: 5, max: 12 }, conditions: [], criticalValue: 0, notes: '', ...over,
});

const base = (over: Partial<CombatantPanelProps> = {}): CombatantPanelProps => ({
  combatant: mk(), resolution: resolved(), mode: 'run', isActive: false, showInitiative: false,
  onChange: vi.fn(), onInitiative: vi.fn(async () => true), ...over,
});

describe('CombatantPanel', () => {
  it('shows the stat block open, with no stat-block disclosure', () => {
    render(<CombatantPanel {...base()} />);
    expect(screen.queryByRole('button', { name: /^Stat block for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Bandit A' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Bandit A' })).toHaveClass('sr-only');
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
    await userEvent.click(screen.getByRole('button', { name: 'Hit locations' }));
    expect(screen.getByRole('dialog', { name: 'Hit locations' })).toBeInTheDocument();
  });

  it('no hit-location button without a table', () => {
    render(<CombatantPanel {...base({ resolution: resolved({ hitLocationTable: null }) })} />);
    expect(screen.queryByRole('button', { name: 'Hit locations' })).not.toBeInTheDocument();
  });

  it('unresolved: explains, no hit-location button, wounds editable', () => {
    render(<CombatantPanel {...base({ resolution: unresolved })} />);
    expect(screen.getByText(/no longer exists/)).toHaveTextContent('referent (gone)');
    expect(screen.queryByRole('button', { name: 'Hit locations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit wounds/ })).toBeEnabled();
  });

  it('manual: name and notes only', () => {
    render(<CombatantPanel {...base({ combatant: mk({ label: 'Trap', baseName: null, ref: { type: 'manual' } }), resolution: manualResolution })} />);
    expect(screen.getByRole('heading', { name: 'Trap' })).toBeInTheDocument();
    expect(screen.queryByText('manual')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Notes for Trap')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Wounds for/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hit locations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
  });

  it('passes onSkillClick and onWeaponClick through to the stat block', async () => {
    const onSkillClick = vi.fn();
    render(<CombatantPanel {...base({ onSkillClick, onWeaponClick: vi.fn() })} />);
    await userEvent.click(screen.getByRole('button', { name: /^Test / }));
    expect(onSkillClick).toHaveBeenCalledTimes(1);
  });

  it('profile is the compact card; clicking a skill opens the Skill test dialog callback', async () => {
    const onSkillClick = vi.fn();
    render(<CombatantPanel {...base({ onSkillClick })} />);
    expect(screen.queryByText('Main Profile')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Bandit A' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Test Concealment' }));
    expect(onSkillClick).toHaveBeenCalledTimes(1);
  });

  describe('Unarmed', () => {
    const unarmedRes = (extra: Partial<Resolution> = {}) => resolved({ unarmedDamage: -1, hasNaturalWeapon: false, ...extra } as Partial<Resolution>);

    it('shows Unarmed with the server damage and opens the Attack dialog callback; absent when hasNaturalWeapon', async () => {
      const onUnarmedClick = vi.fn();
      const { rerender } = render(<CombatantPanel {...base({ resolution: unarmedRes(), onUnarmedClick })} />);
      expect(screen.getByText(/Dmg/, { selector: 'li, p, span' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Attack Unarmed' }));
      expect(onUnarmedClick).toHaveBeenCalledTimes(1);
      rerender(<CombatantPanel {...base({ resolution: unarmedRes({ hasNaturalWeapon: true }), onUnarmedClick })} />);
      expect(screen.queryByRole('button', { name: 'Attack Unarmed' })).not.toBeInTheDocument();
      rerender(<CombatantPanel {...base({ resolution: resolved({ unarmedDamage: null } as Partial<Resolution>), onUnarmedClick })} />);
      expect(screen.queryByRole('button', { name: 'Attack Unarmed' })).not.toBeInTheDocument();
    });
  });

  it('a stat block that already lists an unarmed weapon row shows exactly one Unarmed entry', () => {
    const row = {
      groupIndex: 0, slug: 'unarmed', name: 'Unarmed', class: 'Melee', damageFormula: 'SB-3', damage: -1, specialRule: null, range: null,
      reload: null, twoHanded: false, quantity: null, note: null, qualities: [], displayName: 'Unarmed',
    };
    const res = resolved({ unarmedDamage: -1, hasNaturalWeapon: false, statBlock: { ...banditBlock, weapons: [row] } } as Partial<Resolution>);
    render(<CombatantPanel {...base({ resolution: res, onWeaponClick: vi.fn(), onUnarmedClick: vi.fn() })} />);
    expect(screen.getAllByText('Unarmed')).toHaveLength(1);
  });

  describe('Edit wounds', () => {
    it('clicking 8 / 12 opens the wounds editor; Enter saves 7; Esc restores', async () => {
      const props = base();
      render(<CombatantPanel {...props} />);
      expect(screen.queryByLabelText('Wounds for Bandit A')).not.toBeInTheDocument();
      const value = screen.getByRole('button', { name: /^Edit wounds/ });
      expect(value).toHaveTextContent('5 / 12');
      expect(value).toHaveClass('text-button');
      expect(value).toHaveAttribute('data-wounds-edit');
      await userEvent.click(value);
      const input = screen.getByLabelText('Wounds for Bandit A');
      expect(input).toHaveFocus();
      expect(input).toHaveAttribute('data-wounds-input', 'c1');
      await userEvent.clear(input);
      await userEvent.type(input, '7{Enter}');
      expect(props.onChange).toHaveBeenCalledWith({ wounds: { current: 7, max: 12 } });
      expect(screen.queryByLabelText('Wounds for Bandit A')).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^Edit wounds/ }));
      await userEvent.type(screen.getByLabelText('Wounds for Bandit A'), '9{Escape}');
      expect(screen.queryByLabelText('Wounds for Bandit A')).not.toBeInTheDocument();
      expect(props.onChange).toHaveBeenCalledTimes(1);
      expect(screen.getByText('5 / 12')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^Edit wounds/ }));
      expect(screen.getByLabelText('Wounds for Bandit A')).toHaveAttribute('max', '12');
      await userEvent.clear(screen.getByLabelText('Wounds for Bandit A'));
      await userEvent.type(screen.getByLabelText('Wounds for Bandit A'), '13{Enter}');
      expect(props.onChange).toHaveBeenCalledTimes(1);
    });

    it('has no Edit-wounds pencil: the only Edit wounds button is the value', () => {
      render(<CombatantPanel {...base()} />);
      expect(screen.getAllByRole('button', { name: /^Edit wounds/ })).toHaveLength(1);
      expect(screen.getByRole('button', { name: /^Edit wounds/ }).querySelector('svg')).toBeNull();
    });
  });

  it('Roll damage sits in the wounds row, after the value and before the state text', () => {
    render(<CombatantPanel {...base({ damageTool: <button type="button" aria-label="Roll damage">x</button> })} />);
    const value = screen.getByRole('button', { name: /^Edit wounds/ });
    const damage = screen.getByRole('button', { name: 'Roll damage' });
    const state = screen.getByText('Lightly Wounded');
    expect(value.compareDocumentPosition(damage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(damage.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(damage.closest('span.inline-flex')).toBe(value.closest('span.inline-flex'));
  });

  it('Roll dice and Hit locations sit on the card name line, Roll dice first', () => {
    render(<CombatantPanel {...base({ headerTools: <button type="button" aria-label="Roll dice">x</button> })} />);
    const name = screen.getByRole('heading', { level: 3, name: 'Bandit A' });
    const line = within(name.parentElement!);
    const dice = line.getByRole('button', { name: 'Roll dice' });
    const hits = line.getByRole('button', { name: 'Hit locations' });
    expect(dice.compareDocumentPosition(hits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Hit locations button is on the card name line', () => {
    render(<CombatantPanel {...base()} />);
    const name = screen.getByRole('heading', { level: 3, name: 'Bandit A' });
    expect(within(name.parentElement!).getByRole('button', { name: 'Hit locations' })).toBeInTheDocument();
  });

  it('Wounds and Notes use the stat-label look; Notes textarea is named Notes for Bandit A', () => {
    render(<CombatantPanel {...base()} />);
    expect(screen.getByText('Wounds')).toHaveClass('stat-label');
    expect(screen.getByText('Notes')).toHaveClass('stat-label');
    expect(screen.getByLabelText('Notes for Bandit A')).toBeInTheDocument();
  });

  describe('descriptions', () => {
    const withTalent = () =>
      resolved({ statBlock: { ...banditBlock, talents: [{ groupIndex: 0, slug: 'hardy', name: 'Hardy', description: 'Tough as nails.', parameter: null, lines: [] }] } } as Partial<Resolution>);

    it('open descriptions reset when another combatant is selected', async () => {
      const { rerender } = render(<CombatantPanel {...base({ resolution: withTalent() })} />);
      await userEvent.click(screen.getByRole('button', { name: 'Hardy' }));
      expect(screen.getByText(/Tough as nails/)).toBeInTheDocument();
      rerender(<CombatantPanel {...base({ combatant: mk({ id: 'c2', label: 'Bandit B' }), resolution: withTalent() })} />);
      expect(screen.queryByText(/Tough as nails/)).not.toBeInTheDocument();
    });

    it('describe-all opens every one, then hides them', async () => {
      render(<CombatantPanel {...base({ resolution: withTalent() })} />);
      await userEvent.click(screen.getByRole('button', { name: 'Describe all talents and special rules' }));
      expect(screen.getByText(/Tough as nails/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Hide all descriptions' }));
      expect(screen.queryByText(/Tough as nails/)).not.toBeInTheDocument();
    });
  });

  describe('roll picks', () => {
    const dagger = (over = {}) => ({
      slug: 'dagger', name: 'Dagger', class: 'Melee', damageFormula: 'SB-3', damage: 0, specialRule: null, range: null, reload: null,
      twoHanded: false, craftsmanship: 'Common', equipped: true, disabledBookCode: null, qualities: [], ...over,
    });
    const speak = (specialisation: string) => ({
      slug: 'speak-language', name: 'Speak Language', specialisation, characteristic: 'Int', mastery: 0,
      effectiveValue: 30, description: 'Talk.', disabledBookCode: null, bonus: 0,
    });
    const charResolution = (character: unknown) => resolved({ statBlock: null, character } as Partial<Resolution>);

    it("picks carry the server's raw slug and specialisation", async () => {
      const onSkillClick = vi.fn();
      const onWeaponClick = vi.fn();
      const character = casterStatBlock({ weapons: [dagger(), dagger()], skills: [speak('reikspiel'), speak('breton')] });
      render(<CombatantPanel {...base({ resolution: charResolution(character), onSkillClick, onWeaponClick })} />);
      await userEvent.click(screen.getAllByRole('button', { name: 'Attack with Dagger' })[1]);
      expect(onWeaponClick).toHaveBeenCalledWith({ weaponSlug: 'dagger', name: 'Dagger', melee: true });
      await userEvent.click(screen.getByRole('button', { name: 'Test Speak Language: Breton' }));
      expect(onSkillClick).toHaveBeenCalledWith(expect.objectContaining({ skillSlug: 'speak-language', specialisation: 'breton' }));
    });

    it('a skill pick carries the heading values', async () => {
      const onSkillClick = vi.fn();
      const block = { ...banditBlock, skills: [{ ...banditBlock.skills[0], slug: 'perception', name: 'Perception', characteristic: 'Int', effectiveValue: 30 }] };
      render(<CombatantPanel {...base({ resolution: resolved({ statBlock: block } as Partial<Resolution>), onSkillClick })} />);
      await userEvent.click(screen.getByRole('button', { name: 'Test Perception' }));
      expect(onSkillClick).toHaveBeenCalledWith({
        skillSlug: 'perception', specialisation: null, name: 'Perception', characteristic: 'Int', characteristicValue: 30, effectiveValue: 30,
      });
    });

    it('the unarmed row picks weaponSlug null; a missile weapon is not melee', async () => {
      const onWeaponClick = vi.fn();
      const character = casterStatBlock({
        weapons: [dagger({ slug: 'unarmed', name: 'Unarmed' }), dagger({ slug: 'bow', name: 'Bow', class: 'Missile' })],
      });
      render(<CombatantPanel {...base({ resolution: charResolution(character), onWeaponClick })} />);
      await userEvent.click(screen.getByRole('button', { name: 'Attack with Unarmed' }));
      expect(onWeaponClick).toHaveBeenLastCalledWith({ weaponSlug: null, name: 'Unarmed', melee: true });
      await userEvent.click(screen.getByRole('button', { name: 'Attack with Bow' }));
      expect(onWeaponClick).toHaveBeenLastCalledWith({ weaponSlug: 'bow', name: 'Bow', melee: false });
    });
  });

  it('initiative shows only when showInitiative, as a button in Run', () => {
    const { rerender } = render(<CombatantPanel {...base()} />);
    expect(screen.queryByRole('button', { name: /initiative/ })).not.toBeInTheDocument();
    rerender(<CombatantPanel {...base({ showInitiative: true })} />);
    expect(screen.getByRole('button', { name: "Change Bandit A's initiative" })).toBeInTheDocument();
  });

  it('Add condition opens a dialog; adding Stunned calls onChange with [Stunned]', async () => {
    const props = base();
    render(<CombatantPanel {...props} />);
    await userEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Condition' }), 'Stunned');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(props.onChange).toHaveBeenCalledWith({ conditions: ['Stunned'] });
  });

  it('Conditions row order: Add condition, label, chips', () => {
    render(<CombatantPanel {...base({ combatant: mk({ conditions: ['Prone'] }) })} />);
    const add = screen.getByRole('button', { name: '+ Add condition' });
    const label = screen.getByText('Conditions:');
    const chip = screen.getByRole('button', { name: 'Remove condition Prone from Bandit A' });
    expect(label).toHaveClass('stat-label');
    expect(add.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(label.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('conditions remove', async () => {
    const props = base({ combatant: mk({ conditions: ['Prone'] }) });
    render(<CombatantPanel {...props} />);
    const b = screen.getByRole('button', { name: 'Remove condition Prone from Bandit A' });
    expect(b).toHaveClass('remove-button');
    expect(b).not.toHaveClass('btn');
    expect(b).toHaveTextContent('✕');
    await userEvent.click(b);
    expect(props.onChange).toHaveBeenCalledWith({ conditions: [] });
  });

  it('no Drop button in any mode; children render', () => {
    for (const mode of ['edit', 'run'] as const) {
      const { unmount } = render(<CombatantPanel {...base({ mode })}><p>tools</p></CombatantPanel>);
      expect(screen.queryByRole('button', { name: /^Drop/ })).not.toBeInTheDocument();
      expect(screen.getByText('tools')).toBeInTheDocument();
      unmount();
    }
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

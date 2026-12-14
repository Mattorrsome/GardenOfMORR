import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { entryId, StatBlock } from './StatBlock';
import { describableKeys } from './CompactCard';
import type { StatBlockData } from './types';
import { bandit } from './__fixtures__/bandit';
import { skeleton, zombie } from './__fixtures__/skeleton-zombie';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';

describe('StatBlock — Bandit', () => {
  it('renders closed: compact table, bold-label lists, every trigger aria-expanded=false, no panel content visible', () => {
    render(<StatBlock data={bandit} />);

    expect(screen.getByRole('heading', { level: 3, name: 'Bandit' })).toBeInTheDocument();
    expect(screen.getAllByText('33%').length).toBeGreaterThan(0); // WS/BS/Ag all 33%

    const triggers = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'));
    expect(triggers.length).toBeGreaterThan(0);
    for (const trigger of triggers) {
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
    }

    // Panels are mounted (never conditionally unmounted) but visually closed.
    const perceptionPanel = screen.getByText(/Notice details, spot ambushes/).closest('[data-state]');
    expect(perceptionPanel).toHaveAttribute('data-state', 'closed');
    expectEveryButtonHasTooltip(document.body);
  });

  it('opens one disclosure on click without affecting the others', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={bandit} />);

    await user.click(screen.getByRole('button', { name: /Concealment/ }));

    expect(screen.getByRole('button', { name: /Concealment/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Perception 30%' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Rover' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a second, independent disclosure while the first stays open', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={bandit} />);

    await user.click(screen.getByRole('button', { name: /Concealment/ }));
    await user.click(screen.getByRole('button', { name: 'Rover' }));

    expect(screen.getByRole('button', { name: /Concealment/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Rover' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows an expand-all control once a block has more than three disclosable names, and it relabels', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={bandit} />);
    // Bandit: 3 skills + 1 talent + 2 weapons = 6 disclosable names.
    const expandAll = screen.getByRole('button', { name: 'Expand all' });

    await user.click(expandAll);

    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeInTheDocument();
    for (const trigger of screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'))) {
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
    }
  });

  it('every panel already carries the print:block override, so print never needs a second render path', () => {
    render(<StatBlock data={bandit} />);
    const panel = screen.getByText(/Notice details, spot ambushes/).closest('[data-state]');
    expect(panel?.className).toContain('print:block');
    expect(panel?.className).toContain('hidden');
  });

  it('names a specialised skill "Skill: Specialisation", capitalised', () => {
    const skill = { ...bandit.skills[0], slug: 'skill:common-knowledge', name: 'Common Knowledge', specialisation: 'the Empire' };
    render(<StatBlock data={{ ...bandit, skills: [skill] }} />);

    expect(screen.getByRole('button', { name: 'Common Knowledge: The Empire 43%' })).toBeInTheDocument();
  });
});

describe('StatBlock — Skeleton vs Zombie (the en-dash rule)', () => {
  it('Skeleton: Int, WP and Fel are absent — rendered as en dash, aria-label="absent", never 0', () => {
    render(<StatBlock data={skeleton} />);

    const absentCells = screen.getAllByLabelText('absent');
    expect(absentCells).toHaveLength(3);
    for (const cell of absentCells) {
      expect(cell).toHaveTextContent('–');
    }
    // BS is a genuine zero, not absent — must render as "0%", not "–".
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  it('Zombie: BS is a genuine zero (renders "0%"), Int is absent (renders "–") — the two must never collapse into each other', () => {
    render(<StatBlock data={zombie} />);

    expect(screen.getByText('0%')).toBeInTheDocument();
    const absentCells = screen.getAllByLabelText('absent');
    expect(absentCells).toHaveLength(1); // only Int
    expect(absentCells[0]).toHaveTextContent('–');

    // WP and Fel are genuine 10s for the Zombie, not absent.
    expect(screen.getAllByText('10%')).toHaveLength(2);
  });

  it('DOM text never coalesces "–" to "0" for the same cell', () => {
    render(<StatBlock data={skeleton} />);
    const container = screen.getByRole('heading', { level: 3, name: 'Skeleton' }).closest('section');
    expect(container?.textContent).not.toMatch(/Int0%|WP0%|Fel0%/);
  });
});

describe('StatBlock — accessibility', () => {
  it('has zero axe violations when closed', async () => {
    const { container } = render(<StatBlock data={bandit} />);
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it('has zero axe violations with a disclosure open', async () => {
    const user = userEvent.setup();
    const { container } = render(<StatBlock data={bandit} />);
    await user.click(screen.getByRole('button', { name: /Concealment/ }));

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it('puts each weapon on its own line as Name WS or BS (Dmg …)', () => {
    const data = {
      ...bandit,
      mainProfile: { ...bandit.mainProfile, ws: 41, bs: 25 },
      weapons: [
        { slug: 'w:claws', name: 'Claws', class: 'Melee', damage: 3, damageFormula: 'SB' },
        { slug: 'w:bow', name: 'Bow', class: 'Missile', damage: 3, damageFormula: 'SB', range: '24/48', reload: 'Half' },
      ],
    };
    const { container } = render(<StatBlock data={data} />);

    const lines = [...container.querySelectorAll('[data-weapon-line]')].map((l) => l.textContent);
    expect(lines).toEqual(['Claws: WS 41% (Dmg 1d10+3)', 'Bow: BS 25% (Dmg 1d10+3 · Range 24/48 · Reload Half)']);
  });

  const weaponData = (w: object) => ({ ...bandit, weapons: [{ slug: 'w:x', name: 'Sword', class: 'Melee', damage: 3, damageFormula: 'SB', ...w }] });

  it('renders resolved damage', () => {
    render(<StatBlock data={weaponData({})} />);
    expect(screen.getByText(/Dmg 1d10\+3/)).toBeInTheDocument();
  });

  it('renders stored formula when damage is null', () => {
    render(<StatBlock data={weaponData({ damage: null })} />);
    expect(screen.getByText(/Dmg 1d10\+SB/)).toBeInTheDocument();
  });

  it('an unresolved weapon (no formula, no damage) shows no Dmg part', () => {
    const { container } = render(<StatBlock data={weaponData({ name: 'No Such Weapon', class: '', damage: null, damageFormula: '' })} />);
    expect(container.querySelector('[data-weapon-line]')!.textContent).toBe('No Such Weapon');
  });

  it('formats zero and negative damage', () => {
    const { rerender } = render(<StatBlock data={weaponData({ damage: 0 })} />);
    expect(screen.getByText(/Dmg 1d10[ )·]/)).toBeInTheDocument();
    rerender(<StatBlock data={weaponData({ damage: -2 })} />);
    expect(screen.getByText(/Dmg 1d10-2/)).toBeInTheDocument();
  });


  it("a weapon's Special rule only appears inside its open panel, each part on its own line", async () => {
    const q = [
      { name: 'Defensive', description: 'Parries well.' },
      { name: 'Special', description: 'See the weapon description.' },
    ];
    render(<StatBlock data={weaponData({ name: 'Shield', specialRule: 'Due to its size, a shield blocks.', qualities: q, description: 'Strapped to the arm.' })} />);
    const special = screen.getByText(/Due to its size/);
    expect(special.closest('[data-state]')).toHaveAttribute('data-state', 'closed');
    // The qualities' names stay on the weapon's line.
    expect(screen.getByText(/Defensive, Special/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Shield/ }));

    expect(special.closest('[data-state]')).toHaveAttribute('data-state', 'open');
    expect(screen.getByText('Strapped to the arm.').tagName).toBe('DIV');
    expect(screen.getByText(/Parries well\./).tagName).toBe('DIV');
    expect(special.tagName).toBe('DIV');
    expect(within(special).getByText('Special:')).toBeInTheDocument();
    // The generic "see the description" quality text gives way to the weapon's own rule.
    expect(screen.queryByText(/See the weapon description/)).toBeNull();
  });

  it('a weapon with only qualities is disclosable', () => {
    render(<StatBlock data={weaponData({ qualities: [{ name: 'Fast', description: 'Strikes first.' }] })} />);
    expect(screen.getByRole('button', { name: /Sword/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('a weapon with no description, special or qualities renders "Bow:" underlined', () => {
    render(<StatBlock data={weaponData({ name: 'Bow', class: 'Missile' })} />);
    expect(screen.queryByRole('button', { name: /Bow/ })).toBeNull();
    const name = screen.getByText('Bow');
    expect(name).toHaveClass('underline', 'decoration-ink');
    expect(name.parentElement!.textContent).toMatch(/^Bow: BS 33%/);
  });
  it('attack value styled as option D', () => {
    render(<StatBlock data={weaponData({})} />);
    expect(screen.getByText('WS 33%')).toHaveClass('text-blood-dark');
  });

  it('weapon line is axe clean', async () => {
    const { container } = render(<StatBlock data={bandit} />);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('bolds the profile column names', () => {

    render(<StatBlock data={bandit} />);

    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).toHaveClass('font-bold');
    }
  });

  it('a skill trigger reads "Name total%", the total in bold', () => {
    const data = {
      ...bandit,
      skills: [{ slug: 'skill:intimidate', name: 'Intimidate', characteristic: 'S', bonus: 20, effectiveValue: 61, description: 'Scare people.' }],
    };
    render(<StatBlock data={data} />);

    const trigger = screen.getByRole('button', { name: 'Intimidate 61%' });
    expect(within(trigger).getByText('61%').tagName).toBe('STRONG');
  });

  it('a skill panel leads with its characteristic, then the rule text, then base + bonus = total', async () => {
    const data = {
      ...bandit,
      skills: [{ slug: 'skill:intimidate', name: 'Intimidate', characteristic: 'S', bonus: 20, effectiveValue: 61, description: 'Scare people.' }],
    };
    const { container } = render(<StatBlock data={data} />);
    await userEvent.click(screen.getByRole('button', { name: 'Intimidate 61%' }));

    const panel = container.querySelector('#disclosure-panel-skill\\:intimidate')!;
    expect(panel).toHaveClass('text-[0.6rem]');
    expect(panel.textContent).toBe('S. Scare people.41 + 20 = 61%');
    const formula = within(panel as HTMLElement).getByText('41 + 20 = 61%');
    expect(formula.className).not.toMatch(/\bmt-1\b/);
  });

  it('a skill with no bonus has no formula in its panel', async () => {
    const data = {
      ...bandit,
      skills: [{ slug: 'skill:dodge', name: 'Dodge Blow', characteristic: 'Ag', bonus: 0, effectiveValue: 37, description: 'Avoid blows.' }],
    };
    const { container } = render(<StatBlock data={data} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dodge Blow 37%' }));

    expect(container.querySelector('#disclosure-panel-skill\\:dodge')!.textContent).toBe('Ag. Avoid blows.');
  });

  it("lists a talent's result lines in its entry, even without a description", async () => {
    const data = {
      ...bandit,
      talents: [{
        slug: 'talent:rover', name: 'Rover', description: '',
        lines: [{ skill: 'Concealment', characteristic: 'Ag', halved: false, bonus: 20, total: 57, condition: 'rural' }],
      }],
    };
    const { container } = render(<StatBlock data={data} />);

    await userEvent.click(screen.getByRole('button', { name: 'Rover' }));

    expect(screen.getByText(/Concealment \(rural\):/).textContent).toBe('Concealment (rural): Ag + 20% = 57%');
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('StatBlock — toolbar', () => {
  it('Expand all sits in a right-aligned toolbar', () => {
    render(<StatBlock data={bandit} />);
    expect(screen.getByRole('button', { name: 'Expand all' }).closest('[data-tooltip]')?.parentElement).toHaveClass('justify-end');
  });

  it('renders actions before Expand all', () => {
    render(<StatBlock data={bandit} actions={<button type="button">Export</button>} />);
    const exportBtn = screen.getByRole('button', { name: 'Export' });
    const expand = screen.getByRole('button', { name: 'Expand all' });
    expect(exportBtn.compareDocumentPosition(expand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('initialOpenIds opens those disclosures', () => {
    const id = entryId(bandit.skills[0]);
    render(<StatBlock data={bandit} initialOpenIds={[id]} />);
    const open = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'true');
    expect(open).toHaveLength(1);
  });
});

describe('StatBlock — entries sharing a slug', () => {
  const twoLanguages = {
    ...bandit,
    skills: [
      { slug: 'speak-language', name: 'Speak Language', specialisation: 'Reikspiel', characteristic: 'Int', description: 'Speak a tongue.' },
      { slug: 'speak-language', name: 'Speak Language', specialisation: 'Breton', characteristic: 'Int', description: 'Speak a tongue.' },
    ],
    talents: [
      { slug: 'savvy', name: 'Savvy', description: '' },
      { slug: 'rover', name: 'Rover', description: 'Moves quietly outdoors.' },
      { slug: 'flee', name: 'Flee!', description: 'Runs away.' },
    ],
  };

  it('opens one specialisation of a skill without opening the other', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={twoLanguages} />);

    await user.click(screen.getByRole('button', { name: /Reikspiel/ }));

    expect(screen.getByRole('button', { name: /Reikspiel/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Breton/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('Expand all shows each entry exactly once and keeps the comma after a plain entry', async () => {
    const user = userEvent.setup();
    const { container } = render(<StatBlock data={twoLanguages} />);

    await user.click(screen.getByRole('button', { name: 'Expand all' }));

    expect(screen.getAllByRole('button', { name: /Reikspiel/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Breton/ })).toHaveLength(1);
    expect(container.textContent).toContain('Savvy, ');
    expect(new Set([...container.querySelectorAll('[id]')].map((e) => e.id)).size).toBe(container.querySelectorAll('[id]').length);
  });
});

describe('StatBlock — 2026-11-09 feedback', () => {
  it('Expand all / Collapse all are icon buttons in a tooltip', async () => {
    const user = userEvent.setup();
    render(<StatBlock data={bandit} />);
    const button = screen.getByRole('button', { name: 'Expand all' });
    expect(button).toHaveClass('icon-button', 'print:hidden');
    expect(button).not.toHaveClass('btn');
    expect(button.textContent).toBe('');
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.closest('[data-tooltip]')).not.toBeNull();

    await user.click(button);

    expect(screen.getByRole('button', { name: 'Collapse all' })).toHaveClass('icon-button');
  });

  const rule = (allBonusesApplied: boolean) => ({
    ...bandit,
    specialRules: [{ slug: 'silent', name: 'Silent as the Beasts of the Woods', description: 'Moves quietly.', allBonusesApplied }],
  });

  it('a special rule with allBonusesApplied says its bonuses are already in the skill values', () => {
    render(<StatBlock data={rule(true)} />);
    const note = screen.getByText('Already included in skill values.');
    expect(note.closest('[data-state]')).toBe(screen.getByText(/Moves quietly/).closest('[data-state]'));
  });

  it('a special rule without allBonusesApplied has no such note', () => {
    render(<StatBlock data={rule(false)} />);
    expect(screen.queryByText('Already included in skill values.')).toBeNull();
  });

  it('shows slaughter margin when present', () => {
    const { rerender } = render(<StatBlock data={{ ...bandit, slaughterMargin: 'Challenging' }} />);
    expect(screen.getByText('Slaughter Margin:').parentElement).toHaveTextContent('Slaughter Margin: Challenging');
    rerender(<StatBlock data={bandit} />);
    expect(screen.queryByText('Slaughter Margin:')).toBeNull();
  });
});

describe('StatBlock rule-text tooltips', () => {
  const data = {
    ...bandit,
    skills: [{ slug: 'skill:intimidate', name: 'Intimidate', characteristic: 'S', bonus: 20, effectiveValue: 61, description: 'Scare people.' }],
  };

  it('hovering a name shows its rule text; the trigger gets no aria-describedby', async () => {
    const { container } = render(<StatBlock data={data} />);
    const trigger = screen.getByRole('button', { name: 'Intimidate 61%' });
    const wrapper = trigger.closest('[data-tooltip]') as HTMLElement;
    expect(within(wrapper).queryByText('Scare people.')).toBeNull();

    await userEvent.hover(trigger);

    expect(within(wrapper).getByText('Scare people.')).toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('click still toggles aria-expanded while the tooltip is up', async () => {
    render(<StatBlock data={data} />);
    const trigger = screen.getByRole('button', { name: 'Intimidate 61%' });
    await userEvent.hover(trigger);
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders no tooltip when nothing is hovered (print / forced-open view)', () => {
    const { container } = render(<StatBlock data={data} />);
    expect(container.querySelectorAll('[data-tooltip] [aria-hidden="true"].block')).toHaveLength(0);
    expect(screen.getAllByText('Scare people.')).toHaveLength(1);
  });
});

describe('roll hooks', () => {
  const weaponData = (w: object) => ({ ...bandit, weapons: [{ slug: 'w:x', name: 'Sword', class: 'Melee', damage: 3, damageFormula: 'SB', ...w }] });
  const twoLanguages = {
    ...bandit,
    skills: [
      { slug: 'speak-language', name: 'Speak Language', specialisation: 'Reikspiel', characteristic: 'Int', effectiveValue: 40, description: 'Speak a tongue.' },
      { slug: 'speak-language', name: 'Speak Language', specialisation: 'Breton', characteristic: 'Int', effectiveValue: 40, description: 'Speak a tongue.' },
    ],
  };

  it('without callbacks there are no roll buttons', () => {
    render(<StatBlock data={weaponData({})} />);
    expect(screen.queryByRole('button', { name: /^Test / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Attack with / })).toBeNull();
  });

  it('a skill total calls onSkillClick with that skill', async () => {
    const user = userEvent.setup();
    const onSkillClick = vi.fn();
    render(<StatBlock data={bandit} onSkillClick={onSkillClick} />);
    await user.click(screen.getByRole('button', { name: 'Test Perception' }));
    expect(onSkillClick).toHaveBeenCalledTimes(1);
    expect(onSkillClick).toHaveBeenCalledWith(expect.objectContaining({ slug: 'skill:perception' }));
  });

  it('two specialisations of one skill are separate buttons', async () => {
    const user = userEvent.setup();
    const onSkillClick = vi.fn();
    render(<StatBlock data={twoLanguages} onSkillClick={onSkillClick} />);
    await user.click(screen.getByRole('button', { name: 'Test Speak Language: Reikspiel' }));
    await user.click(screen.getByRole('button', { name: 'Test Speak Language: Breton' }));
    expect(onSkillClick).toHaveBeenNthCalledWith(1, expect.objectContaining({ specialisation: 'Reikspiel' }));
    expect(onSkillClick).toHaveBeenNthCalledWith(2, expect.objectContaining({ specialisation: 'Breton' }));
  });

  it('a weapon attack calls onWeaponClick with that weapon', async () => {
    const user = userEvent.setup();
    const onWeaponClick = vi.fn();
    render(<StatBlock data={weaponData({})} onWeaponClick={onWeaponClick} />);
    const button = screen.getByRole('button', { name: 'Attack with Sword' });
    expect(button).toHaveTextContent(`WS ${bandit.mainProfile.ws}%`);
    await user.click(button);
    expect(onWeaponClick).toHaveBeenCalledWith(expect.objectContaining({ slug: 'w:x' }));
  });

  it('roll buttons are never inside a disclosure trigger', () => {
    const { container } = render(<StatBlock data={weaponData({ description: 'Sharp.' })} onSkillClick={() => {}} onWeaponClick={() => {}} />);
    const triggers = container.querySelectorAll('[id^="disclosure-trigger-"]');
    expect(triggers.length).toBeGreaterThan(0);
    triggers.forEach((t) => expect(t.querySelector('button')).toBeNull());
    expect(screen.getAllByRole('button', { name: /^Test / }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Attack with Sword' })).toBeInTheDocument();
  });

  it('a weapon with no class gets a plain Attack button', () => {
    render(<StatBlock data={weaponData({ class: undefined })} onWeaponClick={() => {}} />);
    expect(screen.getByRole('button', { name: 'Attack with Sword' })).toHaveTextContent(/^Attack$/);
  });

  it('an open skill keeps its Test button before the panel', async () => {
    const user = userEvent.setup();
    const { container } = render(<StatBlock data={bandit} onSkillClick={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^Perception/ }));
    const test = screen.getByRole('button', { name: 'Test Perception' });
    const panel = container.querySelector('#disclosure-panel-skill\\:perception') as HTMLElement;
    expect(test.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is axe clean with callbacks, every button in a tooltip', async () => {
    const { container } = render(<StatBlock data={weaponData({ description: 'Sharp.' })} onSkillClick={() => {}} onWeaponClick={() => {}} />);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(document.body);
  });
});

describe('StatBlock — compact variant', () => {
  const none = { talents: false, qualities: false, spells: false };
  const all = { talents: true, qualities: true, spells: true };
  const data: StatBlockData = {
    ...bandit,
    identity: 'Human, Watchman (ex-Bounty Hunter), Male',
    specialRules: [{ slug: 'night-vision', name: 'Night Vision', description: 'Sees in the dark.' }],
    weapons: [
      {
        slug: 'crossbow', name: 'Crossbow', class: 'Missile', damage: 4, damageFormula: 'SB+1', range: '30/60', reload: '1 Full',
        qualities: [{ name: 'Impact', description: 'Roll two d10.' }],
      },
    ],
    spells: [{ slug: 'dart', name: 'Magic Dart', castingNumber: 6, description: 'A dart of force.', details: 'CN 6' }],
    trappings: [{ slug: 'rope', name: 'Rope', quantity: 2 }],
    money: { gc: 3, s: 5, p: 0 },
  };
  const rowText = (label: string) => screen.getByText(`${label}:`).closest('p')!;

  it('profile in one table with two header rows, values not bold', () => {
    render(<StatBlock data={data} variant="compact" descriptions={none} />);

    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'WS', 'BS', 'S', 'T', 'Ag', 'Int', 'WP', 'Fel', 'A', 'W', 'SB', 'TB', 'M', 'Mag', 'IP', 'FP',
    ]);
    expect(within(table).getAllByRole('cell')[0]).toHaveTextContent(/^33$/);
    expect(table.querySelector('strong, b')).toBeNull();
  });

  it('identity line in italics under the name', () => {
    render(<StatBlock data={data} variant="compact" descriptions={none} />);

    const identity = screen.getByText('Human, Watchman (ex-Bounty Hunter), Male');
    expect(identity.tagName).toBe('I');
    expect(screen.getByRole('heading', { level: 3, name: 'Bandit' })).toBeInTheDocument();
  });

  it('skills as one prose row with bold totals, no disclosure buttons', () => {
    render(<StatBlock data={data} variant="compact" descriptions={all} />);

    const row = rowText('Skills');
    expect(row).toHaveTextContent('Perception 30');
    expect(within(row).getByText('30').tagName).toBe('STRONG');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Notice details, spot ambushes, find what is out of place.')).not.toBeInTheDocument();
  });

  it('talents one comma line when descriptions.talents is false', () => {
    render(<StatBlock data={data} variant="compact" descriptions={none} />);

    expect(rowText('Talents')).toHaveTextContent('Talents: Rover');
    expect(screen.queryByText(/outdoors and not within a city/)).not.toBeInTheDocument();
  });

  it('talent descriptions one per line when descriptions.talents is true', () => {
    render(<StatBlock data={data} variant="compact" descriptions={{ ...none, talents: true }} />);

    const item = screen.getByText('Rover').closest('li')!;
    expect(item).toHaveTextContent(/^Rover\+10% to Concealment/);
    expect(within(item).getByText(/outdoors and not within a city/)).toBeInTheDocument();
  });

  it('weapon line "Crossbow (BS 38, Dmg 4, 30/60, 1 Full; Impact)" with BS and Dmg values in <strong>', () => {
    render(<StatBlock data={data} variant="compact" descriptions={none} />);

    const row = rowText('Weapons');
    expect(row).toHaveTextContent('Weapons: Crossbow (BS 33, Dmg 4, 30/60, 1 Full; Impact)');
    expect(within(row).getByText('33').tagName).toBe('STRONG');
    expect(within(row).getByText('4').tagName).toBe('STRONG');
    expect(screen.queryByText('Roll two d10.')).not.toBeInTheDocument();
  });

  it('weapon qualities are described one per line under the qualities tick', () => {
    render(<StatBlock data={data} variant="compact" descriptions={{ ...none, qualities: true }} />);

    expect(screen.getByText(/Impact: Roll two d10\./)).toBeInTheDocument();
  });

  it('special rules always show their text; spells only under the spells tick; rows follow the card order', () => {
    const { rerender } = render(<StatBlock data={data} variant="compact" descriptions={none} />);

    expect(screen.getByText('Sees in the dark.')).toBeInTheDocument();
    expect(rowText('Spells')).toHaveTextContent('Spells: Magic Dart (CN 6)');
    expect(screen.queryByText('A dart of force.')).not.toBeInTheDocument();
    expect(rowText('Trappings')).toHaveTextContent('Trappings: Rope ×2');
    expect(rowText('Money')).toHaveTextContent('Money: 3 gc, 5 s, 0 p');

    rerender(<StatBlock data={data} variant="compact" descriptions={{ ...none, spells: true }} />);
    expect(screen.getByText('A dart of force.')).toBeInTheDocument();
  });

  it('armour: names de-duplicated, then the points on the same line with the middle-dot separator', () => {
    const armour = { slug: 'a', name: 'Leather Jack' };
    render(
      <StatBlock
        data={{ ...data, armour: [armour, { ...armour, slug: 'b' }], armourPoints: 'Head 0 · Arms 1 · Body 1 · Legs 0' }}
        variant="compact"
        descriptions={none}
      />,
    );

    expect(rowText('Armour')).toHaveTextContent('Armour: Leather Jack · Head 0 · Arms 1 · Body 1 · Legs 0');
  });

  it('no Expand all button; no violations', async () => {
    const { container } = render(<StatBlock data={data} variant="compact" descriptions={all} />);

    expect(screen.queryByRole('button', { name: /expand all/i })).not.toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  describe('interactive extras', () => {
    const base = { data, variant: 'compact' as const, descriptions: none };

    it('compact without interactive props renders exactly as before', () => {
      render(<StatBlock {...base} data={data} />);

      expect(rowText('Skills')).toHaveTextContent('Skills: Concealment: +10% 43, Perception 30, Silent Move: +10% 43');
      expect(rowText('Talents')).toHaveTextContent('Talents: Rover');
      expect(screen.queryAllByRole('button')).toHaveLength(0);
    });

    it('skill and weapon names are buttons that call the handlers', async () => {
      const user = userEvent.setup();
      const onSkillClick = vi.fn();
      const onWeaponClick = vi.fn();
      render(<StatBlock {...base} onSkillClick={onSkillClick} onWeaponClick={onWeaponClick} />);

      await user.click(screen.getByRole('button', { name: 'Test Perception' }));
      await user.click(screen.getByRole('button', { name: 'Attack with Crossbow' }));

      expect(onSkillClick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Perception' }));
      expect(onWeaponClick).toHaveBeenCalledWith(expect.objectContaining({ slug: 'crossbow' }));
    });

    it('Unarmed appears last in Weapons and calls onUnarmedClick', async () => {
      const user = userEvent.setup();
      const onUnarmedClick = vi.fn();
      render(<StatBlock {...base} unarmed={{ characteristic: 33, damage: -1 }} onUnarmedClick={onUnarmedClick} />);

      expect(rowText('Weapons')).toHaveTextContent(/Crossbow .*, Unarmed \(WS 33, Dmg -1\)$/);
      await user.click(screen.getByRole('button', { name: 'Attack Unarmed' }));
      expect(onUnarmedClick).toHaveBeenCalledOnce();
    });

    it('Unarmed without a characteristic shows damage only, and is plain text without a handler', () => {
      render(<StatBlock {...base} unarmed={{ characteristic: null, damage: 0 }} />);

      expect(rowText('Weapons')).toHaveTextContent('Unarmed (Dmg 0)');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('a talent name click calls onToggleDescription("talent:rover")', async () => {
      const user = userEvent.setup();
      const onToggleDescription = vi.fn();
      render(<StatBlock {...base} onToggleDescription={onToggleDescription} />);

      const btn = screen.getByRole('button', { name: 'Rover' });
      expect(btn).toHaveAttribute('aria-expanded', 'false');
      await user.click(btn);
      expect(onToggleDescription).toHaveBeenCalledWith('talent:rover');
    });

    it('an open talent leaves the comma list and shows "Rover: description" on its own line', () => {
      render(<StatBlock {...base} openDescriptions={new Set(['talent:rover'])} onToggleDescription={() => {}} />);

      expect(screen.getByText('Talents:')).toBeInTheDocument();
      const line = screen.getByText(/outdoors and not within a city/).closest('p')!;
      expect(line).toHaveTextContent(/^Rover: \+10% to Concealment/);
      expect(line).toHaveClass('ml-5');
      const btn = within(line).getByRole('button', { name: 'Rover' });
      expect(btn).toHaveAttribute('aria-expanded', 'true');
    });

    it('special rules show names only until opened', () => {
      const { rerender } = render(<StatBlock {...base} onToggleDescription={() => {}} />);

      expect(rowText('Special Rules')).toHaveTextContent('Special Rules: Night Vision');
      expect(screen.queryByText('Sees in the dark.')).not.toBeInTheDocument();

      rerender(<StatBlock {...base} openDescriptions={new Set(['rule:Night Vision'])} onToggleDescription={() => {}} />);
      expect(screen.getByText(/Sees in the dark\./)).toBeInTheDocument();
    });

    it('describe-all button shows ExpandScrollIcon when none open, CollapseScrollIcon when all open, with the exact names', () => {
      const props = { ...base, onToggleAll: () => {}, onToggleDescription: () => {} };
      const { rerender } = render(<StatBlock {...props} />);

      const expand = screen.getByRole('button', { name: 'Describe all talents and special rules' });
      expect(expand).not.toHaveAttribute('aria-pressed');
      const expandMarkup = expand.innerHTML;

      rerender(<StatBlock {...props} openDescriptions={new Set(['talent:rover', 'rule:Night Vision'])} />);
      const collapse = screen.getByRole('button', { name: 'Hide all descriptions' });
      expect(collapse).not.toHaveAttribute('aria-pressed');
      expect(collapse.innerHTML).not.toBe(expandMarkup);
    });

    it('describableKeys are unique and match what clicking each name passes to onToggleDescription', async () => {
      const user = userEvent.setup();
      const dup = {
        ...data,
        talents: [...data.talents, { ...data.talents[0]!, name: 'Rover (again)' }],
        specialRules: [...data.specialRules, { ...data.specialRules[0]! }],
      };
      const keys = describableKeys(dup);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys[0]).toBe('talent:rover');

      const onToggleDescription = vi.fn();
      render(<StatBlock {...base} data={dup} onToggleDescription={onToggleDescription} />);
      for (const btn of screen.getAllByRole('button')) await user.click(btn);
      expect(onToggleDescription.mock.calls.map((c) => c[0])).toEqual(keys);
    });

    it('an open entry with no description shows the bare name, no colon; describe-all is hidden with nothing to describe', () => {
      const bare = { ...data, talents: [{ ...data.talents[0]!, description: '' }], specialRules: [] };
      const { rerender } = render(
        <StatBlock {...base} data={bare} openDescriptions={new Set(['talent:rover'])} onToggleDescription={() => {}} onToggleAll={() => {}} />,
      );
      expect(screen.getByRole('button', { name: 'Rover' }).closest('p')).toHaveTextContent(/^Rover$/);

      rerender(<StatBlock {...base} data={{ ...bare, talents: [] }} onToggleAll={() => {}} />);
      expect(screen.queryByRole('button', { name: /all/i })).not.toBeInTheDocument();
    });

    it('headerTools renders on the name line', () => {
      render(<StatBlock {...base} headerTools={<span>Hit locations</span>} />);

      const heading = screen.getByRole('heading', { level: 3, name: 'Bandit' });
      expect(heading.parentElement).toContainElement(screen.getByText('Hit locations'));
    });

    it('skills, talents and weapons are text buttons, not .btn', () => {
      render(<StatBlock {...base} onSkillClick={() => {}} onWeaponClick={() => {}} onToggleDescription={() => {}} />);

      for (const name of ['Test Perception', 'Attack with Crossbow', 'Rover']) {
        const b = screen.getByRole('button', { name });
        expect(b).toHaveClass('text-button');
        expect(b).not.toHaveClass('btn');
      }
    });

    it('opening every talent keeps the Talents: label', () => {
      render(<StatBlock {...base} openDescriptions={new Set(['talent:rover'])} onToggleDescription={() => {}} />);

      expect(screen.getByText('Talents:')).toBeInTheDocument();
    });

    it('opening the first talent leaves Talents: with the rest, and the opened one below', () => {
      const two = { ...data, talents: [...data.talents, { ...data.talents[0]!, slug: 'talent:other', name: 'Other', description: 'Other text.' }] };
      render(<StatBlock {...base} data={two} openDescriptions={new Set(['talent:rover'])} onToggleDescription={() => {}} />);

      const label = screen.getByText('Talents:').closest('p')!;
      expect(within(label).getByRole('button', { name: 'Other' })).toBeInTheDocument();
      expect(within(label).queryByRole('button', { name: 'Rover' })).not.toBeInTheDocument();
      expect(screen.getByText(/outdoors and not within a city/).closest('p')).toHaveClass('ml-5');
    });

    it('describe-all sits on the name line with headerTools', () => {
      render(<StatBlock {...base} onToggleAll={() => {}} onToggleDescription={() => {}} headerTools={<span>Tools</span>} />);

      const heading = screen.getByRole('heading', { level: 3, name: 'Bandit' });
      expect(heading.parentElement).toContainElement(screen.getByText('Tools'));
      expect(heading.parentElement).toContainElement(screen.getByRole('button', { name: 'Describe all talents and special rules' }));
      expect(heading).toHaveClass('text-[length:var(--fs-h2)]');
    });

    it('without extras the card has no buttons and the name class is unchanged', () => {
      render(<StatBlock {...base} />);

      expect(screen.queryAllByRole('button')).toHaveLength(0);
      const heading = screen.getByRole('heading', { level: 3, name: 'Bandit' });
      expect(heading).toHaveClass('text-[length:var(--fs-h3)]');
      expect(heading).not.toHaveClass('text-[length:var(--fs-h2)]');
    });

    it('axe-clean with interactive props, every button in a tooltip', async () => {
      const { container } = render(
        <StatBlock
          {...base}
          unarmed={{ characteristic: 33, damage: 0 }}
          onUnarmedClick={() => {}}
          onSkillClick={() => {}}
          onWeaponClick={() => {}}
          onToggleDescription={() => {}}
          onToggleAll={() => {}}
          openDescriptions={new Set(['talent:rover'])}
        />,
      );

      expect((await axe(container)).violations).toEqual([]);
      expectEveryButtonHasTooltip(container);
    });
  });

  it('full variant still has the Expand all button and disclosures', () => {
    render(<StatBlock data={bandit} />);

    expect(screen.getByRole('button', { name: /expand all/i })).toBeInTheDocument();
  });
});

describe('CompactCard — print card bold names', () => {
  const data: StatBlockData = {
    ...bandit,
    talents: [
      { slug: 'talent:rover', name: 'Rover', description: 'Outdoors.' },
      { slug: 'talent:hardy', name: 'Hardy', description: 'Tough.' },
    ],
    specialRules: [{ slug: 'rule:fear', name: 'Fear', description: 'Scary.' }],
    trappings: [{ slug: 'trapping:rope', name: 'Rope', quantity: 1 }],
    weapons: [{ slug: 'w:bow', name: 'Bow', class: 'Missile', damage: 3, damageFormula: 'SB' }],
  };
  const none = { talents: false, qualities: false, spells: false };
  const boldTexts = (el: HTMLElement) => [...el.querySelectorAll('b')].map((b) => b.textContent);

  it('print card: talent names are bold', () => {
    const { container } = render(<StatBlock data={data} variant="compact" descriptions={none} unarmed={{ characteristic: 33, damage: 3 }} />);
    expect(boldTexts(container)).toEqual(expect.arrayContaining(['Rover', 'Hardy']));
  });

  it('print card: talent names are bold when described, one per line', () => {
    const { container } = render(<StatBlock data={data} variant="compact" descriptions={{ ...none, talents: true }} />);
    expect(boldTexts(container)).toEqual(expect.arrayContaining(['Rover', 'Hardy']));
  });

  it('print card: weapon names are bold', () => {
    const { container } = render(<StatBlock data={data} variant="compact" descriptions={none} unarmed={{ characteristic: 33, damage: 3 }} />);
    expect(boldTexts(container)).toEqual(expect.arrayContaining(['Bow', 'Unarmed']));
  });

  it('special rules and trappings are not bold', () => {
    const { container } = render(<StatBlock data={data} variant="compact" descriptions={none} unarmed={{ characteristic: 33, damage: 3 }} />);
    expect(boldTexts(container)).not.toContain('Fear');
    expect(boldTexts(container)).not.toContain('Rope');
  });
});

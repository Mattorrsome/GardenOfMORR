import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ChoiceGroupPicker, StepRow } from '../../src/features/npc-maker/StepRow';
import type { NpcChoiceGroup } from '../../src/lib/schemas';

describe('StepRow — Pick disclosure', () => {
  it('renders a closed Pick button that opens the picker panel', async () => {
    const user = userEvent.setup();
    render(<StepRow number={1} label="Sex" value="" isResolved={false} onRoll={vi.fn()} picker={<p>the picker</p>} />);

    const pick = screen.getByRole('button', { name: 'Pick Sex' });
    expect(pick).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('the picker')).not.toBeInTheDocument();

    await user.click(pick);

    expect(pick).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('the picker')).toBeInTheDocument();
    expect(document.getElementById(pick.getAttribute('aria-controls')!)).toContainElement(screen.getByText('the picker'));
  });

  it('renders no Pick button without a picker', () => {
    render(<StepRow number={1} label="Sex" value="" isResolved={false} onRoll={vi.fn()} />);

    expect(screen.queryByRole('button', { name: /^Pick/ })).not.toBeInTheDocument();
  });
});

describe('StepRow — stale banner', () => {
  it('renders the stale reason and a restore-roll link when a step is flagged stale', () => {
    render(
      <StepRow
        number={7}
        label="Starting career"
        value="Outlaw Chief"
        isResolved
        onRoll={vi.fn()}
        stale={{
          reason: 'Overridden — rolled Outlaw on Table 2-5: Starting Career.',
          onRestore: vi.fn(),
          restoreLabel: 'Restore roll',
        }}
      />,
    );

    expect(screen.getByText(/Overridden — rolled Outlaw/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore roll' })).toBeInTheDocument();
  });

  it('renders no stale banner when the step is not stale', () => {
    render(<StepRow number={2} label="Race" value="Human" isResolved onRoll={vi.fn()} />);

    expect(screen.queryByText(/Overridden/)).not.toBeInTheDocument();
  });
});

describe('StepRow — stale actions', () => {
  it('a stale row shows only the reason; the row\'s own dice and pick buttons re-roll or reselect', () => {
    render(<StepRow number={1} label="Sex" value="Male" isResolved onRoll={vi.fn()} picker={<p>the picker</p>} stale={{ reason: 'Choice Invalid due to Changes Re-roll or Reselect' }} />);

    expect(screen.getByText('Choice Invalid due to Changes Re-roll or Reselect')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-roll' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pick' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Randomise Sex' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick Sex' })).toBeInTheDocument();
  });

  it('onRestore replaces the default actions', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    render(<StepRow number={1} label="Sex" value="Male" isResolved onRoll={vi.fn()} picker={<p>the picker</p>} stale={{ reason: 'Overridden', onRestore, restoreLabel: 'Restore roll' }} />);

    await user.click(screen.getByRole('button', { name: 'Restore roll' }));
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Re-roll' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pick' })).not.toBeInTheDocument();
  });
});

describe('StepRow — unresolved value styling', () => {
  it('colours an unresolved value with the --blood token class, never colour alone', () => {
    render(<StepRow number={8} label="Career choices" value="2 unresolved" isResolved={false} onRoll={vi.fn()} />);

    const value = screen.getByText('2 unresolved');
    expect(value).toHaveClass('text-blood');
    // Never colour alone (accessibility floor): the text itself already names the count.
    expect(value.textContent).toMatch(/unresolved/);
  });

  it('colours a resolved value with the muted-ink class, not blood', () => {
    render(<StepRow number={8} label="Career choices" value="resolved" isResolved onRoll={vi.fn()} />);

    expect(screen.getByText('resolved')).toHaveClass('text-ink');
  });
});

describe('StepRow — phone layout', () => {
  it('on phones the value row starts under the label, not the step number; sm layout unchanged', () => {
    render(<StepRow number={3} label="Career" value="Woodsman" isResolved onRoll={vi.fn()} />);
    const value = screen.getByText('Woodsman');
    expect(value).toHaveClass('order-last', 'col-[2/-1]', 'sm:order-none', 'sm:col-auto');
    expect(value).not.toHaveClass('col-span-full');
  });
});

describe('StepRow — icon controls', () => {
  it('Pick button is an icon with aria-label "Pick {label}"', () => {
    render(<StepRow number={1} label="Sex" value="" isResolved={false} onRoll={vi.fn()} picker={<p>the picker</p>} />);

    const pick = screen.getByRole('button', { name: 'Pick Sex' });
    expect(pick).toHaveClass('icon-button');
    expect(pick.textContent).not.toMatch(/Pick/);
    expect(screen.getByRole('button', { name: 'Randomise Sex' })).toHaveClass('icon-button');
  });
});

describe('StepRow — note', () => {
  it('note sits immediately before the Randomise button', () => {
    render(<StepRow number={5} label="Random talents" value="Savvy" isResolved onRoll={vi.fn()} note="Resolved" />);
    expect(screen.getByText('Resolved')).toHaveClass('text-blood-dark');
    expect(screen.getByText('Resolved').nextElementSibling).toContainElement(screen.getByRole('button', { name: 'Randomise Random talents' }));
  });
});

describe('ChoiceGroupPicker', () => {
  const option = (slug: string, label: string) => ({ slug, label, characteristic: null, specialisation: null });
  const group = (kind: NpcChoiceGroup['kind'], groupIndex: number, options: ReturnType<typeof option>[]): NpcChoiceGroup => ({
    kind, groupIndex, options, chosenSlug: null, chosenEffectiveValue: null, chosenBonus: 0,
  });
  const groups = [
    group('skill', 0, [option('dodge-blow', 'Dodge Blow'), option('swim', 'Swim')]),
    group('talent', 0, [option('savvy', 'Savvy'), option('suave', 'Suave')]),
  ];
  const ruleTexts = { 'talent:savvy': { name: 'Savvy', description: 'Gain +5% Intelligence.' } };

  it('groups skill and talent choices under "Skills" and "Talents" headings', () => {
    render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Skills' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Talents' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trappings' })).not.toBeInTheDocument();
  });

  it('the caret precedes the option name', () => {
    render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    const about = screen.getByRole('button', { name: 'About Savvy' });
    const radio = screen.getByRole('radio', { name: 'Savvy' });
    expect(about.compareDocumentPosition(radio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('each choice option has a disclosure with its rule text', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={onPick} />);

    const about = screen.getByRole('button', { name: 'About Savvy' });
    expect(about).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Gain +5% Intelligence.')).not.toBeVisible();
    await user.click(about);
    expect(about).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Gain +5% Intelligence.')).toBeVisible();
    expect(onPick).not.toHaveBeenCalled();

    await user.click(screen.getByRole('radio', { name: 'Savvy' }));
    expect(onPick).toHaveBeenCalledWith('talent', 0, 'savvy');
    // No rule text, no disclosure.
    expect(screen.queryByRole('button', { name: 'About Suave' })).not.toBeInTheDocument();
  });

  it('hovering a choice option shows its rule text as a tooltip', async () => {
    const user = userEvent.setup();
    render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={vi.fn()} />);

    await user.hover(screen.getByRole('radio', { name: 'Savvy' }));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gain +5% Intelligence.');
    await user.unhover(screen.getByRole('radio', { name: 'Savvy' }));
    // No rule text, no tooltip.
    await user.hover(screen.getByRole('radio', { name: 'Suave' }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('has zero axe violations with a tooltip open inside the radiogroup', async () => {
    const user = userEvent.setup();
    const { container } = render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    await user.hover(screen.getByRole('radio', { name: 'Savvy' }));

    expect((await axe(container)).violations).toEqual([]);
  });

  it('a choice pill caret sits tight to the pill (no left margin, 24px tall)', () => {
    render(<ChoiceGroupPicker groups={groups} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    const caret = screen.getByRole('button', { name: 'About Savvy' });
    expect(caret).toHaveClass('-mr-1', 'min-h-6', 'min-w-6', 'justify-start');
    expect(caret).not.toHaveClass('ml-0.5');
  });

  it('has no trailing "— pick one"', () => {
    render(<ChoiceGroupPicker groups={groups} ruleTexts={{}} onPick={vi.fn()} />);

    expect(screen.queryByText('— pick one')).not.toBeInTheDocument();
  });
});

describe('ChoiceGroupPicker — one skill, two specialisations', () => {
  it('checks and picks options by skill plus specialisation', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const ck = (spec: string) => ({ slug: 'common-knowledge', label: `Common Knowledge (${spec})`, characteristic: 'Int', specialisation: spec });
    const group: NpcChoiceGroup = {
      kind: 'skill', groupIndex: 0, options: [ck('The Empire'), ck('Kislev')],
      chosenSlug: 'common-knowledge:the empire', chosenEffectiveValue: 30, chosenBonus: 0,
    };
    render(<ChoiceGroupPicker groups={[group]} ruleTexts={{}} onPick={onPick} />);

    expect(screen.getByRole('radio', { name: 'Common Knowledge (The Empire)' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Common Knowledge (Kislev)' })).toHaveAttribute('aria-checked', 'false');
    // Pick-one choices are pills, the same control as Sex and Race (2026-11-15 button scheme).
    for (const option of screen.getAllByRole('radio')) expect(option).toHaveClass('pill');
    await user.click(screen.getByRole('radio', { name: 'Common Knowledge (Kislev)' }));
    expect(onPick).toHaveBeenCalledWith('skill', 0, 'common-knowledge:kislev');
  });
});

describe('ChoiceGroupPicker — tap targets', () => {
  it('the ▶ disclosure hugs its pill and "or" is spaced evenly', () => {
    const group: NpcChoiceGroup = {
      kind: 'talent', groupIndex: 0, options: [{ slug: 'savvy', label: 'Savvy', characteristic: null, specialisation: null }, { slug: 'suave', label: 'Suave', characteristic: null, specialisation: null }],
      chosenSlug: null, chosenEffectiveValue: null, chosenBonus: 0,
    };
    render(<ChoiceGroupPicker groups={[group]} ruleTexts={{ 'talent:savvy': { name: 'Savvy', description: 'Clever.' } }} onPick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'About Savvy' })).not.toHaveClass('min-w-11');
    expect(screen.getByText('or')).toHaveClass('mx-2');
  });
});

describe('ChoiceGroupPicker — fixed grants vs real choices', () => {
  const opt = (slug: string, label: string, specialisation: string | null = null) => ({ slug, label, characteristic: null, specialisation });
  const grp = (kind: NpcChoiceGroup['kind'], groupIndex: number, options: ReturnType<typeof opt>[]): NpcChoiceGroup => ({
    kind, groupIndex, options, chosenSlug: null, chosenEffectiveValue: null, chosenBonus: 0,
  });
  const ruleTexts = { 'skill:perception': { name: 'Perception', description: 'Notice things.' } };
  const woodsman = [
    grp('skill', 0, [opt('perception', 'Perception')]),
    grp('skill', 1, [opt('follow-trail', 'Follow Trail'), opt('set-trap', 'Set Trap')]),
  ];

  it('a fixed grant ▶ gets a 44px invisible hit area on touch only, with no visible width added', () => {
    render(<ChoiceGroupPicker groups={woodsman} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    const caret = screen.getByRole('button', { name: 'About Perception' });
    expect(caret).toHaveClass('relative', 'pointer-coarse:after:absolute', 'pointer-coarse:after:size-11');
    // Only the pseudo-element grows: no visible width, margin or non-coarse after: box.
    expect(caret.className).not.toMatch(/(^|\s)(min-w-|w-|-?m[lrx]-)/);
    expect(caret.className).not.toMatch(/(^|\s)after:/);
  });

  it('a single fixed option is plain text with its disclosure, not a radio', async () => {
    const user = userEvent.setup();
    render(<ChoiceGroupPicker groups={woodsman} ruleTexts={ruleTexts} onPick={vi.fn()} />);

    expect(screen.getByText('Perception')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Perception' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'About Perception' }));
    expect(screen.getByText('Notice things.')).toBeVisible();
  });

  it('real choices keep a radiogroup under "Pick one:"', () => {
    render(<ChoiceGroupPicker groups={woodsman} ruleTexts={ruleTexts} onPick={vi.fn()} />);

    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByText('Pick one:')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Follow Trail' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Set Trap' })).toBeInTheDocument();
    expect(screen.queryByText(/— pick one/)).not.toBeInTheDocument();
  });

  it('a single option is a fixed grant even when it reads "(any one)" -- the server already resolves it', () => {
    const g = grp('skill', 0, [opt('speak-language', 'Speak Language (any one)', 'any one')]);
    render(<ChoiceGroupPicker groups={[g]} ruleTexts={{}} onPick={vi.fn()} />);

    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText('Speak Language (any one)')).toBeInTheDocument();
  });

  it('the grants line has no space before a comma', () => {
    const two = [grp('skill', 0, [opt('concealment', 'Concealment')]), grp('skill', 1, [opt('perception', 'Perception')])];
    render(<ChoiceGroupPicker groups={two} ruleTexts={{ 'skill:concealment': { name: 'Concealment', description: 'Hide.' }, ...ruleTexts }} onPick={vi.fn()} />);
    const line = screen.getByText('Concealment').closest('p')!;
    expect(line.textContent).toContain('Concealment,');
    expect(line.textContent).not.toContain(' ,');
  });

  it('a grant caret is only as wide as the caret, so the comma hugs it', () => {
    render(<ChoiceGroupPicker groups={woodsman} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    const about = screen.getByRole('button', { name: 'About Perception' });
    expect(about).not.toHaveClass('min-w-6');
    expect(about).toHaveClass('min-h-6');
  });

  it('each pill and its About button share one shrinkable unit', () => {
    const g = grp('skill', 0, [opt('perception', 'Perception'), opt('swim', 'Swim')]);
    render(<ChoiceGroupPicker groups={[g]} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    const unit = screen.getByRole('radio', { name: 'Perception' }).closest('[data-unit]')!;
    expect(unit).toHaveClass('inline-flex', 'max-w-full');
    expect(unit).not.toHaveClass('whitespace-nowrap');
    expect(unit).toContainElement(screen.getByRole('button', { name: 'About Perception' }));
  });

  it('is axe clean', async () => {
    const { container } = render(<ChoiceGroupPicker groups={woodsman} ruleTexts={ruleTexts} onPick={vi.fn()} />);
    expect((await axe(container)).violations).toEqual([]);
  });
});

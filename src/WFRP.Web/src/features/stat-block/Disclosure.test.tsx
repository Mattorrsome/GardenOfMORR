import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Disclosure } from './Disclosure';

/** Mirrors how StatBlock actually drives Disclosure: a Set<string> of open ids, not booleans. */
function Harness({ names }: { names: string[] }) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggle = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  return (
    <div>
      {names.map((name) => (
        <Disclosure key={name} id={name} name={name} open={openIds.has(name)} onToggle={toggle}>
          {name} panel content
        </Disclosure>
      ))}
    </div>
  );
}

describe('Disclosure', () => {
  it('the caret precedes the name', () => {
    render(<Harness names={['Concealment']} />);
    expect(screen.getByRole('button', { name: 'Concealment' }).firstElementChild).toHaveClass('caret');
  });

  it('renders a real <button> with aria-expanded="false" when closed, panel mounted but hidden', () => {
    render(<Harness names={['Concealment']} />);
    const trigger = screen.getByRole('button', { name: 'Concealment' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    const panel = screen.getByText('Concealment panel content');
    expect(panel).toBeInTheDocument();
    expect(panel.closest('[data-state]')).toHaveAttribute('data-state', 'closed');
  });

  it('opens on click, sets aria-expanded true, panel becomes visible', async () => {
    const user = userEvent.setup();
    render(<Harness names={['Concealment']} />);
    const trigger = screen.getByRole('button', { name: 'Concealment' });

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Concealment panel content').closest('[data-state]')).toHaveAttribute(
      'data-state',
      'open',
    );
  });

  it('opens via Enter and Space (native button semantics, no custom key handling)', async () => {
    const user = userEvent.setup();
    render(<Harness names={['Rover']} />);
    const trigger = screen.getByRole('button', { name: 'Rover' });

    trigger.focus();
    await user.keyboard('{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard(' ');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps state independent per name — opening one never closes another', async () => {
    const user = userEvent.setup();
    render(<Harness names={['Concealment', 'Rover']} />);

    await user.click(screen.getByRole('button', { name: 'Concealment' }));
    await user.click(screen.getByRole('button', { name: 'Rover' }));

    expect(screen.getByRole('button', { name: 'Concealment' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Rover' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('renders the disabled-book flag inline without hiding the content', () => {
    render(
      <Disclosure id="x" name="Some Skill" open={false} onToggle={() => {}} disabledBookCode="NDM">
        description text
      </Disclosure>,
    );
    expect(screen.getByText(/From a disabled book \(NDM\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Some Skill' })).toBeInTheDocument();
  });

  it('an open disclosure hovers as "Hide details", not the rule text its panel already shows', async () => {
    const user = userEvent.setup();
    render(<Disclosure id="a" name="Ambidextrous" open onToggle={() => {}} tooltip="Strike twice.">Strike twice.</Disclosure>);
    await user.hover(screen.getByRole('button', { name: 'Ambidextrous' }));

    expect(screen.getByText('Hide details')).toBeVisible();
    expect(screen.getAllByText('Strike twice.')).toHaveLength(1);
  });
});

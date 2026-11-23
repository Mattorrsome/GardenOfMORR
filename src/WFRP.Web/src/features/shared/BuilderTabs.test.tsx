import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { BuilderTabs } from './BuilderTabs';

function Harness() {
  const [selected, setSelected] = useState('creation');
  return (
    <BuilderTabs
      label="Builder"
      selected={selected}
      onSelect={setSelected}
      tabs={[
        { id: 'creation', label: 'Creation', panel: <p>Creation steps</p> },
        { id: 'advancement', label: 'Advancement', panel: <p>Advancement panel</p> },
        { id: 'notes', label: 'Notes', panel: <p>Notes panel</p> },
      ]}
    />
  );
}

describe('BuilderTabs', () => {
  it('arrow keys move and activate the tab', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('tab', { name: 'Creation' }));

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Advancement' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Advancement' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Advancement' })).toHaveTextContent('Advancement panel');

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveFocus(); // wraps
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveAttribute('tabindex', '-1');
  });

  it('Home and End jump', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('tab', { name: 'Advancement' }));

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Creation' })).toHaveAttribute('aria-selected', 'true');
  });

  it('both panels stay mounted; the inactive one is hidden', () => {
    render(<Harness />);
    expect(screen.getByText('Advancement panel').closest('[role="tabpanel"]')).toHaveAttribute('hidden');
    expect(screen.getByText('Creation steps').closest('[role="tabpanel"]')).not.toHaveAttribute('hidden');
  });

  it('is axe clean and every tab has a tooltip', async () => {
    const { container } = render(<Harness />);
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });
});

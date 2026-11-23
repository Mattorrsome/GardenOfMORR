import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { expectEveryButtonHasTooltip } from '../../test/expectButtonTooltips';
import { outlawAdvancement } from './__fixtures__/advancement';
import { CareerPath } from './CareerPath';
import { CREATION_CHOICES_OPEN } from './messages';
import { advancementSchema } from './schemas';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const advancement = advancementSchema.parse({
  ...outlawAdvancement,
  careerName: 'Smuggler',
  history: [
    { careerSlug: 'outlaw', careerName: 'Outlaw', status: 'completed' },
    { careerSlug: 'thief', careerName: 'Thief', status: 'left' },
    { careerSlug: 'smuggler', careerName: 'Smuggler', status: 'current' },
  ],
  taken: 7,
  total: 12,
});

function renderPath(blocked: string | null = null) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <CareerPath race="Human" advancement={advancement}
        buy={{ blocked, pending: false, run: vi.fn(), xpAvailable: 900, characterId: 'c1', onDone: vi.fn() }} />
    </QueryClientProvider>,
  );
}

describe('CareerPath', () => {
  it("lists Born, earlier careers with their status, and the current career's progress", async () => {
    const { container } = renderPath();
    const items = within(screen.getByRole('list', { name: 'Career path' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Born Human'),
      expect.stringMatching(/Outlaw.*Completed/),
      expect.stringMatching(/Thief.*Left/),
      expect.stringMatching(/Smuggler.*7 of 12 taken/),
    ]);
    const bar = screen.getByRole('progressbar', { name: '7 of 12 taken' });
    expect(bar).toHaveAttribute('value', '7');
    expect(bar).toHaveAttribute('max', '12');
    expect((await axe(container)).violations).toEqual([]);
    expectEveryButtonHasTooltip(container);
  });

  it('Reset stays usable while creation choices are open; Finish and Change do not', () => {
    renderPath(CREATION_CHOICES_OPEN);
    expect(screen.getByRole('button', { name: 'Finish career…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Change career…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Reset career…' })).not.toHaveAttribute('aria-disabled');
  });

  it('every button is blocked by the dirty note', () => {
    renderPath('Save your Creation changes before buying advances.');
    for (const name of ['Finish career…', 'Change career…', 'Reset career…']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('a draft shows the path with no buttons', () => {
    render(<CareerPath race="Human" advancement={advancement} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});

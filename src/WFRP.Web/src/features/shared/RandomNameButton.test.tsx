import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { renderWithProviders } from '../../test/renderWithProviders';
import { RandomNameButton } from './RandomNameButton';

function stubFetch() {
  const calls: { url: string; body?: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('antiforgery')) return new Response(JSON.stringify({ token: 't', headerName: 'X-CSRF' }), { status: 200 });
      calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return new Response(JSON.stringify({ requestedCode: 'WFRPCore:2-19', rolledCode: 'WFRPCore:2-19', column: 'female', dieExpression: '1d100', dice: [4], roll: 4, result: 'Hilda', resultRef: null }), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('RandomNameButton', () => {
  it('rolls the race and sex table and hands back the name', async () => {
    const calls = stubFetch();
    const onName = vi.fn();
    renderWithProviders(<RandomNameButton race="dwarf" sex="female" onName={onName} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Random name' }));
    await vi.waitFor(() => expect(onName).toHaveBeenCalledWith('Hilda'));
    expect(calls.find((c) => c.url.endsWith('/api/roll'))?.body).toEqual({ tableCode: 'WFRPCore:2-19', column: 'female' });
  });

  it('with a tableCode rolls that table with no column, needing no race or sex', async () => {
    const calls = stubFetch();
    const onName = vi.fn();
    renderWithProviders(<RandomNameButton tableCode="WFRPCore:encounter-locations" label="Roll a random encounter name" onName={onName} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Roll a random encounter name' }));
    await vi.waitFor(() => expect(onName).toHaveBeenCalledWith('Hilda'));
    expect(calls.find((c) => c.url.endsWith('/api/roll'))?.body).toEqual({ tableCode: 'WFRPCore:encounter-locations' });
  });

  it.each([[null, 'male'], ['human', null], ['high-elf', 'male']])('is aria-disabled with a reason for race %s sex %s', async (race, sex) => {
    const calls = stubFetch();
    const user = userEvent.setup();
    const { container } = renderWithProviders(<RandomNameButton race={race} sex={sex} onName={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Random name' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);
    expect(calls).toHaveLength(0);
    await user.tab();
    expect(await screen.findByText('Pick a sex and a Human, Dwarf, Wood Elf or Halfling race first')).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('RandomNameButton failure', () => {
  it('shows the failed roll and hands back no name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('antiforgery')
          ? new Response(JSON.stringify({ token: 't', headerName: 'X-CSRF' }), { status: 200 })
          : new Response(JSON.stringify({ title: 'Boom' }), { status: 500 }),
      ),
    );
    const onName = vi.fn();
    renderWithProviders(<RandomNameButton race="dwarf" sex="female" onName={onName} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Random name' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't roll a name");
    expect(onName).not.toHaveBeenCalled();
  });
});

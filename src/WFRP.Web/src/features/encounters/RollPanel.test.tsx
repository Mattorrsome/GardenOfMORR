import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { RollPanel } from './RollPanel';

it('offers Unarmed once for a stat block whose only weapon is the unarmed row', () => {
  const resolution = {
    status: 'resolved',
    rollRef: { kind: 'statBlock', slug: 'small-prey-animal' },
    statBlock: { weapons: [{ slug: 'unarmed', name: 'Unarmed' }] },
  };
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'Small Prey Animal' } as never}
      resolution={resolution as never}
      others={[]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
      onFortuneInitiative={vi.fn(async () => true)}
    />,
  );

  const weapon = screen.getByRole('combobox', { name: 'Weapon' });
  expect(within(weapon).getAllByRole('option').map((o) => o.textContent)).toEqual(['Unarmed']);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('a failing roll shows "Couldn\'t roll: …" inside an alert', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/roll/attack')) {
        return { ok: false, status: 422, statusText: 'Unprocessable', json: async () => ({ code: 'bad_roll', message: 'No such weapon.', field: null }) };
      }
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }),
  );
  const resolution = { status: 'resolved', rollRef: { kind: 'statBlock', slug: 'x' }, statBlock: { weapons: [] } };
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'X' } as never}
      resolution={resolution as never}
      others={[]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
      onFortuneInitiative={vi.fn(async () => true)}
    />,
  );
  await userEvent.setup().click(screen.getByRole('button', { name: 'Roll attack' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't roll: No such weapon.");
});

it('changing the target clears the rolled attack so a stale hit cannot be applied', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/roll/attack')) {
        const body = {
          attacker: { name: 'X' }, defender: { name: 'A' }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 10, target: 40,
          success: true, degrees: 3, autoHit: false, hit: true, modifier: 0,
          hitResult: {
            locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
            furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
            effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null, calledShot: false,
          },
        };
        return { ok: true, status: 200, json: async () => body };
      }
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }),
  );
  const ok = (slug: string) => ({ status: 'resolved', rollRef: { kind: 'statBlock', slug }, statBlock: { weapons: [] } });
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'X' } as never}
      resolution={ok('x') as never}
      others={[
        { combatant: { id: 'c2', label: 'A', wounds: { current: 10 } } as never, resolution: ok('a') as never },
        { combatant: { id: 'c3', label: 'B', wounds: { current: 10 } } as never, resolution: ok('b') as never },
      ]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
      onFortuneInitiative={vi.fn(async () => true)}
    />,
  );
  const user = userEvent.setup();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c2');
  await user.click(screen.getByRole('button', { name: 'Roll attack' }));
  expect(await screen.findByRole('button', { name: 'Apply damage to A' })).toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c3');
  expect(screen.queryByRole('button', { name: /Apply damage/ })).not.toBeInTheDocument();
});

it('changing the target disables the Fortune reroll of the old roll', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/roll/attack')) {
        const body = {
          attacker: { name: 'X' }, defender: { name: 'A' }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 90, target: 40,
          success: false, degrees: -5, autoHit: false, hit: false, modifier: 0, hitResult: null,
        };
        return { ok: true, status: 200, json: async () => body };
      }
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }),
  );
  const ok = (slug: string) => ({ status: 'resolved', rollRef: { kind: 'statBlock', slug }, statBlock: { weapons: [] } });
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'X' } as never}
      resolution={{ ...ok('x'), characterState: { fortune: 2, fate: 2, insanity: 0 } } as never}
      others={[
        { combatant: { id: 'c2', label: 'A', wounds: { current: 10 } } as never, resolution: ok('a') as never },
        { combatant: { id: 'c3', label: 'B', wounds: { current: 10 } } as never, resolution: ok('b') as never },
      ]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
      onFortuneInitiative={vi.fn(async () => true)}
    />,
  );
  const user = userEvent.setup();
  const reroll = () => screen.getByRole('button', { name: 'Spend Fortune: Re-roll a failed test' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c2');
  await user.click(screen.getByRole('button', { name: 'Roll attack' }));
  await vi.waitFor(() => expect(reroll()).toBeEnabled());
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c3');
  expect(reroll()).toBeDisabled();
});

it('a roll answered after the target changed is ignored; a roll for the new target still works', async () => {
  const hitBody = (defender: string) => ({
    attacker: { name: 'X' }, defender: { name: defender }, weapon: { name: 'Sword' }, characteristic: 'WS', attackRoll: 10, target: 40,
    success: true, degrees: 3, autoHit: false, hit: true, modifier: 0,
    hitResult: {
      locationRoll: 12, location: 'Head', tableCode: 'human', criticalLocation: null, unarmed: false, flatDamage: 3, damageDice: [4],
      furyConfirms: [], helplessBonusDie: null, damageBeforeReduction: 7, targetToughnessBonus: 3, armourPoints: 0,
      effectiveArmourPoints: 0, damageAfterReduction: 4, criticalOffered: false, criticalValue: null, calledShot: false,
    },
  });
  let release: (() => void) | null = null;
  let call = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/roll/attack')) {
        call += 1;
        const mine = call;
        if (mine === 1) await new Promise<void>((r) => (release = r)); // the roll against A answers late
        const body = hitBody(mine === 1 ? 'A' : 'B');
        return { ok: true, status: 200, json: async () => body };
      }
      return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) };
    }),
  );
  const ok = (slug: string) => ({ status: 'resolved', rollRef: { kind: 'statBlock', slug }, statBlock: { weapons: [] } });
  render(
    <RollPanel
      subject={{ id: 'c1', label: 'X' } as never}
      resolution={ok('x') as never}
      others={[
        { combatant: { id: 'c2', label: 'A', wounds: { current: 10 } } as never, resolution: ok('a') as never },
        { combatant: { id: 'c3', label: 'B', wounds: { current: 10 } } as never, resolution: ok('b') as never },
      ]}
      announce={vi.fn()}
      onApplyDamage={vi.fn()}
      onSpendFortune={vi.fn()}
      onRestoreFortune={vi.fn()}
      onFortuneInitiative={vi.fn(async () => true)}
    />,
  );
  const user = userEvent.setup();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c2');
  await user.click(screen.getByRole('button', { name: 'Roll attack' }));
  await user.selectOptions(screen.getByRole('combobox', { name: 'Target' }), 'c3');
  await vi.waitFor(() => expect(release).not.toBeNull());
  await act(async () => {
    release!();
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(screen.queryByRole('button', { name: /Apply damage/ })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Roll attack' }));
  expect(await screen.findByRole('button', { name: 'Apply damage to B' })).toBeInTheDocument();
});

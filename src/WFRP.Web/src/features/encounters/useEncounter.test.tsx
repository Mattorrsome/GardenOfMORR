import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encounterDocumentSchema, encounterResponseSchema } from './schemas';
import { encounterKey, useEncounter, useEncounterWriter } from './useEncounter';

afterEach(() => vi.unstubAllGlobals());

const combatant = (id: string, ref: object, initiative: number | null) => ({
  id, label: id === 'c1' ? 'Goblin #3' : id, baseName: id === 'c1' ? 'Goblin' : null, ref, wounds: { current: 0, max: 0 }, conditions: [], criticalValue: 0, notes: '', initiative,
});

const response = () => ({
  id: 'e1', schemaVersion: 3, name: 'Ambush', createdUtc: 'x', updatedUtc: 'x', version: 7,
  document: {
    schemaVersion: 3, nameCounters: { Goblin: 3 }, name: 'Ambush', mode: 'edit', phase: 'setup', round: 1, activeIndex: 0, log: [],
    combatants: [combatant('c1', { type: 'statblock', slug: 'bandit' }, null), combatant('c2', { type: 'manual' }, 12)],
  },
  resolutions: {
    c1: { status: 'unresolved', kind: null, name: null, rollRef: null, character: null, statBlock: null, disabledBookCode: null, characterState: null, woundState: 'Unhurt', missingId: 'bandit', hitLocations: null, hitLocationTableCode: null, hitLocationTable: null },
    c2: { status: 'manual', kind: null, name: null, rollRef: null, character: null, statBlock: null, disabledBookCode: null, characterState: null, woundState: 'Unhurt', missingId: null, hitLocations: null, hitLocationTableCode: null, hitLocationTable: null },
  },
});

describe('encounter v3 schemas', () => {
  it('parses a v3 response with a manual slot', () => {
    expect(encounterResponseSchema.safeParse(response()).success).toBe(true);
  });

  it('preserves arbitrary names and rejects invalid counts', () => {
    const doc = response().document;
    const nameCounters = { ['__proto__']: 1, 'A+B': 2 };
    expect(encounterDocumentSchema.parse({ ...doc, nameCounters }).nameCounters).toEqual(nameCounters);
    for (const count of [0, -1, 2.5, '3', 2147483648]) {
      expect(encounterDocumentSchema.safeParse({ ...doc, nameCounters: { Goblin: count } }).success).toBe(false);
    }
  });

  it('rejects schemaVersion 1', () => {
    expect(encounterDocumentSchema.safeParse({ ...response().document, schemaVersion: 1 }).success).toBe(false);
  });
});

function stub(failMode?: object, added?: object) {
  const calls: { method: string; url: string; body?: unknown; headers?: Record<string, string> }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(init.body as string) : undefined, headers: init?.headers as Record<string, string> });
    if (url.endsWith('/antiforgery-token')) return { ok: true, status: 200, json: async () => ({ token: 't' }) };
    if (failMode && url.endsWith('/mode')) return { ok: false, status: 400, statusText: 'Bad Request', json: async () => failMode };
    if (added && url.endsWith('/combatants/batch')) return { ok: true, status: 200, json: async () => added };
    return { ok: true, status: 200, json: async () => response() };
  }));
  return calls;
}

async function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = renderHook(() => ({ query: useEncounter('e1'), writer: useEncounterWriter('e1') }), { wrapper });
  await waitFor(() => expect(qc.getQueryData(encounterKey('e1'))).toBeDefined());
  return hook;
}

describe('useEncounterWriter v3 calls', () => {
  it('keeps __proto__ as a counter through a batch addition and the next edit', async () => {
    const added = response();
    const ref = { type: 'statblock' as const, slug: 'bandit' };
    const label = '__proto__';
    const nameCounters = { Goblin: 3, [label]: 1 };
    added.document.nameCounters = nameCounters;
    added.document.combatants.push({ ...combatant('c3', ref, null), label, baseName: label });
    const calls = stub(undefined, added);
    const { result } = await setup();
    await act(() => result.current.writer.addCombatants([{ ref, count: 1 }]));
    await act(() => result.current.writer.edit((doc) => ({ ...doc, name: 'Renamed' })));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ nameCounters });
  });

  it('preserves counters on removing every slot', async () => {
    const calls = stub();
    const { result } = await setup();
    await act(() => result.current.writer.edit((doc) => ({ ...doc, combatants: [] })));
    const body = calls.find((c) => c.method === 'PUT')!.body;
    expect(body).toMatchObject({ schemaVersion: 3, nameCounters: { Goblin: 3 }, combatants: [] });
  });

  it('setMode posts mode and initiatives with If-Match', async () => {
    const calls = stub();
    const { result } = await setup();
    await act(() => result.current.writer.setMode('run', { c3: 14 }));
    const call = calls.find((c) => c.url.endsWith('/api/encounters/e1/mode'))!;
    expect(call.method).toBe('POST');
    expect(call.body).toEqual({ mode: 'run', initiatives: { c3: 14 } });
    expect(call.headers?.['If-Match']).toBe('"7"');
  });

  it('setMode rejects with the initiative_required code and field', async () => {
    stub({ code: 'initiative_required', message: 'x', field: 'c3,c5' });
    const { result } = await setup();
    await expect(act(() => result.current.writer.setMode('run'))).rejects.toMatchObject({ code: 'initiative_required', field: 'c3,c5' });
  });

  it('addCombatants posts the items to /combatants/batch', async () => {
    const calls = stub();
    const { result } = await setup();
    const items = [{ ref: { type: 'statblock' as const, slug: 'bandit' }, count: 2 }];
    await act(() => result.current.writer.addCombatants(items));
    const call = calls.find((c) => c.url.endsWith('/api/encounters/e1/combatants/batch'))!;
    expect(call.method).toBe('POST');
    expect(call.body).toEqual({ items });
  });

  it('end POSTs /end', async () => {
    const calls = stub();
    const { result } = await setup();
    await act(() => result.current.writer.end());
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/encounters/e1/end'))).toBeDefined();
  });

  it('start, fortune and addManual hit their routes; setInitiative PUTs', async () => {
    const calls = stub();
    const { result } = await setup();
    await act(() => result.current.writer.start());
    await act(() => result.current.writer.fortuneInitiative('c1'));
    await act(() => result.current.writer.addManual('Rat', 9));
    await act(() => result.current.writer.setInitiative('c1', 15));
    const seen = (m: string, suffix: string) => calls.find((c) => c.method === m && c.url.endsWith(suffix));
    expect(seen('POST', '/api/encounters/e1/start')).toBeDefined();
    expect(seen('POST', '/combatants/c1/initiative/fortune')).toBeDefined();
    expect(seen('POST', '/api/encounters/e1/combatants')?.body).toEqual({ ref: { type: 'manual' }, label: 'Rat', initiative: 9 });
    const put = seen('PUT', '/combatants/c1/initiative')!;
    expect(put.body).toEqual({ initiative: 15 });
    expect(put.headers?.['If-Match']).toBe('"7"');
  });
});

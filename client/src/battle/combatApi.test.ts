import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.fn();
vi.mock('../net/api', async (orig) => ({ ...(await orig<typeof import('../net/api')>()), api: (...a: unknown[]) => apiMock(...a) }));

import { ApiError } from '../net/api';
import { combatApi, uuidV4 } from './combatApi';
import type { CombatView } from './types';

const REF = '0b8f4f0e-6a57-4b43-9a53-1f0a8c1f7a11';
const view: CombatView = { inCombat: true, combatRef: REF, status: 'active', events: [], lastSeq: 0 };
const net = () => new ApiError(0, 'network', 'Keine Verbindung');
const keyOf = (call: unknown[] | undefined) => ((call?.[4] ?? {}) as Record<string, string>)['Idempotency-Key'];
const arg = (n: number, i: number) => apiMock.mock.calls[n]?.[i];

describe('uuidV4', () => {
  it('liefert UUID v4 in Kleinbuchstaben', () => {
    for (let i = 0; i < 20; i++) expect(uuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('Ersatzgenerator ohne randomUUID ist ebenfalls gültig', () => {
    const real = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      expect(uuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: real, configurable: true });
    }
  });
});

describe('combatApi Wiederholung', () => {
  beforeEach(() => { apiMock.mockReset(); vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('sendet einen Idempotency-Key und die richtige Route', async () => {
    apiMock.mockResolvedValue(view);
    await combatApi.start('arcantis.arena:dummy_nw');
    const c = apiMock.mock.calls[0] ?? [];
    expect(c[0]).toBe('POST');
    expect(c[1]).toBe('/combat/start');
    expect(c[2]).toEqual({ spawnKey: 'arcantis.arena:dummy_nw' });
    expect(keyOf(c)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('wiederholt nach Netzfehler mit demselben Schlüssel (0,5/1/2 s) und liefert die Antwort', async () => {
    apiMock.mockRejectedValueOnce(net()).mockRejectedValueOnce(net()).mockRejectedValueOnce(net()).mockResolvedValueOnce(view);
    const p = combatApi.action({ combatRef: REF, round: 1, expectedVersion: 3, action: 'cast', cardInstance: 'c-4', targetSlot: 1 });
    await vi.advanceTimersByTimeAsync(499);
    expect(apiMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(apiMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(p).resolves.toBe(view);
    expect(apiMock).toHaveBeenCalledTimes(4);
    const keys = apiMock.mock.calls.map(keyOf);
    expect(new Set(keys).size).toBe(1);
    expect(arg(3, 2)).toEqual(arg(0, 2));
  });

  it('gibt nach 3 Wiederholungen auf und wirft den Netzfehler', async () => {
    apiMock.mockRejectedValue(net());
    const p = combatApi.resume(REF);
    const assertion = expect(p).rejects.toMatchObject({ isNetwork: true });
    await vi.advanceTimersByTimeAsync(3500);
    await assertion;
    expect(apiMock).toHaveBeenCalledTimes(4);
  });

  it('wiederholt keine Serverfehler (409 stale_state)', async () => {
    apiMock.mockRejectedValue(new ApiError(409, 'stale_state', 'alt', { state: view }));
    await expect(combatApi.abandon(REF)).rejects.toMatchObject({ code: 'stale_state' });
    expect(apiMock).toHaveBeenCalledTimes(1);
  });

  it('jede neue Aktion bekommt einen neuen Schlüssel', async () => {
    apiMock.mockResolvedValue(view);
    await combatApi.resume(REF);
    await combatApi.resume(REF);
    expect(keyOf(apiMock.mock.calls[0])).not.toBe(keyOf(apiMock.mock.calls[1]));
  });

  it('state ist lesend, ohne Schlüssel, mit since', async () => {
    apiMock.mockResolvedValue(view);
    await combatApi.state(7);
    expect(arg(0, 0)).toBe('GET');
    expect(arg(0, 1)).toBe('/combat/state?since=7');
    expect(arg(0, 4)).toBeUndefined();
    await combatApi.state();
    expect(arg(1, 1)).toBe('/combat/state');
  });

  it('Flucht: eigener Endpunkt mit Referenz und Version, mit Schlüssel', async () => {
    apiMock.mockResolvedValue(view);
    await combatApi.flee({ combatRef: REF, expectedVersion: 4 });
    expect(arg(0, 0)).toBe('POST');
    expect(arg(0, 1)).toBe('/combat/flee');
    expect(arg(0, 2)).toEqual({ combatRef: REF, expectedVersion: 4 });
    expect(keyOf(apiMock.mock.calls[0])).toMatch(/^[0-9a-f-]{36}$/);
  });
});
